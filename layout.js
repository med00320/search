/* ============================================================
   MERIDIAN · layout.js
   Renderiza el ensayo (composición) como páginas A5.
   Estrategia: una sección por "spread lógico"; flow simple
   donde el browser hace los saltos vía column-fill.
   Soporta 3 variantes: 'classic', 'modern', 'long'.
   ============================================================ */
(function (global) {
  'use strict';

  function el(tag, cls, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  /* --- bloque básico: convierte un block del JSON a HTML --- */
  function blockToHtml(b, opts) {
    const out = [];
    if (b.role === 'body') {
      // Permitimos múltiples párrafos si el body trae \n\n
      const paras = (b.text || '').split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
      out.push(`<div class="p-body">${paras.map(p => `<p>${escapeHtml(p)}</p>`).join('')}</div>`);
    } else if (b.role === 'intertitle') {
      out.push(`<div class="p-intertitle">${escapeHtml(b.text || '')}</div>`);
    } else if (b.role === 'quote') {
      const cite = b.cite ? `<cite>${escapeHtml(b.cite)}</cite>` : '';
      out.push(`<blockquote class="p-quote">${escapeHtml(b.text || '')}${cite}</blockquote>`);
    } else if (b.role === 'separator') {
      out.push(`<div class="p-separator">· · ·</div>`);
    } else if (b.role === 'diamond') {
      out.push(`<div class="p-diamond">◆</div>`);
    } else if (b.role === 'rule') {
      out.push(`<span class="p-rule"></span>`);
    }
    return out.join('');
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ============================================================
     Cuenta de páginas: aproxima cuántas páginas A5 caben en una pieza
     para repartir folio + cabecera correctamente. Sencillo: 280 wpp.
     ============================================================ */
  function estimatePagesForPiece(piece, layout) {
    let words = 0;
    (piece.blocks || []).forEach(b => {
      if (b.text) words += b.text.split(/\s+/).filter(Boolean).length;
    });
    if (piece.subtitle) words += piece.subtitle.split(/\s+/).filter(Boolean).length;
    const perPage = layout === 'long' ? 340 : 260;
    return Math.max(1, Math.ceil(words / perPage));
  }

  /* ============================================================
     Render principal · devuelve array de elementos página
     ============================================================ */
  function renderPages({ composition, meta, layout }) {
    const pages = [];
    layout = layout || 'classic';

    // PORTADA
    pages.push(buildCover(meta, layout));

    // PIEZAS
    composition.forEach((piece, pi) => {
      const pageEls = buildPiecePages(piece, pi, layout, meta);
      pageEls.forEach(p => pages.push(p));
    });

    // CONTRAPORTADA
    pages.push(buildBackcover(meta, layout));

    // Asignar folios (excepto portada/contraportada)
    let folio = 1;
    pages.forEach((p, i) => {
      if (p.classList.contains('cover') || p.classList.contains('backcover')) return;
      const f = el('div', 'p-folio');
      f.textContent = `MERIDIAN · ${meta.issue ? 'N.º ' + meta.issue + ' · ' : ''}${folio}`;
      p.appendChild(f);
      folio++;
    });

    return pages;
  }

  /* --- portada --- */
  function buildCover(meta, layout) {
    const cls = layout === 'modern' ? 'modern' : (layout === 'long' ? 'dark' : '');
    const page = el('div', `a5-page cover ${layout} ${cls}`);
    const top = el('div');
    const wm = el('div', 'p-wordmark', 'Meridian');
    top.appendChild(wm);
    const claim = el('div', 'p-claim', global.MERIDIAN_SYSTEM?.brand?.claim || 'LITERATURA NORTEAMERICANA · SIGLOS XX Y XXI');
    top.appendChild(claim);
    page.appendChild(top);

    const middle = el('div');
    const t = el('h1', 'cover-title', meta.title || 'Edición sin título');
    middle.appendChild(t);
    if (meta.subtitle) {
      const s = el('div', 'cover-sub', meta.subtitle);
      middle.appendChild(s);
    }
    page.appendChild(middle);

    const bot = el('div', 'cover-bottom');
    const left = el('div');
    left.textContent = `${meta.issue ? 'N.º ' + meta.issue + ' · ' : ''}${meta.date || meta.year || ''}`;
    const right = el('div');
    right.textContent = (meta.author || 'Redacción Meridian').toUpperCase();
    bot.appendChild(left);
    bot.appendChild(right);
    page.appendChild(bot);

    return page;
  }

  /* --- contraportada --- */
  function buildBackcover(meta, layout) {
    const page = el('div', `a5-page backcover ${layout}`);
    page.innerHTML = `
      <div class="bc-mark">Meridian</div>
      <div class="bc-diamond">◆</div>
      <div class="bc-credit">${escapeHtml(meta.subtitle || 'Síntesis editorial del corpus aportado. Las fuentes están citadas en el cuerpo del ensayo.')}</div>
      <div class="bc-meta">${escapeHtml(meta.author || 'Redacción Meridian')} · ${escapeHtml(meta.date || meta.year || '')}</div>
    `;
    return page;
  }

  /* ============================================================
     PIEZA · puede ocupar 1..N páginas A5
     Estrategia: medimos altura post-render y dividimos hijos
     hasta llenar cada hoja.
     ============================================================ */
  function buildPiecePages(piece, pieceIdx, layout, meta) {
    // 1) construimos un único contenedor con TODO el contenido de la pieza
    const wrapAll = document.createElement('div');

    // Cabecera de pieza (sólo en la primera página)
    if (piece.kicker) wrapAll.appendChild(makeHeaderBlock(piece, pieceIdx === 0));

    // Cuerpo
    (piece.blocks || []).forEach((b, bi) => {
      const html = blockToHtml(b, { layout });
      if (!html) return;
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      while (tmp.firstChild) wrapAll.appendChild(tmp.firstChild);
    });

    // Cierre · diamante al final de la pieza
    const diamond = el('div', 'p-diamond', '◆');
    wrapAll.appendChild(diamond);

    // 2) creamos páginas e inyectamos hijos uno a uno midiendo overflow
    const pages = [];
    const childrenAll = Array.from(wrapAll.children);
    let current = newPage(layout);
    pages.push(current);

    // Necesitamos medir, así que insertamos el page en un medidor offscreen
    const probe = document.getElementById('__a5_probe') || (() => {
      const d = document.createElement('div');
      d.id = '__a5_probe';
      d.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden;';
      document.body.appendChild(d);
      return d;
    })();
    probe.appendChild(current);

    const MAX_INNER_H_MM = 180; // 210 - 15*2 padding
    const MAX_INNER_H_PX = mmToPx(MAX_INNER_H_MM);

    for (const child of childrenAll) {
      current.appendChild(child);
      if (current.scrollHeight > MAX_INNER_H_PX) {
        // No cabe: mover a página nueva
        current.removeChild(child);
        const next = newPage(layout);
        probe.appendChild(next);
        next.appendChild(child);
        pages.push(next);
        current = next;
      }
    }

    // sacamos del probe
    pages.forEach(p => {
      if (p.parentNode === probe) probe.removeChild(p);
    });

    return pages;
  }

  function newPage(layout) {
    const p = el('div', `a5-page body ${layout}`);
    return p;
  }

  function mmToPx(mm) {
    // 1mm ≈ 3.7795275591 px @ 96dpi
    return mm * 3.7795275591;
  }

  function makeHeaderBlock(piece, isFirstPiece) {
    const wrap = document.createElement('div');
    if (piece.kicker) {
      const k = el('div', 'p-kicker', piece.kicker);
      wrap.appendChild(k);
    }
    if (piece.title) {
      const t = el('h2', 'p-title', piece.title);
      wrap.appendChild(t);
    }
    if (piece.subtitle) {
      const s = el('div', 'p-subtitle', piece.subtitle);
      wrap.appendChild(s);
    }
    if (piece.byline) {
      const b = el('div', 'p-byline', 'POR ' + piece.byline);
      wrap.appendChild(b);
    }
    if (piece.bio) {
      const b = el('div', 'p-bio', piece.bio);
      wrap.appendChild(b);
    }
    const r = el('span', 'p-rule');
    wrap.appendChild(r);
    return wrap;
  }

  /* ============================================================
     API
     ============================================================ */
  function mountInto(container, args) {
    container.innerHTML = '';
    const pages = renderPages(args);
    pages.forEach(p => container.appendChild(p));
    return pages;
  }

  global.MeridianLayout = {
    renderPages, mountInto, estimatePagesForPiece, escapeHtml
  };
})(window);
