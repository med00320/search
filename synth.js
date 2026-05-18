/* ============================================================
   MERIDIAN · synth.js
   Motor de síntesis con Claude. Tres fases:
     1) ANALIZAR  → outline editorial (intro + 5–8 secciones)
     2) REDACTAR  → cada sección, una llamada
     3) CERRAR    → pieza de cierre
   Expone window.MeridianSynth
   ============================================================ */
(function (global) {
  'use strict';

  const TONE = 'crítica literaria académica española, registro alto, distancia analítica, sin sentimentalismos, hiperonimia léxica, frases medio largas con subordinación elegante. Estilo Meridian Magazine.';
  const LANG_LOCK = 'IDIOMA OBLIGATORIO: castellano peninsular culto. No escribas ni una sola palabra en otra lengua (ni italiano, ni inglés, ni catalán). Los títulos y subtítulos también en castellano.';
  const QUOTE_TRANSLATE = 'TRADUCCIÓN DE CITAS: si la fuente está en otra lengua (inglés, francés, etc.), las citas literales se traducen al castellano y al final del texto de la cita se añade entre corchetes la nota "[Trad. Meridian]". Mantener fidelidad semántica máxima; cuando una expresión sea intraducible se conserva el original entre paréntesis tras la traducción.';

  /* ============================================================
     PUENTE LLM · MULTI-PROVEEDOR
     ------------------------------------------------------------
     Proveedores: native (Claude artifacts), claude, openai,
     gemini, mistral, ollama (local OpenAI-compatible).
     Config en localStorage como JSON. Migración desde el viejo
     'meridian-anthropic-key' a la nueva forma.
     ============================================================ */
  const STORE_KEY = 'meridian-llm-config-v1';
  const LEGACY_KEY = 'meridian-anthropic-key';

  const PROVIDERS = {
    claude: {
      label: 'Anthropic · Claude',
      models: [
        { id: 'claude-haiku-4-5',  label: 'Claude Haiku 4.5 · barato' },
        { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5 · equilibrado' },
        { id: 'claude-opus-4-5',   label: 'Claude Opus 4.5 · máxima calidad' }
      ],
      defaultModel: 'claude-haiku-4-5',
      needsKey: true,
      needsBaseUrl: false,
      keyHint: 'sk-ant-…',
      docs: 'https://console.anthropic.com'
    },
    openai: {
      label: 'OpenAI · GPT',
      models: [
        { id: 'gpt-5',       label: 'GPT-5 · razonamiento' },
        { id: 'gpt-5-mini',  label: 'GPT-5 mini · rápido' },
        { id: 'gpt-4.1',     label: 'GPT-4.1' },
        { id: 'gpt-4o',      label: 'GPT-4o' },
        { id: 'o3',          label: 'o3 · razonamiento profundo' }
      ],
      defaultModel: 'gpt-4o',
      needsKey: true,
      needsBaseUrl: false,
      keyHint: 'sk-…',
      docs: 'https://platform.openai.com'
    },
    gemini: {
      label: 'Google · Gemini',
      models: [
        { id: 'gemini-2.5-pro',   label: 'Gemini 2.5 Pro · 2M ctx' },
        { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash · rápido' },
        { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' }
      ],
      defaultModel: 'gemini-2.5-flash',
      needsKey: true,
      needsBaseUrl: false,
      keyHint: 'AIza…',
      docs: 'https://aistudio.google.com'
    },
    mistral: {
      label: 'Mistral · La Plateforme',
      models: [
        { id: 'mistral-large-latest',  label: 'Mistral Large 2' },
        { id: 'mistral-medium-latest', label: 'Mistral Medium' },
        { id: 'mistral-small-latest',  label: 'Mistral Small · barato' }
      ],
      defaultModel: 'mistral-large-latest',
      needsKey: true,
      needsBaseUrl: false,
      keyHint: 'API key Mistral',
      docs: 'https://console.mistral.ai'
    },
    deepseek: {
      label: 'DeepSeek',
      models: [
        { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro · máxima calidad' },
        { id: 'deepseek-chat',   label: 'DeepSeek Chat (V3)' },
        { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1)' },
        { id: '__custom__',      label: '— Otro modelo: especifícalo abajo —' }
      ],
      defaultModel: 'deepseek-v4-pro',
      needsKey: true,
      needsBaseUrl: false,
      keyHint: 'sk-… (DeepSeek)',
      docs: 'https://platform.deepseek.com'
    },
    moonshot: {
      label: 'Moonshot · Kimi',
      models: [
        { id: 'kimi-k2.6',       label: 'Kimi K2.6 · última' },
        { id: 'kimi-latest',     label: 'Kimi (latest)' },
        { id: 'moonshot-v1-128k', label: 'Moonshot v1 128k' },
        { id: 'moonshot-v1-32k',  label: 'Moonshot v1 32k' },
        { id: '__custom__',      label: '— Otro modelo: especifícalo abajo —' }
      ],
      defaultModel: 'kimi-k2.6',
      needsKey: true,
      needsBaseUrl: false,
      keyHint: 'sk-… (Moonshot / Kimi)',
      docs: 'https://platform.moonshot.ai'
    },
    ollama: {
      label: 'Local · Ollama / LM Studio',
      models: [
        { id: 'qwen3:8b',       label: 'Qwen 3 8B (Ollama) · ligero' },
        { id: 'qwen3:14b',      label: 'Qwen 3 14B (Ollama) · recomendado' },
        { id: 'qwen3:32b',      label: 'Qwen 3 32B (Ollama) · máxima calidad' },
        { id: 'llama3.3',       label: 'Llama 3.3 70B (Ollama)' },
        { id: 'gemma3:27b',     label: 'Gemma 3 27B (Ollama)' },
        { id: '__custom__',     label: '— Otro modelo: especifícalo abajo —' }
      ],
      defaultModel: 'qwen3:14b',
      needsKey: false,
      needsBaseUrl: true,
      keyHint: '(sin clave)',
      baseUrlDefault: 'http://localhost:11434/v1',
      baseUrlHint: 'Ollama: http://localhost:11434/v1 · LM Studio: http://localhost:1234/v1',
      docs: 'https://ollama.com'
    }
  };

  function getConfig() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
      // Migrar config vieja (sólo clave Anthropic)
      const legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) {
        const cfg = { provider: 'claude', model: 'claude-haiku-4-5', apiKey: legacy, baseUrl: '' };
        localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
        localStorage.removeItem(LEGACY_KEY);
        return cfg;
      }
    } catch {}
    return { provider: '', model: '', apiKey: '', baseUrl: '', customModel: '' };
  }
  function setConfig(cfg) {
    try {
      if (cfg) localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
      else localStorage.removeItem(STORE_KEY);
    } catch {}
  }
  function clearConfig() {
    try { localStorage.removeItem(STORE_KEY); } catch {}
  }

  function hasNativeClaude() {
    return !!(global.claude && typeof global.claude.complete === 'function');
  }
  function hasConfiguredLLM() {
    const c = getConfig();
    if (!c.provider) return false;
    const p = PROVIDERS[c.provider];
    if (!p) return false;
    if (p.needsKey && !c.apiKey) return false;
    if (p.needsBaseUrl && !c.baseUrl) return false;
    return true;
  }
  function hasClaude() {
    // Alias mantenido por compatibilidad: ahora significa "hay alguna IA disponible"
    return hasNativeClaude() || hasConfiguredLLM();
  }
  function currentMode() {
    if (hasNativeClaude()) return 'native';
    if (hasConfiguredLLM()) return 'apikey';
    return 'none';
  }
  function currentProviderLabel() {
    if (hasNativeClaude()) return 'Claude (entorno)';
    const c = getConfig();
    if (!c.provider) return '';
    const p = PROVIDERS[c.provider];
    if (!p) return '';
    const modelId = c.model === '__custom__' ? (c.customModel || '?') : c.model;
    return `${p.label} · ${modelId}`;
  }

  /* ----- adaptadores por proveedor ----- */
  async function callAnthropic(prompt, max_tokens, cfg) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: cfg.model || 'claude-haiku-4-5',
        max_tokens,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!res.ok) throw new Error(await formatHttpError('Anthropic', res));
    const d = await res.json();
    return (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  }

  async function callOpenAICompat(prompt, max_tokens, cfg, opts) {
    // Adaptador para cualquier API tipo OpenAI: openai, mistral, ollama, lm-studio
    const baseUrl = (opts.baseUrl || '').replace(/\/$/, '');
    const url = baseUrl + '/chat/completions';
    const headers = { 'content-type': 'application/json' };
    if (cfg.apiKey) headers['authorization'] = 'Bearer ' + cfg.apiKey;
    const modelId = cfg.model === '__custom__' ? (cfg.customModel || '') : cfg.model;
    const label = opts.label || 'LLM';
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i.test(baseUrl);

    const body = {
      model: modelId,
      max_tokens,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.6
    };
    // Si el prompt pide JSON, activamos el modo JSON nativo de Ollama / OpenAI / LM Studio
    if (opts.jsonMode) {
      body.response_format = { type: 'json_object' };
    }

    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      });
    } catch (err) {
      // TypeError: Failed to fetch / NetworkError → la petición ni siquiera salió
      throw new Error(diagnoseNetworkError(label, baseUrl, isLocal, err));
    }

    if (!res.ok) throw new Error(await formatHttpError(label, res));
    const d = await res.json();
    const c = d.choices?.[0]?.message?.content || '';
    return (typeof c === 'string' ? c : (Array.isArray(c) ? c.map(x => x.text || '').join('\n') : '')).trim();
  }

  function diagnoseNetworkError(label, baseUrl, isLocal, err) {
    const pageProto = (global.location && global.location.protocol) || '';
    const pageOrigin = (global.location && global.location.origin) || '(origen desconocido)';
    const lines = [];
    lines.push(`${label}: no se pudo conectar a ${baseUrl || '(URL vacía)'}.`);

    if (isLocal && pageProto === 'https:') {
      lines.push('');
      lines.push('⚠ Contenido mixto: esta página está servida por HTTPS y el navegador bloquea las llamadas a http://localhost.');
      lines.push('Soluciones:');
      lines.push('  1) Abrir esta app desde http://localhost o como archivo local (file://), no desde la URL HTTPS del sandbox.');
      lines.push('  2) O servir Ollama detrás de un proxy HTTPS (p.ej. ngrok / Caddy).');
    } else if (isLocal) {
      lines.push('');
      lines.push('Comprueba que el servidor local está corriendo y que CORS está habilitado:');
      lines.push('  • Ollama: arráncalo con  OLLAMA_ORIGINS="*" ollama serve');
      lines.push(`    (o pon tu origen exacto: OLLAMA_ORIGINS="${pageOrigin}")`);
      lines.push('  • LM Studio: en "Local Server" activa "Cross-Origin Resource Sharing (CORS)".');
      lines.push('  • Verifica también que la URL base es correcta (ej. http://localhost:11434/v1).');
    } else {
      lines.push('');
      lines.push('Posibles causas: el servidor no responde, la URL es incorrecta, o CORS bloquea el origen.');
    }

    const native = err && err.message ? err.message : String(err);
    lines.push('');
    lines.push(`Detalle técnico: ${native}`);
    return lines.join('\n');
  }

  async function callGemini(prompt, max_tokens, cfg) {
    const model = cfg.model || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: max_tokens, temperature: 0.6 }
      })
    });
    if (!res.ok) throw new Error(await formatHttpError('Gemini', res));
    const d = await res.json();
    const parts = d.candidates?.[0]?.content?.parts || [];
    return parts.map(p => p.text || '').join('\n').trim();
  }

  async function formatHttpError(label, res) {
    let detail = '';
    try { const j = await res.json(); detail = j?.error?.message || j?.error || JSON.stringify(j); }
    catch { detail = await res.text(); }
    return `${label} API ${res.status}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  }

  /* Llamada unificada — devuelve texto */
  async function callLLM(prompt, opts) {
    opts = opts || {};
    const max_tokens = opts.max_tokens || 2000;
    const jsonMode = !!opts.json;

    // Modo nativo (entorno Claude)
    if (hasNativeClaude()) {
      return await global.claude.complete(prompt);
    }

    if (!hasConfiguredLLM()) {
      throw new Error('Sin IA disponible. Configura el proveedor desde el badge "IA · CONFIGURAR" de la cabecera.');
    }
    const cfg = getConfig();
    const provider = cfg.provider;

    let out = '';
    if (provider === 'claude') {
      out = await callAnthropic(prompt, max_tokens, cfg);
    } else if (provider === 'openai') {
      out = await callOpenAICompat(prompt, max_tokens, cfg, { baseUrl: 'https://api.openai.com/v1', label: 'OpenAI', jsonMode });
    } else if (provider === 'mistral') {
      out = await callOpenAICompat(prompt, max_tokens, cfg, { baseUrl: 'https://api.mistral.ai/v1', label: 'Mistral', jsonMode });
    } else if (provider === 'deepseek') {
      out = await callOpenAICompat(prompt, max_tokens, cfg, { baseUrl: 'https://api.deepseek.com/v1', label: 'DeepSeek', jsonMode });
    } else if (provider === 'moonshot') {
      out = await callOpenAICompat(prompt, max_tokens, cfg, { baseUrl: 'https://api.moonshot.ai/v1', label: 'Kimi', jsonMode });
    } else if (provider === 'gemini') {
      out = await callGemini(prompt, max_tokens, cfg);
    } else if (provider === 'ollama') {
      out = await callOpenAICompat(prompt, max_tokens, cfg, { baseUrl: cfg.baseUrl, label: 'Ollama', jsonMode });
    } else {
      throw new Error('Proveedor desconocido: ' + provider);
    }

    if (!out) throw new Error('Respuesta vacía del proveedor ' + provider);
    return out;
  }

  // Alias mantenido por compatibilidad
  const callClaude = callLLM;

  // Mantenemos los nombres viejos por si alguien los usa
  function getApiKey() { return getConfig().apiKey || ''; }
  function setApiKey(k) {
    const c = getConfig(); c.apiKey = k || ''; if (!c.provider && k) c.provider = 'claude';
    if (c.provider === 'claude' && !c.model) c.model = 'claude-haiku-4-5';
    setConfig(c);
  }

  /* ----- utilidades de prompt ----- */
  function condensedCorpus(sources, blocks, perSourceChars) {
    const byIdx = {};
    blocks.forEach(b => {
      if (!byIdx[b.sourceIdx]) byIdx[b.sourceIdx] = [];
      byIdx[b.sourceIdx].push(b);
    });
    let out = '';
    sources.forEach((src, i) => {
      const bs = byIdx[i] || [];
      const sorted = [...bs].sort((a, b) => b.words - a.words);
      let used = 0, chunk = '';
      for (const b of sorted) {
        const piece = `· [pág. ${b.page}] ${b.text}\n`;
        if (used + piece.length > perSourceChars) break;
        chunk += piece; used += piece.length;
      }
      out += `\n=== FUENTE ${i + 1}: ${src.fileName} (${src.kind.toUpperCase()}) ===\n${chunk}\n`;
    });
    return out.trim();
  }

  function tryParseJSON(raw) {
    if (!raw) throw new Error('Respuesta vacía');
    let s = String(raw).trim();

    // Quitar envolturas Markdown tipo ```json … ```
    s = s.replace(/^```(?:json|JSON)?\s*/i, '').replace(/```\s*$/i, '');

    // Algunos modelos locales añaden preámbulo o cierre tipo "Here is the JSON:" / "</think>"
    // Nos quedamos con el primer bloque JSON balanceado a partir del primer '{'
    const first = s.indexOf('{');
    if (first === -1) throw new Error('No es JSON. Respuesta del modelo: ' + s.slice(0, 200));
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

    // Intento 1: parseo directo
    try { return JSON.parse(body); } catch (e1) {
      // Intento 2: pequeñas correcciones tolerantes (comas colgantes, comillas tipográficas)
      let fixed = body
        .replace(/[\u201C\u201D\u201E\u2033]/g, '"')   // " " „ ″ → "
        .replace(/[\u2018\u2019\u2032]/g, "'")           // ' ' ′ → '
        .replace(/,\s*([}\]])/g, '$1');                  // coma colgante
      try { return JSON.parse(fixed); } catch (e2) {
        const snip = body.slice(0, 400) + (body.length > 400 ? '…' : '');
        throw new Error('El modelo no devolvió JSON válido. Si usas un modelo local pequeño, prueba uno mayor (qwen2.5:14b o superior). Texto recibido:\n' + snip);
      }
    }
  }

  /* ===========================================================
     FASE 1 · OUTLINE
     =========================================================== */
  async function analyzeCorpus({ sources, blocks, meta }) {
    if (!hasClaude()) throw new Error('Sin IA disponible. Configura tu API key o abre la app en el entorno Claude.');
    const corpus = condensedCorpus(sources, blocks, 5000);

    const fuentesInfo = sources.map((s, i) =>
      `${i + 1}. ${s.fileName} · ${s.pages.length} págs · ${s.totalWords} palabras`
    ).join('\n');

    const prompt = `Eres editor jefe de Meridian Magazine, revista española de crítica literaria sobre narrativa norteamericana. Vas a diseñar el ESQUEMA de un ensayo monográfico A5 de unas 18-22 páginas que cruce las fuentes que te paso.

FUENTES DEL CORPUS:
${fuentesInfo}

EXTRACTOS REPRESENTATIVOS:
${corpus}

METADATOS DE ESTA EDICIÓN:
- Título sugerido por la redacción: ${meta.title || '(libre — proponlo tú)'}
- N.º: ${meta.issue || ''} · ${meta.date || ''}

TAREA · Devuelve un esquema editorial en formato JSON ESTRICTO con esta forma:

{
  "title": "string · título del ensayo EN CASTELLANO. Si la redacción dio uno, úsalo; si no, propon uno literario y breve",
  "subtitle": "string · subtítulo descriptivo de 1-2 líneas. Indica que es una lectura cruzada de N fuentes",
  "topic": "string · entidad o problema central que articula el ensayo (autor, obra, problema crítico)",
  "intro_focus": "string · 60-80 palabras describiendo qué dirá la introducción",
  "sections": [
    {
      "kicker": "string · 2-4 palabras en mayúsculas, ej: 'TIERRA Y EXILIO'",
      "title": "string · título corto en cursiva, ej: 'La frontera como hueco'",
      "focus": "string · 50-80 palabras describiendo qué argumenta esta sección",
      "uses_sources": [1, 2]
    }
  ],
  "closing_focus": "string · 50-80 palabras: idea de cierre"
}

REGLAS:
- 5 a 7 secciones. Para un ensayo de 20 pp es suficiente.
- Cada sección debe trabajar al menos UNA fuente; idealmente cruzar varias.
- El tono es ${TONE}.
- ${LANG_LOCK}
- Los kickers en MAYÚSCULAS sin tildes opcionales.
- Los títulos de sección breves (3-6 palabras), evocadores, NO informativos.
- "uses_sources" usa el número de fuente (1-based) de la lista anterior.
- No inventes nombres de obras o autores que no aparezcan en el corpus.
- No inventes datos biográficos no documentados.

Devuelve SOLO el JSON, sin comentarios ni envolturas Markdown.`;

    const raw = await callClaude(prompt, { max_tokens: 2000, json: true });
    return tryParseJSON(raw);
  }

  /* ===========================================================
     FASE 2 · DRAFTING SECTION
     =========================================================== */
  async function draftSection({ section, sectionIdx, totalSections, sources, blocks, schema, meta }) {
    if (!hasClaude()) throw new Error('Claude no disponible');

    // Bloques restringidos a las fuentes que usa esta sección
    const useIdxs = (section.uses_sources || []).map(n => n - 1);
    const relevant = blocks.filter(b => useIdxs.length === 0 || useIdxs.includes(b.sourceIdx));
    const sorted = [...relevant].sort((a, b) => b.words - a.words);
    let corpus = '', used = 0, MAX = 8000;
    for (const b of sorted) {
      const src = sources[b.sourceIdx];
      const piece = `[F${b.sourceIdx + 1}·p.${b.page}] ${b.text}\n\n`;
      if (used + piece.length > MAX) break;
      corpus += piece; used += piece.length;
    }

    const srcNames = sources.map((s, i) => `F${i + 1}: ${s.fileName}`).join(' · ');

    const prompt = `Eres redactor de Meridian Magazine. Estás redactando la SECCIÓN ${sectionIdx + 1} de ${totalSections} de un ensayo monográfico titulado "${schema.title}".

ESTA SECCIÓN:
- Kicker: ${section.kicker}
- Título: ${section.title}
- Foco: ${section.focus}

FUENTES DISPONIBLES PARA ESTA SECCIÓN: ${srcNames}

EXTRACTOS RELEVANTES DEL CORPUS:
${corpus}

TAREA · Redacta la sección como JSON ESTRICTO con esta forma:

{
  "blocks": [
    { "role": "body", "text": "párrafo 1 · 90-140 palabras" },
    { "role": "intertitle", "text": "Un intertítulo en minúsculas con sentido" },
    { "role": "body", "text": "párrafo 2 · 90-140 palabras" },
    { "role": "quote", "text": "cita literal del corpus", "cite": "F1, pág. 23" },
    { "role": "body", "text": "párrafo 3 · 90-140 palabras" },
    { "role": "body", "text": "párrafo 4 · 90-140 palabras" }
  ]
}

REGLAS DE REDACCIÓN:
- Tono: ${TONE}.
- ${LANG_LOCK}
- ${QUOTE_TRANSLATE}
- 4 a 6 párrafos de cuerpo. Mínimo 1 intertítulo. Idealmente 1 cita literal con su procedencia ("F1, pág. 23").
- Las CITAS deben ser fragmentos LITERALES extraídos del corpus, no parafraseados. La cita va sin comillas exteriores.
- Si el corpus no aporta una cita exacta apropiada, omite el bloque "quote".
- En los body, puedes integrar paráfrasis y análisis. NO inventes datos no presentes en las fuentes (fechas, nombres, biografía). NO inventes obras o personajes ajenos al corpus.
- Cruza fuentes cuando puedas: "Mientras F1 propone X, F2 desarrolla Y…".
- Castellano peninsular culto. Evita anglicismos.
- No repitas el título de la sección dentro del cuerpo.
- No abras con "En esta sección…" ni meta-frases.

Devuelve SOLO el JSON, sin envolturas Markdown.`;

    const raw = await callClaude(prompt, { max_tokens: 2000, json: true });
    return tryParseJSON(raw);
  }

  /* ===========================================================
     FASE 3 · INTRO + CIERRE
     =========================================================== */
  async function draftIntroOrClosing({ kind, schema, sources, blocks, meta }) {
    if (!hasClaude()) throw new Error('Claude no disponible');

    const focus = kind === 'intro' ? schema.intro_focus : schema.closing_focus;
    const isIntro = kind === 'intro';

    const corpus = condensedCorpus(sources, blocks, 2200);

    const prompt = `Eres redactor de Meridian Magazine. Vas a escribir la ${isIntro ? 'INTRODUCCIÓN' : 'CODA / CIERRE'} del ensayo "${schema.title}".

CONTEXTO:
- Tema central: ${schema.topic}
- Foco: ${focus}
- Secciones del cuerpo: ${schema.sections.map((s, i) => `${i + 1}. ${s.title}`).join(' · ')}

EXTRACTOS BREVES DEL CORPUS (para sostener el contenido):
${corpus}

TAREA · Devuelve JSON ESTRICTO:

{
  "blocks": [
    { "role": "body", "text": "primer párrafo · 100-150 palabras" },
    { "role": "body", "text": "segundo párrafo · 100-150 palabras" }${isIntro ? ',\n    { "role": "body", "text": "tercer párrafo · 90-130 palabras (opcional)" }' : ''}
  ]
}

REGLAS:
- Tono: ${TONE}.
- ${LANG_LOCK}
- ${QUOTE_TRANSLATE}
- ${isIntro ? '2-3 párrafos. Establece el problema crítico y anuncia los ejes del ensayo sin enumerarlos uno a uno.' : '2 párrafos densos. Cierre con resonancia crítica, sin moraleja, sin "en conclusión".'}
- Castellano peninsular culto.
- ${isIntro ? 'Puede mencionar el método (cruce de N fuentes) pero sin tono administrativo.' : 'Puede incorporar una cita corta literal del corpus si encaja.'}
- No inventes datos.

Devuelve SOLO el JSON.`;

    const raw = await callClaude(prompt, { max_tokens: 1500, json: true });
    return tryParseJSON(raw);
  }

  /* ===========================================================
     ORCHESTRADOR
     =========================================================== */
  async function synthesize({ sources, blocks, meta, schema: providedSchema, onProgress, onSection }) {
    if (!hasClaude()) throw new Error('Sin IA disponible. Configura tu API key de Anthropic o abre la app en el entorno Claude.');

    let schema = providedSchema || null;
    if (!schema) {
      onProgress && onProgress({ step: 'Diseñando esquema editorial…', pct: 5 });
      schema = await analyzeCorpus({ sources, blocks, meta });
    } else {
      onProgress && onProgress({ step: 'Usando el esquema editorial aprobado…', pct: 5 });
    }

    if (!schema.sections || !Array.isArray(schema.sections) || schema.sections.length === 0) {
      throw new Error('El esquema no tiene secciones redactables.');
    }

    const composition = [];

    // INTRO
    onProgress && onProgress({ step: 'Redactando introducción…', pct: 15 });
    const intro = await draftIntroOrClosing({ kind: 'intro', schema, sources, blocks, meta });
    const introPiece = {
      id: 'intro',
      kicker: 'INTRODUCCIÓN',
      title: schema.title,
      subtitle: schema.subtitle,
      byline: (meta.author || '').toUpperCase(),
      bio: 'Redacción Meridian · síntesis editorial a partir del corpus aportado.',
      blocks: intro.blocks || []
    };
    composition.push(introPiece);
    onSection && onSection(introPiece);

    // SECCIONES
    const totalSecs = schema.sections.length;
    for (let i = 0; i < totalSecs; i++) {
      const sec = schema.sections[i];
      const pct = 20 + Math.round((i / totalSecs) * 65);
      onProgress && onProgress({ step: `Redactando sección ${i + 1}/${totalSecs}: ${sec.title}…`, pct });
      try {
        const draft = await draftSection({ section: sec, sectionIdx: i, totalSections: totalSecs, sources, blocks, schema, meta });
        const piece = {
          id: 'sec_' + i,
          kicker: `SECCIÓN · 0${i + 1} · ${sec.kicker}`,
          title: sec.title,
          blocks: draft.blocks || []
        };
        composition.push(piece);
        onSection && onSection(piece);
      } catch (err) {
        console.error('Error sección', i, err);
        composition.push({
          id: 'sec_' + i,
          kicker: `SECCIÓN · 0${i + 1} · ${sec.kicker}`,
          title: sec.title,
          error: err.message,
          blocks: [{ role: 'body', text: '[Sección no redactada: ' + err.message + ']' }]
        });
      }
    }

    // CIERRE
    onProgress && onProgress({ step: 'Redactando cierre…', pct: 90 });
    const closing = await draftIntroOrClosing({ kind: 'closing', schema, sources, blocks, meta });
    const closingPiece = {
      id: 'closing',
      kicker: 'CODA',
      title: 'Lo que las fuentes establecen',
      blocks: closing.blocks || []
    };
    composition.push(closingPiece);
    onSection && onSection(closingPiece);

    onProgress && onProgress({ step: 'Maquetando…', pct: 100 });
    return { schema, composition };
  }

  /* ===========================================================
     Regenerar una sola sección
     =========================================================== */
  async function regenerateSection({ sectionIdx, schema, sources, blocks, meta }) {
    const sec = schema.sections[sectionIdx];
    const draft = await draftSection({ section: sec, sectionIdx, totalSections: schema.sections.length, sources, blocks, schema, meta });
    return draft.blocks || [];
  }

  global.MeridianSynth = {
    hasClaude, hasNativeClaude, currentMode, getApiKey, setApiKey,
    getConfig, setConfig, clearConfig, currentProviderLabel, PROVIDERS,
    synthesize, analyzeCorpus, draftSection, draftIntroOrClosing, regenerateSection,
    // Exposición del puente LLM para que otros módulos (research, ingest…) lo reutilicen.
    callLLM, tryParseJSON
  };
})(window);
