/* ============================================================
   MERIDIAN · research.js
   Motor de búsqueda académica · agrega cuatro fuentes:
     · Consensus    (papers + claims científicos)         · necesita API key
     · Perplexity   (Sonar API, búsqueda web con citas)   · necesita API key
     · Semantic Scholar (graph v1, papers abiertos)       · sin clave
     · OpenAlex     (grafo académico open)                · sin clave
   Más Unpaywall para descubrir el PDF abierto a partir del DOI.
   Expone window.MeridianResearch
   ============================================================ */
(function (global) {
  'use strict';

  const STORE_KEY = 'meridian-research-v1';

  function getConfig() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return { consensusKey: '', perplexityKey: '', email: '' };
  }
  function setConfig(c) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(c || {})); } catch {}
  }
  function clearConfig() {
    try { localStorage.removeItem(STORE_KEY); } catch {}
  }

  /* ============================================================
     Modelo común · PaperItem
     ------------------------------------------------------------
     { engine, id, title, authors, year, venue, doi, abstract,
       oaPdfUrl, sourceUrl, citationCount, claims, engines[] }
     ============================================================ */
  function emptyItem(engine) {
    return {
      engine,
      engines: [engine],
      id: '', title: '', authors: [], year: 0, venue: '',
      doi: '', abstract: '', oaPdfUrl: '', sourceUrl: '',
      citationCount: 0, claims: [], lang: ''
    };
  }

  function normKey(it) {
    if (it.doi) return 'doi:' + it.doi.toLowerCase().replace(/^https?:\/\/doi\.org\//, '');
    const t = (it.title || '').toLowerCase().replace(/[^a-z0-9áéíóúñü]+/g, '');
    if (t.length < 12) return '';
    return 'title:' + t.slice(0, 80);
  }

  /* ============================================================
     Helpers HTTP con error handling claro
     ============================================================ */
  async function fetchJson(url, opts, label) {
    let res;
    try {
      res = await fetch(url, opts);
    } catch (err) {
      throw new Error(`${label}: red bloqueada (probable CORS o sin internet). ${err.message || err}`);
    }
    if (!res.ok) {
      let body = '';
      try { body = await res.text(); } catch {}
      throw new Error(`${label}: HTTP ${res.status}${body ? ' · ' + body.slice(0, 160) : ''}`);
    }
    return await res.json();
  }

  /* ============================================================
     ENGINE 1 · Consensus
     ============================================================
     Endpoint público documentado en el panel de Consensus:
       POST https://api.consensus.app/search/papers
     Auth: header X-API-Key.
     Si la clave no es de API real (sólo web Pro), devolverá 401.
     ============================================================ */
  async function searchConsensus(query, key) {
    if (!key) return { engine: 'consensus', items: [], error: 'Sin clave Consensus' };
    try {
      const d = await fetchJson(
        'https://api.consensus.app/search/papers',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-API-Key': key },
          body: JSON.stringify({ query, page: 1, page_size: 20 })
        },
        'Consensus'
      );
      const papers = d.papers || d.results || d.data || [];
      const items = papers.map(p => {
        const it = emptyItem('consensus');
        it.id = p.id || p.paper_id || '';
        it.title = p.title || '';
        it.authors = (p.authors || []).map(a => typeof a === 'string' ? a : (a.name || a.display_name || ''));
        it.year = parseInt(p.year || p.publication_year || 0, 10) || 0;
        it.venue = p.journal || p.venue || p.publication_venue || '';
        it.doi = (p.doi || '').replace(/^https?:\/\/doi\.org\//, '');
        it.abstract = p.abstract || p.tldr || '';
        it.sourceUrl = p.url || (it.doi ? `https://doi.org/${it.doi}` : '');
        it.citationCount = parseInt(p.citation_count || p.citations || 0, 10) || 0;
        it.claims = (p.claims || []).map(c => c.text || c).filter(Boolean);
        return it;
      });
      return { engine: 'consensus', items };
    } catch (err) {
      return { engine: 'consensus', items: [], error: err.message };
    }
  }

  /* ============================================================
     ENGINE 2 · Perplexity Sonar
     ============================================================
     Le pedimos a Sonar que devuelva un JSON con los papers más
     relevantes. Sonar es OpenAI-compatible.
     ============================================================ */
  async function searchPerplexity(query, key) {
    if (!key) return { engine: 'perplexity', items: [], error: 'Sin clave Perplexity' };
    const prompt = `Busca artículos académicos, papers revisados por pares, monografías universitarias y ensayos de revistas literarias serias sobre: "${query}".

Devuelve EXCLUSIVAMENTE un objeto JSON con esta forma:

{
  "items": [
    {
      "title": "Título exacto",
      "authors": ["Apellido, Nombre"],
      "year": 2018,
      "venue": "Nombre de la revista o editorial",
      "doi": "10.xxxx/xxxxx (si lo conoces; vacío si no)",
      "abstract": "Resumen en 2-3 frases del contenido del paper",
      "url": "URL canónica de la fuente (DOI, JSTOR, editorial)",
      "pdf_url": "URL directa al PDF si es abierto (vacío si no lo es)",
      "lang": "es / en / fr / ..."
    }
  ]
}

REGLAS:
- 15-20 entradas, las más relevantes y de mayor autoridad.
- Sólo fuentes académicas reales y verificables. Nada de blogs ni reseñas de prensa generalista.
- Prioriza fuentes en abierto (Open Access, repositorios institucionales, arXiv, JSTOR Open).
- No inventes DOIs ni URLs: si no los tienes, déjalos vacíos.
- Devuelve SOLO el JSON, sin texto previo ni envoltura Markdown.`;

    try {
      const d = await fetchJson(
        'https://api.perplexity.ai/chat/completions',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'authorization': 'Bearer ' + key
          },
          body: JSON.stringify({
            model: 'sonar-pro',
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.2,
            return_citations: true
          })
        },
        'Perplexity'
      );
      const raw = d.choices?.[0]?.message?.content || '';
      const parsed = tryParseJsonLoose(raw);
      const papers = parsed && Array.isArray(parsed.items) ? parsed.items : [];
      const items = papers.map(p => {
        const it = emptyItem('perplexity');
        it.title = p.title || '';
        it.authors = Array.isArray(p.authors) ? p.authors : (p.authors ? [p.authors] : []);
        it.year = parseInt(p.year || 0, 10) || 0;
        it.venue = p.venue || '';
        it.doi = (p.doi || '').replace(/^https?:\/\/doi\.org\//, '');
        it.abstract = p.abstract || '';
        it.sourceUrl = p.url || (it.doi ? `https://doi.org/${it.doi}` : '');
        it.oaPdfUrl = p.pdf_url || '';
        it.lang = p.lang || '';
        return it;
      }).filter(it => it.title);
      return { engine: 'perplexity', items };
    } catch (err) {
      return { engine: 'perplexity', items: [], error: err.message };
    }
  }

  /* ============================================================
     ENGINE 5 · LLM configurado (Ollama / Claude / OpenAI / …)
     ============================================================
     No es un buscador real: pregunta al LLM ya configurado por
     papers académicos en JSON estructurado. Idéntico espíritu al
     prompt de Perplexity pero ejecutado con el modelo del usuario
     (incluido Ollama local, que es lo que nos interesa cuando los
     buscadores externos caen por CORS o cuota).
     ============================================================ */
  async function searchLLM(query) {
    const Synth = global.MeridianSynth;
    if (!Synth || typeof Synth.callLLM !== 'function') {
      return { engine: 'llm', items: [], error: 'Puente LLM no disponible' };
    }
    if (!Synth.hasClaude()) {
      return { engine: 'llm', items: [], error: 'IA no configurada. Pulsa el badge "IA · CONFIGURAR" y elige proveedor (Ollama, Claude…).' };
    }

    const prompt = `Eres un bibliógrafo académico. A partir de tu conocimiento, lista los artículos académicos, papers revisados por pares, monografías universitarias y ensayos de revistas literarias serias más relevantes sobre:

"${query}"

Devuelve EXCLUSIVAMENTE un objeto JSON con esta forma:

{
  "items": [
    {
      "title": "Título exacto del trabajo",
      "authors": ["Apellido, Nombre"],
      "year": 2018,
      "venue": "Nombre de la revista, editorial o universidad",
      "doi": "10.xxxx/xxxxx (déjalo vacío si no estás 100% seguro)",
      "abstract": "Resumen de 2-3 frases sobre el contenido del trabajo y por qué es relevante para la consulta",
      "url": "URL canónica (DOI, JSTOR, editorial). Vacío si no la conoces.",
      "pdf_url": "URL directa al PDF si sabes que es Open Access (vacío si no).",
      "lang": "es / en / fr / it / de"
    }
  ]
}

REGLAS ESTRICTAS:
- 10 a 15 entradas, las más relevantes y de mayor autoridad académica.
- Sólo fuentes académicas reales y verificables que conozcas. NUNCA inventes títulos, autores, DOIs ni URLs.
- Si no estás seguro de un DOI o URL, déjalo vacío. Es mejor que falte un dato a que sea falso.
- Prioriza autores y revistas reconocidos en el campo.
- Devuelve SOLO el JSON, sin texto previo ni envoltura Markdown.`;

    try {
      const raw = await Synth.callLLM(prompt, { max_tokens: 3000, json: true });
      const parsed = Synth.tryParseJSON ? safeParse(Synth.tryParseJSON, raw) : tryParseJsonLoose(raw);
      const papers = parsed && Array.isArray(parsed.items) ? parsed.items : [];
      const items = papers.map(p => {
        const it = emptyItem('llm');
        it.title = p.title || '';
        it.authors = Array.isArray(p.authors) ? p.authors : (p.authors ? [p.authors] : []);
        it.year = parseInt(p.year || 0, 10) || 0;
        it.venue = p.venue || '';
        it.doi = (p.doi || '').replace(/^https?:\/\/doi\.org\//, '');
        it.abstract = p.abstract || '';
        it.sourceUrl = p.url || (it.doi ? `https://doi.org/${it.doi}` : '');
        it.oaPdfUrl = p.pdf_url || '';
        it.lang = p.lang || '';
        return it;
      }).filter(it => it.title);
      return { engine: 'llm', items };
    } catch (err) {
      return { engine: 'llm', items: [], error: err.message };
    }
  }

  function safeParse(fn, raw) {
    try { return fn(raw); } catch { return null; }
  }

  /* ============================================================
     ENGINE 3 · Semantic Scholar
     ============================================================
     API pública v1, CORS abierto, ~200M papers.
     ============================================================ */
  async function searchS2(query) {
    const fields = 'title,abstract,authors,year,venue,citationCount,externalIds,openAccessPdf,url';
    const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=25&fields=${fields}`;
    try {
      const d = await fetchJson(url, {}, 'Semantic Scholar');
      const items = (d.data || []).map(p => {
        const it = emptyItem('s2');
        it.id = p.paperId || '';
        it.title = p.title || '';
        it.authors = (p.authors || []).map(a => a.name || '');
        it.year = parseInt(p.year || 0, 10) || 0;
        it.venue = p.venue || '';
        it.doi = (p.externalIds && (p.externalIds.DOI || p.externalIds.doi)) || '';
        it.abstract = p.abstract || '';
        it.sourceUrl = p.url || (it.doi ? `https://doi.org/${it.doi}` : '');
        it.oaPdfUrl = p.openAccessPdf?.url || '';
        it.citationCount = parseInt(p.citationCount || 0, 10) || 0;
        return it;
      });
      return { engine: 's2', items };
    } catch (err) {
      return { engine: 's2', items: [], error: err.message };
    }
  }

  /* ============================================================
     ENGINE 4 · OpenAlex
     ============================================================
     Grafo académico open, sin clave. mailto en query string para
     entrar en el "polite pool" (mejor cuota).
     ============================================================ */
  async function searchOpenAlex(query, email) {
    const mailto = email ? `&mailto=${encodeURIComponent(email)}` : '';
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=25&filter=type:article|book-chapter|book${mailto}`;
    try {
      const d = await fetchJson(url, {}, 'OpenAlex');
      const items = (d.results || []).map(w => {
        const it = emptyItem('openalex');
        it.id = w.id || '';
        it.title = w.title || w.display_name || '';
        it.authors = (w.authorships || []).map(a => a.author?.display_name || '').filter(Boolean);
        it.year = parseInt(w.publication_year || 0, 10) || 0;
        it.venue = w.primary_location?.source?.display_name || w.host_venue?.display_name || '';
        it.doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//, '');
        it.abstract = reconstructOpenAlexAbstract(w.abstract_inverted_index);
        it.sourceUrl = w.primary_location?.landing_page_url || (it.doi ? `https://doi.org/${it.doi}` : '');
        it.oaPdfUrl = w.primary_location?.pdf_url || w.open_access?.oa_url || '';
        it.citationCount = parseInt(w.cited_by_count || 0, 10) || 0;
        it.lang = w.language || '';
        return it;
      });
      return { engine: 'openalex', items };
    } catch (err) {
      return { engine: 'openalex', items: [], error: err.message };
    }
  }

  // OpenAlex devuelve el abstract como índice invertido { palabra: [posiciones] }
  function reconstructOpenAlexAbstract(idx) {
    if (!idx || typeof idx !== 'object') return '';
    const arr = [];
    for (const [word, positions] of Object.entries(idx)) {
      for (const pos of positions) arr[pos] = word;
    }
    return arr.filter(Boolean).join(' ');
  }

  /* ============================================================
     Unpaywall · descubre PDF abierto a partir de DOI
     ============================================================ */
  async function unpaywall(doi, email) {
    if (!doi) return '';
    const e = email || 'meridian@magazine.es';
    try {
      const d = await fetchJson(
        `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(e)}`,
        {}, 'Unpaywall'
      );
      return d.best_oa_location?.url_for_pdf || d.best_oa_location?.url || '';
    } catch { return ''; }
  }

  /* ============================================================
     Parseo JSON tolerante (mismo espíritu que synth.js)
     ============================================================ */
  function tryParseJsonLoose(raw) {
    if (!raw) return null;
    let s = String(raw).trim()
      .replace(/^```(?:json|JSON)?\s*/i, '')
      .replace(/```\s*$/i, '');
    const first = s.indexOf('{');
    if (first === -1) return null;
    let depth = 0, end = -1, inStr = false, esc = false;
    for (let i = first; i < s.length; i++) {
      const ch = s[i];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    let body = end !== -1 ? s.slice(first, end + 1) : s.slice(first);
    try { return JSON.parse(body); }
    catch {
      const fixed = body
        .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
        .replace(/[\u2018\u2019\u2032]/g, "'")
        .replace(/,\s*([}\]])/g, '$1');
      try { return JSON.parse(fixed); } catch { return null; }
    }
  }

  /* ============================================================
     Deduplicación + ranking
     ============================================================ */
  function dedupeAndRank(allItems) {
    const map = new Map();
    for (const it of allItems) {
      const k = normKey(it);
      if (!k) continue;
      if (map.has(k)) {
        const ex = map.get(k);
        ex.engines = Array.from(new Set([...(ex.engines || []), ...(it.engines || [])]));
        // Merge metadata: prefer non-empty
        if (!ex.abstract && it.abstract) ex.abstract = it.abstract;
        if (!ex.oaPdfUrl && it.oaPdfUrl) ex.oaPdfUrl = it.oaPdfUrl;
        if (!ex.doi && it.doi) ex.doi = it.doi;
        if (!ex.venue && it.venue) ex.venue = it.venue;
        if (!ex.sourceUrl && it.sourceUrl) ex.sourceUrl = it.sourceUrl;
        if ((it.citationCount || 0) > (ex.citationCount || 0)) ex.citationCount = it.citationCount;
        if ((it.claims || []).length > (ex.claims || []).length) ex.claims = it.claims;
        if (it.authors && it.authors.length > (ex.authors || []).length) ex.authors = it.authors;
      } else {
        map.set(k, { ...it });
      }
    }
    const arr = [...map.values()];
    // Ranking: nº de motores que la encontraron (desc), citas (desc), año (desc)
    arr.sort((a, b) => {
      const e = (b.engines.length) - (a.engines.length);
      if (e) return e;
      const c = (b.citationCount || 0) - (a.citationCount || 0);
      if (c) return c;
      return (b.year || 0) - (a.year || 0);
    });
    return arr;
  }

  /* ============================================================
     SEARCH MASTER
     ============================================================ */
  async function search(query, opts) {
    opts = opts || {};
    const cfg = getConfig();
    const engines = opts.engines || ['consensus', 'perplexity', 's2', 'openalex'];

    const tasks = [];
    if (engines.includes('consensus')) tasks.push(searchConsensus(query, cfg.consensusKey));
    if (engines.includes('perplexity')) tasks.push(searchPerplexity(query, cfg.perplexityKey));
    if (engines.includes('s2')) tasks.push(searchS2(query));
    if (engines.includes('openalex')) tasks.push(searchOpenAlex(query, cfg.email));
    if (engines.includes('llm')) tasks.push(searchLLM(query));

    const settled = await Promise.allSettled(tasks);
    const reports = [];
    const allItems = [];
    for (const r of settled) {
      if (r.status === 'fulfilled') {
        reports.push({ engine: r.value.engine, count: r.value.items.length, error: r.value.error || null });
        allItems.push(...r.value.items);
      } else {
        reports.push({ engine: '?', count: 0, error: r.reason?.message || String(r.reason) });
      }
    }
    const items = dedupeAndRank(allItems);
    return { items, reports };
  }

  /* ============================================================
     Enriquecer item · busca PDF OA si no lo tiene
     ============================================================ */
  async function enrichWithUnpaywall(item, email) {
    if (item.oaPdfUrl || !item.doi) return item;
    const url = await unpaywall(item.doi, email);
    if (url) item.oaPdfUrl = url;
    return item;
  }

  /* ============================================================
     Descarga + extracción de un PDF de URL
     Devuelve un objeto compatible con state.sources del sintetizador
     ============================================================ */
  async function fetchPdfAsSource(item, opts) {
    const pdfjs = global.pdfjsLib;
    if (!pdfjs) throw new Error('pdf.js no cargado');
    if (!item.oaPdfUrl) throw new Error('Sin URL de PDF abierto');

    let buf;
    try {
      const res = await fetch(item.oaPdfUrl);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      buf = await res.arrayBuffer();
    } catch (err) {
      throw new Error('No se pudo descargar el PDF (probable CORS). Descárgalo manualmente y arrástralo al corpus. ' + err.message);
    }

    const pdf = await pdfjs.getDocument({ data: buf }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      if (opts?.onProgress) opts.onProgress(i, pdf.numPages);
      const p = await pdf.getPage(i);
      const tc = await p.getTextContent();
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
      const text = lines.join('\n')
        .replace(/\u00ad/g, '')
        .replace(/-\s*\n\s*/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
      pages.push({ page: i, text });
    }

    const fileName = sanitizeFilename(item.title) + '.pdf';
    return { fileName, kind: 'pdf', pages, _meta: itemAsMeta(item) };
  }

  /* ============================================================
     Item como fuente metadatos-only (cuando el PDF no es accesible)
     ============================================================ */
  function makeMetaOnlySource(item) {
    const meta = itemAsMeta(item);
    const text = [
      `[Fuente importada de búsqueda · sólo metadatos / abstract]`,
      ``,
      `Título: ${item.title}`,
      `Autores: ${(item.authors || []).join(', ') || '—'}`,
      `Año: ${item.year || '—'}`,
      `Revista/Editorial: ${item.venue || '—'}`,
      `DOI: ${item.doi || '—'}`,
      `URL canónica: ${item.sourceUrl || '—'}`,
      `Motores que la encontraron: ${(item.engines || []).join(', ')}`,
      ``,
      `--- Abstract ---`,
      item.abstract || '(no disponible — consulta la fuente original)'
    ].join('\n');
    return {
      fileName: sanitizeFilename(item.title) + '.meta',
      kind: 'meta',
      pages: [{ page: 1, text }],
      _meta: meta
    };
  }

  function itemAsMeta(item) {
    return {
      title: item.title, authors: item.authors, year: item.year,
      venue: item.venue, doi: item.doi, sourceUrl: item.sourceUrl,
      oaPdfUrl: item.oaPdfUrl, engines: item.engines,
      citationCount: item.citationCount, lang: item.lang
    };
  }

  function sanitizeFilename(s) {
    return (s || 'fuente')
      .replace(/[\/\\?%*:|"<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'fuente';
  }

  /* ============================================================
     Export
     ============================================================ */
  global.MeridianResearch = {
    getConfig, setConfig, clearConfig,
    search,
    enrichWithUnpaywall,
    fetchPdfAsSource,
    makeMetaOnlySource
  };
})(window);
