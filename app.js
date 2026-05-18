/* ============================================================
   MERIDIAN · app.js — orquestador
   ============================================================ */
(function () {
  'use strict';

  const { MeridianIngest: I, MeridianSynth: S, MeridianLayout: L } = window;

  const $ = (id) => document.getElementById(id);

  /* ----- STATE ----- */
  const state = {
    sources: [],         // [{ id, fileName, kind, pages: [{page,text}], totalWords, blocks }]
    blocks: [],          // flat list (recomputed)
    schema: null,        // outline desde Claude
    composition: [],     // piezas redactadas
    researchResults: [],  // resultados de la pestaña Investigación
    researchSelection: new Set(), // índices seleccionados en researchResults
    meta: {
      title: '',
      subtitle: '',
      issue: '',
      year: '',
      date: '',
      author: ''
    },
    layout: 'classic',   // 'classic' | 'modern' | 'long'
    tab: 'investigacion'
  };

  /* ----- UTIL ----- */
  function log(msg, kind) {
    const box = $('logBox');
    const line = document.createElement('div');
    line.className = 'log-line ' + (kind || 'ok');
    line.textContent = '› ' + msg;
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  }

  function toast(msg, kind, ms) {
    ms = ms || 2800;
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || 'ok');
    t.textContent = msg;
    $('toasts').appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .25s'; }, ms);
    setTimeout(() => t.remove(), ms + 300);
  }

  function rebuildBlocks() {
    state.blocks = [];
    state.sources.forEach((src, i) => {
      const blks = I.extractBlocks(src, i);
      src.blocks = blks;
      blks.forEach(b => state.blocks.push(b));
    });
  }

  function refreshStats() {
    $('statSources').textContent = state.sources.length;
    $('statPages').textContent = state.sources.reduce((s, x) => s + x.pages.length, 0);
    $('statWords').textContent = state.sources.reduce((s, x) => s + x.totalWords, 0);
    // habilitar botones
    $('btnAnalyze').disabled = state.sources.length === 0;
  }

  /* ----- TABS ----- */
  function showTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
    if (name === 'maqueta') renderA5();
  }

  /* ============================================================
     SIDEBAR · sources
     ============================================================ */
  async function handleFiles(files) {
    for (const file of Array.from(files)) {
      log(`Leyendo ${file.name}…`);
      try {
        const data = await I.loadFile(file, (i, n) => {
          if (i % 5 === 0 || i === n) log(`${file.name}: pág ${i}/${n}`);
        });
        const totalWords = data.pages.reduce((s, p) => s + I.countWords(p.text), 0);
        state.sources.push({
          id: Date.now() + Math.random(),
          fileName: file.name,
          kind: data.kind,
          pages: data.pages,
          totalWords
        });
        log(`${file.name} · ${data.pages.length} págs · ${totalWords} palabras`, 'ok');
      } catch (err) {
        log(`Error ${file.name}: ${err.message || err}`, 'err');
        toast(`Error en ${file.name}: ${err.message || err}`, 'err', 4000);
      }
    }
    rebuildBlocks();
    refreshStats();
    renderSourceList();
    renderCorpusGrid();
  }

  function addPaste() {
    const txt = $('pasteText').value.trim();
    if (!txt) { toast('Pega algo primero', 'warn'); return; }
    const name = prompt('Nombre/etiqueta para este fragmento:', 'Nota de lectura ' + (state.sources.length + 1)) || 'Nota pegada';
    const data = I.loadPaste(txt, name);
    if (!data) return;
    const totalWords = data.pages.reduce((s, p) => s + I.countWords(p.text), 0);
    state.sources.push({
      id: Date.now() + Math.random(),
      fileName: data.fileName,
      kind: data.kind,
      pages: data.pages,
      totalWords
    });
    $('pasteText').value = '';
    rebuildBlocks();
    refreshStats();
    renderSourceList();
    renderCorpusGrid();
    log(`Pegado · ${totalWords} palabras añadidas`, 'ok');
  }

  function removeSource(id) {
    state.sources = state.sources.filter(s => s.id !== id);
    rebuildBlocks();
    refreshStats();
    renderSourceList();
    renderCorpusGrid();
  }

  function renderSourceList() {
    const box = $('sourceList');
    box.innerHTML = '';
    state.sources.forEach(src => {
      const li = document.createElement('li');
      li.className = 'src-card';
      li.innerHTML = `
        <div class="src-kind">${src.kind}</div>
        <button class="src-rm" title="Eliminar">×</button>
        <div class="src-name">${L.escapeHtml(src.fileName)}</div>
        <div class="src-meta">${src.pages.length} págs · ${src.totalWords} pal.</div>
      `;
      li.querySelector('.src-rm').addEventListener('click', () => removeSource(src.id));
      box.appendChild(li);
    });
  }

  /* ============================================================
     CORPUS GRID (tab Corpus)
     ============================================================ */
  function renderCorpusGrid() {
    const grid = $('corpusGrid');
    if (state.sources.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <div class="empty-mark">◆</div>
          <h3>Corpus vacío</h3>
          <p>Carga al menos un archivo en la barra lateral.</p>
        </div>`;
      return;
    }
    grid.innerHTML = '';
    state.sources.forEach((src, i) => {
      const card = document.createElement('div');
      card.className = 'corpus-card';
      const first = (src.blocks && src.blocks[0]) ? src.blocks[0].text.slice(0, 320) : (src.pages[0] ? src.pages[0].text.slice(0, 320) : '');
      card.innerHTML = `
        <div class="cc-kind">FUENTE ${i + 1} · ${src.kind.toUpperCase()}</div>
        <div class="cc-title">${L.escapeHtml(src.fileName)}</div>
        <div class="cc-stats">${src.pages.length} págs · ${src.totalWords} pal. · ${src.blocks ? src.blocks.length : 0} bloques</div>
        <div class="cc-preview">${L.escapeHtml(first)}</div>
      `;
      grid.appendChild(card);
    });
  }

  /* ============================================================
     RESEARCH TAB · búsqueda académica multi-motor
     ============================================================ */
  const R = window.MeridianResearch;

  async function runResearch() {
    const q = $('researchQuery').value.trim();
    if (!q) { toast('Escribe un tema o pregunta de investigación', 'warn'); return; }

    const engines = Array.from(document.querySelectorAll('.engine-chk:checked')).map(c => c.value);
    if (engines.length === 0) { toast('Selecciona al menos un motor', 'warn'); return; }

    // Aviso si pide Consensus / Perplexity sin tener claves
    const rcfg = R.getConfig();
    const missing = [];
    if (engines.includes('consensus') && !rcfg.consensusKey) missing.push('Consensus');
    if (engines.includes('perplexity') && !rcfg.perplexityKey) missing.push('Perplexity');
    if (missing.length) {
      toast('Falta clave de: ' + missing.join(', ') + '. Esos motores se saltarán.', 'warn', 4500);
    }

    const o = showOverlay('Buscando fuentes…');
    updateOverlay(o, { step: `Consultando ${engines.join(', ')}…`, pct: 30 });

    try {
      const { items, reports } = await R.search(q, { engines });
      state.researchResults = items;
      state.researchSelection = new Set();
      hideOverlay();
      renderResearchReports(reports);
      renderResearchResults();
      log(`Investigación: ${items.length} fuentes únicas tras dedup. ${reports.map(r => r.engine + '=' + r.count + (r.error ? '⚠' : '')).join(' · ')}`, 'ok');
      if (items.length === 0) toast('Sin resultados. Prueba a reformular o cambiar motores.', 'warn', 4500);
    } catch (err) {
      hideOverlay();
      log('Error en investigación: ' + err.message, 'err');
      toast('Error en investigación: ' + err.message, 'err', 6000);
    }
  }

  function renderResearchReports(reports) {
    const box = $('researchReports');
    if (!reports || !reports.length) { box.innerHTML = ''; return; }
    box.innerHTML = reports.map(r => {
      const ok = !r.error && r.count > 0;
      const cls = r.error ? 'err' : (r.count > 0 ? 'ok' : 'warn');
      const txt = r.error
        ? `${engineLabel(r.engine)} · ${r.error}`
        : `${engineLabel(r.engine)} · ${r.count} resultados`;
      return `<span class="rr-pill ${cls}">${L.escapeHtml(txt)}</span>`;
    }).join('');
  }

  function engineLabel(e) {
    return ({ consensus: 'Consensus', perplexity: 'Perplexity', s2: 'Sem. Scholar', openalex: 'OpenAlex', llm: 'IA local' })[e] || e;
  }

  function renderResearchResults() {
    const box = $('researchResults');
    const items = state.researchResults || [];
    if (items.length === 0) {
      box.innerHTML = `
        <div class="empty-state">
          <div class="empty-mark">◆</div>
          <h3>Sin resultados</h3>
          <p>Reformula la búsqueda o cambia los motores.</p>
        </div>`;
      return;
    }

    const selectedCount = state.researchSelection.size;
    const head = `
      <div class="research-results-head">
        <div class="rrh-count">${items.length} fuentes únicas · <strong>${selectedCount} seleccionadas</strong></div>
        <div class="rrh-actions">
          <button class="btn ghost small" id="btnSelAll">Seleccionar todas</button>
          <button class="btn ghost small" id="btnSelNone">Ninguna</button>
          <button class="btn primary small" id="btnResearchImport" ${selectedCount === 0 ? 'disabled' : ''}>Importar al corpus (${selectedCount})</button>
        </div>
      </div>
      <div class="research-list" id="researchList"></div>
    `;
    box.innerHTML = head;

    const list = $('researchList');
    items.forEach((it, idx) => {
      const sel = state.researchSelection.has(idx);
      const row = document.createElement('div');
      row.className = 'rr-card' + (sel ? ' selected' : '');
      const engines = (it.engines || []).map(e => `<span class="rr-engine ${e}">${engineLabel(e)}</span>`).join(' ');
      const oaBadge = it.oaPdfUrl ? `<span class="rr-oa">PDF · abierto</span>` : '';
      const citeBadge = it.citationCount ? `<span class="rr-cite">${it.citationCount} citas</span>` : '';
      const yearBadge = it.year ? `<span class="rr-year">${it.year}</span>` : '';
      const langBadge = it.lang ? `<span class="rr-lang">${it.lang.toUpperCase()}</span>` : '';
      const authors = (it.authors || []).slice(0, 3).join(', ') + ((it.authors || []).length > 3 ? ' et al.' : '');
      const abstract = (it.abstract || '').slice(0, 420) + (it.abstract && it.abstract.length > 420 ? '…' : '');
      row.innerHTML = `
        <label class="rr-check"><input type="checkbox" class="rr-sel" ${sel ? 'checked' : ''} data-idx="${idx}" /></label>
        <div class="rr-body">
          <div class="rr-meta">${engines} ${oaBadge} ${citeBadge} ${yearBadge} ${langBadge}</div>
          <h4 class="rr-title">${L.escapeHtml(it.title)}</h4>
          <div class="rr-authors">${L.escapeHtml(authors || '—')}${it.venue ? ' · <em>' + L.escapeHtml(it.venue) + '</em>' : ''}</div>
          <p class="rr-abstract">${L.escapeHtml(abstract)}</p>
          <div class="rr-links">
            ${it.sourceUrl ? `<a href="${L.escapeHtml(it.sourceUrl)}" target="_blank" rel="noopener">Fuente ↗</a>` : ''}
            ${it.oaPdfUrl ? `<a href="${L.escapeHtml(it.oaPdfUrl)}" target="_blank" rel="noopener">PDF directo ↗</a>` : ''}
            ${it.doi ? `<span class="rr-doi">DOI: ${L.escapeHtml(it.doi)}</span>` : ''}
          </div>
        </div>
      `;
      list.appendChild(row);
    });

    // Eventos delegados
    list.querySelectorAll('.rr-sel').forEach(cb => {
      cb.addEventListener('change', (e) => {
        const i = parseInt(e.target.dataset.idx, 10);
        if (e.target.checked) state.researchSelection.add(i);
        else state.researchSelection.delete(i);
        renderResearchResults();
      });
    });
    $('btnSelAll').addEventListener('click', () => {
      state.researchSelection = new Set(items.map((_, i) => i));
      renderResearchResults();
    });
    $('btnSelNone').addEventListener('click', () => {
      state.researchSelection = new Set();
      renderResearchResults();
    });
    $('btnResearchImport').addEventListener('click', importResearchSelection);
  }

  async function importResearchSelection() {
    const idxs = Array.from(state.researchSelection).sort((a, b) => a - b);
    if (idxs.length === 0) return;
    const items = idxs.map(i => state.researchResults[i]).filter(Boolean);

    const o = showOverlay('Importando fuentes…');
    let okPdf = 0, metaOnly = 0, errs = 0;
    const rcfg = R.getConfig();

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const pct = Math.round(((i + 1) / items.length) * 100);
      updateOverlay(o, { step: `(${i + 1}/${items.length}) ${it.title.slice(0, 60)}…`, pct });

      try {
        // Intentar enriquecer con Unpaywall si tenemos DOI pero no PDF
        if (!it.oaPdfUrl && it.doi) {
          await R.enrichWithUnpaywall(it, rcfg.email);
        }

        let src = null;
        if (it.oaPdfUrl) {
          try {
            src = await R.fetchPdfAsSource(it);
            okPdf++;
          } catch (err) {
            log(`PDF no descargable (${it.title.slice(0, 50)}): ${err.message}. Importado solo metadatos.`, 'warn');
            src = R.makeMetaOnlySource(it);
            metaOnly++;
          }
        } else {
          src = R.makeMetaOnlySource(it);
          metaOnly++;
        }

        if (src) {
          const totalWords = src.pages.reduce((s, p) => s + I.countWords(p.text), 0);
          state.sources.push({
            id: Date.now() + Math.random(),
            fileName: src.fileName,
            kind: src.kind,
            pages: src.pages,
            totalWords,
            _meta: src._meta
          });
        }
      } catch (err) {
        errs++;
        log(`Error importando "${it.title.slice(0, 50)}": ${err.message}`, 'err');
      }
    }

    rebuildBlocks();
    refreshStats();
    renderSourceList();
    renderCorpusGrid();
    hideOverlay();

    const parts = [];
    if (okPdf) parts.push(`${okPdf} con PDF completo`);
    if (metaOnly) parts.push(`${metaOnly} solo abstract`);
    if (errs) parts.push(`${errs} con error`);
    toast(`Importadas ${okPdf + metaOnly} fuentes: ${parts.join(' · ')}`, errs ? 'warn' : 'ok', 5500);
    log(`Import · ${okPdf + metaOnly} fuentes (${parts.join(' · ')})`, 'ok');

    // Limpiar selección y saltar a Corpus para que el usuario vea lo que ha entrado
    state.researchSelection = new Set();
    renderResearchResults();
    showTab('corpus');
  }

  /* ============================================================
     RESEARCH KEYS MODAL
     ============================================================ */
  function openResearchKeysModal() {
    const cfg = R.getConfig();
    const overlay = document.createElement('div');
    overlay.className = 'key-modal-overlay';
    overlay.innerHTML = `
      <div class="key-modal" style="width:560px;">
        <div class="km-kicker">CONFIGURACIÓN · INVESTIGACIÓN</div>
        <h3>Claves de las APIs de búsqueda</h3>
        <p class="helper" style="margin:-8px 0 16px 0;">Semantic Scholar y OpenAlex no necesitan clave. Consensus y Perplexity sí.</p>

        <div class="field" style="margin-bottom:14px;">
          <label>Clave Consensus API</label>
          <input id="rkConsensus" type="password" placeholder="sk-cns-…" value="${L.escapeHtml(cfg.consensusKey || '')}" autocomplete="off" />
          <div class="helper" style="margin-top:4px;font-size:11px;">Obtén tu clave de API en el panel de Consensus (no es la misma que la suscripción web Pro).</div>
        </div>

        <div class="field" style="margin-bottom:14px;">
          <label>Clave Perplexity (Sonar API)</label>
          <input id="rkPerplexity" type="password" placeholder="pplx-…" value="${L.escapeHtml(cfg.perplexityKey || '')}" autocomplete="off" />
          <div class="helper" style="margin-top:4px;font-size:11px;">En perplexity.ai/account/api. Pro Web incluye 5 $/mes de créditos Sonar.</div>
        </div>

        <div class="field" style="margin-bottom:6px;">
          <label>Email (recomendado para OpenAlex / Unpaywall)</label>
          <input id="rkEmail" type="email" placeholder="tu@correo.es" value="${L.escapeHtml(cfg.email || '')}" />
          <div class="helper" style="margin-top:4px;font-size:11px;">Con email entras en el polite pool de OpenAlex (mejor cuota) y Unpaywall lo exige.</div>
        </div>

        <p class="warn" style="margin-top:16px;"><strong>Aviso:</strong> las claves se guardan en <code>localStorage</code>, sin cifrar. No compartas el equipo.</p>

        <div class="km-actions">
          <button class="btn ghost" data-act="clear">Borrar todo</button>
          <button class="btn" data-act="cancel">Cancelar</button>
          <button class="btn primary" data-act="save">Guardar</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    function close() { overlay.remove(); }
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-act="cancel"]').addEventListener('click', close);
    overlay.querySelector('[data-act="clear"]').addEventListener('click', () => {
      R.clearConfig();
      toast('Claves de investigación borradas', 'ok');
      close();
    });
    overlay.querySelector('[data-act="save"]').addEventListener('click', () => {
      R.setConfig({
        consensusKey: overlay.querySelector('#rkConsensus').value.trim(),
        perplexityKey: overlay.querySelector('#rkPerplexity').value.trim(),
        email: overlay.querySelector('#rkEmail').value.trim()
      });
      toast('Claves guardadas', 'ok');
      close();
    });
  }

  /* ============================================================
     EXPORT HTML AUTOCONTENIDO
     ============================================================ */
  function exportStandaloneHtml() {
    if (state.composition.length === 0) { toast('No hay ensayo redactado', 'warn'); return; }
    readMeta();

    // Volcamos la maqueta en un contenedor temporal
    const tmp = document.createElement('div');
    L.mountInto(tmp, { composition: state.composition, meta: state.meta, layout: state.layout });

    // Recolectamos CSS embebido del documento actual
    let cssText = '';
    for (const ss of document.styleSheets) {
      try {
        cssText += Array.from(ss.cssRules).map(r => r.cssText).join('\n') + '\n';
      } catch { /* cross-origin, lo saltamos */ }
    }

    const title = state.meta.title || 'Ensayo Meridian';
    const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeForHtml(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&display=swap" rel="stylesheet" />
<style>
${cssText}
/* Ajustes para vista standalone */
body { background: var(--paper2, #EAE6DA); padding: 40px 20px; }
.a5-preview { max-width: 600px; margin: 0 auto; }
@media print { body { background: #fff; padding: 0; } }
</style>
</head>
<body>
<div class="a5-preview">${tmp.innerHTML}</div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeFilename(title) + '.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('HTML autocontenido descargado', 'ok');
  }

  function escapeForHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }
  function sanitizeFilename(s) {
    return (s || 'ensayo-meridian')
      .replace(/[\/\\?%*:|"<>]/g, '')
      .replace(/\s+/g, '-')
      .trim()
      .slice(0, 80) || 'ensayo-meridian';
  }

  /* ============================================================
     SYNTH FLOW
     ============================================================ */
  function readMeta() {
    state.meta = {
      title: $('metaTitle').value.trim(),
      issue: $('metaIssue').value.trim(),
      year: $('metaYear').value.trim(),
      date: $('metaDate').value.trim(),
      author: $('metaAuthor').value.trim(),
      subtitle: state.schema?.subtitle || ''
    };
  }

  function showOverlay(title) {
    let o = document.querySelector('.synth-overlay');
    if (!o) {
      o = document.createElement('div');
      o.className = 'synth-overlay';
      o.innerHTML = `
        <div class="so-mark">◆</div>
        <div class="so-title">${title || 'Sintetizando…'}</div>
        <div class="so-step">Inicializando…</div>
        <div class="so-progress" style="--p: 0%"></div>
      `;
      document.body.appendChild(o);
    }
    return o;
  }
  function hideOverlay() {
    document.querySelectorAll('.synth-overlay').forEach(o => o.remove());
  }
  function updateOverlay(o, { step, pct }) {
    if (step) o.querySelector('.so-step').textContent = step;
    if (typeof pct === 'number') o.querySelector('.so-progress').style.setProperty('--p', pct + '%');
  }

  async function analyzeCorpus() {
    if (state.sources.length === 0) return;
    if (!S.hasClaude()) {
      toast('Sin IA disponible. Configura proveedor (Claude, OpenAI, Gemini, Mistral, Ollama…) en el badge de la cabecera.', 'err', 5000);
      openKeyModal();
      return;
    }
    readMeta();
    const o = showOverlay('Diseñando el esquema…');
    updateOverlay(o, { step: 'Leyendo corpus y proponiendo arquitectura…', pct: 10 });
    try {
      const schema = await S.analyzeCorpus({ sources: state.sources, blocks: state.blocks, meta: state.meta });
      state.schema = schema;
      // Si la redacción no puso título, adoptar el sugerido
      if (!$('metaTitle').value && schema.title) {
        $('metaTitle').value = schema.title;
      }
      log(`Esquema: ${schema.sections.length} secciones · "${schema.title}"`, 'ok');
      hideOverlay();
      renderSchema();
      showTab('esquema');
      $('btnReSchema').disabled = false;
      $('btnDraft').disabled = false;
    } catch (err) {
      hideOverlay();
      log('Error en análisis: ' + err.message, 'err');
      toast('No se pudo generar el esquema: ' + err.message, 'err', 6000);
    }
  }

  /* ============================================================
     SCHEMA VIEW
     ============================================================ */
  function renderSchema() {
    const v = $('schemaView');
    if (!state.schema) {
      v.innerHTML = `
        <div class="empty-state">
          <div class="empty-mark">◆</div>
          <h3>Aún no hay esquema</h3>
          <p>Analiza el corpus en la pestaña anterior.</p>
        </div>`;
      return;
    }
    const sch = state.schema;
    v.innerHTML = '';
    const intro = document.createElement('div');
    intro.className = 'schema-intro';
    intro.innerHTML = `
      <div class="si-kicker">EDICIÓN · MONOGRÁFICA</div>
      <input class="si-title" value="${L.escapeHtml(sch.title)}" />
      <textarea class="si-sub" rows="2">${L.escapeHtml(sch.subtitle || '')}</textarea>
    `;
    intro.querySelector('.si-title').addEventListener('input', e => { sch.title = e.target.value; });
    intro.querySelector('.si-sub').addEventListener('input', e => { sch.subtitle = e.target.value; });
    v.appendChild(intro);

    sch.sections.forEach((sec, i) => {
      const row = document.createElement('div');
      row.className = 'schema-section';
      row.innerHTML = `
        <div class="ss-num">0${i + 1}</div>
        <div class="ss-body">
          <div class="ss-kicker">${L.escapeHtml(sec.kicker)}</div>
          <input class="ss-title" value="${L.escapeHtml(sec.title)}" />
          <textarea class="ss-focus" rows="2">${L.escapeHtml(sec.focus || '')}</textarea>
        </div>
        <button class="ss-rm" title="Eliminar sección">×</button>
      `;
      row.querySelector('.ss-title').addEventListener('input', e => { sec.title = e.target.value; });
      row.querySelector('.ss-focus').addEventListener('input', e => { sec.focus = e.target.value; });
      row.querySelector('.ss-rm').addEventListener('click', () => {
        sch.sections.splice(i, 1);
        renderSchema();
      });
      v.appendChild(row);
    });
  }

  async function draftFromSchema() {
    if (!state.schema) return;
    readMeta();
    const o = showOverlay('Redactando ensayo…');
    state.composition = [];

    try {
      await S.synthesize({
        sources: state.sources,
        blocks: state.blocks,
        meta: state.meta,
        schema: state.schema,
        onProgress: (info) => updateOverlay(o, info),
        onSection: (piece) => {
          state.composition.push(piece);
          renderComposition();
        }
      }).then(res => {
        // Reemplazamos la composición acumulada por la final (en caso de divergencia)
        state.composition = res.composition;
        state.schema = res.schema;
        if (!$('metaTitle').value && res.schema.title) $('metaTitle').value = res.schema.title;
      });

      hideOverlay();
      renderComposition();
      renderA5();
      $('btnPrint').disabled = false;
      $('btnPrint2').disabled = false;
      $('btnExportHtml').disabled = false;
      showTab('composicion');
      log(`Ensayo redactado · ${state.composition.length} piezas`, 'ok');
    } catch (err) {
      hideOverlay();
      log('Error al redactar: ' + err.message, 'err');
      toast('Error al redactar: ' + err.message, 'err', 6000);
    }
  }

  /* ============================================================
     COMPOSITION VIEW (edit inline)
     ============================================================ */
  function renderComposition() {
    const c = $('composition');
    if (state.composition.length === 0) {
      c.innerHTML = `
        <div class="empty-state">
          <div class="empty-mark">◆</div>
          <h3>Sin redactar todavía</h3>
          <p>Vuelve a la pestaña <em>Esquema</em> y pulsa <em>Redactar ensayo</em>.</p>
        </div>`;
      $('compStats').textContent = '— palabras · — pp A5';
      return;
    }
    c.innerHTML = '';
    let totalWords = 0;
    state.composition.forEach((piece, pi) => {
      const wrap = document.createElement('div');
      wrap.className = 'piece';
      wrap.dataset.idx = pi;
      const toolbar = document.createElement('div');
      toolbar.className = 'piece-toolbar';
      toolbar.innerHTML = `
        <button data-act="up" title="Subir">▲</button>
        <button data-act="down" title="Bajar">▼</button>
        <button data-act="regen" class="regen" title="Regenerar con IA">✦ Regenerar</button>
        <button data-act="rm" class="danger" title="Eliminar">×</button>
      `;
      wrap.appendChild(toolbar);

      const k = document.createElement('div');
      k.className = 'piece-kicker';
      k.contentEditable = 'true';
      k.textContent = piece.kicker || '';
      k.addEventListener('input', () => piece.kicker = k.textContent);
      wrap.appendChild(k);

      const t = document.createElement('h3');
      t.className = 'piece-title';
      t.contentEditable = 'true';
      t.textContent = piece.title || '';
      t.addEventListener('input', () => piece.title = t.textContent);
      wrap.appendChild(t);

      if (piece.subtitle) {
        const s = document.createElement('div');
        s.style.cssText = 'font-family:var(--f-body);font-style:italic;font-size:14px;color:var(--ink2);margin-bottom:12px;';
        s.contentEditable = 'true';
        s.textContent = piece.subtitle;
        s.addEventListener('input', () => piece.subtitle = s.textContent);
        wrap.appendChild(s);
      }

      const body = document.createElement('div');
      body.className = 'piece-body';
      (piece.blocks || []).forEach((b, bi) => {
        if (b.role === 'body') {
          const paras = (b.text || '').split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
          if (paras.length === 0) paras.push('');
          paras.forEach((para, pix) => {
            const p = document.createElement('p');
            p.contentEditable = 'true';
            p.textContent = para;
            p.dataset.bi = bi; p.dataset.pix = pix;
            p.addEventListener('input', () => {
              // recompose b.text from siblings with same bi
              const sib = Array.from(body.querySelectorAll(`p[data-bi="${bi}"]`)).map(x => x.textContent).join('\n\n');
              piece.blocks[bi].text = sib;
            });
            body.appendChild(p);
            totalWords += I.countWords(para);
          });
        } else if (b.role === 'intertitle') {
          const it = document.createElement('div');
          it.className = 'intertitle';
          it.contentEditable = 'true';
          it.textContent = b.text;
          it.addEventListener('input', () => b.text = it.textContent);
          body.appendChild(it);
          totalWords += I.countWords(b.text);
        } else if (b.role === 'quote') {
          const bq = document.createElement('blockquote');
          const span = document.createElement('span');
          span.contentEditable = 'true';
          span.textContent = b.text;
          span.addEventListener('input', () => b.text = span.textContent);
          bq.appendChild(span);
          if (b.cite) {
            const ci = document.createElement('cite');
            ci.contentEditable = 'true';
            ci.textContent = b.cite;
            ci.addEventListener('input', () => b.cite = ci.textContent);
            bq.appendChild(ci);
          }
          body.appendChild(bq);
          totalWords += I.countWords(b.text);
        }
      });
      wrap.appendChild(body);

      // toolbar actions
      toolbar.addEventListener('click', async (e) => {
        const act = e.target.closest('button')?.dataset.act;
        if (!act) return;
        if (act === 'up' && pi > 0) { swap(pi, pi - 1); }
        else if (act === 'down' && pi < state.composition.length - 1) { swap(pi, pi + 1); }
        else if (act === 'rm') { state.composition.splice(pi, 1); renderComposition(); renderA5(); }
        else if (act === 'regen') { await regenPiece(pi); }
      });

      c.appendChild(wrap);
    });
    $('compStats').textContent = `${totalWords} palabras · ~${Math.ceil(totalWords / 280) + 2} pp A5 estimadas`;
  }

  function swap(a, b) {
    [state.composition[a], state.composition[b]] = [state.composition[b], state.composition[a]];
    renderComposition(); renderA5();
  }

  async function regenPiece(pi) {
    const piece = state.composition[pi];
    if (!piece || !state.schema) return;
    if (!S.hasClaude()) { toast('Claude no disponible', 'err'); return; }
    const o = showOverlay('Regenerando sección…');
    try {
      // Identificar sección original en schema; intro/closing son especiales
      if (piece.id === 'intro') {
        updateOverlay(o, { step: 'Reescribiendo introducción…', pct: 50 });
        const r = await S.draftIntroOrClosing({ kind: 'intro', schema: state.schema, sources: state.sources, blocks: state.blocks, meta: state.meta });
        piece.blocks = r.blocks || [];
      } else if (piece.id === 'closing') {
        updateOverlay(o, { step: 'Reescribiendo cierre…', pct: 50 });
        const r = await S.draftIntroOrClosing({ kind: 'closing', schema: state.schema, sources: state.sources, blocks: state.blocks, meta: state.meta });
        piece.blocks = r.blocks || [];
      } else {
        const idx = parseInt(piece.id.replace('sec_', ''), 10);
        if (isNaN(idx)) throw new Error('No se puede mapear esta pieza al esquema');
        updateOverlay(o, { step: `Reescribiendo "${piece.title}"…`, pct: 50 });
        const blocks = await S.regenerateSection({ sectionIdx: idx, schema: state.schema, sources: state.sources, blocks: state.blocks, meta: state.meta });
        piece.blocks = blocks;
      }
      hideOverlay();
      renderComposition();
      renderA5();
      toast('Sección regenerada', 'ok');
    } catch (err) {
      hideOverlay();
      toast('Error: ' + err.message, 'err', 5000);
    }
  }

  function addManualPiece() {
    state.composition.push({
      id: 'manual_' + Date.now(),
      kicker: 'INTERLUDIO',
      title: 'Pieza manual',
      blocks: [{ role: 'body', text: 'Escribe aquí tu texto manual.' }]
    });
    renderComposition(); renderA5();
  }

  /* ============================================================
     A5 PREVIEW + PRINT
     ============================================================ */
  function renderA5() {
    if (state.composition.length === 0) return;
    readMeta();
    L.mountInto($('a5Preview'), {
      composition: state.composition,
      meta: state.meta,
      layout: state.layout
    });
    L.mountInto($('printStage'), {
      composition: state.composition,
      meta: state.meta,
      layout: state.layout
    });
    $('layoutLabel').innerHTML = 'Maqueta: <strong>' + ({classic:'Clásica',modern:'Moderna',long:'Ensayo largo'}[state.layout]) + '</strong>';
  }

  function doPrint() {
    if (state.composition.length === 0) {
      toast('Redacta el ensayo antes de imprimir', 'warn'); return;
    }
    renderA5();
    setTimeout(() => window.print(), 50);
  }

  /* ============================================================
     IA · MODAL DE CONFIGURACIÓN (multi-proveedor)
     ============================================================ */
  function refreshClaudeBadge() {
    const b = $('claudeBadge');
    b.classList.remove('ok','warn');
    const mode = S.currentMode();
    if (mode === 'native') {
      b.textContent = 'IA · CLAUDE (ENTORNO)';
      b.classList.add('ok');
      b.title = 'IA disponible vía window.claude.complete. Pulsa para gestionar / cambiar proveedor.';
    } else if (mode === 'apikey') {
      const lbl = S.currentProviderLabel();
      const short = lbl.split('·').slice(0, 1).join('').trim().toUpperCase();
      b.textContent = 'IA · ' + (short || 'OK');
      b.classList.add('ok');
      b.title = 'IA activa: ' + lbl + '. Pulsa para cambiar proveedor/modelo.';
    } else {
      b.textContent = 'IA · ELIGE PROVEEDOR (OLLAMA / CLAUDE / GPT…)';
      b.classList.add('warn');
      b.title = 'Sin IA configurada. Pulsa para elegir: Ollama local (gratis), Claude, OpenAI, Gemini, Mistral, DeepSeek, Kimi…';
    }
  }

  function openKeyModal() {
    const cfg = Object.assign({ provider: '', model: '', apiKey: '', baseUrl: '', customModel: '' }, S.getConfig());
    const providers = S.PROVIDERS;
    const mode = S.currentMode();

    const overlay = document.createElement('div');
    overlay.className = 'key-modal-overlay';
    overlay.innerHTML = `
      <div class="key-modal" style="width:560px;">
        <div class="km-kicker">CONFIGURACIÓN · IA</div>
        <h3>Proveedor de modelo</h3>
        <div class="km-mode ${mode !== 'none' ? 'ok' : ''}">
          ${mode === 'native' ? 'Activo · entorno Claude (window.claude.complete). La configuración local sólo se usa si abres la app en file://.'
            : mode === 'apikey' ? 'Activo · ' + S.currentProviderLabel()
            : 'Sin IA · elige un proveedor abajo para activarla'}
        </div>

        ${mode === 'none' ? `
        <div class="km-ollama-hint">
          <div class="km-oh-mark">◆</div>
          <div class="km-oh-body">
            <strong>¿Sin claves de pago?</strong> Usa <em>Ollama</em> en local — gratis, sin conexión, sin cuota.
            Instala <a href="https://ollama.com" target="_blank">ollama.com</a>, arráncalo con
            <code>OLLAMA_ORIGINS="*" ollama serve</code> y descarga un modelo:
            <code>ollama pull qwen3:14b</code>.
          </div>
          <button class="btn primary small" data-act="preset-ollama">Usar Ollama</button>
        </div>` : ''}

        <div class="field" style="margin-bottom:14px;">
          <label>Proveedor</label>
          <select id="kmProvider" style="width:100%;font-family:var(--f-meta);font-size:12px;padding:8px;border:0.5pt solid var(--paper3);background:#fff;">
            <option value="">— Elige un proveedor —</option>
            ${Object.entries(providers).map(([id, p]) => `
              <option value="${id}" ${cfg.provider === id ? 'selected' : ''}>${p.label}</option>
            `).join('')}
          </select>
        </div>

        <div class="field" style="margin-bottom:14px;">
          <label>Modelo</label>
          <select id="kmModel" style="width:100%;font-family:var(--f-meta);font-size:12px;padding:8px;border:0.5pt solid var(--paper3);background:#fff;"></select>
        </div>

        <div class="field" id="kmCustomModelWrap" style="margin-bottom:14px;display:none;">
          <label>Nombre del modelo (custom)</label>
          <input id="kmCustomModel" type="text" placeholder="ej. qwen2.5-coder:32b" value="${L.escapeHtml(cfg.customModel || '')}" style="font-family:var(--f-mono);"/>
        </div>

        <div class="field" id="kmBaseUrlWrap" style="margin-bottom:14px;display:none;">
          <label>URL base del servidor</label>
          <input id="kmBaseUrl" type="text" placeholder="http://localhost:11434/v1" value="${L.escapeHtml(cfg.baseUrl || '')}" style="font-family:var(--f-mono);"/>
          <div class="helper" id="kmBaseUrlHint" style="margin-top:4px;font-size:11px;"></div>
        </div>

        <div class="field" id="kmKeyWrap" style="margin-bottom:6px;">
          <label>API key</label>
          <input id="kmKey" type="password" placeholder="(pega tu clave)" value="${L.escapeHtml(cfg.apiKey || '')}" autocomplete="off" />
          <div class="helper" id="kmKeyHint" style="margin-top:4px;font-size:11px;"></div>
        </div>

        <p class="warn"><strong>Aviso:</strong> la clave se guarda en <code>localStorage</code> de este navegador, sin cifrar. No compartas el equipo ni el HTML con la clave dentro. Para producción usa un microservicio que custodie las claves.</p>

        <div class="km-actions">
          <button class="btn ghost" data-act="clear">Borrar todo</button>
          <button class="btn" data-act="cancel">Cancelar</button>
          <button class="btn primary" data-act="save">Guardar</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const elProv = overlay.querySelector('#kmProvider');
    const elModel = overlay.querySelector('#kmModel');
    const elCustomWrap = overlay.querySelector('#kmCustomModelWrap');
    const elCustom = overlay.querySelector('#kmCustomModel');
    const elBaseWrap = overlay.querySelector('#kmBaseUrlWrap');
    const elBase = overlay.querySelector('#kmBaseUrl');
    const elBaseHint = overlay.querySelector('#kmBaseUrlHint');
    const elKeyWrap = overlay.querySelector('#kmKeyWrap');
    const elKey = overlay.querySelector('#kmKey');
    const elKeyHint = overlay.querySelector('#kmKeyHint');

    function syncProviderFields() {
      const pid = elProv.value;
      const p = providers[pid];
      if (!p) {
        elModel.innerHTML = '<option value="">—</option>';
        elBaseWrap.style.display = 'none';
        elKeyWrap.style.display = 'none';
        elCustomWrap.style.display = 'none';
        return;
      }
      // Modelos
      elModel.innerHTML = p.models.map(m =>
        `<option value="${m.id}" ${m.id === cfg.model ? 'selected' : ''}>${m.label}</option>`
      ).join('');
      // Si cfg.model no está en la lista nueva, primera opción
      if (!p.models.find(m => m.id === cfg.model)) elModel.value = p.defaultModel;

      // Base URL
      if (p.needsBaseUrl) {
        elBaseWrap.style.display = '';
        if (!elBase.value) elBase.value = p.baseUrlDefault || '';
        elBaseHint.textContent = p.baseUrlHint || '';
      } else {
        elBaseWrap.style.display = 'none';
      }
      // Key
      if (p.needsKey) {
        elKeyWrap.style.display = '';
        elKey.placeholder = p.keyHint || '';
        elKeyHint.innerHTML = p.docs ? `Obtén tu clave en <a href="${p.docs}" target="_blank">${p.docs.replace(/^https?:\/\//,'')}</a>` : '';
      } else {
        elKeyWrap.style.display = 'none';
      }
      // Custom model
      syncCustomField();
    }
    function syncCustomField() {
      elCustomWrap.style.display = (elModel.value === '__custom__') ? '' : 'none';
    }

    elProv.addEventListener('change', () => { cfg.model = ''; syncProviderFields(); });
    elModel.addEventListener('change', syncCustomField);

    // Preset Ollama (cuando el usuario pulsa el banner)
    const btnPresetOllama = overlay.querySelector('[data-act="preset-ollama"]');
    if (btnPresetOllama) {
      btnPresetOllama.addEventListener('click', () => {
        elProv.value = 'ollama';
        cfg.model = '';
        syncProviderFields();
        // Foco al campo URL base para que el usuario lo pueda ajustar/aceptar
        const urlField = overlay.querySelector('#kmBaseUrl');
        if (urlField) urlField.focus();
      });
    }

    // init
    syncProviderFields();

    function close() { overlay.remove(); }
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-act="cancel"]').addEventListener('click', close);
    overlay.querySelector('[data-act="clear"]').addEventListener('click', () => {
      S.clearConfig();
      toast('Configuración borrada', 'ok');
      refreshClaudeBadge();
      close();
    });
    overlay.querySelector('[data-act="save"]').addEventListener('click', () => {
      const pid = elProv.value;
      const p = providers[pid];
      if (!p) { toast('Elige un proveedor', 'warn'); return; }
      const newCfg = {
        provider: pid,
        model: elModel.value,
        apiKey: p.needsKey ? elKey.value.trim() : '',
        baseUrl: p.needsBaseUrl ? elBase.value.trim() : '',
        customModel: elCustom.value.trim()
      };
      if (p.needsKey && !newCfg.apiKey) { toast('Falta la API key', 'warn'); return; }
      if (p.needsBaseUrl && !newCfg.baseUrl) { toast('Falta la URL base', 'warn'); return; }
      if (newCfg.model === '__custom__' && !newCfg.customModel) { toast('Especifica el nombre del modelo', 'warn'); return; }
      S.setConfig(newCfg);
      toast('Configuración guardada', 'ok');
      refreshClaudeBadge();
      close();
    });
  }
  /* ============================================================
     TWEAKS PANEL (layout variants)
     ============================================================ */
  function buildTweaks() {
    // Listener primero
    window.addEventListener('message', (e) => {
      if (!e.data || typeof e.data !== 'object') return;
      if (e.data.type === '__activate_edit_mode') showTweaks(true);
      if (e.data.type === '__deactivate_edit_mode') showTweaks(false);
    });
    // Anuncio
    setTimeout(() => {
      try { window.parent.postMessage({ type: '__edit_mode_available' }, '*'); } catch {}
    }, 100);
  }

  function showTweaks(visible) {
    let panel = document.getElementById('__tweaks');
    if (visible) {
      if (panel) { panel.style.display = 'block'; return; }
      panel = document.createElement('div');
      panel.id = '__tweaks';
      panel.style.cssText = `
        position: fixed; bottom: 20px; right: 20px;
        background: var(--paper); border: 0.5pt solid var(--ink2);
        box-shadow: 0 4px 24px rgba(0,0,0,0.18);
        width: 260px; z-index: 1100; font-family: var(--f-meta);
      `;
      panel.innerHTML = `
        <div style="padding:12px 14px;border-bottom:0.5pt solid var(--paper3);display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:var(--red);">Tweaks</strong>
          <button id="__tw_close" style="background:none;border:none;font-size:16px;cursor:pointer;color:var(--ink3);">×</button>
        </div>
        <div style="padding:14px;">
          <div style="font-size:9px;letter-spacing:0.22em;text-transform:uppercase;color:var(--ink3);margin-bottom:8px;">Maqueta A5</div>
          <div id="__tw_layouts" style="display:flex;flex-direction:column;gap:6px;"></div>
        </div>
      `;
      document.body.appendChild(panel);
      const layouts = [
        { id: 'classic', label: 'Clásica · centrada, registro alto' },
        { id: 'modern',  label: 'Moderna · sans + acentos' },
        { id: 'long',    label: 'Ensayo largo · densa, 9.5pt' }
      ];
      const lay = panel.querySelector('#__tw_layouts');
      layouts.forEach(l => {
        const b = document.createElement('button');
        b.style.cssText = `
          text-align:left;background:${state.layout===l.id?'var(--ink)':'transparent'};
          color:${state.layout===l.id?'var(--paper)':'var(--ink)'};
          border:0.5pt solid var(--ink2);padding:8px 10px;font-family:var(--f-meta);font-size:11px;cursor:pointer;
        `;
        b.textContent = l.label;
        b.addEventListener('click', () => {
          state.layout = l.id;
          renderA5();
          // refresh visuals
          Array.from(lay.children).forEach(c => {
            c.style.background = 'transparent'; c.style.color = 'var(--ink)';
          });
          b.style.background = 'var(--ink)'; b.style.color = 'var(--paper)';
        });
        lay.appendChild(b);
      });
      panel.querySelector('#__tw_close').addEventListener('click', () => {
        showTweaks(false);
        try { window.parent.postMessage({ type: '__edit_mode_dismissed' }, '*'); } catch {}
      });
    } else {
      if (panel) panel.style.display = 'none';
    }
  }

  /* ============================================================
     EVENTS
     ============================================================ */
  function bindEvents() {
    // file
    $('fileInput').addEventListener('change', (e) => handleFiles(e.target.files));
    const dz = $('dropzone');
    dz.addEventListener('click', () => $('fileInput').click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') $('fileInput').click(); });
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag');
      if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
    });

    $('btnAddPaste').addEventListener('click', addPaste);

    // tabs
    document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));

    // analyze / draft / regen
    $('btnAnalyze').addEventListener('click', analyzeCorpus);
    $('btnReSchema').addEventListener('click', analyzeCorpus);
    $('btnDraft').addEventListener('click', draftFromSchema);
    $('btnAddPiece').addEventListener('click', addManualPiece);

    // research
    $('btnResearchRun').addEventListener('click', runResearch);
    $('btnResearchKeys').addEventListener('click', openResearchKeysModal);
    $('researchQuery').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runResearch(); }
    });

    // export html
    $('btnExportHtml').addEventListener('click', exportStandaloneHtml);

    // print
    $('btnPrint').addEventListener('click', doPrint);
    $('btnPrint2').addEventListener('click', doPrint);

    // reset
    $('btnReset').addEventListener('click', () => {
      if (!confirm('¿Reiniciar todo? Se perderá el corpus, esquema y redacción.')) return;
      state.sources = []; state.blocks = []; state.schema = null; state.composition = [];
      $('metaTitle').value = ''; $('metaIssue').value = ''; $('metaYear').value = '';
      $('metaDate').value = ''; $('metaAuthor').value = '';
      $('btnAnalyze').disabled = true; $('btnReSchema').disabled = true;
      $('btnDraft').disabled = true; $('btnPrint').disabled = true; $('btnPrint2').disabled = true;
      $('btnExportHtml').disabled = true;
      refreshStats(); renderSourceList(); renderCorpusGrid(); renderSchema(); renderComposition();
      $('a5Preview').innerHTML = ''; $('printStage').innerHTML = '';
      $('logBox').innerHTML = '<div class="log-line ok">› Reiniciado.</div>';
      showTab('corpus');
    });

    // claude badge → modal
    $('claudeBadge').addEventListener('click', openKeyModal);

    // meta inputs
    ['metaTitle','metaIssue','metaYear','metaDate','metaAuthor'].forEach(id => {
      $(id).addEventListener('input', () => { if (state.composition.length) renderA5(); });
    });
  }

  /* ============================================================
     BOOT
     ============================================================ */
  function boot() {
    refreshClaudeBadge();
    bindEvents();
    buildTweaks();
    log('Listo. Carga fuentes para empezar.', 'ok');
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
