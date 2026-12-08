/* Agenda docente · lógica sin interfaz (horario, lector del documento, reparto y posponer).
   Funciona en el navegador (window.AgendaLogic) y en Node (module.exports) para poder probarla. */
(function (root) {
  'use strict';

  // ---------- Áreas ----------
  const AREAS = {
    MAT:  { key: 'MAT',  name: 'Matemáticas',  short: 'Mates',  tint: '#EAF0FE', ink: '#1E40AF', dot: '#2563EB' },
    LCL:  { key: 'LCL',  name: 'Lengua',       short: 'Lengua', tint: '#FFF1E8', ink: '#9A3412', dot: '#EA580C' },
    CONO: { key: 'CONO', name: 'Cono', short: 'Cono',  tint: '#EAF7EE', ink: '#166534', dot: '#16A34A' }
  };
  const AREA_ORDER = ['MAT', 'LCL', 'CONO'];

  // Tipos de evento. group: 'reunion' (apartado Reuniones) | 'especial' (Mes y franja de la Semana) | 'otro'.
  const EVENT_TYPES = {
    ciclo:     { label: 'Reunión de ciclo',     short: 'Ciclo',     group: 'reunion',  emoji: '👩‍🏫👨‍🏫👩‍🏫👨‍🏫', icon: '👩‍🏫', tint: '#EAF0FE', ink: '#1E40AF' },
    nivel:     { label: 'Reunión de nivel',     short: 'Nivel',     group: 'reunion',  emoji: '👩‍🏫👩‍🏫👨‍🏫', icon: '👩‍🏫', tint: '#F1EEFB', ink: '#5B21B6', badge: 'EQUIPO ABC' },
    proyecto:  { label: 'Reunión de proyectos', short: 'Proyectos', group: 'reunion',  emoji: '🎧🎙️📻', icon: '🎧', tint: '#FDF2F8', ink: '#9D174D' },
    claustro:  { label: 'Claustro',             short: 'Claustro',  group: 'reunion',  emoji: '🏫', icon: '🏫', tint: '#EAF7EE', ink: '#166534' },
    familia:   { label: 'Reunión con familia',  short: 'Familias',  group: 'reunion',  emoji: '👨‍👩‍👧‍👦', icon: '👨‍👩‍👧', tint: '#FFF1E8', ink: '#9A3412', private: true },
    radio:     { label: 'Radio escolar',        short: 'Radio',     group: 'especial', emoji: '📻', icon: '📻', tint: '#FCE7F3', ink: '#9D174D' },
    evento:    { label: 'Evento del cole',      short: 'Evento',    group: 'especial', emoji: '🎉', icon: '🎉', tint: '#FEF3C7', ink: '#92400E' },
    examen:    { label: 'Examen',               short: 'Examen',    group: 'especial', emoji: '📝', icon: '📝', tint: '#FEE2E2', ink: '#991B1B' },
    excursion: { label: 'Excursión / salida',   short: 'Excursión', group: 'especial', emoji: '🚌', icon: '🚌', tint: '#DCFCE7', ink: '#166534' },
    especial:  { label: 'Charla, acto o grabación', short: 'Especial', group: 'especial', emoji: '🎤', icon: '🎤', tint: '#E0F2FE', ink: '#075985' },
    otro:      { label: 'Otro',                 short: 'Otro',      group: 'otro',     emoji: '📌', icon: '📌', tint: '#E9ECF3', ink: '#3A4256' }
  };
  const REUNION_TYPES = ['ciclo', 'nivel', 'proyecto', 'claustro', 'familia'];
  const SPECIAL_TYPES = ['radio', 'evento', 'examen', 'excursion', 'especial'];
  const NOLECTIVO_TIPOS = { festivo: 'Festivo', libre: 'Libre disposición', vacaciones: 'Vacaciones', otro: 'Sin clase' };

  // ---------- Horario por defecto (el del usuario) ----------
  const DEFAULT_HORARIO = {
    slots: [
      { start: '08:30', end: '09:25' },
      { start: '09:25', end: '10:20' },
      { start: '10:20', end: '11:15' },
      { start: '11:15', end: '11:45' },
      { start: '11:45', end: '12:40' },
      { start: '12:40', end: '13:30' }
    ],
    days: {
      1: ['LENGUA', 'APOYO 3ºB', 'MATES', 'RECREO', 'APOYO 4ºB', 'ATU/REL'],
      2: ['MATES', 'APOYO 3ºB', 'COMPLEMENTARIA', 'RECREO', 'LENGUA', 'CONO'],
      3: ['APOYO 4ºC', 'LENGUA', 'APOYO 1ºA', 'RECREO', 'MATES', 'CONO'],
      4: ['MATES', 'CONO', 'APOYO 4ºB', 'RECREO', 'PAT NIVEL', 'COMPLEMENTARIA'],
      5: ['MATES', 'LENGUA', 'PAT', 'RECREO', 'CONO', 'RADIO']
    }
  };

  function norm(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  }

  function labelToArea(label) {
    const s = norm(label).replace(/[.:*]/g, '').trim();
    if (/^(MAT|MATES|MATEMATICAS)$/.test(s)) return 'MAT';
    if (/^(LCL|LENGUA|LENGUA CASTELLANA( Y LITERATURA)?)$/.test(s)) return 'LCL';
    if (/^(CONO|C DEL MEDIO|CMEDIO|CONOCIMIENTO( DEL MEDIO)?)$/.test(s)) return 'CONO';
    return null;
  }

  // ---------- Fechas (siempre 'AAAA-MM-DD' en hora local) ----------
  function pad(n) { return String(n).padStart(2, '0'); }
  function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayISO() { return toISO(new Date()); }
  function addDays(s, n) { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); }
  function weekday(s) { const w = parseISO(s).getDay(); return w === 0 ? 7 : w; } // 1 = lunes … 7 = domingo
  function mondayOf(s) { return addDays(s, 1 - weekday(s)); }
  function fridayOf(s) { return addDays(mondayOf(s), 4); }
  const DAY_NAMES = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const DAY_SHORT = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function formatLong(s) { const d = parseISO(s); return DAY_NAMES[weekday(s)] + ', ' + d.getDate() + ' de ' + MONTHS[d.getMonth()]; }
  function formatShort(s) { const d = parseISO(s); return DAY_SHORT[weekday(s)] + ' ' + d.getDate(); }
  function formatWeek(monday) {
    const a = parseISO(monday), b = parseISO(addDays(monday, 4));
    if (a.getMonth() === b.getMonth()) return 'Semana del ' + a.getDate() + ' al ' + b.getDate() + ' de ' + MONTHS[b.getMonth()];
    return 'Semana del ' + a.getDate() + ' de ' + MONTHS[a.getMonth()] + ' al ' + b.getDate() + ' de ' + MONTHS[b.getMonth()];
  }
  function cmpPos(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.slot == null ? 99 : a.slot) - (b.slot == null ? 99 : b.slot);
  }

  // ---------- Huecos del horario ----------
  function isLectivo(state, date) {
    return weekday(date) <= 5 && !((state && state.noLectivos) || []).includes(date);
  }
  function labelsFor(horario, date) { return (horario.days[weekday(date)] || []); }

  function areaSlotsOnDate(state, date, area) {
    if (!isLectivo(state, date)) return [];
    const out = [];
    labelsFor(state.horario, date).forEach((l, i) => { if (labelToArea(l) === area) out.push(i); });
    return out;
  }

  function weekAreaSlots(state, monday, area) {
    const out = [];
    for (let k = 0; k < 5; k++) {
      const date = addDays(monday, k);
      areaSlotsOnDate(state, date, area).forEach(slot => out.push({ date, slot }));
    }
    return out;
  }

  // Siguiente hora del área después de (date, slot). slot null = antes de empezar ese día.
  function nextAreaSlot(state, date, slot, area, afterExclusive = true, isBlocked) {
    let d = date;
    let start = slot == null ? 0 : (afterExclusive ? slot + 1 : slot);
    for (let n = 0; n < 60; n++) {
      if (isLectivo(state, d)) {
        const labels = labelsFor(state.horario, d);
        for (let j = start; j < labels.length; j++) if (labelToArea(labels[j]) === area && !(isBlocked && isBlocked(d, j))) return { date: d, slot: j };
      }
      d = addDays(d, 1); start = 0;
    }
    return null;
  }

  function sessionsAt(state, date, slot) {
    return Object.values(state.sessions).filter(s => s.date === date && s.slot === slot);
  }
  function isOccupied(state, pos, area, ignoreIds) {
    return Object.values(state.sessions).some(s => s.date === pos.date && s.slot === pos.slot && s.area === area && !(ignoreIds && ignoreIds.has(s.id)));
  }
  function nextFreeAreaSlot(state, fromDate, area) {
    let pos = { date: fromDate, slot: null };
    for (let n = 0; n < 80; n++) {
      const nx = nextAreaSlot(state, pos.date, pos.slot, area);
      if (!nx) return null;
      if (!isOccupied(state, nx, area)) return nx;
      pos = nx;
    }
    return null;
  }

  // ---------- Utilidades ----------
  let idCounter = 0;
  function uid(prefix) { idCounter++; return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + idCounter.toString(36) + Math.random().toString(36).slice(2, 6); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function segsText(segs) { return (segs || []).map(s => s.t).join(''); }
  function isSafeUrl(u) { return /^https?:\/\//i.test(String(u || '')); }

  function prettyUrl(url) {
    try {
      const u = new URL(url); const h = u.hostname.replace(/^www\./, '');
      if (/youtube\.com|youtu\.be/.test(h)) return 'Vídeo de YouTube';
      if (h === 'docs.google.com' && u.pathname.startsWith('/document')) return 'Documento';
      if (h === 'docs.google.com' && u.pathname.startsWith('/presentation')) return 'Presentación';
      if (h === 'docs.google.com' && u.pathname.startsWith('/spreadsheets')) return 'Hoja de cálculo';
      if (h === 'docs.google.com' && u.pathname.startsWith('/forms')) return 'Formulario';
      if (h === 'drive.google.com') return 'Archivo de Drive';
      if (/kahoot/.test(h)) return 'Kahoot';
      if (/genial\.ly|genially/.test(h)) return 'Genially';
      if (/wordwall/.test(h)) return 'Wordwall';
      if (/liveworksheets/.test(h)) return 'Liveworksheets';
      if (/canva\.com/.test(h)) return 'Canva';
      return h;
    } catch (e) { return 'Enlace'; }
  }
  function looksLikeUrl(t) { return /^\s*(https?:\/\/|www\.)\S+\s*$/i.test(t || ''); }
  function linkLabel(seg) { return looksLikeUrl(seg.t) ? prettyUrl(seg.url) : seg.t.trim().replace(/[:\s]+$/, ''); }

  // Convierte texto plano en trozos, enlazando las URL que aparezcan.
  function textToSegs(text) {
    const segs = []; const re = /(https?:\/\/[^\s<>"]+)/g; let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) segs.push({ t: text.slice(last, m.index) });
      segs.push({ t: m[1], url: m[1] });
      last = m.index + m[1].length;
    }
    if (last < text.length) segs.push({ t: text.slice(last) });
    return segs.length ? segs : [{ t: text }];
  }

  // ---------- Lector del documento de Google Docs ----------
  const DAY_RE = /^(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES)\b/;
  const DAY_NUM = { LUNES: 1, MARTES: 2, MIERCOLES: 3, JUEVES: 4, VIERNES: 5 };
  const HEADER_RE = /^\s*\**\s*(CONO|LCL|MAT|MATES|LENGUA|MATEM[AÁ]TICAS|C\.? DEL MEDIO|CONOCIMIENTO DEL MEDIO)\s*\**\s*(?::|$)\s*(.*)$/i;
  const ADAPT_RE = /^\s*\**\s*(adaptaci[oó]n|neae)\s*\**\s*:?\s*/i;

  function mergeSegs(segs) {
    const out = [];
    segs.forEach(s => {
      const prev = out[out.length - 1];
      if (prev && (prev.url || null) === (s.url || null) && !!prev.b === !!s.b) prev.t += s.t; else out.push(Object.assign({}, s));
    });
    return out;
  }

  function paragraphToItem(p) {
    const segs = [];
    (p.elements || []).forEach(el => {
      if (el.textRun) {
        let t = (el.textRun.content || '').replace(/\n$/, '').replace(/\u000b/g, '\n');
        if (!t) return;
        const st = el.textRun.textStyle || {};
        const url = st.link && st.link.url && isSafeUrl(st.link.url) ? st.link.url : undefined;
        const seg = { t }; if (url) seg.url = url; if (st.bold) seg.b = true;
        segs.push(seg);
      } else if (el.richLink) {
        const pr = el.richLink.richLinkProperties || {};
        if (pr.uri && isSafeUrl(pr.uri)) segs.push({ t: pr.title || pr.uri, url: pr.uri });
      }
    });
    const merged = mergeSegs(segs);
    return { segs: merged, bullet: !!p.bullet, text: segsText(merged) };
  }

  function cellItems(cell) {
    const items = [];
    (cell.content || []).forEach(el => {
      if (el.paragraph) {
        const it = paragraphToItem(el.paragraph);
        if (it.text.trim()) items.push(it);
      } else if (el.table) {
        (el.table.tableRows || []).forEach(r => (r.tableCells || []).forEach(c => cellItems(c).forEach(x => items.push(x))));
      }
    });
    return items;
  }

  function cutItem(item, n) {
    // Quita los primeros n caracteres del texto del item.
    const segs = []; let left = n;
    item.segs.forEach(s => {
      if (left >= s.t.length) { left -= s.t.length; return; }
      segs.push(Object.assign({}, s, { t: s.t.slice(left) })); left = 0;
    });
    return { segs, bullet: item.bullet, text: segsText(segs) };
  }
  function stripDash(item) {
    const m = item.text.match(/^\s*([-–—•·*]\s*)+/);
    return m ? cutItem(item, m[0].length) : item;
  }
  function shorten(t, n) { t = t.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trim() + '…' : t; }
  function itemLinks(items) {
    const seen = new Set(), out = [];
    items.forEach(it => {
      let before = '';
      it.segs.forEach(s => {
        if (!s.url) { before += s.t; return; }
        if (seen.has(s.url)) return;
        seen.add(s.url);
        let text = looksLikeUrl(s.t) ? '' : s.t.trim();
        if (!text) {
          const ctx = before.replace(/^\s*\(?deberes\)?\s*/i, '').replace(/[:\s]+$/, '').trim();
          text = ctx ? shorten(ctx, 42) : prettyUrl(s.url);
        }
        out.push({ text, url: s.url });
        before = '';
      });
    });
    return out;
  }

  function parseWeekLabel(text, today) {
    const t = norm(text).toLowerCase();
    const re = /semana del?\s+(\d{1,2})(?:\s+de\s+([a-z]+))?\s+al\s+(\d{1,2})\s+de\s+([a-z]+)/;
    const m = t.match(re);
    if (!m) return null;
    const monthIdx = name => MONTHS.map(x => norm(x).toLowerCase()).indexOf(name);
    const d1 = Number(m[1]); const m1 = monthIdx(m[2] || m[4]);
    if (m1 < 0) return null;
    const base = parseISO(today || todayISO());
    let best = null;
    [base.getFullYear() - 1, base.getFullYear(), base.getFullYear() + 1].forEach(y => {
      const cand = toISO(new Date(y, m1, d1));
      const diff = Math.abs(parseISO(cand) - base);
      if (!best || diff < best.diff) best = { date: cand, diff };
    });
    return mondayOf(best.date);
  }

  // Devuelve { weekLabel, weekStart, recursos, days: {1..5: {blocks, loose, extras}}, warnings }
  function parseDocument(doc, today) {
    const warnings = [];
    const tables = [];
    (doc.body && doc.body.content || []).forEach(el => { if (el.table) tables.push(el.table); });
    let table = tables.find(t => (t.tableRows || []).some(r => DAY_RE.test(norm(cellText(r.tableCells && r.tableCells[0])))));
    const result = { title: doc.title || '', weekLabel: '', weekStart: null, recursos: [], days: {}, warnings };
    if (!table) { warnings.push('No he encontrado en el documento una tabla con los días (LUNES, MARTES…).'); return result; }

    let seenDay = false;
    (table.tableRows || []).forEach(row => {
      const cells = row.tableCells || [];
      const first = norm(cellText(cells[0]));
      const dm = first.match(DAY_RE);
      if (dm) {
        seenDay = true;
        const day = DAY_NUM[dm[1]];
        const main = cells[1] ? cellItems(cells[1]) : [];
        const extras = [];
        cells.slice(2).forEach(c => cellItems(c).forEach(x => extras.push(x)));
        const parsed = parseDayCell(main);
        const prev = result.days[day];
        if (prev) { prev.blocks.push(...parsed.blocks); prev.loose.push(...parsed.loose); prev.extras.push(...extras); }
        else result.days[day] = { blocks: parsed.blocks, loose: parsed.loose, extras };
        return;
      }
      if (seenDay) return;
      const items = []; cells.forEach(c => cellItems(c).forEach(x => items.push(x)));
      const joined = items.map(i => i.text).join(' ');
      if (!result.weekLabel && /semana/i.test(joined)) {
        const lab = items.find(i => /semana/i.test(i.text));
        result.weekLabel = lab ? lab.text.trim() : joined.trim();
        result.weekStart = parseWeekLabel(result.weekLabel, today);
        // Si en la misma fila hay enlaces, se tratan como recursos.
      }
      let pendingLabel = '';
      items.forEach(it => {
        const urls = it.segs.filter(s => s.url);
        const plain = it.segs.filter(s => !s.url).map(s => s.t).join('').replace(/[*:]+/g, ' ').trim();
        if (!urls.length) { if (!/semana/i.test(it.text)) pendingLabel = plain; return; }
        urls.forEach(s => result.recursos.push({ text: plain || pendingLabel || linkLabel(s), url: s.url }));
        pendingLabel = '';
      });
    });
    if (!Object.keys(result.days).length) warnings.push('La tabla no tiene filas de días reconocibles.');
    return result;
  }

  function cellText(cell) { return cell ? cellItems(cell).map(i => i.text).join(' ') : ''; }

  function parseDayCell(items) {
    const blocks = []; const loose = []; let cur = null;
    items.forEach(raw => {
      const hm = raw.text.match(HEADER_RE);
      const area = hm ? labelToArea(hm[1]) : null;
      if (hm && area) {
        const rest = (hm[2] || '').replace(/^[\s*\-–—•·]+|[\s*]+$/g, '');
        cur = { area, headerRest: '', items: [], adapt: null, inAdapt: false };
        if (rest) {
          if (rest.length <= 30 && !/:/.test(rest)) cur.headerRest = rest;
          else { const it = stripDash(cutItem(raw, raw.text.length - (hm[2] || '').length)); if (it.text.trim()) cur.items.push(it); }
        }
        blocks.push(cur); return;
      }
      const am = raw.text.match(ADAPT_RE);
      if (am && cur) {
        cur.adapt = cur.adapt || { items: [] }; cur.inAdapt = true;
        const rest = stripDash(cutItem(raw, am[0].length));
        if (rest.text.trim()) cur.adapt.items.push(rest);
        return;
      }
      if (!cur) { loose.push(raw); return; }
      (cur.inAdapt ? cur.adapt.items : cur.items).push(stripDash(raw));
    });
    return { blocks, loose };
  }

  function makeTask(segs) { return { id: uid('t'), segs, done: false }; }

  function titleFrom(item) {
    if (!item) return '';
    let t = item.segs.filter(s => !(s.url && looksLikeUrl(s.t))).map(s => s.t).join('');
    t = t.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
    const cut = t.search(/[.:;](\s|$)/);
    if (cut > 12) t = t.slice(0, cut);
    t = t.replace(/[:\s]+$/, '');
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
  }
  function blockToContent(block) {
    const title = block.headerRest || titleFrom(block.items[0]) || 'Sin detalles en el documento';
    const tasks = block.items.map(it => makeTask(it.segs));
    const links = itemLinks(block.items);
    const adapt = block.adapt && block.adapt.items.length ? { items: block.adapt.items.map(i => ({ segs: i.segs })), links: itemLinks(block.adapt.items) } : null;
    return { title: title.length > 90 ? title.slice(0, 88) + '…' : title, tasks, links, adapt };
  }
  function contentHash(c) {
    return JSON.stringify([c.title, c.tasks.map(t => segsText(t.segs)), c.links.map(l => l.url), c.adapt ? c.adapt.items.map(i => segsText(i.segs)) : null]);
  }

  // ---------- Estado vacío ----------
  function emptyState() {
    return {
      schema: 1, updatedAt: 0,
      horario: clone(DEFAULT_HORARIO),
      noLectivos: [],
      weeks: {},      // lunes -> { docId, docUrl, title, weekLabel, mode, importedAt, recursos }
      sessions: {},   // id -> sesión
      notes: {},      // fecha -> [{ id, segs, source }]
      tareas: [],     // { id, text, area, done, createdAt }
      eventos: [],    // { id, date, time, title, place, type }
      areaInfo: {},   // lunes -> { MAT: { unidad, obs }, … }
      noLectivoInfo: {}, // fecha -> { tipo, motivo }
      listas: [importantList()] // recordatorios: [{ id, name, emoji, color, fixed, items: [{ id, text, done }] }]
    };
  }

  // ---------- Importar / actualizar una semana ----------
  // mode: 'horas' (en mis horas de cada área) | 'dia' (mismo día que el documento)
  function importWeek(state, parsed, opts) {
    const s = state;
    const monday = mondayOf(opts.weekStart);
    const mode = opts.mode || 'horas';
    const warnings = parsed.warnings.slice();
    const report = { placed: [], pendientes: [], sinHora: [], updated: 0, changed: 0, added: 0, removed: 0 };

    // 1) Sesiones del documento con su clave estable.
    const incoming = [];
    for (let d = 1; d <= 5; d++) {
      const day = parsed.days[d]; if (!day) continue;
      const counters = {};
      day.blocks.forEach(b => {
        counters[b.area] = (counters[b.area] || 0) + 1;
        const content = blockToContent(b);
        incoming.push({ key: monday + '|' + b.area + '|d' + d + '|' + counters[b.area], area: b.area, docDay: d, content, hash: contentHash(content) });
      });
      if (day.loose.length) warnings.push(cap(DAY_NAMES[d]) + ': hay texto sin etiqueta (MAT, LCL o CONO). Lo he guardado en las notas del día.');
    }

    // 2) Actualizar las que ya existían.
    const existingByKey = {};
    Object.values(s.sessions).forEach(x => { if (x.docKey && x.weekStart === monday) existingByKey[x.docKey] = x; });
    const toPlace = [];
    incoming.forEach(inc => {
      const ex = existingByKey[inc.key];
      if (!ex) { toPlace.push(inc); return; }
      delete existingByKey[inc.key];
      if (ex.docHash === inc.hash) return;
      if (!ex.edited) {
        const doneTexts = new Set(ex.tasks.filter(t => t.done).map(t => norm(segsText(t.segs))));
        ex.title = inc.content.title; ex.links = inc.content.links; ex.adapt = inc.content.adapt;
        ex.tasks = inc.content.tasks.map(t => Object.assign(t, { done: doneTexts.has(norm(segsText(t.segs))) }));
        ex.docHash = inc.hash; ex.docChanged = false; ex.docPending = null;
        report.updated++;
      } else {
        ex.docChanged = true; ex.docPending = inc.content; ex.docPendingHash = inc.hash; report.changed++;
      }
    });
    // Sesiones que ya no están en el documento: se quitan si no se han tocado.
    Object.values(existingByKey).forEach(ex => {
      const touched = ex.edited || ex.status === 'done' || ex.tasks.some(t => t.done) || ex.moved;
      if (!touched) { delete s.sessions[ex.id]; report.removed++; }
    });

    // 3) Colocar las nuevas.
    const newSessions = toPlace.map(inc => ({
      id: uid('s'), area: inc.area, weekStart: monday, docKey: inc.key, docDay: inc.docDay, docHash: inc.hash,
      source: 'doc', title: inc.content.title, tasks: inc.content.tasks, links: inc.content.links, adapt: inc.content.adapt,
      notes: '', status: 'pending', edited: false, date: null, slot: null
    }));
    report.added = newSessions.length;

    if (mode === 'horas') {
      AREA_ORDER.forEach(area => {
        const list = newSessions.filter(x => x.area === area).sort((a, b) => a.docDay - b.docDay || a.docKey.localeCompare(b.docKey, 'es', { numeric: true }));
        if (!list.length) return;
        // Las pendientes de semanas anteriores van primero, si se pide.
        const pend = opts.placePendientesFirst ? Object.values(s.sessions).filter(x => x.area === area && x.date == null && x.status !== 'done') : [];
        const queue = pend.concat(list);
        const free = weekAreaSlots(s, monday, area).filter(p => !isOccupied(s, p, area));
        queue.forEach((sess, i) => {
          if (i < free.length) { sess.date = free[i].date; sess.slot = free[i].slot; report.placed.push(sess); }
          else { sess.date = null; sess.slot = null; report.pendientes.push(sess); }
        });
        if (report.pendientes.some(x => x.area === area)) {
          const n = report.pendientes.filter(x => x.area === area).length;
          warnings.push(AREAS[area].name + ': ' + n + (n === 1 ? ' sesión no cabe' : ' sesiones no caben') + ' en tus horas de esta semana. ' + (n === 1 ? 'Queda' : 'Quedan') + ' en Pendientes.');
        }
      });
    } else {
      newSessions.forEach(sess => {
        const date = addDays(monday, sess.docDay - 1);
        const slot = areaSlotsOnDate(s, date, sess.area).find(i => !isOccupied(s, { date, slot: i }, sess.area) && !newSessions.some(o => o !== sess && o.date === date && o.slot === i && o.area === sess.area));
        sess.date = date; sess.slot = slot == null ? null : slot;
        if (slot == null) { report.sinHora.push(sess); }
        else report.placed.push(sess);
      });
      if (report.sinHora.length) warnings.push(report.sinHora.length + (report.sinHora.length === 1 ? ' sesión cae' : ' sesiones caen') + ' en un día en que no tienes esa área. Aparecerán en ese día como «sin hora».');
    }
    newSessions.forEach(x => { s.sessions[x.id] = x; });

    // 4) Notas del día (texto sin etiqueta y columnas de observaciones).
    for (let d = 1; d <= 5; d++) {
      const date = addDays(monday, d - 1);
      const keep = (s.notes[date] || []).filter(n => n.source !== 'doc');
      const day = parsed.days[d];
      const seenUrls = new Set();
      const docNotes = day ? joinLabelLinks(day.loose.concat(day.extras)).filter(it => {
        const urls = it.segs.filter(x => x.url).map(x => x.url);
        const dup = isLinkOnly(it) && urls.every(u => seenUrls.has(u));
        urls.forEach(u => seenUrls.add(u));
        return !dup;
      }).map(it => ({ id: uid('n'), segs: stripDash(it).segs, source: 'doc' })) : [];
      if (docNotes.length || keep.length) s.notes[date] = docNotes.concat(keep); else delete s.notes[date];
    }

    // 5) Datos de la semana.
    s.weeks[monday] = {
      docId: opts.docId || null, docUrl: opts.docUrl || null, title: parsed.title || '', weekLabel: parsed.weekLabel || '',
      mode, importedAt: Date.now(), recursos: parsed.recursos || []
    };
    return { state: s, report, warnings };
  }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function isLinkOnly(it) { return it.segs.length > 0 && it.segs.every(x => x.url || !x.t.trim()); }
  // «Enlace kahoot:» + (línea siguiente solo con el enlace) → una sola nota.
  function joinLabelLinks(items) {
    const out = [];
    items.forEach(it => {
      const prev = out[out.length - 1];
      if (prev && !prev.segs.some(x => x.url) && /:\s*$/.test(prev.text) && isLinkOnly(it)) {
        prev.segs = prev.segs.concat([{ t: ' ' }], it.segs); prev.text = segsText(prev.segs);
      } else out.push({ segs: it.segs.slice(), bullet: it.bullet, text: it.text });
    });
    return out;
  }

  // ---------- Posponer ----------
  // Opción 1: lo que falta pasa a la próxima clase del área (una sesión nueva en esa hora).
  function carryRemaining(state, id) {
    const s = state.sessions[id]; if (!s) return null;
    const remaining = s.tasks.filter(t => !t.done);
    s.status = 'done';
    if (!remaining.length) return { moved: 0 };
    const from = s.date ? { date: s.date, slot: s.slot } : { date: todayISO(), slot: null };
    const next = nextAreaSlot(state, from.date, from.slot, s.area);
    const copy = {
      id: uid('s'), area: s.area, weekStart: next ? mondayOf(next.date) : s.weekStart, source: 'app',
      title: s.title, tasks: remaining.map(t => ({ id: uid('t'), segs: t.segs, done: false })),
      links: s.links.slice(), adapt: s.adapt ? clone(s.adapt) : null, notes: '', status: 'pending', edited: true,
      carriedFrom: { date: s.date, title: s.title }, date: next ? next.date : null, slot: next ? next.slot : null
    };
    s.tasks = s.tasks.filter(t => t.done);
    s.partial = true;
    state.sessions[copy.id] = copy;
    return { moved: remaining.length, to: next, newId: copy.id };
  }

  // Opción 2: corre esta sesión y las siguientes del área (de esa semana) a su siguiente hora.
  // Lo que se sale del viernes queda en Pendientes.
  function shiftArea(state, id) {
    const s = state.sessions[id]; if (!s || !s.date) return null;
    const weekEnd = fridayOf(s.date);
    const list = Object.values(state.sessions)
      .filter(x => x.area === s.area && x.date && x.status !== 'done' && x.date <= weekEnd && cmpPos(x, s) >= 0)
      .sort(cmpPos);
    const changes = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const x = list[i];
      const nx = nextAreaSlot(state, x.date, x.slot, x.area);
      const from = { date: x.date, slot: x.slot };
      if (!nx || nx.date > weekEnd) { x.date = null; x.slot = null; }
      else { x.date = nx.date; x.slot = nx.slot; }
      x.moved = true;
      changes.unshift({ id: x.id, title: x.title, from, to: x.date ? { date: x.date, slot: x.slot } : null });
    }
    return { changes };
  }

  // Opción 3: mover a un día y hora concretos.
  function moveTo(state, id, date, slot) {
    const s = state.sessions[id]; if (!s) return null;
    s.date = date || null; s.slot = date && slot != null && slot !== '' ? Number(slot) : null; s.moved = true;
    if (date) s.weekStart = mondayOf(date);
    return { to: s.date ? { date: s.date, slot: s.slot } : null };
  }

  function placePendiente(state, id, fromDate) {
    const s = state.sessions[id]; if (!s) return null;
    const pos = nextFreeAreaSlot(state, fromDate || todayISO(), s.area);
    if (!pos) return null;
    s.date = pos.date; s.slot = pos.slot; s.weekStart = mondayOf(pos.date); s.moved = true;
    return pos;
  }

  // Quita una semana: sus sesiones, las pendientes que salieron de su documento y las notas del documento.
  // No toca eventos, tareas ni notas escritas a mano.
  function removeWeek(state, monday) {
    monday = mondayOf(monday);
    const friday = addDays(monday, 4);
    let removed = 0;
    Object.values(state.sessions).forEach(x => {
      const inWeek = x.date && x.date >= monday && x.date <= friday;
      const pendFromDoc = !x.date && x.source === 'doc' && x.weekStart === monday;
      if (inWeek || pendFromDoc) { delete state.sessions[x.id]; removed++; }
    });
    for (let k = 0; k < 5; k++) {
      const d = addDays(monday, k);
      if (state.notes[d]) {
        state.notes[d] = state.notes[d].filter(n => n.source !== 'doc');
        if (!state.notes[d].length) delete state.notes[d];
      }
    }
    delete state.weeks[monday];
    if (state.areaInfo) delete state.areaInfo[monday];
    return { removed };
  }

  // ---------- Eventos especiales, exámenes y excursiones ----------
  const EXAM_RE = /ex[aá]men/i;
  function isExamSession(x) { return EXAM_RE.test(x.title || ''); }
  function eventsOn(state, date) { return (state.eventos || []).filter(e => e.date === date); }
  // Lo especial de un día: eventos especiales + exámenes que vienen de las sesiones.
  function specialsOn(state, date) {
    const out = eventsOn(state, date).filter(e => SPECIAL_TYPES.includes(e.type)).map(e => ({ kind: 'event', type: e.type, title: e.title || EVENT_TYPES[e.type].label, time: e.time || '', id: e.id }));
    Object.values(state.sessions).filter(x => x.date === date && isExamSession(x) && !out.some(o => o.type === 'examen' && o.area === x.area))
      .forEach(x => out.push({ kind: 'session', type: 'examen', area: x.area, title: 'Examen de ' + AREAS[x.area].name, time: x.slot != null && state.horario.slots[x.slot] ? state.horario.slots[x.slot].start : '', id: x.id }));
    return out.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  }
  function toMinutes(hhmm) { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); }
  // Huecos del horario que ocupa una excursión (todo el día si no tiene horas).
  function excursionBlocks(state, ev) {
    return (date, slot) => {
      if (date !== ev.date) return false;
      if (!ev.time || !ev.endTime) return true;
      const sl = state.horario.slots[slot]; if (!sl) return true;
      return toMinutes(sl.start) < toMinutes(ev.endTime) && toMinutes(sl.end) > toMinutes(ev.time);
    };
  }
  // Excursiones con sesiones planificadas en sus horas (y que no has decidido dejar).
  function excursionConflicts(state) {
    return (state.eventos || []).filter(e => e.type === 'excursion' && !e.keepSessions).map(ev => {
      const blocked = excursionBlocks(state, ev);
      const sessions = Object.values(state.sessions).filter(x => x.date === ev.date && x.slot != null && x.status !== 'done' && blocked(x.date, x.slot)).sort(cmpPos);
      return { event: ev, sessions };
    }).filter(c => c.sessions.length);
  }
  // Recoloca las sesiones de un área desde una posición, saltando huecos bloqueados. Lo que no cabe en la semana va a Pendientes.
  function reflowArea(state, area, from, isBlocked) {
    const weekEnd = fridayOf(from.date);
    const list = Object.values(state.sessions).filter(x => x.area === area && x.date && x.slot != null && x.status !== 'done' && x.date <= weekEnd && cmpPos(x, from) >= 0).sort(cmpPos);
    const ids = new Set(list.map(x => x.id));
    const slots = []; let pos = { date: from.date, slot: from.slot };
    let first = true;
    while (slots.length < list.length) {
      const nx = nextAreaSlot(state, pos.date, pos.slot, area, !first, isBlocked);
      first = false;
      if (!nx || nx.date > weekEnd) break;
      const busy = Object.values(state.sessions).some(o => o.area === area && !ids.has(o.id) && o.date === nx.date && o.slot === nx.slot);
      if (!busy) slots.push(nx);
      pos = nx;
    }
    const changes = [];
    list.forEach((x, i) => {
      const old = { date: x.date, slot: x.slot };
      if (slots[i]) { x.date = slots[i].date; x.slot = slots[i].slot; } else { x.date = null; x.slot = null; }
      x.moved = true;
      if (old.date !== x.date || old.slot !== x.slot) changes.push({ id: x.id, title: x.title, area, from: old, to: x.date ? { date: x.date, slot: x.slot } : null });
    });
    return changes;
  }
  // Corre las sesiones afectadas por una excursión (cada área, desde su primera sesión de ese día).
  function moveForExcursion(state, eventId) {
    const ev = (state.eventos || []).find(e => e.id === eventId); if (!ev) return { changes: [] };
    const blocked = excursionBlocks(state, ev);
    const affected = Object.values(state.sessions).filter(x => x.date === ev.date && x.slot != null && x.status !== 'done' && blocked(x.date, x.slot)).sort(cmpPos);
    const changes = [];
    AREA_ORDER.forEach(area => {
      const firstOne = affected.find(x => x.area === area);
      if (firstOne) changes.push(...reflowArea(state, area, { date: firstOne.date, slot: firstOne.slot }, blocked));
    });
    return { changes };
  }

  // ---------- Días no lectivos con tipo y motivo ----------
  function addNoLectivo(state, from, to, tipo, motivo) {
    state.noLectivos = state.noLectivos || []; state.noLectivoInfo = state.noLectivoInfo || {};
    let d = from, n = 0; const end = to && to >= from ? to : from;
    while (d <= end && n < 400) {
      if (weekday(d) <= 5) {
        if (!state.noLectivos.includes(d)) state.noLectivos.push(d);
        state.noLectivoInfo[d] = { tipo: tipo || 'festivo', motivo: motivo || '' };
      }
      d = addDays(d, 1); n++;
    }
    state.noLectivos.sort();
  }
  function removeNoLectivo(state, date) {
    state.noLectivos = (state.noLectivos || []).filter(x => x !== date);
    if (state.noLectivoInfo) delete state.noLectivoInfo[date];
  }

  // ---------- Calendario del centro (se aplica una sola vez en cada dispositivo, sin tocar la fecha de cambios) ----------
  const SEEDS = [
    { id: 'nolectivos-2026-27-v1', days: [
      ['2027-02-08', '2027-02-08', 'libre', 'Libre disposición'],
      ['2027-02-09', '2027-02-09', 'festivo', 'Martes de Carnaval'],
      ['2027-02-10', '2027-02-10', 'libre', 'Libre disposición'],
      ['2027-03-22', '2027-03-26', 'vacaciones', 'Semana Santa'],
      ['2027-05-03', '2027-05-03', 'libre', 'Libre disposición'],
      ['2027-05-31', '2027-05-31', 'libre', 'Libre disposición']
    ] },
    { id: 'navidad-2027-v1', days: [
      ['2027-01-01', '2027-01-08', 'vacaciones', 'Vacaciones de Navidad']
    ] }
  ];
  function applySeeds(d) {
    d.seeds = d.seeds || [];
    SEEDS.forEach(seed => {
      if (d.seeds.includes(seed.id)) return;
      seed.days.forEach(([from, to, tipo, motivo]) => addNoLectivo(d, from, to, tipo, motivo));
      d.seeds.push(seed.id);
    });
    return d;
  }

  // ---------- Recordatorios ----------
  function importantList() { return { id: 'importante', name: 'IMPORTANTE', emoji: '⭐', color: 'amarillo', fixed: true, items: [] }; }
  // Pone al día datos guardados con versiones anteriores.
  function upgradeState(d) {
    const e = emptyState();
    Object.keys(e).forEach(k => { if (d[k] === undefined) d[k] = e[k]; });
    if (!Array.isArray(d.listas) || !d.listas.length) d.listas = [importantList()];
    if (!d.listas.some(l => l.id === 'importante')) d.listas.unshift(importantList());
    if (d.tareas && d.tareas.length) {
      let t = d.listas.find(l => l.id === 'tareas');
      if (!t) { t = { id: 'tareas', name: 'Tareas', emoji: '✅', color: 'azul', items: [] }; d.listas.splice(1, 0, t); }
      d.tareas.forEach(x => t.items.push({ id: x.id, text: x.text + (x.area && AREAS[x.area] ? ' (' + AREAS[x.area].short + ')' : ''), done: !!x.done, createdAt: x.createdAt || Date.now(), doneAt: x.doneAt || null }));
      d.tareas = [];
    }
    return applySeeds(d);
  }

  const api = {
    AREAS, AREA_ORDER, DEFAULT_HORARIO, DAY_NAMES, DAY_SHORT, MONTHS,
    norm, labelToArea, parseISO, toISO, todayISO, addDays, weekday, mondayOf, fridayOf, formatLong, formatShort, formatWeek, cmpPos,
    isLectivo, labelsFor, areaSlotsOnDate, weekAreaSlots, nextAreaSlot, nextFreeAreaSlot, sessionsAt, isOccupied,
    uid, clone, segsText, isSafeUrl, prettyUrl, textToSegs, linkLabel, looksLikeUrl,
    parseDocument, parseWeekLabel, blockToContent, contentHash, emptyState, importWeek,
    carryRemaining, shiftArea, moveTo, placePendiente, removeWeek,
    EVENT_TYPES, REUNION_TYPES, SPECIAL_TYPES, NOLECTIVO_TIPOS, isExamSession, eventsOn, specialsOn, excursionBlocks, excursionConflicts, reflowArea, moveForExcursion,
    addNoLectivo, removeNoLectivo, upgradeState, applySeeds
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AgendaLogic = api;
})(typeof self !== 'undefined' ? self : globalThis);
