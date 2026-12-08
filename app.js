/* Agenda docente · interfaz, Google (Drive + Docs) y guardado. */
(function () {
  'use strict';
  const L = window.AgendaLogic;
  const A = L.AREAS;

  // ---------- Configuración ----------
  const VERSION = '3.1.1';
  const CLIENT_ID = '544346515042-fhpftgvl1eoq07kq46h2hj0nevehoral.apps.googleusercontent.com';
  const REDIRECT_URI = 'https://adri-tech7.github.io/agenda-docente/';
  const SCOPES = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/documents.readonly';
  const DATA_FILE = 'agenda-docente-datos.json';
  const KEY_DATA = 'agenda.data.v1', KEY_LOCAL = 'agenda.local.v1', KEY_TOKEN = 'agenda.token.v1';

  // ---------- Estado ----------
  let data = loadData();               // se sincroniza con Drive
  let local = loadLocal();             // solo en este dispositivo (familias, ajustes de conexión)
  const ui = { view: 'hoy', date: defaultDate(), expanded: null, weekMonday: null, imp: null, syncing: false, modal: null, pim: null, month: null, reuCat: null, reuOpen: null, focusAfter: null };
  const ET = L.EVENT_TYPES;
  function et(t) { return ET[t] || ET.otro; }

  function loadData() {
    try { const d = JSON.parse(localStorage.getItem(KEY_DATA)); if (d && d.schema) return upgrade(d); } catch (e) { /* vacío */ }
    return upgrade(L.emptyState());
  }
  function upgrade(d) { return L.upgradeState(d); }
  function loadLocal() {
    try { const l = JSON.parse(localStorage.getItem(KEY_LOCAL)); if (l) return Object.assign({ familia: [] }, l); } catch (e) { /* vacío */ }
    return { familia: [], driveFileId: null, lastSyncedAt: 0, lastSync: 0, connected: false };
  }
  function saveLocal() { localStorage.setItem(KEY_LOCAL, JSON.stringify(local)); }
  function commit() { data.updatedAt = Date.now(); localStorage.setItem(KEY_DATA, JSON.stringify(data)); scheduleSync(); render(); }

  function defaultDate() {
    let d = L.todayISO();
    for (let i = 0; i < 7 && L.weekday(d) > 5; i++) d = L.addDays(d, 1);
    return d;
  }

  // ---------- Utilidades de interfaz ----------
  const $root = () => document.getElementById('app');
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function segsHtml(segs) {
    return (segs || []).map(s => {
      if (s.url && L.isSafeUrl(s.url)) return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(L.looksLikeUrl(s.t) ? L.prettyUrl(s.url) + ' ↗' : s.t) + '</a>';
      return s.b ? '<b>' + esc(s.t) + '</b>' : esc(s.t);
    }).join('');
  }
  function prettyLabel(label) {
    return String(label || '').split(' ').map(w => (w.length <= 4 && /^[A-ZÁÉÍÓÚÑ/]+$/.test(w)) || /\d/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()).join(' ');
  }
  function slotTime(i) { const s = data.horario.slots[i]; return s ? s.start.replace(/^0/, '') : ''; }
  function slotRange(i) { const s = data.horario.slots[i]; return s ? s.start.replace(/^0/, '') + '–' + s.end.replace(/^0/, '') : 'Sin hora'; }
  function posText(p) { return p ? L.formatShort(p.date) + (p.slot != null ? ' · ' + slotTime(p.slot) : ' · sin hora') : 'Pendientes'; }
  function nowMinutes() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  function toMin(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
  function currentSlot() {
    const n = nowMinutes();
    return data.horario.slots.findIndex(s => n >= toMin(s.start) && n < toMin(s.end));
  }
  let toastTimer = null;
  function toast(msg) {
    const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
  }
  function areaStyle(key) { const a = A[key]; return a ? 'background:' + a.tint + ';color:' + a.ink : ''; }
  function pendientes() { return Object.values(data.sessions).filter(s => s.date == null && s.status !== 'done'); }
  function sessionsOn(date) { return Object.values(data.sessions).filter(s => s.date === date); }

  // ---------- Google: inicio de sesión (redirección, sin ventanas emergentes) ----------
  function getToken() {
    try { const t = JSON.parse(localStorage.getItem(KEY_TOKEN)); if (t && t.exp > Date.now() + 60000) return t.value; } catch (e) { /* nada */ }
    return null;
  }
  function signIn(silent) {
    if (!navigator.onLine) { if (!silent) toast('Sin conexión a internet'); return; }
    const state = L.uid('st');
    sessionStorage.setItem('oauth_state', state);
    sessionStorage.setItem('oauth_silent', silent ? '1' : '');
    sessionStorage.setItem('oauth_return', JSON.stringify({ view: ui.view, date: ui.date, weekMonday: ui.weekMonday, imp: ui.imp && ui.imp.url ? { url: ui.imp.url } : null }));
    const p = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: 'token', scope: SCOPES, include_granted_scopes: 'true', state });
    if (silent) p.set('prompt', 'none');
    if (local.email) p.set('login_hint', local.email);
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString());
  }
  // Renueva el permiso de Google sin preguntar (si ya diste permiso antes). Como mucho, un intento cada 10 minutos.
  function trySilentReconnect() {
    if (!navigator.onLine || getToken() || !local.connected || local.needsInteractive) return false;
    if (ui.modal || ui.pim || (ui.imp && ui.imp.parsed)) return false;
    const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (typing) return false;
    const last = Number(sessionStorage.getItem('silent_at') || 0);
    if (Date.now() - last < 10 * 60 * 1000) return false;
    sessionStorage.setItem('silent_at', String(Date.now()));
    signIn(true);
    return true;
  }
  function handleRedirect() {
    if (!location.hash || location.hash.length < 3) return false;
    const h = new URLSearchParams(location.hash.slice(1));
    if (!h.has('access_token') && !h.has('error')) return false;
    history.replaceState(null, '', location.pathname + location.search);
    const expected = sessionStorage.getItem('oauth_state');
    try {
      const ret = JSON.parse(sessionStorage.getItem('oauth_return') || 'null');
      if (ret) { ui.view = ret.view || 'hoy'; ui.date = ret.date || ui.date; ui.weekMonday = ret.weekMonday || null; if (ret.imp) ui.imp = { url: ret.imp.url, mode: 'horas', pendFirst: true }; }
    } catch (e) { /* nada */ }
    const silent = sessionStorage.getItem('oauth_silent') === '1';
    sessionStorage.removeItem('oauth_silent');
    if (!expected || h.get('state') !== expected) { if (!silent) toast('No se pudo comprobar el inicio de sesión. Prueba otra vez.'); return true; }
    if (h.has('error')) {
      // En modo silencioso, Google pide que elijas cuenta o aceptes de nuevo: se hará al tocar «Conectar».
      if (silent) { local.needsInteractive = true; saveLocal(); }
      else toast('Google no ha dado permiso (' + h.get('error') + ').');
      return true;
    }
    localStorage.setItem(KEY_TOKEN, JSON.stringify({ value: h.get('access_token'), exp: Date.now() + Number(h.get('expires_in') || 3600) * 1000 }));
    local.connected = true; local.needsInteractive = false; saveLocal();
    const sc = h.get('scope') || '';
    if (!sc.includes('drive.file') || !sc.includes('documents.readonly')) toast('Falta algún permiso. Vuelve a conectar y marca todas las casillas.');
    else if (!silent) toast('Conectado con Google');
    return true;
  }
  function disconnect() {
    const t = getToken();
    localStorage.removeItem(KEY_TOKEN);
    if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }).catch(() => {});
    local.connected = false; local.driveFileId = null; local.email = null; local.needsInteractive = false; saveLocal(); render(); toast('Desconectado de Google');
  }

  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  async function gfetch(url, opts) {
    const t = getToken();
    if (!t) throw new HttpError(401, 'Sin sesión');
    const o = Object.assign({}, opts || {});
    o.headers = Object.assign({}, o.headers || {}, { Authorization: 'Bearer ' + t });
    const r = await fetch(url, o);
    if (r.status === 401) { localStorage.removeItem(KEY_TOKEN); throw new HttpError(401, 'La sesión de Google ha caducado'); }
    if (!r.ok) { let txt = ''; try { txt = (await r.json()).error.message; } catch (e) { /* nada */ } throw new HttpError(r.status, txt || ('Error ' + r.status)); }
    return r;
  }

  // ---------- Google Drive: guardar y cargar ----------
  let syncTimer = null;
  function scheduleSync() { clearTimeout(syncTimer); if (getToken()) syncTimer = setTimeout(() => sync(false), 2500); }
  function dirty() { return data.updatedAt > (local.lastSyncedAt || 0); }

  async function sync(interactive) {
    if (ui.syncing) return;
    if (!navigator.onLine) { if (interactive) toast('Sin conexión: se guardará en Drive cuando vuelva internet.'); return; }
    if (!getToken()) { if (interactive) signIn(); else renderSyncChip(); return; }
    ui.syncing = true; renderSyncChip();
    try {
      let id = local.driveFileId;
      if (id) {
        try { const m = await (await gfetch('https://www.googleapis.com/drive/v3/files/' + id + '?fields=id,trashed')).json(); if (m.trashed) id = null; }
        catch (e) { if (e.status === 404) id = null; else throw e; }
      }
      if (!id) {
        const q = encodeURIComponent("name='" + DATA_FILE + "' and trashed=false");
        const r = await (await gfetch('https://www.googleapis.com/drive/v3/files?q=' + q + '&spaces=drive&orderBy=modifiedTime%20desc&fields=files(id)')).json();
        id = r.files && r.files[0] ? r.files[0].id : null;
      }
      if (!id) {
        local.driveFileId = await createFile();
        local.lastSyncedAt = data.updatedAt;
      } else {
        local.driveFileId = id;
        let remote = null;
        try { remote = await (await gfetch('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media')).json(); } catch (e) { if (e.status) throw e; }
        const base = local.lastSyncedAt || 0;
        const remoteNewer = remote && remote.updatedAt > base;
        const localDirty = data.updatedAt > base;
        if (remote && remote.schema && remoteNewer && (!localDirty || remote.updatedAt > data.updatedAt)) {
          if (localDirty) toast('Había cambios más recientes en otro dispositivo: se ha cargado esa versión.');
          data = upgrade(remote);
          localStorage.setItem(KEY_DATA, JSON.stringify(data));
          local.lastSyncedAt = data.updatedAt;
          render();
        } else if (localDirty || !remote) {
          if (remoteNewer) toast('Se ha guardado tu versión (era la más reciente).');
          await gfetch('https://www.googleapis.com/upload/drive/v3/files/' + id + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
          local.lastSyncedAt = data.updatedAt;
        }
      }
      local.lastSync = Date.now(); local.lastError = null;
      if (!local.email) {
        try { const ab = await (await gfetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).json(); local.email = ab.user && ab.user.emailAddress || null; } catch (e) { /* no importa */ }
      }
    } catch (e) {
      local.lastError = e.message;
      if (e.status === 401) { if (interactive) signIn(); }
      else if (interactive) toast('No se pudo guardar en Drive: ' + e.message);
    } finally {
      ui.syncing = false; saveLocal(); renderSyncChip();
    }
  }
  async function createFile() {
    const b = 'agenda' + Date.now();
    const meta = { name: DATA_FILE, mimeType: 'application/json', description: 'Datos de la Agenda docente (no borrar)' };
    const body = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + b + '\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(data) + '\r\n--' + b + '--';
    const r = await (await gfetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body })).json();
    return r.id;
  }

  // ---------- Google Docs: leer el documento semanal ----------
  function docIdFrom(url) {
    const m = String(url || '').match(/\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})/) || String(url || '').trim().match(/^([a-zA-Z0-9_-]{25,})$/);
    return m ? m[1] : null;
  }
  async function fetchDoc(id) {
    try { return await (await gfetch('https://docs.googleapis.com/v1/documents/' + id)).json(); }
    catch (e) {
      if (e.status === 403) throw new Error('Tu cuenta de Google no tiene acceso a ese documento. Pide que lo compartan con tu cuenta personal o que lo pongan como «cualquier persona con el enlace».');
      if (e.status === 404) throw new Error('No encuentro ese documento. Revisa el enlace.');
      throw e;
    }
  }

  // ---------- Pintar ----------
  // Si al redibujar se pierde el foco de una casilla, su «change» guarda y pide otro dibujo: se hace al terminar.
  let rendering = false, renderAgain = false;
  function render() {
    const r = $root(); if (!r) return;
    if (rendering) { renderAgain = true; return; }
    rendering = true;
    try {
      const ae = document.activeElement;
      if (ae && r.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) ae.blur();
      const v = ui.view;
      const html = v === 'hoy' ? viewHoy() : v === 'semana' ? viewSemana() : v === 'areas' ? viewAreas() : v === 'mes' ? viewMes() : v === 'reuniones' ? viewReuniones() : v === 'recordatorios' ? viewRecordatorios() : viewMas();
      r.innerHTML = topNav() + html;
      if (ui.focusAfter) { const f = document.getElementById(ui.focusAfter); ui.focusAfter = null; if (f) f.focus(); }
      renderSyncChip();
      renderPim();
    } finally { rendering = false; }
    if (renderAgain) { renderAgain = false; render(); }
  }

  const NAV = [['hoy', 'Hoy'], ['semana', 'Semana'], ['mes', 'Mes'], ['areas', 'Áreas'], ['reuniones', 'Reuniones'], ['recordatorios', 'Recordatorios'], ['mas', 'Más']];
  function topNav() {
    return '<header class="appbar"><div class="appbar-in"><nav class="tabs main-tabs" aria-label="Secciones">' +
      NAV.map(([v, label]) => '<button data-action="nav" data-view="' + v + '"' + (ui.view === v ? ' aria-current="page"' : '') + '>' + label + '</button>').join('') +
      '</nav>' + syncChipHtml() + '</div></header>';
  }
  function syncChipHtml() {
    let cls = '', txt = '';
    if (ui.syncing) { cls = 'pending'; txt = 'Guardando en Drive…'; }
    else if (!getToken()) { cls = dirty() ? 'pending' : ''; txt = local.connected ? (local.needsInteractive ? 'Toca para volver a conectar con Google' : dirty() ? 'Cambios sin guardar en Drive · Sincronizar' : 'Toca para sincronizar con Drive') : 'Sin conectar a Google · Conectar'; }
    else if (dirty()) { cls = 'pending'; txt = 'Cambios pendientes de guardar'; }
    else { cls = 'ok'; txt = local.lastSync ? 'Guardado en Drive · ' + new Date(local.lastSync).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : 'Conectado a Drive'; }
    return '<button class="sync ' + cls + '" data-action="g-sync" id="sync-chip"><span class="d"></span>' + esc(txt) + '</button>';
  }
  function renderSyncChip() { const c = document.getElementById('sync-chip'); if (c) c.outerHTML = syncChipHtml(); }

  // ----- Hoy -----
  function focusSlot(date) {
    if (ui.expanded && ui.expanded.date === date) return ui.expanded.key;
    const labels = L.labelsFor(data.horario, date);
    const has = i => L.labelToArea(labels[i]) || L.sessionsAt(data, date, i).length;
    if (date === L.todayISO()) {
      const c = currentSlot();
      if (c >= 0 && has(c)) return String(c);
      const n = nowMinutes();
      const next = data.horario.slots.findIndex((s, i) => toMin(s.start) >= n && has(i));
      if (next >= 0) return String(next);
    }
    const firstPending = labels.findIndex((l, i) => L.sessionsAt(data, date, i).some(s => s.status !== 'done'));
    if (firstPending >= 0) return String(firstPending);
    const first = labels.findIndex((l, i) => has(i));
    return first >= 0 ? String(first) : null;
  }

  function viewHoy() {
    const date = ui.date, today = L.todayISO(), isToday = date === today;
    const h = new Date().getHours();
    const greet = isToday ? (h < 14 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches') : 'Mi día';
    const lectivo = L.isLectivo(data, date);
    const focus = lectivo ? focusSlot(date) : null;
    const pimTarget = lectivo ? pimTargetFor(date, focus) : null;

    let main = '<header class="topbar"><div><div class="eyebrow">' + esc(L.formatLong(date)) + (isToday ? ' · hoy' : '') + '</div><h1 class="h1">' + greet + '</h1></div>' +
      '<div class="row"><button class="btn icon" data-action="day-prev" aria-label="Día anterior">‹</button>' +
      (isToday ? '' : '<button class="btn" data-action="day-today">Hoy</button>') +
      '<input type="date" class="btn" style="padding:0 8px" value="' + date + '" data-change="day-pick" aria-label="Elegir fecha">' +
      '<button class="btn icon" data-action="day-next" aria-label="Día siguiente">›</button>' +
      '<button class="btn" data-action="note-add" data-date="' + date + '">Nota rápida</button>' +
      (pimTarget ? '<button class="btn primary" data-action="pim-open" data-sid="' + pimTarget + '">Proyectar en la PIM</button>' : '') +
      '</div></header>';

    main += bannersHtml(date) + excursionBanners(date, date);
    const sp = lectivo ? L.specialsOn(data, date) : [];
    if (sp.length) main += '<div class="special-band">' + sp.map(x => specialChip(x, true)).join('') + '</div>';

    if (!Object.keys(data.sessions).length && !Object.keys(data.weeks).length) {
      main += '<section class="card"><h2>Bienvenido a tu agenda</h2><p class="small muted" style="margin:0">Tu horario ya está puesto. Para llenarla, conecta tu cuenta de Google y carga el documento de la semana desde <b>Más › Semana nueva</b>. También puedes añadir sesiones a mano tocando cualquier hora.</p><div class="row"><button class="btn primary" data-action="go-import">Cargar la semana</button>' + (getToken() ? '' : '<button class="btn" data-action="g-connect">Conectar con Google</button>') + '</div></section>';
    }

    if (!lectivo) {
      main += '<section class="card"><h2>' + (L.weekday(date) > 5 ? 'Fin de semana' : 'Día no lectivo') + '</h2><p class="small muted" style="margin:0">No hay clases este día.</p></section>';
    } else {
      main += '<div class="timeline">';
      const noHour = sessionsOn(date).filter(s => s.slot == null);
      noHour.forEach(s => {
        const key = 'n:' + s.id;
        main += '<div class="slot"><div class="slot-time">—</div>' + (focus === key ? '<div class="grow">' + sessionCard(s, null, false) + '</div>' : rowHtml(key, A[s.area], s.title + ' (sin hora)', [s])) + '</div>';
      });
      const labels = L.labelsFor(data.horario, date);
      const cur = isToday ? currentSlot() : -1;
      const nowMin = nowMinutes();
      labels.forEach((label, i) => {
        const area = L.labelToArea(label);
        const sess = L.sessionsAt(data, date, i);
        const past = isToday && data.horario.slots[i] && toMin(data.horario.slots[i].end) <= nowMin;
        main += '<div class="slot"><div class="slot-time' + (past ? ' past' : '') + '">' + slotTime(i) + '</div>';
        if (!area && !sess.length) {
          main += '<div class="slot-row plain"><span class="dot"></span><span class="slot-area muted">' + esc(prettyLabel(label)) + '</span><span class="slot-title"></span></div>';
        } else if (focus === String(i)) {
          main += '<div class="grow">' + (sess.length ? sess.map(s => sessionCard(s, i, i === cur)).join('') : emptyCard(date, i, area, i === cur)) + '</div>';
        } else {
          const title = sess.length ? sess.map(s => s.title).join(' · ') : (area ? 'Sin planificar' : prettyLabel(label));
          main += rowHtml(String(i), area ? A[area] : (sess[0] ? A[sess[0].area] : null), title, sess, label);
        }
        main += '</div>';
      });
      main += '</div>';
    }

    const side = importantCard() + calendarCard(date) + notesCard(date) + comingCard(date);
    return '<div class="layout"><main class="main">' + main + '</main><aside class="side">' + side + '</aside></div>';
  }

  function rowHtml(key, area, title, sess, rawLabel) {
    const total = sess.reduce((n, s) => n + s.tasks.length, 0), done = sess.reduce((n, s) => n + s.tasks.filter(t => t.done).length, 0);
    const allDone = sess.length && sess.every(s => s.status === 'done');
    const meta = allDone ? '<span class="slot-meta done">Hecha ✓</span>' : total ? '<span class="slot-meta">' + done + '/' + total + '</span>' : '';
    const name = area ? area.name : prettyLabel(rawLabel || '');
    return '<button class="slot-row" data-action="expand" data-key="' + esc(key) + '"><span class="dot" style="background:' + (area ? area.dot : '#A8A29E') + '"></span><span class="slot-area" style="color:' + (area ? area.ink : 'var(--muted)') + '">' + esc(name) + '</span><span class="slot-title' + (allDone ? ' muted' : '') + '">' + esc(title) + '</span>' + meta + '</button>';
  }

  function emptyCard(date, slot, area, isNow) {
    return '<section class="session" style="border-style:dashed;border-color:var(--line-2)"><div class="session-head">' + (isNow ? '<span class="tag-now">Ahora · ' + slotRange(slot) + '</span>' : '<span class="tag-time">' + slotRange(slot) + '</span>') +
      '<span class="area-name" style="color:' + (area ? A[area].ink : 'inherit') + '">' + (area ? A[area].name : '') + '</span></div>' +
      '<p class="small muted" style="margin:0">No hay nada planificado en esta hora.</p><div class="row"><button class="btn" data-action="sess-new" data-date="' + date + '" data-slot="' + slot + '" data-area="' + (area || '') + '">+ Añadir sesión</button>' +
      (pendientes().some(p => p.area === area) ? '<button class="btn" data-action="pend-here" data-date="' + date + '" data-slot="' + slot + '" data-area="' + area + '">Traer una pendiente</button>' : '') + '</div></section>';
  }

  function sessionCard(s, slot, isNow) {
    const a = A[s.area];
    const done = s.status === 'done';
    const nDone = s.tasks.filter(t => t.done).length;
    let h = '<section class="session' + (done ? ' done' : '') + '"><div class="session-head">' +
      (isNow ? '<span class="tag-now">Ahora · ' + slotRange(slot) + '</span>' : '<span class="tag-time">' + (s.date ? L.formatShort(s.date) + ' · ' : '') + slotRange(s.slot) + '</span>') +
      '<span class="area-name grow" style="color:' + a.ink + '">' + a.name + (s.source === 'doc' ? ' · del documento' : '') + '</span>' +
      (done ? '<button class="btn small" data-action="sess-undo" data-sid="' + s.id + '">Deshacer «hecha»</button>' : '<button class="btn small primary" data-action="sess-done" data-sid="' + s.id + '">Hecha</button>') +
      '<button class="btn small" data-action="sess-postpone" data-sid="' + s.id + '">Posponer…</button>' +
      '<button class="btn small" data-action="sess-edit" data-sid="' + s.id + '">Editar</button>' +
      '<button class="btn small" data-action="pim-open" data-sid="' + s.id + '" aria-label="Proyectar esta sesión en la PIM">PIM</button>' +
      '</div>';
    if (s.carriedFrom) h += '<div><span class="chip">Viene de ' + esc(s.carriedFrom.date ? L.formatShort(s.carriedFrom.date) : 'otra sesión') + '</span></div>';
    if (s.docChanged) h += '<div class="banner"><span class="grow">El documento ha cambiado en esta sesión y tú la habías editado.</span><button class="btn small" data-action="doc-accept" data-sid="' + s.id + '">Usar la del documento</button><button class="btn small" data-action="doc-keep" data-sid="' + s.id + '">Mantener la mía</button></div>';
    h += '<h2>' + esc(s.title) + '</h2><div class="cols"><div><div class="label">Tareas' + (s.tasks.length ? ' · ' + nDone + '/' + s.tasks.length : '') + '</div>';
    if (!s.tasks.length) h += '<div class="empty">Sin tareas. Puedes añadirlas en «Editar».</div>';
    s.tasks.forEach(t => {
      h += '<label class="task' + (t.done ? ' done' : '') + '"><input type="checkbox" data-change="task" data-sid="' + s.id + '" data-tid="' + t.id + '"' + (t.done ? ' checked' : '') + '><span class="task-text">' + segsHtml(t.segs) + '</span></label>';
    });
    h += '</div>';
    if (s.links && s.links.length) {
      h += '<div><div class="label">Enlaces</div>' + s.links.map(l => '<a class="linkbtn" style="' + areaStyle(s.area) + '" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.text) + ' <span aria-hidden="true">↗</span></a>').join('') + '</div>';
    }
    h += '</div>';
    if (s.adapt) {
      h += '<div class="adapt"><div class="label" style="color:var(--adapt-ink)">Adaptación · mientras tanto</div>' + s.adapt.items.filter(i => !(s.adapt.links && s.adapt.links.length && i.segs.every(x => x.url || !x.t.trim()))).map(i => '<div class="task-text">' + segsHtml(i.segs) + '</div>').join('') +
        (s.adapt.links && s.adapt.links.length ? '<div class="adapt-links">' + s.adapt.links.map(l => '<a class="linkbtn" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.text) + ' <span aria-hidden="true">↗</span></a>').join('') + '</div>' : '') + '</div>';
    }
    if (s.notes) h += '<div class="note"><span class="src">Notas</span>' + esc(s.notes) + '</div>';
    return h + '</section>';
  }

  function bannersHtml(date) {
    let h = '';
    const pend = pendientes();
    if (pend.length) h += '<div class="banner"><span class="grow"><b>' + pend.length + (pend.length === 1 ? ' sesión pendiente' : ' sesiones pendientes') + '</b> sin hora asignada.</span><button class="btn small" data-action="go-pend">Ver pendientes</button></div>';
    const changed = Object.values(data.sessions).filter(s => s.docChanged && s.date === date);
    if (changed.length) h += '<div class="banner"><span class="grow">El documento ha cambiado en ' + changed.length + (changed.length === 1 ? ' sesión' : ' sesiones') + ' de este día que tú habías editado.</span></div>';
    return h;
  }

  function eventsFor(date) {
    const shared = data.eventos.filter(e => e.date === date);
    const fam = (local.familia || []).filter(e => e.date === date);
    return shared.concat(fam).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  }
  function specialChip(x, big) {
    const t = et(x.type);
    return '<button class="schip' + (big ? ' big' : '') + '" style="background:' + t.tint + ';color:' + t.ink + '" data-action="' + (x.kind === 'event' ? 'evento-edit' : 'open-session') + '" data-id="' + x.id + '"><span aria-hidden="true">' + t.icon + '</span> ' + esc((x.time ? x.time.replace(/^0/, '') + ' · ' : '') + x.title) + '</button>';
  }
  function excursionBanners(from, to) {
    return L.excursionConflicts(data).filter(c => c.event.date >= from && c.event.date <= to).map(c => {
      const areas = [...new Set(c.sessions.map(x => A[x.area].short))].join(', ');
      return '<div class="banner exc"><span class="grow">🚌 <b>' + esc(c.event.title || 'Excursión') + '</b> el ' + esc(L.formatLong(c.event.date)) + (c.event.time && c.event.endTime ? ' (' + esc(c.event.time + '–' + c.event.endTime) + ')' : '') +
        ': tienes ' + c.sessions.length + (c.sessions.length === 1 ? ' sesión planificada' : ' sesiones planificadas') + ' a esa hora (' + esc(areas) + '). ¿Las desplazo?</span>' +
        '<button class="btn small primary" data-action="exc-move" data-id="' + c.event.id + '">Correr esas sesiones</button><button class="btn small" data-action="exc-keep" data-id="' + c.event.id + '">Dejarlas como están</button></div>';
    }).join('');
  }
  function eventHtml(e, withDate) {
    const t = et(e.type);
    const notes = e.notes ? (e.notes.length > 140 ? e.notes.slice(0, 138) + '…' : e.notes) : '';
    return '<div class="event"><span class="ev-ico" aria-hidden="true">' + t.icon + '</span><b>' + esc(e.time ? e.time.replace(/^0/, '') : '—') + '</b><div class="grow"><div class="event-title">' + esc(e.title || t.label) + (t.private ? ' <span class="lock">solo en este dispositivo</span>' : '') + '</div>' +
      '<div class="small muted">' + esc([withDate ? L.formatShort(e.date) : '', e.title && e.title !== t.label ? t.label : '', e.place].filter(Boolean).join(' · ')) + '</div>' +
      (notes ? '<div class="note">' + esc(notes) + '</div>' : '') + '</div>' +
      '<button class="btn small ghost" data-action="evento-edit" data-id="' + e.id + '">Abrir</button></div>';
  }
  function calendarCard(date) {
    const ev = eventsFor(date);
    return '<section class="card"><div class="card-head"><h2>En el calendario</h2><button class="btn small" data-action="evento-add" data-date="' + date + '">+ Evento</button></div>' +
      (ev.length ? ev.map(e => eventHtml(e, false)).join('') : '<div class="empty">Nada este día.</div>') + '</section>';
  }
  function notesCard(date) {
    const notes = data.notes[date] || [];
    if (!notes.length) return '';
    return '<section class="card"><div class="card-head"><h2>Notas del día</h2><button class="btn small" data-action="note-add" data-date="' + date + '">+ Nota</button></div>' +
      notes.map(n => '<div class="row" style="align-items:flex-start;flex-wrap:nowrap"><div class="note grow">' + (n.source === 'doc' ? '<span class="src">Documento</span>' : '') + segsHtml(n.segs) + '</div>' +
        (n.source !== 'doc' ? '<button class="btn small ghost" data-action="note-del" data-date="' + date + '" data-id="' + n.id + '" aria-label="Borrar nota">✕</button>' : '') + '</div>').join('') + '</section>';
  }
  function importantCard() {
    const l = data.listas.find(x => x.id === 'importante');
    const items = l.items.filter(i => !i.done || (Date.now() - (i.doneAt || 0)) < 12 * 3600 * 1000);
    return '<section class="card rec-importante"><div class="card-head"><h2>⭐ Importante</h2><button class="btn small ghost" data-action="nav" data-view="recordatorios">Ver todo</button></div>' +
      (items.length ? items.map(i => recItemHtml(l, i)).join('') : '<div class="empty">Nada por ahora.</div>') +
      '<div class="row" style="flex-wrap:nowrap"><input class="rec-input" id="rec-in-importante" placeholder="Añadir algo importante…" data-enter="rec-add" data-list="importante" aria-label="Nuevo recordatorio importante"><button class="btn small" data-action="rec-add" data-list="importante">Añadir</button></div></section>';
  }
  function comingCard(date) {
    const end = L.addDays(date, 14);
    const all = data.eventos.concat(local.familia || []).filter(e => e.date > date && e.date <= end).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 6);
    if (!all.length) return '';
    return '<section class="card"><h2>Lo que viene</h2>' + all.map(e => '<div class="small"><span aria-hidden="true">' + et(e.type).icon + '</span> <b>' + esc(L.formatShort(e.date) + (e.time ? ' · ' + e.time.replace(/^0/, '') : '')) + '</b> ' + esc(e.title || et(e.type).label) + '</div>').join('') + '</section>';
  }

  // ----- Semana -----
  function viewSemana() {
    const monday = ui.weekMonday || L.mondayOf(ui.date);
    const wk = data.weeks[monday];
    const today = L.todayISO();
    let h = '<div class="layout"><div class="full"><header class="topbar"><div><div class="eyebrow">Semana</div><h1 class="h1">' + esc(L.formatWeek(monday)) + '</h1></div>' +
      '</header>';
    h += '<div class="row"><button class="btn icon" data-action="week-prev" aria-label="Semana anterior">‹</button><button class="btn" data-action="week-this">Esta semana</button><button class="btn icon" data-action="week-next" aria-label="Semana siguiente">›</button><span class="grow"></span>' +
      (wk && wk.docId ? '<button class="btn" data-action="week-refresh" data-monday="' + monday + '">Actualizar desde el documento</button>' : '') +
      '<button class="btn primary" data-action="go-import">Cargar semana nueva</button></div>';
    const hasWeek = wk || Object.values(data.sessions).some(x => x.date && x.date >= monday && x.date <= L.addDays(monday, 4));
    if (wk) {
      h += '<div class="small muted">' + (wk.docUrl ? 'Del documento <a href="' + esc(wk.docUrl) + '" target="_blank" rel="noopener">' + esc(wk.title || wk.weekLabel || 'de la semana') + '</a> · ' : '') + 'cargado ' + new Date(wk.importedAt).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '</div>';
      if (wk.recursos && wk.recursos.length) h += '<div class="row"><span class="label">Recursos de la semana</span>' + wk.recursos.map(r => '<a class="btn small" href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.text) + ' ↗</a>').join('') + '</div>';
    }
    h += bannersHtml(null) + excursionBanners(monday, L.addDays(monday, 4));
    h += '<div class="week-wrap"><div class="week"><div></div>';
    const specials = [];
    for (let k = 0; k < 5; k++) {
      const d = L.addDays(monday, k);
      const off = !L.isLectivo(data, d);
      const sp = off ? [] : L.specialsOn(data, d); specials.push(sp);
      const info = off && data.noLectivoInfo && data.noLectivoInfo[d];
      h += '<div class="hd' + (d === today ? ' today' : '') + (off ? ' off' : '') + (sp.length ? ' special' : '') + '">' + esc(L.DAY_NAMES[k + 1].charAt(0).toUpperCase() + L.DAY_NAMES[k + 1].slice(1)) + ' <span style="font-weight:400">' + L.parseISO(d).getDate() + '</span>' + (off ? ' · ' + esc(info ? (info.motivo || L.NOLECTIVO_TIPOS[info.tipo] || 'no lectivo') : 'no lectivo') : '') + '</div>';
    }
    if (specials.some(x => x.length)) {
      h += '<div class="tm" style="padding-top:6px">★</div>';
      specials.forEach(sp => { h += '<div class="band">' + sp.map(x => specialChip(x, false)).join('') + '</div>'; });
    }
    data.horario.slots.forEach((sl, i) => {
      h += '<div class="tm">' + slotTime(i) + '</div>';
      for (let k = 0; k < 5; k++) {
        const d = L.addDays(monday, k);
        const label = (data.horario.days[k + 1] || [])[i] || '';
        const area = L.labelToArea(label);
        const sess = L.sessionsAt(data, d, i);
        if (!L.isLectivo(data, d)) { h += '<div class="cell other"></div>'; continue; }
        if (!area && !sess.length) { h += '<div class="cell other"><span class="lab">' + esc(prettyLabel(label)) + '</span></div>'; continue; }
        const st = area ? areaStyle(area) : '';
        h += '<button class="cell" style="' + st + '" data-action="cell-open" data-date="' + d + '" data-slot="' + i + '"><span class="lab">' + esc(area ? A[area].short : prettyLabel(label)) + '</span>' +
          (sess.length ? sess.map(s => '<span class="st' + (s.status === 'done' ? ' done' : '') + '">' + esc(s.title) + '</span>').join('') : '<span class="muted small">—</span>') + '</button>';
      }
    });
    h += '</div></div>';
    const noHour = Object.values(data.sessions).filter(s => s.date && s.slot == null && s.date >= monday && s.date <= L.addDays(monday, 4));
    if (hasWeek) h += '<div class="row" style="justify-content:flex-end"><button class="btn small danger" data-action="week-delete" data-monday="' + monday + '">Quitar esta semana de la agenda</button></div>';
    if (noHour.length) h += '<section class="card"><h2>Sin hora esta semana</h2>' + noHour.map(s => '<div class="row"><span class="chip" style="' + areaStyle(s.area) + '">' + A[s.area].short + '</span><span class="grow">' + esc(L.formatShort(s.date) + ' · ' + s.title) + '</span><button class="btn small" data-action="sess-postpone" data-sid="' + s.id + '">Mover…</button></div>').join('') + '</section>';
    return h + '</div></div>';
  }

  // ----- Por áreas -----
  function viewAreas() {
    const monday = ui.weekMonday || L.mondayOf(ui.date), friday = L.addDays(monday, 4);
    const info = (data.areaInfo && data.areaInfo[monday]) || {};
    let h = '<div class="layout"><div class="full"><header class="topbar"><div><div class="eyebrow">Por áreas</div><h1 class="h1">' + esc(L.formatWeek(monday)) + '</h1></div>' +
      '</header>';
    h += '<div class="row"><button class="btn icon" data-action="week-prev" aria-label="Semana anterior">‹</button><button class="btn" data-action="week-this">Esta semana</button><button class="btn icon" data-action="week-next" aria-label="Semana siguiente">›</button></div>';
    h += '<div class="areas-grid">';
    L.AREA_ORDER.forEach(ak => {
      const a = A[ak];
      const list = Object.values(data.sessions).filter(x => x.area === ak && x.date && x.date >= monday && x.date <= friday).sort(L.cmpPos);
      const done = list.filter(x => x.status === 'done').length;
      const pend = pendientes().filter(x => x.area === ak);
      const it = info[ak] || {};
      const pct = list.length ? Math.round(done / list.length * 100) : 0;
      h += '<article class="area-card"><div class="area-head" style="background:' + a.tint + '">' +
        '<h2 style="color:' + a.ink + '">' + a.name + '</h2>' +
        '<label class="field" style="color:' + a.ink + '">Unidad o tema<input value="' + esc(it.unidad || '') + '" placeholder="Por ejemplo: U4 · Las fracciones" data-change="area-unidad" data-area="' + ak + '" data-monday="' + monday + '"></label>' +
        '<div class="row" style="flex-wrap:nowrap"><div class="bar"><div style="width:' + pct + '%;background:' + a.ink + '"></div></div><span class="small" style="font-weight:700;color:var(--nav-ink);white-space:nowrap">' + done + ' de ' + list.length + ' hechas</span></div></div>';
      h += '<div class="area-list">';
      if (!list.length) h += '<div class="empty" style="padding:10px 0">Nada planificado esta semana.</div>';
      list.forEach(x => {
        const nT = x.tasks.length, nD = x.tasks.filter(t => t.done).length;
        h += '<div class="area-item"><button class="area-day" data-action="cell-open" data-date="' + x.date + '" data-slot="' + (x.slot == null ? '' : x.slot) + '" data-sid="' + x.id + '">' + esc(L.formatShort(x.date)) + '<br><span>' + (x.slot != null ? slotTime(x.slot) : '—') + '</span></button>' +
          '<div class="grow"><button class="area-title' + (x.status === 'done' ? ' done' : '') + '" data-action="cell-open" data-date="' + x.date + '" data-slot="' + (x.slot == null ? '' : x.slot) + '" data-sid="' + x.id + '">' + esc(x.title) + '</button>' +
          (nT ? '<div class="small muted">' + nD + '/' + nT + ' tareas' + (x.adapt ? ' · con adaptación' : '') + '</div>' : (x.adapt ? '<div class="small muted">Con adaptación</div>' : '')) +
          (x.links.length ? '<div class="row" style="gap:4px;margin-top:4px">' + x.links.map(l => '<a class="area-link" style="background:' + a.tint + ';color:' + a.ink + '" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.text) + ' ↗</a>').join('') + '</div>' : '') +
          '</div></div>';
      });
      if (pend.length) h += '<div class="area-pend"><div class="label">Pendientes</div>' + pend.map(x => '<div class="row" style="flex-wrap:nowrap"><span class="grow small">' + esc(x.title) + '</span><button class="btn small" data-action="pend-place" data-sid="' + x.id + '">Colocar</button></div>').join('') + '</div>';
      h += '</div><div class="area-obs"><label class="field">Observaciones de ' + a.short + ' esta semana<textarea rows="3" placeholder="Qué repasar, cómo va el grupo… (sin nombres)" data-change="area-obs" data-area="' + ak + '" data-monday="' + monday + '">' + esc(it.obs || '') + '</textarea></label></div></article>';
    });
    return h + '</div></div></div>';
  }

  // ----- Mes -----
  const MONTHS_CAP = L.MONTHS.map(m => m.charAt(0).toUpperCase() + m.slice(1));
  function viewMes() {
    const first = ui.month || (L.todayISO().slice(0, 8) + '01');
    const d0 = L.parseISO(first);
    const lastDay = L.toISO(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
    const start = L.mondayOf(first), end = L.addDays(L.mondayOf(lastDay), 6);
    const today = L.todayISO();
    let h = '<div class="layout"><div class="full"><header class="topbar"><div><div class="eyebrow">Calendario del cole</div><h1 class="h1">' + MONTHS_CAP[d0.getMonth()] + ' ' + d0.getFullYear() + '</h1></div></header>';
    h += '<div class="row"><button class="btn icon" data-action="mes-prev" aria-label="Mes anterior">‹</button><button class="btn" data-action="mes-this">Este mes</button><button class="btn icon" data-action="mes-next" aria-label="Mes siguiente">›</button><span class="grow"></span>' +
      '<button class="btn primary" data-action="evento-add" data-date="' + (today.slice(0, 7) === first.slice(0, 7) ? today : first) + '" data-type="evento">+ Añadir</button></div>';
    h += '<div class="legend">' + L.SPECIAL_TYPES.map(t => '<span class="schip" style="background:' + et(t).tint + ';color:' + et(t).ink + '">' + et(t).icon + ' ' + et(t).short + '</span>').join('') + '<span class="schip nolect">No lectivo</span></div>';
    h += '<div class="week-wrap"><div class="month">' + ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((n, i) => '<div class="mh' + (i > 4 ? ' we' : '') + '">' + n + '</div>').join('');
    for (let d = start; d <= end; d = L.addDays(d, 1)) {
      const wd = L.weekday(d), inMonth = d.slice(0, 7) === first.slice(0, 7);
      const off = wd <= 5 && !L.isLectivo(data, d);
      const info = off && data.noLectivoInfo ? data.noLectivoInfo[d] : null;
      const sp = L.specialsOn(data, d);
      const cls = 'mday' + (wd > 5 ? ' we' : '') + (inMonth ? '' : ' out') + (off ? ' off' : '') + (d === today ? ' today' : '');
      h += '<button class="' + cls + '" data-action="mes-day" data-date="' + d + '"><span class="mnum">' + L.parseISO(d).getDate() + '</span>' +
        (off ? '<span class="moff">' + esc(info ? (info.motivo || L.NOLECTIVO_TIPOS[info.tipo]) : 'No lectivo') + '</span>' : '') +
        sp.slice(0, 4).map(x => '<span class="mchip" style="background:' + et(x.type).tint + ';color:' + et(x.type).ink + '">' + et(x.type).icon + ' ' + esc(x.title) + '</span>').join('') +
        (sp.length > 4 ? '<span class="small muted">+' + (sp.length - 4) + ' más</span>' : '') + '</button>';
    }
    return h + '</div></div></div></div>';
  }
  function mesDayModal(date) {
    ui.modal = { type: 'mesday', date };
    const sp = L.specialsOn(data, date);
    const info = !L.isLectivo(data, date) && L.weekday(date) <= 5 ? (data.noLectivoInfo || {})[date] || { tipo: 'otro' } : null;
    let h = '<h2>' + esc(L.formatLong(date).replace(/^./, c => c.toUpperCase())) + '</h2>';
    if (info) h += '<div class="banner"><span class="grow"><b>' + esc(L.NOLECTIVO_TIPOS[info.tipo] || 'No lectivo') + '</b>' + (info.motivo ? ' · ' + esc(info.motivo) : '') + '</span></div>';
    h += sp.length ? sp.map(x => '<div class="row">' + specialChip(x, true) + '</div>').join('') : '<div class="empty">Nada especial este día.</div>';
    h += '<div class="modal-foot"><button class="btn" data-action="go-day" data-date="' + date + '">Ver Mi día</button><div class="row"><button class="btn" data-action="modal-close">Cerrar</button><button class="btn primary" data-action="evento-add" data-date="' + date + '" data-type="evento">+ Añadir aquí</button></div></div>';
    openModal(h);
  }

  // ----- Reuniones -----
  function meetingsOf(type) {
    const src = type === 'familia' ? (local.familia || []) : data.eventos;
    return src.filter(e => e.type === type).sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
  }
  function viewReuniones() {
    if (ui.reuOpen) { const e = findEvent(ui.reuOpen); if (e) return meetingDetail(e); ui.reuOpen = null; }
    if (ui.reuCat) return meetingMosaic(ui.reuCat);
    let h = '<div class="layout"><div class="full"><header class="topbar"><div><div class="eyebrow">Reuniones</div><h1 class="h1">¿Qué reunión buscas?</h1></div></header><div class="reu-grid">';
    L.REUNION_TYPES.forEach(t => {
      const m = meetingsOf(t), info = et(t);
      h += '<button class="reu-cat" style="background:' + info.tint + ';color:' + info.ink + '" data-action="reu-cat" data-type="' + t + '"><span class="reu-emoji" aria-hidden="true">' + info.emoji + '</span>' +
        (info.badge ? '<span class="reu-badge" style="border-color:' + info.ink + '">' + info.badge + '</span>' : '') +
        '<span class="reu-name">' + esc(info.label.replace('Reunión de ', 'Reuniones de ').replace('Reunión con familia', 'Reuniones con familias').replace(/^Claustro$/, 'Claustros')) + '</span>' +
        '<span class="reu-count">' + (m.length ? m.length + (m.length === 1 ? ' reunión' : ' reuniones') + ' · última el ' + esc(L.formatShort(m[0].date)) : 'Todavía ninguna') + '</span>' +
        (info.private ? '<span class="lock" style="align-self:center">solo en este dispositivo</span>' : '') + '</button>';
    });
    return h + '</div></div></div>';
  }
  function meetingMosaic(t) {
    const info = et(t), list = meetingsOf(t);
    let h = '<div class="layout"><div class="full"><header class="topbar"><div><button class="btn small ghost" style="padding:0" data-action="reu-back">‹ Reuniones</button><h1 class="h1"><span aria-hidden="true">' + info.emoji + '</span> ' + esc(info.label.replace('Reunión de ', 'Reuniones de ').replace('Reunión con familia', 'Reuniones con familias').replace(/^Claustro$/, 'Claustros')) + '</h1>' +
      (info.badge ? '<span class="reu-badge" style="border-color:' + info.ink + ';color:' + info.ink + '">' + info.badge + '</span>' : '') + '</div></header>';
    if (info.private) h += '<div class="banner"><span class="grow">Estas reuniones se guardan <b>solo en este dispositivo</b>. No se suben a Drive. No pongas datos que no necesites.</span></div>';
    h += '<div class="mosaic"><button class="tile-new" style="border-color:' + info.ink + ';color:' + info.ink + '" data-action="reu-new" data-type="' + t + '"><span>+</span>Nueva reunión</button>';
    list.forEach(e => {
      const d = L.parseISO(e.date);
      const snippet = (e.notes || '').trim();
      h += '<button class="tile" data-action="reu-open" data-id="' + e.id + '"><div class="tile-date" style="background:' + info.tint + ';color:' + info.ink + '"><b>' + d.getDate() + '</b><span>' + L.MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear() + '</span><span>' + L.DAY_NAMES[L.weekday(e.date)] + (e.time ? ' · ' + e.time.replace(/^0/, '') : '') + '</span></div>' +
        '<div class="tile-body"><b>' + esc(e.title || info.label) + '</b>' + (e.place ? '<span class="small muted">' + esc(e.place) + '</span>' : '') +
        '<span class="tile-notes">' + (snippet ? esc(snippet.slice(0, 220)) : '<i class="muted">Sin notas todavía</i>') + '</span></div></button>';
    });
    if (!list.length) h += '<div class="empty" style="align-self:center">Pulsa «+» para añadir la primera.</div>';
    return h + '</div></div></div>';
  }
  function meetingDetail(e) {
    const info = et(e.type);
    let h = '<div class="layout"><div class="full" style="max-width:900px;margin:0 auto"><header class="topbar"><div><button class="btn small ghost" style="padding:0" data-action="reu-cat" data-type="' + e.type + '">‹ ' + esc(info.label.replace('Reunión de ', 'Reuniones de ').replace('Reunión con familia', 'Reuniones con familias').replace(/^Claustro$/, 'Claustros')) + '</button>' +
      '<h1 class="h1"><span aria-hidden="true">' + info.icon + '</span> ' + esc(e.title || info.label) + '</h1><div class="eyebrow">' + esc(L.formatLong(e.date)) + (e.time ? ' · ' + esc(e.time.replace(/^0/, '')) : '') + '</div></div></header>';
    if (info.private) h += '<div class="banner"><span class="grow">Solo en este dispositivo: no se sube a Drive.</span></div>';
    h += '<section class="card"><div class="row"><label class="field">Día<input type="date" value="' + esc(e.date) + '" data-change="reu-field" data-field="date" data-id="' + e.id + '"></label>' +
      '<label class="field">Hora<input type="time" value="' + esc(e.time || '') + '" data-change="reu-field" data-field="time" data-id="' + e.id + '"></label>' +
      '<label class="field grow">Título<input value="' + esc(e.title || '') + '" placeholder="' + esc(info.label) + '" data-change="reu-field" data-field="title" data-id="' + e.id + '"></label>' +
      '<label class="field grow">Lugar<input value="' + esc(e.place || '') + '" data-change="reu-field" data-field="place" data-id="' + e.id + '"></label></div>' +
      '<label class="field">Notas de la reunión<textarea class="meeting-notes" rows="16" placeholder="Orden del día, acuerdos, tareas…" data-change="reu-field" data-field="notes" data-id="' + e.id + '">' + esc(e.notes || '') + '</textarea></label>' +
      '<div class="modal-foot"><button class="btn danger" data-action="reu-del" data-id="' + e.id + '">Borrar reunión</button><span class="small muted">Se guarda solo al salir de cada casilla.</span></div></section>';
    return h + '</div></div>';
  }

  // ----- Recordatorios -----
  const LIST_COLORS = {
    amarillo: { bg: '#FFF8DB', line: '#F3E2A0', ink: '#7A5A00' }, azul: { bg: '#EAF0FE', line: '#C9D6FB', ink: '#1E40AF' },
    verde: { bg: '#EAF7EE', line: '#C7E8D1', ink: '#166534' }, rosa: { bg: '#FDF2F8', line: '#F5CFE3', ink: '#9D174D' },
    lila: { bg: '#F1EEFB', line: '#DAD2F5', ink: '#5B21B6' }, naranja: { bg: '#FFF1E8', line: '#F8D5BE', ink: '#9A3412' }, gris: { bg: '#FFFFFF', line: '#E3E6EE', ink: '#1F2A44' }
  };
  function recItemHtml(l, i) {
    return '<div class="row rec-item" style="flex-wrap:nowrap"><label class="task grow' + (i.done ? ' done' : '') + '"><input type="checkbox" data-change="rec-toggle" data-list="' + l.id + '" data-id="' + i.id + '"' + (i.done ? ' checked' : '') + '><span class="task-text">' + segsHtml(L.textToSegs(i.text)) + '</span></label>' +
      '<button class="btn small ghost" data-action="rec-del" data-list="' + l.id + '" data-id="' + i.id + '" aria-label="Borrar recordatorio">✕</button></div>';
  }
  function viewRecordatorios() {
    let h = '<div class="layout"><div class="full"><header class="topbar"><div><div class="eyebrow">Recordatorios</div><h1 class="h1">Mis listas</h1></div><button class="btn primary" data-action="list-new">+ Nueva lista</button></header><div class="rec-grid">';
    data.listas.forEach(l => {
      const c = LIST_COLORS[l.color] || LIST_COLORS.gris;
      const pending = l.items.filter(i => !i.done).length, done = l.items.length - pending;
      h += '<section class="rec-box' + (l.fixed ? ' fixed' : '') + '" style="background:' + c.bg + ';border-color:' + c.line + '"><div class="card-head"><h2 style="color:' + c.ink + '"><span aria-hidden="true">' + esc(l.emoji || '•') + '</span> ' + esc(l.name) + '</h2><span class="small" style="font-weight:700;color:' + c.ink + '">' + pending + '</span></div>' +
        (l.items.length ? l.items.map(i => recItemHtml(l, i)).join('') : '<div class="empty">Lista vacía.</div>') +
        '<div class="row" style="flex-wrap:nowrap"><input class="rec-input" id="rec-in-' + l.id + '" placeholder="Añadir…" data-enter="rec-add" data-list="' + l.id + '" aria-label="Nuevo en ' + esc(l.name) + '"><button class="btn small" data-action="rec-add" data-list="' + l.id + '">Añadir</button></div>' +
        '<div class="row" style="justify-content:space-between">' + (done ? '<button class="btn small ghost" data-action="rec-clear" data-list="' + l.id + '">Quitar hechos (' + done + ')</button>' : '<span></span>') +
        (l.fixed ? '<span class="small muted">Lista fija</span>' : '<button class="btn small ghost" data-action="list-edit" data-list="' + l.id + '">Editar lista</button>') + '</div></section>';
    });
    h += '<button class="rec-new" data-action="list-new"><span>+</span>Nueva lista</button>';
    return h + '</div></div></div>';
  }
  const LIST_EMOJIS = ['📌', '✅', '🖨️', '📚', '🎒', '📞', '🧾', '🎉', '📻', '🛒', '💡', '🗓️'];
  function listModal(id) {
    const l = id ? data.listas.find(x => x.id === id) : null;
    ui.modal = { type: 'list', id, color: l ? l.color : 'azul', emoji: l ? l.emoji : '📌' };
    renderListModal(l);
  }
  function renderListModal(l) {
    const m = ui.modal;
    const name = document.getElementById('ls-name') ? document.getElementById('ls-name').value : (l ? l.name : '');
    const h = '<h2>' + (l ? 'Editar lista' : 'Nueva lista') + '</h2><label class="field">Nombre<input id="ls-name" value="' + esc(name) + '" placeholder="Por ejemplo: Fotocopias"></label>' +
      '<div class="field">Emoji<div class="row">' + LIST_EMOJIS.map(e => '<button class="btn icon' + (m.emoji === e ? ' primary' : '') + '" data-action="ls-emoji" data-emoji="' + e + '" aria-label="Emoji ' + e + '">' + e + '</button>').join('') + '</div></div>' +
      '<div class="field">Color<div class="row">' + Object.keys(LIST_COLORS).filter(k => k !== 'amarillo').map(k => '<button class="swatch' + (m.color === k ? ' sel' : '') + '" style="background:' + LIST_COLORS[k].bg + ';border-color:' + LIST_COLORS[k].line + '" data-action="ls-color" data-color="' + k + '" aria-label="Color ' + k + '"></button>').join('') + '</div></div>' +
      '<div class="modal-foot">' + (l ? '<button class="btn danger" data-action="list-del" data-list="' + l.id + '">Borrar lista</button>' : '<span></span>') + '<div class="row"><button class="btn" data-action="modal-close">Cancelar</button><button class="btn primary" data-action="ls-save">Guardar</button></div></div>';
    openModal(h);
  }
  function addRecItem(listId) {
    const inp = document.getElementById('rec-in-' + listId); if (!inp) return;
    const text = inp.value.trim(); if (!text) return;
    const l = data.listas.find(x => x.id === listId); if (!l) return;
    l.items.push({ id: L.uid('r'), text, done: false, createdAt: Date.now() });
    ui.focusAfter = 'rec-in-' + listId;
    commit();
  }

  // ----- Más -----
  function viewMas() {
    let h = '<div class="layout"><div class="full"><header class="topbar"><div><div class="eyebrow">Más</div><h1 class="h1">Ajustes y herramientas</h1></div></header>';
    h += importCard() + pendCard() + googleCard() + horarioCard() + noLectivosCard() + backupCard();
    h += '<p class="small muted">Agenda docente · versión ' + VERSION + '</p>';
    return h + '</div></div>';
  }

  function importCard() {
    const imp = ui.imp || { url: '', mode: 'horas', pendFirst: true };
    let h = '<section class="card" id="importar"><h2>Semana nueva</h2><p class="small muted" style="margin:0">Pega el enlace del documento de la semana. La app lo lee y reparte cada área en tus horas. El documento no se modifica.</p>' +
      '<div class="row" style="align-items:flex-end"><label class="field grow">Enlace del documento<input type="url" id="imp-url" placeholder="https://docs.google.com/document/d/…" value="' + esc(imp.url || '') + '"></label>' +
      '<button class="btn primary" data-action="import-read">' + (imp.loading ? 'Leyendo…' : 'Leer documento') + '</button></div>';
    if (!getToken()) h += '<div class="banner"><span class="grow">Para leer el documento hace falta conectar tu cuenta de Google.</span><button class="btn small" data-action="g-connect">Conectar con Google</button></div>';
    if (imp.error) h += '<div class="banner"><span class="grow">' + esc(imp.error) + '</span></div>';
    if (imp.parsed) {
      const pv = imp.preview;
      h += '<div class="row"><label class="field">Semana que empieza el lunes<input type="date" value="' + esc(imp.weekStart) + '" data-change="import-week"></label>' +
        '<div class="field">Cómo repartir<div class="seg" role="group"><button aria-pressed="' + (imp.mode === 'horas') + '" data-action="import-mode" data-mode="horas">En mis horas de cada área</button><button aria-pressed="' + (imp.mode === 'dia') + '" data-action="import-mode" data-mode="dia">El mismo día que el documento</button></div></div>' +
        (pendientes().length ? '<label class="task" style="align-self:flex-end"><input type="checkbox" data-change="import-pend"' + (imp.pendFirst ? ' checked' : '') + '>Colocar primero las ' + pendientes().length + ' pendientes</label>' : '') + '</div>';
      h += '<div><b>' + esc(L.formatWeek(L.mondayOf(imp.weekStart))) + '</b>' + (imp.parsed.weekLabel ? ' <span class="small muted">(el documento dice: «' + esc(imp.parsed.weekLabel) + '»)</span>' : '') + '</div>';
      if (data.weeks[L.mondayOf(imp.weekStart)]) h += '<div class="banner"><span class="grow">Esta semana ya estaba cargada. Se actualizará: lo que hayas editado o marcado se conserva.</span></div>';
      if (imp.parsed.recursos.length) h += '<div class="row"><span class="label">Recursos de la semana</span>' + imp.parsed.recursos.map(r => '<a class="btn small" href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.text) + ' ↗</a>').join('') + '</div>';
      if (pv) {
        h += '<div class="week-wrap"><div class="preview">';
        L.AREA_ORDER.forEach(ak => {
          const items = pv.items.filter(x => x.area === ak);
          h += '<div class="a" style="' + areaStyle(ak) + '">' + A[ak].name + '<div class="small" style="font-weight:400">' + items.filter(x => x.pos).length + ' en tus horas</div></div>';
          for (let k = 0; k < 5; k++) {
            const it = items[k];
            if (!it) { h += '<div></div>'; continue; }
            h += '<div class="p' + (it.pos ? '' : ' pend') + '"><span class="s">' + esc(it.pos ? posText(it.pos) : 'Pendientes') + '</span><b>' + esc(it.title) + '</b><span class="small muted">Del doc: ' + esc(L.DAY_NAMES[it.docDay]) + (it.links ? ' · ' + it.links + (it.links === 1 ? ' enlace' : ' enlaces') : '') + '</span></div>';
          }
          if (items.length > 5) h += '<div class="small muted" style="grid-column:2/-1">… y ' + (items.length - 5) + ' más</div>';
        });
        h += '</div></div>';
        if (pv.summary) h += '<div class="small muted">' + esc(pv.summary) + '</div>';
        if (pv.warnings.length) h += '<div class="banner" style="flex-direction:column;align-items:flex-start"><b>Para revisar</b>' + pv.warnings.map(w => '<div>• ' + esc(w) + '</div>').join('') + '</div>';
      }
      h += '<div class="modal-foot"><span class="small muted">Lo que hayas escrito tú en la app se mantiene. Las observaciones pasan a las notas del día.</span><div class="row"><button class="btn" data-action="import-cancel">Cancelar</button><button class="btn primary" data-action="import-commit">Cargar semana</button></div></div>';
    }
    return h + '</section>';
  }

  function buildPreview() {
    const imp = ui.imp; if (!imp || !imp.parsed) return;
    const tmp = L.clone(data);
    const res = L.importWeek(tmp, L.clone(imp.parsed), { weekStart: imp.weekStart, mode: imp.mode, placePendientesFirst: imp.pendFirst, docId: imp.docId, docUrl: imp.url });
    const monday = L.mondayOf(imp.weekStart), friday = L.addDays(monday, 4);
    const items = Object.values(tmp.sessions)
      .filter(s => (s.date && s.date >= monday && s.date <= friday) || (!s.date && s.source === 'doc' && s.weekStart === monday))
      .map(s => ({ area: s.area, title: s.title, docDay: s.docDay || 0, links: (s.links || []).length, pos: s.date ? { date: s.date, slot: s.slot } : null }))
      .sort((a, b) => !a.pos ? 1 : !b.pos ? -1 : L.cmpPos(a.pos, b.pos));
    const r = res.report;
    const parts = [];
    if (r.added) parts.push(r.added + ' sesiones nuevas');
    if (r.updated) parts.push(r.updated + ' actualizadas');
    if (r.changed) parts.push(r.changed + ' con cambios que habías editado (te avisaré)');
    if (r.removed) parts.push(r.removed + ' quitadas porque ya no están en el documento');
    L.excursionConflicts(tmp).filter(c => c.event.date >= monday && c.event.date <= friday).forEach(c => res.warnings.push('El ' + L.formatLong(c.event.date) + ' hay excursión (' + (c.event.title || 'sin título') + ') y caen ' + c.sessions.length + ' sesiones. Al cargar te preguntaré si las desplazo.'));
    imp.preview = { items, warnings: res.warnings, summary: parts.join(' · ') };
  }

  function pendCard() {
    const pend = pendientes();
    if (!pend.length) return '';
    return '<section class="card" id="pendientes"><h2>Pendientes</h2><p class="small muted" style="margin:0">Sesiones que no cupieron o que se corrieron fuera de la semana.</p>' +
      pend.map(s => '<div class="row"><span class="chip" style="' + areaStyle(s.area) + '">' + A[s.area].short + '</span><span class="grow">' + esc(s.title) + '</span><button class="btn small" data-action="pend-place" data-sid="' + s.id + '">Colocar en la próxima hora libre</button><button class="btn small" data-action="sess-postpone" data-sid="' + s.id + '">Elegir…</button><button class="btn small danger" data-action="sess-delete" data-sid="' + s.id + '">Borrar</button></div>').join('') + '</section>';
  }

  function googleCard() {
    const t = getToken();
    let h = '<section class="card"><h2>Cuenta de Google</h2>';
    if (t) h += '<p class="small" style="margin:0">Conectado' + (local.email ? ' como <b>' + esc(local.email) + '</b>' : '') + '. Tus datos se guardan en tu Drive en el archivo <b>' + DATA_FILE + '</b>.' + (local.lastSync ? ' Última vez: ' + new Date(local.lastSync).toLocaleString('es-ES') + '.' : '') + '</p>';
    else h += '<p class="small" style="margin:0">' + (local.connected ? 'El permiso de Google dura una hora; la app lo renueva sola al abrirla. ' + (local.needsInteractive ? 'Esta vez Google necesita que confirmes: toca «Conectar con Google».' : 'Tus datos están a salvo en este dispositivo.') : 'Conecta tu cuenta personal de Google para leer el documento de la semana y guardar la agenda en tu Drive.') + '</p>';
    if (local.lastError) h += '<div class="small muted">Último error: ' + esc(local.lastError) + '</div>';
    h += '<div class="row">' + (t ? '<button class="btn primary" data-action="g-sync">Sincronizar ahora</button><button class="btn" data-action="g-disconnect">Desconectar</button>' : '<button class="btn primary" data-action="g-connect">Conectar con Google</button>') + '</div>';
    h += '<p class="small muted" style="margin:0">Las notas de reuniones con familias se quedan solo en este dispositivo y no se suben a Drive.</p>';
    return h + '</section>';
  }

  function horarioCard() {
    const hz = data.horario;
    let h = '<section class="card"><h2>Mi horario</h2><p class="small muted" style="margin:0">Escribe MATES, LENGUA o CONO en tus horas de cada área; el resto (APOYO, PAT, RECREO…) se muestra tal cual.</p><div class="week-wrap"><table class="horario"><thead><tr><th>Empieza</th><th>Acaba</th><th>Lunes</th><th>Martes</th><th>Miércoles</th><th>Jueves</th><th>Viernes</th></tr></thead><tbody>';
    hz.slots.forEach((s, i) => {
      h += '<tr><td><input type="time" id="hz-s-' + i + '" value="' + esc(s.start) + '" aria-label="Empieza franja ' + (i + 1) + '"></td><td><input type="time" id="hz-e-' + i + '" value="' + esc(s.end) + '" aria-label="Acaba franja ' + (i + 1) + '"></td>';
      for (let d = 1; d <= 5; d++) h += '<td><input id="hz-' + d + '-' + i + '" value="' + esc((hz.days[d] || [])[i] || '') + '" aria-label="' + L.DAY_NAMES[d] + ' franja ' + (i + 1) + '"></td>';
      h += '</tr>';
    });
    h += '</tbody></table></div><div class="row"><button class="btn" data-action="hz-add">+ Añadir franja</button><button class="btn" data-action="hz-remove">Quitar la última</button><span class="grow"></span><button class="btn primary" data-action="hz-save">Guardar horario</button></div></section>';
    return h;
  }

  function noLectivosCard() {
    const list = (data.noLectivos || []).slice().sort();
    const info = data.noLectivoInfo || {};
    // Agrupa días seguidos con el mismo motivo (por ejemplo, unas vacaciones).
    const groups = [];
    list.forEach(d => {
      const it = info[d] || { tipo: 'otro', motivo: '' };
      const g = groups[groups.length - 1];
      if (g && g.tipo === it.tipo && g.motivo === it.motivo && L.addDays(g.to, L.weekday(g.to) === 5 ? 3 : 1) === d) { g.to = d; g.days.push(d); }
      else groups.push({ from: d, to: d, tipo: it.tipo, motivo: it.motivo, days: [d] });
    });
    const fmt = d => L.formatShort(d) + ' ' + L.MONTHS[L.parseISO(d).getMonth()].slice(0, 3);
    return '<section class="card"><h2>Días no lectivos</h2><p class="small muted" style="margin:0">Festivos, días de libre disposición y vacaciones: la app no coloca sesiones en ellos y salen en el Mes.</p>' +
      '<div class="row" style="align-items:flex-end"><label class="field">Desde<input type="date" id="nl-from"></label><label class="field">Hasta (opcional)<input type="date" id="nl-to"></label>' +
      '<label class="field">Tipo<select id="nl-tipo">' + Object.keys(L.NOLECTIVO_TIPOS).map(k => '<option value="' + k + '">' + L.NOLECTIVO_TIPOS[k] + '</option>').join('') + '</select></label>' +
      '<label class="field grow">Motivo<input id="nl-motivo" placeholder="Por ejemplo: Carnaval"></label><button class="btn" data-action="nl-add">Añadir</button></div>' +
      (groups.length ? '<div class="nl-list">' + groups.map(g => '<div class="row" style="flex-wrap:nowrap"><span class="grow small"><b>' + esc(g.from === g.to ? fmt(g.from) : fmt(g.from) + ' – ' + fmt(g.to)) + '</b> · ' + esc(L.NOLECTIVO_TIPOS[g.tipo] || '') + (g.motivo ? ' · ' + esc(g.motivo) : '') + '</span><button class="btn small ghost" data-action="nl-del" data-dates="' + g.days.join(',') + '" aria-label="Quitar">✕</button></div>').join('') + '</div>' : '') + '</section>';
  }
  function backupCard() {
    return '<section class="card"><h2>Copia de seguridad</h2><p class="small muted" style="margin:0">Además de Drive, puedes descargar una copia completa (incluye las notas de familias de este dispositivo).</p><div class="row"><button class="btn" data-action="backup-download">Descargar copia</button><label class="btn">Restaurar una copia<input type="file" accept="application/json,.json" data-change="backup-restore" hidden></label></div></section>';
  }

  // ---------- Modales ----------
  function openModal(html) {
    document.getElementById('modal-root').innerHTML = '<div class="modal-back" data-action="modal-back"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    const first = document.querySelector('.modal input:not([type=checkbox]):not([type=radio]), .modal textarea, .modal select');
    if (first) setTimeout(() => first.focus(), 30);
  }
  function closeModal() { ui.modal = null; document.getElementById('modal-root').innerHTML = ''; }

  function postponeModal() {
    const m = ui.modal; const s = data.sessions[m.sid]; if (!s) { closeModal(); return; }
    const remaining = s.tasks.filter(t => !t.done).length;
    const from = s.date ? { date: s.date, slot: s.slot } : { date: L.todayISO(), slot: null };
    const nx = L.nextAreaSlot(data, from.date, from.slot, s.area);
    let shiftList = [];
    if (s.date) { const tmp = L.clone(data); const r = L.shiftArea(tmp, s.id); shiftList = r ? r.changes : []; }
    const opt = (key, title, desc, extra) => '<label class="opt' + (m.opt === key ? ' sel' : '') + '"><input type="radio" name="pp" data-change="pp-opt" value="' + key + '"' + (m.opt === key ? ' checked' : '') + '><span class="grow"><b>' + title + '</b><br><span class="small muted">' + desc + '</span>' + (extra || '') + '</span></label>';
    const dayLabels = m.date ? L.labelsFor(data.horario, m.date) : [];
    let h = '<div class="row"><span class="chip" style="' + areaStyle(s.area) + '">' + A[s.area].name + '</span><span class="small muted">' + esc(s.date ? L.formatLong(s.date) + ' · ' + slotRange(s.slot) : 'Pendiente') + '</span></div><h2>' + esc(s.title) + '</h2>';
    if (s.tasks.length) {
      h += '<div><div class="label">¿Qué dio tiempo a hacer?</div>' + s.tasks.map(t => '<label class="task' + (t.done ? ' done' : '') + '"><input type="checkbox" data-change="pp-task" data-tid="' + t.id + '"' + (t.done ? ' checked' : '') + '><span class="task-text">' + segsHtml(t.segs) + '</span></label>').join('') + '</div>';
    }
    h += '<div style="display:flex;flex-direction:column;gap:8px"><div class="label">¿Qué hacemos con lo que falta?</div>';
    h += opt('next', 'Pasarlo a la próxima clase de ' + A[s.area].short, remaining ? (nx ? 'Irá a ' + esc(L.formatLong(nx.date)) + ' · ' + slotTime(nx.slot) + '. Esta sesión queda como hecha.' : 'No encuentro una próxima hora de esta área.') : 'Todo está marcado: la sesión se dará por hecha.');
    if (s.date) h += opt('shift', 'Correr todas las sesiones de ' + A[s.area].short, 'Cada una pasa a tu siguiente hora del área. Lo que se salga del viernes va a Pendientes.',
      m.opt === 'shift' && shiftList.length ? '<div class="small" style="margin-top:6px">' + shiftList.map(c => esc(c.title) + ' → <b>' + esc(posText(c.to)) + '</b>').join('<br>') + '</div>' : '');
    h += opt('choose', 'Elegir día y hora', 'Cualquier hora de tu horario, también de otra semana.',
      m.opt === 'choose' ? '<div class="row" style="margin-top:8px"><label class="field">Día<input type="date" value="' + esc(m.date || '') + '" data-change="pp-date"></label><label class="field">Hora<select data-change="pp-slot"><option value="">Sin hora</option>' +
        dayLabels.map((l, i) => '<option value="' + i + '"' + (String(m.slot) === String(i) ? ' selected' : '') + '>' + esc(slotTime(i) + ' · ' + prettyLabel(l)) + '</option>').join('') + '</select></label></div>' : '');
    h += opt('pend', 'Guardar en Pendientes', 'Sin día ni hora, para colocarla más adelante.');
    h += '</div><div class="modal-foot"><span class="small muted">Solo cambia en tu agenda. El documento compartido queda igual.</span><div class="row"><button class="btn" data-action="modal-close">Cancelar</button><button class="btn primary" data-action="pp-apply">Aplicar</button></div></div>';
    openModal(h);
  }

  function linesToLinks(text) {
    return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const parts = l.split('|').map(x => x.trim());
      const url = parts.length > 1 ? parts[parts.length - 1] : parts[0];
      const t = parts.length > 1 ? parts.slice(0, -1).join(' | ') : '';
      return L.isSafeUrl(url) ? { text: t || L.prettyUrl(url), url } : null;
    }).filter(Boolean);
  }
  function linksToLines(links) { return (links || []).map(l => l.text + ' | ' + l.url).join('\n'); }

  function editModal(sid, preset) {
    const s = sid ? data.sessions[sid] : null;
    const area = s ? s.area : (preset.area || 'MAT');
    ui.modal = { type: 'edit', sid, preset };
    const h = '<h2>' + (s ? 'Editar sesión' : 'Nueva sesión') + '</h2>' +
      (s && s.source === 'doc' ? '<p class="small muted" style="margin:0">Viene del documento. Tus cambios se guardan solo en la app; si el documento cambia después, te avisaré.</p>' : '') +
      '<div class="row"><label class="field">Área<select id="ed-area">' + L.AREA_ORDER.map(k => '<option value="' + k + '"' + (k === area ? ' selected' : '') + '>' + A[k].name + '</option>').join('') + '</select></label>' +
      '<label class="field grow">Título<input id="ed-title" value="' + esc(s ? s.title : '') + '"></label></div>' +
      '<label class="field">Tareas (una por línea; las direcciones web se convierten en enlaces)<textarea id="ed-tasks" rows="5">' + esc(s ? s.tasks.map(t => L.segsText(t.segs)).join('\n') : '') + '</textarea></label>' +
      '<label class="field">Enlaces (uno por línea: «texto | dirección»)<textarea id="ed-links" rows="3">' + esc(s ? linksToLines(s.links) : '') + '</textarea></label>' +
      '<label class="field">Adaptación: qué trabaja el grupo (una línea por tarea, sin nombres)<textarea id="ed-adapt" rows="3">' + esc(s && s.adapt ? s.adapt.items.map(i => L.segsText(i.segs)).join('\n') : '') + '</textarea></label>' +
      '<label class="field">Enlaces de la adaptación («texto | dirección»)<textarea id="ed-alinks" rows="2">' + esc(s && s.adapt ? linksToLines(s.adapt.links) : '') + '</textarea></label>' +
      '<label class="field">Notas<textarea id="ed-notes" rows="2">' + esc(s ? s.notes || '' : '') + '</textarea></label>' +
      '<div class="modal-foot">' + (s ? '<button class="btn danger" data-action="sess-delete" data-sid="' + s.id + '">Borrar sesión</button>' : '<span></span>') +
      '<div class="row"><button class="btn" data-action="modal-close">Cancelar</button><button class="btn primary" data-action="ed-save">Guardar</button></div></div>';
    openModal(h);
  }

  function saveEdit() {
    const m = ui.modal; const v = id => document.getElementById(id).value;
    const title = v('ed-title').trim();
    const old = m.sid ? data.sessions[m.sid] : null;
    const oldTasks = old ? old.tasks : [];
    const tasks = v('ed-tasks').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
      const ex = oldTasks.find(t => L.segsText(t.segs).trim() === line);
      return ex ? ex : { id: L.uid('t'), segs: L.textToSegs(line), done: false };
    });
    const oldAdapt = old && old.adapt ? old.adapt.items : [];
    const adaptItems = v('ed-adapt').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
      const ex = oldAdapt.find(i => L.segsText(i.segs).trim() === line);
      return ex ? ex : { segs: L.textToSegs(line) };
    });
    const adaptLinks = linesToLinks(v('ed-alinks'));
    const fields = {
      area: v('ed-area'), title: title || (tasks[0] ? L.segsText(tasks[0].segs).slice(0, 80) : A[v('ed-area')].name),
      tasks, links: linesToLinks(v('ed-links')), adapt: adaptItems.length || adaptLinks.length ? { items: adaptItems, links: adaptLinks } : null, notes: v('ed-notes').trim()
    };
    if (old) { Object.assign(old, fields); old.edited = true; }
    else {
      const p = m.preset;
      const s = Object.assign({ id: L.uid('s'), source: 'app', status: 'pending', edited: true, date: p.date, slot: p.slot == null || p.slot === '' ? null : Number(p.slot), weekStart: L.mondayOf(p.date) }, fields);
      data.sessions[s.id] = s;
      ui.expanded = { date: p.date, key: s.slot == null ? 'n:' + s.id : String(s.slot) };
    }
    closeModal(); commit(); toast('Sesión guardada');
  }

  function findEvent(id) { return data.eventos.find(x => x.id === id) || (local.familia || []).find(x => x.id === id); }
  function eventoModal(id, date, presetType) {
    const e = id ? findEvent(id) : null;
    ui.modal = { type: 'evento', id };
    const type = e ? e.type || 'otro' : (presetType || 'evento');
    const opt = k => '<option value="' + k + '"' + (k === type ? ' selected' : '') + '>' + et(k).icon + ' ' + et(k).label + '</option>';
    const h = '<h2>' + (e ? 'Editar' : 'Añadir al calendario') + '</h2>' +
      '<div class="row"><label class="field">Tipo<select id="ev-type" data-change="ev-type"><optgroup label="Especiales (salen en el Mes y en la Semana)">' + L.SPECIAL_TYPES.map(opt).join('') + '</optgroup><optgroup label="Reuniones">' + L.REUNION_TYPES.map(opt).join('') + '</optgroup><optgroup label="Otros">' + opt('otro') + '</optgroup></select></label>' +
      '<label class="field">Día<input type="date" id="ev-date" value="' + esc(e ? e.date : date) + '"></label><label class="field">Empieza<input type="time" id="ev-time" value="' + esc(e ? e.time || '' : '') + '"></label><label class="field">Acaba<input type="time" id="ev-end" value="' + esc(e ? e.endTime || '' : '') + '"></label></div>' +
      '<label class="field">Título<input id="ev-title" value="' + esc(e ? e.title || '' : '') + '" placeholder="' + esc(et(type).label) + '"></label>' +
      '<div class="row"><label class="field grow">Lugar<input id="ev-place" value="' + esc(e ? e.place || '' : '') + '"></label>' +
      '<label class="field" id="ev-area-wrap" style="' + (type === 'examen' ? '' : 'display:none') + '">Área<select id="ev-area"><option value="">—</option>' + L.AREA_ORDER.map(k => '<option value="' + k + '"' + (e && e.area === k ? ' selected' : '') + '>' + A[k].name + '</option>').join('') + '</select></label></div>' +
      '<label class="field">Notas<textarea id="ev-notes" rows="5">' + esc(e ? e.notes || '' : '') + '</textarea></label>' +
      '<div class="banner" id="ev-fam" style="' + (type === 'familia' ? '' : 'display:none') + '"><span class="grow">Las reuniones con familias se guardan <b>solo en este dispositivo</b>: no se suben a Drive ni aparecen en la PIM.</span></div>' +
      '<div class="banner" id="ev-exc" style="' + (type === 'excursion' ? '' : 'display:none') + '"><span class="grow">Si pones hora de inicio y de fin, solo se tienen en cuenta esas horas; si no, todo el día. Si hay sesiones planificadas, te avisaré para que decidas.</span></div>' +
      '<div class="modal-foot">' + (e ? '<button class="btn danger" data-action="evento-del" data-id="' + e.id + '">Borrar</button>' : '<span></span>') + '<div class="row"><button class="btn" data-action="modal-close">Cancelar</button><button class="btn primary" data-action="ev-save">Guardar</button></div></div>';
    openModal(h);
  }
  function saveEvento() {
    const v = id => document.getElementById(id).value.trim();
    const old = ui.modal.id ? findEvent(ui.modal.id) : null;
    const e = Object.assign({}, old || {}, { id: ui.modal.id || L.uid('e'), type: v('ev-type'), date: v('ev-date'), time: v('ev-time'), endTime: v('ev-end'), title: v('ev-title'), place: v('ev-place'), notes: v('ev-notes'), area: v('ev-type') === 'examen' ? v('ev-area') || null : null });
    if (!e.date) { toast('Pon el día'); return; }
    if (old && (old.date !== e.date || old.time !== e.time || old.endTime !== e.endTime)) delete e.keepSessions;
    data.eventos = data.eventos.filter(x => x.id !== e.id);
    local.familia = (local.familia || []).filter(x => x.id !== e.id);
    if (e.type === 'familia') { local.familia.push(e); saveLocal(); } else data.eventos.push(e);
    closeModal(); commit(); toast('Guardado');
  }

  function simpleTextModal(kind, date) {
    ui.modal = { type: kind, date };
    const isNote = kind === 'note';
    const h = '<h2>' + (isNote ? 'Nota del ' + esc(L.formatLong(date)) : 'Nueva tarea') + '</h2>' +
      '<label class="field">' + (isNote ? 'Nota (sin nombres de alumnado)' : 'Tarea') + '<textarea id="tx-text" rows="' + (isNote ? 4 : 2) + '"></textarea></label>' +
      (isNote ? '' : '<label class="field">Área (opcional)<select id="tx-area"><option value="">General</option>' + L.AREA_ORDER.map(k => '<option value="' + k + '">' + A[k].name + '</option>').join('') + '</select></label>') +
      '<div class="modal-foot"><span></span><div class="row"><button class="btn" data-action="modal-close">Cancelar</button><button class="btn primary" data-action="tx-save">Guardar</button></div></div>';
    openModal(h);
  }
  function saveText() {
    const text = document.getElementById('tx-text').value.trim();
    if (!text) { closeModal(); return; }
    if (ui.modal.type === 'note') {
      const d = ui.modal.date; data.notes[d] = data.notes[d] || [];
      data.notes[d].push({ id: L.uid('n'), segs: L.textToSegs(text), source: 'app' });
    } else {
      data.tareas.push({ id: L.uid('k'), text, area: document.getElementById('tx-area').value || null, done: false, createdAt: Date.now() });
    }
    closeModal(); commit();
  }

  // ---------- Modo PIM ----------
  function pimTargetFor(date, focus) {
    if (focus && /^\d+$/.test(focus)) { const s = L.sessionsAt(data, date, Number(focus)).find(x => x.status !== 'done') || L.sessionsAt(data, date, Number(focus))[0]; if (s) return s.id; }
    if (focus && focus.startsWith('n:')) return focus.slice(2);
    const any = sessionsOn(date).filter(s => s.slot != null).sort(L.cmpPos)[0];
    return any ? any.id : null;
  }
  function renderPim() {
    let el = document.getElementById('pim');
    if (!ui.pim) { if (el) el.remove(); return; }
    const s = data.sessions[ui.pim]; if (!s) { ui.pim = null; if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'pim'; el.className = 'pim'; document.body.appendChild(el); }
    const a = A[s.area];
    const day = s.date ? sessionsOn(s.date).filter(x => x.slot != null).sort(L.cmpPos) : [s];
    const idx = day.findIndex(x => x.id === s.id);
    const nextLabel = (() => {
      if (!s.date || s.slot == null) return '';
      const labels = L.labelsFor(data.horario, s.date);
      const j = s.slot + 1;
      if (j >= labels.length) return 'Última hora del día';
      const ss = L.sessionsAt(data, s.date, j)[0];
      return 'Después: ' + (ss ? A[ss.area].short + ' · ' + ss.title : prettyLabel(labels[j])) + ' · ' + slotTime(j);
    })();
    let h = '<header style="display:flex;justify-content:space-between;gap:24px;align-items:flex-start"><div style="display:flex;flex-direction:column;gap:12px;min-width:0"><span class="area-pill" style="background:' + a.tint + ';color:' + a.ink + '">' + a.name + '</span><h1>' + esc(s.title) + '</h1></div>' +
      '<div style="flex:none"><div class="clock" id="pim-clock">' + clockText() + '</div>' + (s.slot != null ? '<div class="muted" style="font-size:20px;margin-top:6px;text-align:right">Termina a las ' + esc(data.horario.slots[s.slot].end.replace(/^0/, '')) + '</div>' : '') + '</div></header>';
    if (s.tasks.length) h += '<div class="tasks">' + s.tasks.map(t => '<label class="task' + (t.done ? ' done' : '') + '"><input type="checkbox" data-change="task" data-sid="' + s.id + '" data-tid="' + t.id + '"' + (t.done ? ' checked' : '') + '><span class="task-text">' + segsHtml(t.segs) + '</span></label>').join('') + '</div>';
    if (s.links.length) h += '<div class="tiles">' + s.links.map((l, i) => '<a class="tile" style="' + (i === 0 ? 'background:' + a.ink + ';color:#fff' : 'background:' + a.tint + ';color:' + a.ink) + '" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.text) + '<span>Abrir ↗</span></a>').join('') + '</div>';
    h += '<footer class="pim-foot"><div class="muted" style="font-size:20px">' + esc(nextLabel) + '</div><div class="row">' +
      (idx > 0 ? '<button class="btn" data-action="pim-go" data-sid="' + day[idx - 1].id + '">‹ Sesión anterior</button>' : '') +
      (idx >= 0 && idx < day.length - 1 ? '<button class="btn" data-action="pim-go" data-sid="' + day[idx + 1].id + '">Sesión siguiente ›</button>' : '') +
      (document.fullscreenEnabled ? '<button class="btn" data-action="pim-full">Pantalla completa</button>' : '') +
      '<button class="btn primary" data-action="pim-exit">Salir</button></div></footer>';
    el.innerHTML = h;
  }
  function clockText() { return new Date().toLocaleTimeString('es-ES', { hour: 'numeric', minute: '2-digit' }); }

  // ---------- Acciones ----------
  function goImport() { ui.view = 'mas'; ui.imp = ui.imp || { url: '', mode: 'horas', pendFirst: true }; render(); setTimeout(() => { const el = document.getElementById('importar'); if (el) el.scrollIntoView({ behavior: 'smooth' }); }, 30); }
  function stepDay(n) { let d = ui.date; do { d = L.addDays(d, n); } while (L.weekday(d) > 5); ui.date = d; ui.expanded = null; render(); }

  async function readImport() {
    const url = document.getElementById('imp-url').value.trim();
    ui.imp = Object.assign(ui.imp || { mode: 'horas', pendFirst: true }, { url, error: null, parsed: null, preview: null });
    const id = docIdFrom(url);
    if (!id) { ui.imp.error = 'Ese enlace no parece de un documento de Google Docs.'; render(); return; }
    if (!getToken()) { signIn(); return; }
    ui.imp.loading = true; render();
    try {
      const doc = await fetchDoc(id);
      const parsed = L.parseDocument(doc, L.todayISO());
      ui.imp.docId = id; ui.imp.parsed = parsed;
      ui.imp.weekStart = parsed.weekStart || L.mondayOf(L.addDays(L.todayISO(), L.weekday(L.todayISO()) > 5 ? 3 : 0));
      buildPreview();
    } catch (e) {
      ui.imp.error = e.status === 401 ? 'La sesión de Google ha caducado. Vuelve a conectar.' : e.message;
    } finally { ui.imp.loading = false; render(); }
  }
  function commitImport() {
    const imp = ui.imp; if (!imp || !imp.parsed) return;
    const res = L.importWeek(data, imp.parsed, { weekStart: imp.weekStart, mode: imp.mode, placePendientesFirst: imp.pendFirst, docId: imp.docId, docUrl: imp.url });
    const monday = L.mondayOf(imp.weekStart);
    ui.imp = null; ui.view = 'hoy';
    const t = L.todayISO();
    ui.date = (t >= monday && t <= L.addDays(monday, 4)) ? defaultDate() : monday;
    ui.expanded = null;
    commit();
    const exc = L.excursionConflicts(data).filter(c => c.event.date >= monday && c.event.date <= L.addDays(monday, 4));
    toast('Semana cargada: ' + res.report.added + ' sesiones nuevas' + (res.report.pendientes.length ? ', ' + res.report.pendientes.length + ' en Pendientes' : '') + (exc.length ? '. Ojo: hay excursión con sesiones ese día (mira el aviso).' : ''));
  }
  async function refreshWeek(monday) {
    const wk = data.weeks[monday]; if (!wk || !wk.docId) return;
    if (!getToken()) { signIn(); return; }
    toast('Leyendo el documento…');
    try {
      const parsed = L.parseDocument(await fetchDoc(wk.docId), L.todayISO());
      const res = L.importWeek(data, parsed, { weekStart: monday, mode: wk.mode || 'horas', docId: wk.docId, docUrl: wk.docUrl });
      commit();
      const r = res.report; const parts = [];
      if (r.added) parts.push(r.added + ' nuevas'); if (r.updated) parts.push(r.updated + ' actualizadas'); if (r.changed) parts.push(r.changed + ' con cambios que revisar'); if (r.removed) parts.push(r.removed + ' quitadas');
      toast(parts.length ? 'Documento leído: ' + parts.join(', ') : 'No hay cambios en el documento');
    } catch (e) { toast(e.status === 401 ? 'La sesión de Google ha caducado. Vuelve a conectar.' : e.message); }
  }

  function applyPostpone() {
    const m = ui.modal; const s = data.sessions[m.sid]; if (!s) return closeModal();
    let msg = '';
    if (m.opt === 'next') { const r = L.carryRemaining(data, s.id); msg = r && r.moved ? 'Lo que faltaba pasa a ' + posText(r.to) : 'Sesión marcada como hecha'; if (r && r.to) ui.expanded = null; }
    else if (m.opt === 'shift') { const r = L.shiftArea(data, s.id); msg = r ? r.changes.length + ' sesiones de ' + A[s.area].short + ' corridas' : ''; }
    else if (m.opt === 'choose') { if (!m.date) { toast('Elige el día'); return; } L.moveTo(data, s.id, m.date, m.slot); msg = 'Movida a ' + posText({ date: m.date, slot: m.slot === '' || m.slot == null ? null : Number(m.slot) }); }
    else if (m.opt === 'pend') { L.moveTo(data, s.id, null, null); msg = 'Guardada en Pendientes'; }
    closeModal(); commit(); if (msg) toast(msg);
  }

  function saveHorario() {
    const n = data.horario.slots.length;
    const slots = [], days = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    for (let i = 0; i < n; i++) {
      const st = document.getElementById('hz-s-' + i).value, en = document.getElementById('hz-e-' + i).value;
      if (!st || !en) { toast('Falta la hora de la franja ' + (i + 1)); return; }
      slots.push({ start: st, end: en });
      for (let d = 1; d <= 5; d++) days[d].push(document.getElementById('hz-' + d + '-' + i).value.trim().toUpperCase());
    }
    data.horario = { slots, days };
    commit(); toast('Horario guardado');
  }

  function downloadBackup() {
    const blob = new Blob([JSON.stringify({ data, familia: local.familia || [], exportedAt: new Date().toISOString(), version: VERSION }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'agenda-docente-copia-' + L.todayISO() + '.json';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function restoreBackup(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const o = JSON.parse(r.result); const d = o.data || o;
        if (!d.schema || !d.horario) throw new Error('formato');
        if (!confirm('¿Sustituir la agenda de este dispositivo por la copia? Lo que no esté en la copia se perderá.')) return;
        data = upgrade(d); if (o.familia) { local.familia = o.familia; saveLocal(); }
        commit(); toast('Copia restaurada');
      } catch (e) { toast('Ese archivo no es una copia válida de la agenda'); }
    };
    r.readAsText(file);
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]'); if (!el) return;
    const act = el.dataset.action, d = el.dataset;
    if (act === 'modal-back') { if (e.target === el) closeModal(); return; }
    switch (act) {
      case 'nav': ui.view = d.view; if (d.view === 'semana' || d.view === 'areas') ui.weekMonday = ui.weekMonday || L.mondayOf(ui.date);
        if (d.view === 'mes') ui.month = ui.month || ui.date.slice(0, 8) + '01';
        if (d.view === 'reuniones') { ui.reuCat = null; ui.reuOpen = null; }
        render(); window.scrollTo(0, 0); break;
      case 'mes-prev': case 'mes-next': { const m = L.parseISO(ui.month || ui.date.slice(0, 8) + '01'); m.setMonth(m.getMonth() + (act === 'mes-next' ? 1 : -1)); ui.month = L.toISO(m).slice(0, 8) + '01'; render(); break; }
      case 'mes-this': ui.month = L.todayISO().slice(0, 8) + '01'; render(); break;
      case 'mes-day': mesDayModal(d.date); break;
      case 'go-day': closeModal(); ui.view = 'hoy'; ui.date = d.date; ui.expanded = null; render(); window.scrollTo(0, 0); break;
      case 'open-session': { const sx = data.sessions[d.id]; if (sx && sx.date) { closeModal(); ui.view = 'hoy'; ui.date = sx.date; ui.expanded = { date: sx.date, key: sx.slot == null ? 'n:' + sx.id : String(sx.slot) }; render(); window.scrollTo(0, 0); } break; }
      case 'exc-move': { const r = L.moveForExcursion(data, d.id); commit(); toast(r.changes.length ? r.changes.length + ' sesiones desplazadas' + (r.changes.some(c => !c.to) ? ' (alguna a Pendientes)' : '') : 'No había nada que mover'); break; }
      case 'exc-keep': { const ev = data.eventos.find(x => x.id === d.id); if (ev) { ev.keepSessions = true; commit(); toast('Se quedan como están'); } break; }
      case 'reu-cat': ui.view = 'reuniones'; ui.reuCat = d.type; ui.reuOpen = null; render(); window.scrollTo(0, 0); break;
      case 'reu-back': ui.reuCat = null; ui.reuOpen = null; render(); break;
      case 'reu-open': ui.reuOpen = d.id; render(); window.scrollTo(0, 0); break;
      case 'reu-new': {
        const t = d.type; const e = { id: L.uid('e'), type: t, date: L.todayISO(), time: '', title: '', place: '', notes: '' };
        if (t === 'familia') { local.familia = local.familia || []; local.familia.push(e); saveLocal(); render(); } else { data.eventos.push(e); commit(); }
        ui.reuOpen = e.id; render(); window.scrollTo(0, 0); break;
      }
      case 'reu-del': if (confirm('¿Borrar esta reunión y sus notas?')) { const e = findEvent(d.id); data.eventos = data.eventos.filter(x => x.id !== d.id); local.familia = (local.familia || []).filter(x => x.id !== d.id); saveLocal(); ui.reuOpen = null; ui.reuCat = e ? e.type : ui.reuCat; commit(); } break;
      case 'rec-add': addRecItem(d.list); break;
      case 'rec-del': { const l = data.listas.find(x => x.id === d.list); if (l) { l.items = l.items.filter(i => i.id !== d.id); commit(); } break; }
      case 'rec-clear': { const l = data.listas.find(x => x.id === d.list); if (l) { l.items = l.items.filter(i => !i.done); commit(); } break; }
      case 'list-new': listModal(null); break;
      case 'list-edit': listModal(d.list); break;
      case 'list-del': { const l = data.listas.find(x => x.id === d.list); if (l && !l.fixed && confirm('¿Borrar la lista «' + l.name + '» y todo lo que tiene?')) { data.listas = data.listas.filter(x => x.id !== l.id); closeModal(); commit(); } break; }
      case 'ls-emoji': ui.modal.emoji = d.emoji; renderListModal(ui.modal.id ? data.listas.find(x => x.id === ui.modal.id) : null); break;
      case 'ls-color': ui.modal.color = d.color; renderListModal(ui.modal.id ? data.listas.find(x => x.id === ui.modal.id) : null); break;
      case 'ls-save': {
        const name = document.getElementById('ls-name').value.trim(); if (!name) { toast('Ponle un nombre'); break; }
        const l = ui.modal.id ? data.listas.find(x => x.id === ui.modal.id) : null;
        if (l) Object.assign(l, { name, emoji: ui.modal.emoji, color: ui.modal.color });
        else data.listas.push({ id: L.uid('l'), name, emoji: ui.modal.emoji, color: ui.modal.color, items: [] });
        closeModal(); commit(); break;
      }
      case 'day-prev': stepDay(-1); break;
      case 'day-next': stepDay(1); break;
      case 'day-today': ui.date = defaultDate(); ui.expanded = null; render(); break;
      case 'expand': ui.expanded = { date: ui.date, key: d.key }; render(); break;
      case 'sess-done': { const s = data.sessions[d.sid]; s.status = 'done'; s.tasks.forEach(t => { t.done = true; }); ui.expanded = null; commit(); toast('Sesión hecha'); break; }
      case 'sess-undo': { const s = data.sessions[d.sid]; s.status = 'pending'; commit(); break; }
      case 'sess-postpone': { const s = data.sessions[d.sid]; ui.modal = { type: 'postpone', sid: d.sid, opt: s.date ? 'next' : 'choose', date: s.date ? null : defaultDate(), slot: '' }; postponeModal(); break; }
      case 'sess-edit': editModal(d.sid); break;
      case 'sess-new': editModal(null, { date: d.date, slot: d.slot, area: d.area || 'MAT' }); break;
      case 'sess-delete': if (confirm('¿Borrar esta sesión de la agenda? (El documento no se toca.)')) { delete data.sessions[d.sid]; closeModal(); commit(); } break;
      case 'doc-accept': { const s = data.sessions[d.sid]; if (s.docPending) { const doneTexts = new Set(s.tasks.filter(t => t.done).map(t => L.norm(L.segsText(t.segs)))); Object.assign(s, { title: s.docPending.title, links: s.docPending.links, adapt: s.docPending.adapt, tasks: s.docPending.tasks.map(t => Object.assign(t, { done: doneTexts.has(L.norm(L.segsText(t.segs))) })), docHash: s.docPendingHash, edited: false }); } s.docChanged = false; s.docPending = null; commit(); break; }
      case 'doc-keep': { const s = data.sessions[d.sid]; s.docHash = s.docPendingHash || s.docHash; s.docChanged = false; s.docPending = null; commit(); break; }
      case 'pend-here': { const p = pendientes().find(x => x.area === d.area); if (p) { L.moveTo(data, p.id, d.date, d.slot); commit(); toast('Pendiente colocada aquí'); } break; }
      case 'pend-place': { const pos = L.placePendiente(data, d.sid, L.todayISO()); if (pos) { commit(); toast('Colocada en ' + posText(pos)); } else toast('No encuentro una hora libre de esa área'); break; }
      case 'go-pend': ui.view = 'mas'; render(); setTimeout(() => { const el2 = document.getElementById('pendientes'); if (el2) el2.scrollIntoView({ behavior: 'smooth' }); }, 30); break;
      case 'go-import': goImport(); break;
      case 'note-add': simpleTextModal('note', d.date); break;
      case 'note-del': data.notes[d.date] = (data.notes[d.date] || []).filter(n => n.id !== d.id); commit(); break;
      case 'tarea-add': simpleTextModal('tarea'); break;
      case 'tarea-del': data.tareas = data.tareas.filter(t => t.id !== d.id); commit(); break;
      case 'tx-save': saveText(); break;
      case 'evento-add': closeModal(); eventoModal(null, d.date || ui.date, d.type); break;
      case 'evento-edit': { closeModal(); const e = findEvent(d.id); if (e && L.REUNION_TYPES.includes(e.type)) { ui.view = 'reuniones'; ui.reuCat = e.type; ui.reuOpen = e.id; render(); window.scrollTo(0, 0); } else eventoModal(d.id); break; }
      case 'evento-del': data.eventos = data.eventos.filter(x => x.id !== d.id); local.familia = (local.familia || []).filter(x => x.id !== d.id); saveLocal(); closeModal(); commit(); break;
      case 'ev-save': saveEvento(); break;
      case 'ed-save': saveEdit(); break;
      case 'pp-apply': applyPostpone(); break;
      case 'modal-close': closeModal(); break;
      case 'week-prev': ui.weekMonday = L.addDays(ui.weekMonday || L.mondayOf(ui.date), -7); render(); break;
      case 'week-next': ui.weekMonday = L.addDays(ui.weekMonday || L.mondayOf(ui.date), 7); render(); break;
      case 'week-this': ui.weekMonday = L.mondayOf(L.todayISO()); render(); break;
      case 'week-refresh': refreshWeek(d.monday); break;
      case 'cell-open': ui.view = 'hoy'; ui.date = d.date; ui.expanded = { date: d.date, key: d.slot === '' || d.slot == null ? 'n:' + d.sid : d.slot }; render(); window.scrollTo(0, 0); break;
      case 'week-delete': {
        const mon = d.monday;
        if (!confirm('¿Quitar de la agenda la ' + L.formatWeek(mon).toLowerCase() + '?\n\nSe borran sus sesiones y las notas que venían del documento. El documento compartido no se toca, y tus eventos y tareas se mantienen. Podrás volver a cargarla cuando quieras.')) break;
        const r = L.removeWeek(data, mon); commit(); toast('Semana quitada (' + r.removed + ' sesiones)'); break;
      }
      case 'import-read': readImport(); break;
      case 'import-mode': ui.imp.mode = d.mode; buildPreview(); render(); break;
      case 'import-commit': commitImport(); break;
      case 'import-cancel': ui.imp = null; render(); break;
      case 'g-connect': local.needsInteractive = false; saveLocal(); signIn(false); break;
      case 'g-sync': sync(true); break;
      case 'g-disconnect': disconnect(); break;
      case 'hz-save': saveHorario(); break;
      case 'hz-add': data.horario.slots.push({ start: '13:30', end: '14:00' }); for (let k = 1; k <= 5; k++) (data.horario.days[k] = data.horario.days[k] || []).push(''); render(); break;
      case 'hz-remove': if (data.horario.slots.length > 1 && confirm('¿Quitar la última franja del horario?')) { data.horario.slots.pop(); for (let k = 1; k <= 5; k++) (data.horario.days[k] || []).pop(); commit(); } break;
      case 'nl-add': {
        const from = document.getElementById('nl-from').value, to = document.getElementById('nl-to').value;
        if (!from) { toast('Pon la fecha'); break; }
        L.addNoLectivo(data, from, to || from, document.getElementById('nl-tipo').value, document.getElementById('nl-motivo').value.trim());
        commit(); toast('Añadido'); break;
      }
      case 'nl-del': (d.dates || d.date || '').split(',').filter(Boolean).forEach(x => L.removeNoLectivo(data, x)); commit(); break;
      case 'backup-download': downloadBackup(); break;
      case 'pim-open': ui.pim = d.sid; renderPim(); break;
      case 'pim-go': ui.pim = d.sid; renderPim(); break;
      case 'pim-exit': ui.pim = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); renderPim(); break;
      case 'pim-full': document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); break;
      default: break;
    }
  });

  document.addEventListener('change', e => {
    const el = e.target.closest('[data-change]'); if (!el) return;
    const k = el.dataset.change, d = el.dataset;
    switch (k) {
      case 'task': { const s = data.sessions[d.sid]; const t = s && s.tasks.find(x => x.id === d.tid); if (t) { t.done = el.checked; if (s.tasks.length && s.tasks.every(x => x.done)) s.status = 'done'; else if (s.status === 'done' && !el.checked) s.status = 'pending'; commit(); } break; }
      case 'tarea': { const t = data.tareas.find(x => x.id === d.id); if (t) { t.done = el.checked; t.doneAt = el.checked ? Date.now() : null; commit(); } break; }
      case 'day-pick': if (el.value) { ui.date = el.value; ui.expanded = null; render(); } break;
      case 'area-unidad': case 'area-obs': {
        data.areaInfo = data.areaInfo || {};
        const wk = data.areaInfo[d.monday] = data.areaInfo[d.monday] || {};
        const it = wk[d.area] = wk[d.area] || {};
        it[k === 'area-unidad' ? 'unidad' : 'obs'] = el.value.trim();
        commit(); toast('Guardado'); break;
      }
      case 'import-week': if (el.value) { ui.imp.weekStart = L.mondayOf(el.value); buildPreview(); render(); } break;
      case 'import-pend': ui.imp.pendFirst = el.checked; buildPreview(); render(); break;
      case 'pp-opt': ui.modal.opt = el.value; if (el.value === 'choose' && !ui.modal.date) ui.modal.date = defaultDate(); postponeModal(); break;
      case 'pp-task': { const s = data.sessions[ui.modal.sid]; const t = s.tasks.find(x => x.id === d.tid); t.done = el.checked; data.updatedAt = Date.now(); localStorage.setItem(KEY_DATA, JSON.stringify(data)); scheduleSync(); postponeModal(); render(); break; }
      case 'pp-date': ui.modal.date = el.value; ui.modal.slot = ''; postponeModal(); break;
      case 'pp-slot': ui.modal.slot = el.value; break;
      case 'ev-type': {
        const show = (id, on) => { const x = document.getElementById(id); if (x) x.style.display = on ? '' : 'none'; };
        show('ev-fam', el.value === 'familia'); show('ev-exc', el.value === 'excursion'); show('ev-area-wrap', el.value === 'examen'); break;
      }
      case 'rec-toggle': { const l = data.listas.find(x => x.id === d.list); const i = l && l.items.find(x => x.id === d.id); if (i) { i.done = el.checked; i.doneAt = el.checked ? Date.now() : null; commit(); } break; }
      case 'reu-field': {
        const e = findEvent(d.id); if (!e) break;
        e[d.field] = el.value.trim ? (d.field === 'notes' ? el.value : el.value.trim()) : el.value;
        if (e.type === 'familia') { saveLocal(); render(); } else commit();
        toast('Guardado'); break;
      }
      case 'backup-restore': if (el.files && el.files[0]) restoreBackup(el.files[0]); el.value = ''; break;
      default: break;
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (ui.modal) closeModal(); else if (ui.pim) { ui.pim = null; renderPim(); } }
    if (e.key === 'Enter' && e.target && e.target.dataset && e.target.dataset.enter === 'rec-add') { e.preventDefault(); addRecItem(e.target.dataset.list); }
  });

  // Reloj y «ahora»: cada 30 s se actualiza la PIM; cada minuto, la vista de hoy si no estás escribiendo.
  let lastMinute = new Date().getMinutes();
  setInterval(() => {
    const c = document.getElementById('pim-clock'); if (c) c.textContent = clockText();
    const m = new Date().getMinutes();
    if (m !== lastMinute) {
      lastMinute = m;
      const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (ui.view === 'hoy' && !ui.modal && !typing && !ui.pim) render();
    }
  }, 30000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (getToken()) sync(false); else trySilentReconnect();
  });
  window.addEventListener('online', () => { if (getToken()) sync(false); renderSyncChip(); });
  window.addEventListener('storage', ev => { if (ev.key === KEY_DATA) { data = loadData(); render(); } });

  // ---------- Arranque ----------
  handleRedirect();
  render();
  if (getToken()) sync(false); else trySilentReconnect();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
