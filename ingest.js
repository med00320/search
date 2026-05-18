/* ============================================================
   MERIDIAN · ingest.js
   Carga PDF / DOCX / TXT y normaliza a un corpus de bloques.
   Expone window.MeridianIngest
   ============================================================ */
(function (global) {
  'use strict';

  const pdfjs = global.pdfjsLib || null;
  const mammoth = global.mammoth || null;

  /* --- limpieza de texto extraído de PDF --- */
  function cleanText(raw) {
    if (!raw) return '';
    return raw
      .replace(/\u00ad/g, '')                 // soft hyphens
      .replace(/-\s*\n\s*/g, '')              // word break en finales de línea
      .replace(/[ \t]+\n/g, '\n')             // trailing spaces antes de salto
      .replace(/\n{3,}/g, '\n\n')             // múltiples saltos → doble
      .replace(/[ \t]{2,}/g, ' ')             // espacios múltiples
      .trim();
  }

  function countWords(s) {
    return s ? (s.trim().match(/\S+/g) || []).length : 0;
  }

  /* --- PDF --- */
  async function loadPdf(file, onProgress) {
    if (!pdfjs) throw new Error('pdf.js no disponible');
    const buf = await file.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: buf }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = await pdf.getPage(i);
      const tc = await p.getTextContent();
      // pdf.js entrega ítems con strings; reagrupamos por su Y para que respeten líneas
      let lastY = null, line = [], lines = [];
      for (const it of tc.items) {
        const y = it.transform ? Math.round(it.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          lines.push(line.join(' ')); line = [];
        }
        line.push(it.str);
        lastY = y;
      }
      if (line.length) lines.push(line.join(' '));
      const text = cleanText(lines.join('\n'));
      pages.push({ page: i, text });
      if (onProgress) onProgress(i, pdf.numPages);
    }
    return { kind: 'pdf', pages };
  }

  /* --- DOCX --- */
  async function loadDocx(file) {
    if (!mammoth) throw new Error('mammoth.js no disponible');
    const buf = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer: buf });
    const text = cleanText(res.value || '');
    // Particionamos por dobles saltos como "páginas lógicas"
    const chunks = text.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    // Agrupamos en pseudo-páginas de ~400 palabras
    const pages = [];
    let cur = '', curW = 0, idx = 1;
    for (const c of chunks) {
      const w = countWords(c);
      if (curW + w > 400 && cur) {
        pages.push({ page: idx++, text: cur.trim() });
        cur = c; curW = w;
      } else {
        cur += (cur ? '\n\n' : '') + c;
        curW += w;
      }
    }
    if (cur) pages.push({ page: idx, text: cur.trim() });
    return { kind: 'docx', pages };
  }

  /* --- TXT --- */
  async function loadTxt(file) {
    const text = cleanText(await file.text());
    const chunks = text.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    const pages = [];
    let cur = '', curW = 0, idx = 1;
    for (const c of chunks) {
      const w = countWords(c);
      if (curW + w > 400 && cur) {
        pages.push({ page: idx++, text: cur.trim() });
        cur = c; curW = w;
      } else {
        cur += (cur ? '\n\n' : '') + c;
        curW += w;
      }
    }
    if (cur) pages.push({ page: idx, text: cur.trim() });
    return { kind: 'txt', pages };
  }

  /* --- pegado libre --- */
  function loadPaste(text, name) {
    const t = cleanText(text);
    if (!t) return null;
    const pages = [{ page: 1, text: t }];
    return { kind: 'paste', pages, fileName: name || 'Pegado libre' };
  }

  /* --- entry point por extensión --- */
  async function loadFile(file, onProgress) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return loadPdf(file, onProgress);
    if (ext === 'docx') return loadDocx(file);
    if (ext === 'txt') return loadTxt(file);
    throw new Error('Formato no soportado: .' + ext);
  }

  /* --- bloque · una pieza extractada del corpus --- */
  function extractBlocks(source, sourceIdx) {
    const blocks = [];
    source.pages.forEach(p => {
      const t = p.text;
      if (!t || t.length < 80) return;
      // Particionar por saltos dobles
      let segs = t.split(/\n{2,}/).map(s => s.trim()).filter(s => s.length > 60);
      // Si hay pocos, repartir por oraciones agrupadas
      if (segs.length < 2) {
        const sents = t.split(/(?<=[.!?…])\s+(?=[A-ZÁÉÍÓÚÑ«"¿¡])/);
        let cur = '', curW = 0;
        sents.forEach(s => {
          const w = countWords(s);
          if (curW + w > 180 && curW > 30) {
            segs.push(cur.trim()); cur = s; curW = w;
          } else {
            cur += (cur ? ' ' : '') + s; curW += w;
          }
        });
        if (cur.trim()) segs.push(cur.trim());
      }
      segs.forEach(seg => {
        seg = seg.replace(/\s+/g, ' ').trim();
        if (seg.length < 60) return;
        if (!/[aeiouáéíóúAEIOU]/.test(seg)) return;
        blocks.push({
          text: seg,
          page: p.page,
          sourceIdx,
          words: countWords(seg)
        });
      });
    });
    return blocks;
  }

  /* --- corpus condensado para prompts --- */
  function condenseSourceForPrompt(source, blocks, maxChars) {
    // Coge los bloques más sustanciales (más largos) hasta maxChars
    const sorted = [...blocks].sort((a, b) => b.words - a.words);
    let out = '', used = 0;
    for (const b of sorted) {
      const piece = `[pág. ${b.page}] ${b.text}\n\n`;
      if (used + piece.length > maxChars) break;
      out += piece; used += piece.length;
    }
    return out.trim();
  }

  global.MeridianIngest = {
    loadFile, loadPaste, extractBlocks, condenseSourceForPrompt, countWords, cleanText
  };
})(window);
