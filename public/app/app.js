/* TrotApp · MVP
 * App web (sin compilación) que usa Supabase para usuarios, datos y fotos.
 * Rutas con "#": #/ (inicio), #/caballos, #/rancho/:nombre, #/caballo/:id/:pestaña, #/contactos, #/contacto/:clave,
 *                #/cuenta, #/invitacion/:token, #/caballo/:id/qr (QR imprimible para la caballeriza)
 *                Pensión (en pension.js): #/pensiones, #/pension/:id, #/unirme/:código, #/caballo/:id/alimentacion
 *                Eventos (en eventos.js): #/eventos, #/evento/:id … se pueden ver sin cuenta
 */
(function () {
  'use strict';

  // ---------- Configuración ----------
  var SUPABASE_URL = 'https://sbpmefofnappggvecurg.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_rqrNP51x927vmF3tu0HALw_NlOnioiX'; // clave pública (segura en el navegador)
  var GESTATION_DAYS = 340;

  var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  var $app = document.getElementById('app');

  var state = { session: null, profile: null };
  var routeSeq = 0; // evita que una pantalla lenta tape a una más nueva
  var STALE = { stale: true };

  // ---------- Catálogos ----------
  var SEX = { semental: 'Semental', castrado: 'Castrado', yegua: 'Yegua' };
  var ROLES = {
    dueno: { label: 'Dueño', ic: '🧑‍💼' },
    administrador: { label: 'Administrador', ic: '📋' },
    veterinario: { label: 'Veterinario', ic: '🩺' },
    herrero: { label: 'Herrero', ic: '🔨' },
    caballerango: { label: 'Caballerango', ic: '🤠' },
    pension: { label: 'Dueño de la pensión', ic: '🏡' },
    hipico: { label: 'Hípico', ic: '🏟️' },
    entrenador: { label: 'Entrenador', ic: '🏇' }
  };
  // Perfil de la cuenta: cómo usa cada quien TrotApp (se elige al crear la cuenta).
  // Es solo para adaptar lo que ve; los permisos de cada caballo los da su papel en el equipo.
  // role = papel que se propone al dar de alta un caballo
  var PROFILES = {
    dueno: { label: 'Dueño de caballos', ic: '🧑‍💼', desc: 'Llevo la información de mis caballos', role: 'dueno' },
    criador: { label: 'Criador', ic: '🐣', desc: 'Yeguas, sementales, montas y potros', role: 'dueno' },
    veterinario: { label: 'Veterinario', ic: '🩺', desc: 'Atiendo los caballos de mis clientes', role: 'veterinario', pro: true },
    herrero: { label: 'Herrero', ic: '🔨', desc: 'Llevo los herrajes de mis clientes', role: 'herrero', pro: true },
    entrenador: { label: 'Entrenador', ic: '🏇', desc: 'Entreno caballos (y jinetes)', role: 'entrenador', pro: true },
    caballerango: { label: 'Caballerango', ic: '🤠', desc: 'Cuido caballos día a día', role: 'caballerango', pro: true },
    pension: { label: 'Pensión, rancho o hípico', ic: '🏡', desc: 'Administro un lugar con caballos y personal', role: 'pension' },
    organizador: { label: 'Organizador de eventos', ic: '🏆', desc: 'Organizo competencias, cabalgatas o cursos', role: 'dueno' },
    otro: { label: 'Aficionado', ic: '🐴', desc: 'Me gustan los caballos: veo eventos y conozco la app', role: 'dueno' }
  };
  function myProfileType() { return (state.profile && state.profile.account_type) || ''; }
  function profilePicker(selected) {
    return '<div class="profile-pick">' + Object.keys(PROFILES).map(function (k) {
      var pr = PROFILES[k];
      return '<label class="pp"><input type="radio" name="account_type" value="' + k + '" required' + (selected === k ? ' checked' : '') + '>' +
        '<span class="pp-ic">' + pr.ic + '</span><span class="pp-tx"><b>' + pr.label + '</b><small>' + pr.desc + '</small></span></label>';
    }).join('') + '</div>';
  }
  // Papeles que se pueden elegir al invitar a alguien al equipo
  var TEAM_ROLES = ['veterinario', 'herrero', 'caballerango', 'pension', 'hipico', 'entrenador', 'administrador', 'dueno'];
  // Archivos por caballo
  var DOC_KINDS = {
    receta: { label: 'Receta', ic: '💊' },
    radiografia: { label: 'Radiografía', ic: '🩻' },
    estudio: { label: 'Estudio / análisis', ic: '🧪' },
    foto: { label: 'Foto', ic: '📷' },
    documento: { label: 'Documento', ic: '📄' },
    otro: { label: 'Otro', ic: '📎' }
  };
  var TYPES = {
    veterinaria: { label: 'Visita veterinaria', ic: '🩺', cls: 'green', bg: 'var(--ev-vet)', next: 'Próxima revisión', title: 'Motivo de la visita', titlePh: 'Revisión general, cojera, cólico…', findings: '¿Qué encontró?', treatment: '¿Qué le hizo? / Tratamiento', quick: [7, 14, 30] },
    herraje: { label: 'Herraje', ic: '🔨', cls: 'amber', bg: 'var(--ev-herraje)', next: 'Próximo herraje', title: 'Tipo de herraje', titlePh: 'Herraje completo, recorte…', treatment: 'Observaciones', quick: [35, 42, 56], defNext: 42 },
    vacuna: { label: 'Vacuna', ic: '💉', cls: 'sky', bg: 'var(--ev-vacuna)', next: 'Próximo refuerzo', title: 'Vacuna', titlePh: 'Influenza, tétanos, encefalitis…', treatment: 'Observaciones', quick: [30, 180, 365], defNext: 180 },
    desparasitacion: { label: 'Desparasitación', ic: '🪱', cls: 'violet', bg: 'var(--ev-desp)', next: 'Próxima desparasitación', title: 'Producto', titlePh: 'Ivermectina, fenbendazol…', treatment: 'Dosis / observaciones', quick: [60, 90, 120], defNext: 90 },
    reproduccion: { label: 'Chequeo reproductivo', ic: '🤰', cls: 'rose', bg: 'var(--ev-repro)', next: 'Próximo chequeo', title: 'Motivo', titlePh: 'Palpación, ecografía…', findings: 'Resultado', treatment: 'Indicaciones', quick: [7, 14, 30] },
    entrenamiento: { label: 'Entrenamiento', ic: '🏇', cls: '', bg: 'var(--ev-entreno)', next: 'Próxima sesión', title: 'Actividad', titlePh: 'Trabajo en pista, cabalgata…', treatment: 'Notas', quick: [1, 2, 7] },
    otro: { label: 'Otro', ic: '📝', cls: '', bg: 'var(--ev-otro)', next: 'Recordatorio', title: 'Título', titlePh: '¿Qué pasó?', treatment: 'Notas', quick: [7, 30] }
  };
  var REPRO = {
    vacia: { label: 'Vacía', cls: '' },
    en_celo: { label: 'Con actividad (celo)', cls: 'amber' },
    servida: { label: 'Servida', cls: 'sky' },
    cargada: { label: 'Cargada', cls: 'rose' },
    parida: { label: 'Parida', cls: 'green' }
  };

  // ---------- Utilidades ----------
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var p = String(s).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function today() { return toStr(new Date()); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return toStr(d); }
  function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
  var MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function fmt(s) { if (!s) return '—'; var d = parse(s); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
  function fmtShort(s) { var d = parse(s); return d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function age(birth) {
    if (!birth) return null;
    var months = diffDays(birth, today()) / 30.44;
    if (months < 12) return Math.max(0, Math.floor(months)) + ' meses';
    var y = Math.floor(months / 12);
    return y + (y === 1 ? ' año' : ' años');
  }
  function relative(s) {
    var n = diffDays(today(), s);
    if (n === 0) return { text: 'Hoy', cls: 'amber' };
    if (n === 1) return { text: 'Mañana', cls: 'amber' };
    if (n < 0) return { text: 'Vencido hace ' + (-n) + (n === -1 ? ' día' : ' días'), cls: 'red' };
    if (n <= 7) return { text: 'En ' + n + ' días', cls: 'amber' };
    return { text: fmtShort(s), cls: 'green' };
  }
  function ago(ts) {
    var mins = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
    if (mins < 1) return 'ahora';
    if (mins < 60) return 'hace ' + mins + ' min';
    var h = Math.round(mins / 60);
    if (h < 24) return 'hace ' + h + ' h';
    var d = Math.round(h / 24);
    if (d < 30) return 'hace ' + d + (d === 1 ? ' día' : ' días');
    return fmt(String(ts).slice(0, 10));
  }
  function myName() {
    var p = state.profile;
    return (p && p.full_name) || (state.session && state.session.user.email) || 'Alguien';
  }
  function uid() { return state.session && state.session.user.id; }
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }
  function errMsg(e) {
    var m = (e && (e.message || e.error_description)) || String(e);
    if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
    if (/Email not confirmed/i.test(m)) return 'Tu correo aún no está confirmado. Revisa tu bandeja de entrada.';
    if (/already registered/i.test(m)) return 'Ese correo ya tiene cuenta. Inicia sesión.';
    if (/Password should be at least/i.test(m)) return 'La contraseña debe tener al menos 6 caracteres.';
    if (/rate limit/i.test(m)) return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
    if (/ev_entries.*foreign key|foreign key.*ev_entries/i.test(m)) return 'Ya hay personas inscritas aquí, por eso no se puede borrar.';
    return m;
  }
  function go(path) { location.hash = '#' + path; }
  function formData(form) {
    var o = {};
    new FormData(form).forEach(function (v, k) { if (typeof v === 'string') o[k] = v.trim(); });
    return o;
  }
  function nul(v) { return v === '' || v == null ? null : v; }
  // Teléfono → número para WhatsApp (10 dígitos de México = se agrega el 52)
  function waNumber(phone) {
    var d = String(phone || '').replace(/\D/g, '');
    if (d.length === 10) d = '52' + d;
    return d.length >= 11 ? d : '';
  }
  function waUrl(phone, msg) { return 'https://wa.me/' + waNumber(phone) + (msg ? '?text=' + encodeURIComponent(msg) : ''); }
  // Rancho: misma clave aunque cambien mayúsculas, acentos o espacios
  function placeKey(name) {
    return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function fmtSize(n) { return !n ? '' : n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }

  // ---------- Datos ----------
  async function q(promise) {
    var r = await promise;
    if (r.error) throw r.error;
    return r.data;
  }
  async function loadHorses() {
    var r = await Promise.all([q(sb.from('horses').select('*').order('name')), loadPlaces()]);
    var horses = r[0];
    await attachPhotos(horses);
    return horses;
  }
  // ---------- Logos de pensiones, ranchos e hípicos ----------
  // placeCache.byId[id del lugar] y placeCache.byName[nombre normalizado] → { id, name, kind, logo_path, logo_url }
  // Si la base de datos aún no tiene los logos (falta correr el SQL), todo sigue funcionando con la casita 🏡.
  var placeCache = { byId: {}, byName: {} };
  async function loadPlaces() {
    var list = [];
    try { list = await q(sb.rpc('place_logos')); } catch (e) { list = []; }
    var byId = {}, byName = {};
    list.forEach(function (p) {
      p.logo_url = placeLogoUrl(p.logo_path);
      byId[p.id] = p;
      if (p.logo_url && !byName[placeKey(p.name)]) byName[placeKey(p.name)] = p;
    });
    placeCache = { byId: byId, byName: byName };
    return placeCache;
  }
  function placeLogoUrl(path) {
    return path ? sb.storage.from('place-logos').getPublicUrl(path).data.publicUrl : null;
  }
  // El lugar de un caballo: primero por su pensión (stable_id); si no, por el nombre escrito en su ficha
  function placeOf(h) {
    return (h.stable_id && placeCache.byId[h.stable_id]) || placeCache.byName[placeKey(h.place_name)] || null;
  }
  // Ícono del lugar: su logo, o la casita 🏡 si no tiene
  function placeIcon(p, cls) {
    return p && p.logo_url ? '<img class="' + (cls || 'tag-logo') + '" src="' + esc(p.logo_url) + '" alt="">' : '🏡';
  }
  // Cuadrito grande del lugar (listas y encabezados)
  function placeAvatar(p, big) {
    var logo = p && p.logo_url;
    return '<div class="avatar place' + (big ? ' lg' : '') + (logo ? ' logo' : '') + '">' + (logo ? '<img src="' + esc(logo) + '" alt="">' : '🏡') + '</div>';
  }
  var photoCache = {};
  async function attachPhotos(horses) {
    var need = horses.filter(function (h) { return h.photo_path && !photoCache[h.photo_path]; }).map(function (h) { return h.photo_path; });
    if (need.length) {
      var r = await sb.storage.from('horse-photos').createSignedUrls(need, 3600);
      (r.data || []).forEach(function (x) { if (x.signedUrl) photoCache[x.path] = x.signedUrl; });
    }
    horses.forEach(function (h) { h.photo_url = h.photo_path ? photoCache[h.photo_path] : null; });
  }
  async function loadEvents(horseId, limit) {
    var query = sb.from('horse_events').select('*').order('event_date', { ascending: false }).order('created_at', { ascending: false }).limit(limit || 300);
    if (horseId) query = query.eq('horse_id', horseId);
    return q(query);
  }
  async function loadRepro(horseId) {
    var query = sb.from('reproduction').select('*');
    if (horseId) query = query.eq('horse_id', horseId);
    return q(query);
  }

  function pendings(horses, events, repros) {
    var byHorse = {};
    horses.forEach(function (h) { byHorse[h.id] = h; });
    var latest = {};
    events.forEach(function (e) {
      if (!byHorse[e.horse_id] || e.type === 'otro') return;
      var key = e.horse_id + '|' + e.type + (e.type === 'vacuna' ? '|' + (e.title || '').toLowerCase() : '');
      if (!latest[key]) latest[key] = e; // los eventos vienen ordenados del más reciente al más antiguo
    });
    var items = [];
    Object.keys(latest).forEach(function (k) {
      var e = latest[k];
      if (!e.next_date) return;
      var t = TYPES[e.type];
      items.push({ horse: byHorse[e.horse_id], date: e.next_date, ic: t.ic, bg: t.bg, label: t.next + (e.type === 'vacuna' && e.title ? ' · ' + e.title : '') });
    });
    (repros || []).forEach(function (r) {
      var h = byHorse[r.horse_id];
      if (!h || h.sex !== 'yegua') return;
      if ((r.status === 'vacia' || r.status === 'en_celo') && r.next_service_date) {
        items.push({ horse: h, date: r.next_service_date, ic: '🐎', bg: 'var(--ev-repro)', label: 'Le toca caballo' });
      }
      if (r.status === 'cargada' && r.service_date) {
        items.push({ horse: h, date: addDays(r.service_date, GESTATION_DAYS), ic: '🍼', bg: 'var(--ev-repro)', label: 'Parto probable' });
      }
    });
    items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return items;
  }

  // ---------- Plantillas ----------
  function avatar(h, big) {
    return '<div class="avatar' + (big ? ' lg' : '') + '">' + (h.photo_url ? '<img src="' + esc(h.photo_url) + '" alt=""' + photoStyle(h) + '>' : '🐴') + '</div>';
  }
  // Encuadre de la foto: punto de enfoque (photo_x, photo_y en %) y zoom (photo_zoom, de 1 a 3)
  function framing(h) {
    return { photo_x: h.photo_x == null ? 50 : +h.photo_x, photo_y: h.photo_y == null ? 50 : +h.photo_y, photo_zoom: +h.photo_zoom || 1 };
  }
  function photoCss(f) {
    return 'object-position:' + f.photo_x + '% ' + f.photo_y + '%;transform:scale(' + f.photo_zoom + ');transform-origin:' + f.photo_x + '% ' + f.photo_y + '%';
  }
  function photoStyle(h) {
    var f = framing(h);
    return f.photo_x === 50 && f.photo_y === 50 && f.photo_zoom === 1 ? '' : ' style="' + photoCss(f) + '"';
  }
  // Acomodar la foto: se arrastra con el dedo o el mouse y se acerca con la barra.
  // Pinta dentro de "box" y regresa { get(): encuadre, setUrl(url): cambia la foto y la centra }
  function photoFramer(box, url, start) {
    var f = framing(start || {});
    box.innerHTML = '<div class="framer"><div class="avatar framer-view"><img alt="" draggable="false"></div>' +
      '<div class="framer-tools"><label class="small">🔍 Acercar<input type="range" min="1" max="3" step="0.05"></label>' +
      '<button type="button" class="btn small ghost">Centrar</button>' +
      '<p class="muted small" style="margin:0">Arrastra la foto para acomodarla. Así se verá en la ficha y en las listas.</p></div></div>';
    var view = box.querySelector('.framer-view'), img = view.querySelector('img'), zoom = box.querySelector('input[type=range]');
    function paint() { img.setAttribute('style', photoCss(f)); zoom.value = f.photo_zoom; }
    function setUrl(u) { box.classList.toggle('hidden', !u); if (u) img.src = u; }
    var drag = null;
    view.onpointerdown = function (ev) { drag = { x: ev.clientX, y: ev.clientY, fx: f.photo_x, fy: f.photo_y }; view.setPointerCapture(ev.pointerId); ev.preventDefault(); };
    view.onpointermove = function (ev) {
      if (!drag) return;
      var w = view.clientWidth || 1;
      // Mover hacia la derecha muestra lo que está a la izquierda (el enfoque baja)
      f.photo_x = Math.round(Math.max(0, Math.min(100, drag.fx - (ev.clientX - drag.x) / w * 100 / f.photo_zoom)));
      f.photo_y = Math.round(Math.max(0, Math.min(100, drag.fy - (ev.clientY - drag.y) / w * 100 / f.photo_zoom)));
      paint();
    };
    view.onpointerup = view.onpointercancel = function () { drag = null; };
    zoom.oninput = function () { f.photo_zoom = Math.round(parseFloat(zoom.value) * 100) / 100; paint(); };
    box.querySelector('button').onclick = function () { f = framing({}); paint(); };
    setUrl(url); paint();
    return {
      get: function () { return { photo_x: f.photo_x, photo_y: f.photo_y, photo_zoom: f.photo_zoom }; },
      setUrl: function (u) { f = framing({}); setUrl(u); paint(); }
    };
  }
  function horseSub(h) {
    return [h.sex && SEX[h.sex], h.breed, h.color, age(h.birth_date)].filter(Boolean).join(' · ');
  }
  function horseRow(h, extra) {
    return '<a class="card horse-row" href="#/caballo/' + h.id + '">' + avatar(h) +
      '<div class="info"><strong>' + esc(h.name) + '</strong><div class="sub">' + esc(horseSub(h) || 'Sin datos aún') + '</div>' + (extra || '') + '</div>' +
      '<span class="chev">›</span></a>';
  }
  function pendRow(p, showHorse) {
    var r = relative(p.date);
    return '<a class="card pend" href="#/caballo/' + p.horse.id + '">' +
      '<div class="ev-ic" style="background:' + p.bg + '">' + p.ic + '</div>' +
      '<div class="info"><strong>' + esc(p.label) + '</strong><span class="muted small">' + (showHorse ? esc(p.horse.name) + ' · ' : '') + fmt(p.date) + '</span></div>' +
      '<span class="tag ' + r.cls + '">' + esc(r.text) + '</span></a>';
  }
  function eventCard(e, opts) {
    opts = opts || {};
    var t = TYPES[e.type] || TYPES.otro;
    var who = e.created_by === uid() && (!e.created_by_name || e.created_by_name === myName()) ? 'Tú' : (e.created_by_name || 'Equipo');
    var det = '';
    if (e.findings) det += '<b>' + esc(t.findings || 'Hallazgos') + '</b><p>' + esc(e.findings) + '</p>';
    if (e.treatment) det += '<b>' + esc(t.treatment || 'Notas') + '</b><p>' + esc(e.treatment) + '</p>';
    if (e.next_date) det += '<b>' + esc(t.next) + ':</b> ' + fmt(e.next_date);
    var canDelete = opts.canDelete && (e.created_by === uid() || opts.isOwner);
    var canEdit = opts.canDelete && (e.created_by === uid() || opts.isOwner || (opts.myMemberId && (e.editors || []).indexOf(opts.myMemberId) >= 0));
    return '<div class="card ev">' +
      '<div class="ev-ic" style="background:' + t.bg + '">' + t.ic + '</div>' +
      '<div class="ev-body"><div class="ev-top"><strong>' + esc(e.title || t.label) + '</strong><span class="ev-meta">' + fmtShort(e.event_date) + '</span></div>' +
      '<div class="ev-meta">' + (opts.horseName ? esc(opts.horseName) + ' · ' : '') + esc(t.label) + ' · ' + esc(who) + '</div>' +
      (det ? '<div class="ev-detail">' + det + '</div>' : '') +
      (e.visible_to || e.hidden_from_owner ? '<div class="badges" style="margin-top:6px">' + (e.hidden_from_owner ? '<span class="tag red">🙈 Oculto al dueño</span>' : '') + (e.visible_to ? '<span class="tag violet">🔒 Visible solo para algunos</span>' : '') + '</div>' : '') +
      (canEdit || canDelete ? '<div class="btn-row" style="margin-top:8px">' + (canEdit ? '<a class="btn ghost small" href="#/caballo/' + e.horse_id + '/registro/' + e.id + '">Editar</a>' : '') + (canDelete ? '<button class="btn danger small" data-del-event="' + e.id + '">Borrar</button>' : '') + '</div>' : '') +
      '</div></div>';
  }

  function shell(opts, content) {
    if (opts.seq !== undefined && opts.seq !== routeSeq) throw STALE; // ya hay otra pantalla más nueva
    var nav = opts.nav || '';
    var logged = !!state.session;
    var top = opts.back
      ? '<button class="back" onclick="history.length > 1 ? history.back() : (location.hash = \'' + esc(opts.back) + '\')" aria-label="Regresar">‹</button><div class="title">' + esc(opts.title || '') + '</div>'
      : '<a class="brand" href="#/"><picture><source srcset="/brand/head-dark.png?v=3" media="(prefers-color-scheme: dark)"><img src="/brand/head.png?v=3" alt=""></picture>TrotApp</a><div class="title"></div>';
    $app.innerHTML =
      '<header class="topbar"><div class="wrap">' + top + (opts.action || '') +
      (logged ? '<a class="bell" href="#/avisos" aria-label="Avisos">🔔<span id="bellCount" class="hidden"></span></a>' : '') +
      (window.TrotMenu ? window.TrotMenu.button() : '') +
      '</div></header>' +
      '<main><div class="wrap">' + content + '</div></main>' +
      (logged
        ? '<nav class="bottom"><div class="wrap">' +
          '<a href="#/" class="' + (nav === 'home' ? 'on' : '') + '"><span>🏠</span>Inicio</a>' +
          '<a href="#/caballos" class="' + (nav === 'horses' ? 'on' : '') + '"><span class="ic-img"><picture><source srcset="/brand/head-dark.png?v=3" media="(prefers-color-scheme: dark)"><img src="/brand/head.png?v=3" alt=""></picture></span>Caballos</a>' +
          '<a href="#/registrar" class="plus"><span>+</span>Registrar</a>' +
          '<a href="#/eventos" class="' + (nav === 'events' ? 'on' : '') + '"><span>🏆</span>Eventos</a>' +
          '<a href="#/cuenta" class="' + (nav === 'account' ? 'on' : '') + '"><span>👤</span>Cuenta</a>' +
          '</div></nav>'
        // Sin cuenta solo se pueden ver los eventos
        : '<nav class="bottom guest"><div class="wrap">' +
          '<a href="#/eventos" class="' + (nav === 'events' ? 'on' : '') + '"><span>🏆</span>Eventos</a>' +
          '<a href="#/entrar"><span>👤</span>Entrar</a>' +
          '</div></nav>');
    window.scrollTo(0, 0);
    if (logged) updateBell();
  }
  // Número de avisos sin leer en la campanita
  var bellTimer = null;
  function updateBell() {
    clearTimeout(bellTimer);
    bellTimer = setTimeout(async function () {
      try {
        var r = await sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
        var el = document.getElementById('bellCount');
        if (!el || r.error) return;
        el.textContent = r.count > 9 ? '9+' : String(r.count || '');
        el.classList.toggle('hidden', !r.count);
      } catch (e) { /* sin conexión: no pasa nada */ }
    }, 150);
  }
  function loading() { $app.innerHTML = '<div class="loading">Cargando… 🐴</div>'; }

  // ---------- Vistas: acceso ----------
  function viewAuth(mode, message) {
    mode = mode || 'login';
    $app.innerHTML =
      '<div class="auth"><div class="card">' +
      '<picture><source srcset="/brand/logo-dark.png?v=3" media="(prefers-color-scheme: dark)"><img class="logo" src="/brand/logo.png?v=3" alt="TrotApp"></picture>' +
      '<p class="muted">La información de tu caballo, a la mano.</p>' +
      (sessionStorage.getItem('trotapp_invite') ? '<div class="notice">Te invitaron a un equipo. Entra o crea tu cuenta para aceptar.</div>' : '') +
      (/^\/unirme\//.test(sessionStorage.getItem('trotapp_back') || '') ? '<div class="notice">Entra o crea tu cuenta para pedir acceso a la pensión.</div>' : '') +
      (/^#\/caballo\//.test(location.hash) ? '<div class="notice">🐴 Entra para ver la ficha de este caballo. Al entrar te llevamos directo a él.</div>' : '') +
      '<div class="tabs"><button data-mode="login" class="' + (mode === 'login' ? 'on' : '') + '">Entrar</button><button data-mode="signup" class="' + (mode === 'signup' ? 'on' : '') + '">Crear cuenta</button></div>' +
      (message ? '<div class="notice">' + esc(message) + '</div>' : '') +
      '<div id="err"></div>' +
      '<form id="authForm">' +
      (mode === 'signup' ? '<div class="field"><label>Tu nombre</label><input name="name" required maxlength="100" placeholder="Ej. Mariana Torres" autocomplete="name"></div>' +
        '<fieldset><legend>¿Cómo usarás TrotApp?</legend><p class="muted small" style="margin-top:0">Elige lo que más te describe. Lo puedes cambiar después.</p>' + profilePicker('') + '</fieldset>' : '') +
      '<div class="field"><label>Correo</label><input name="email" type="email" required autocomplete="email" placeholder="tu@correo.com"></div>' +
      '<div class="field"><label>Contraseña</label><input name="password" type="password" required minlength="6" autocomplete="' + (mode === 'signup' ? 'new-password' : 'current-password') + '" placeholder="Mínimo 6 caracteres"></div>' +
      '<button class="btn block" type="submit">' + (mode === 'signup' ? 'Crear cuenta' : 'Entrar') + '</button>' +
      '</form>' +
      '<p class="small muted" style="margin-top:16px;text-align:center"><a href="#/eventos">🏆 Ver eventos sin cuenta</a> · <a href="/">Página de TrotApp</a></p>' +
      '</div></div>';
    $app.querySelectorAll('[data-mode]').forEach(function (b) {
      b.onclick = function () { viewAuth(b.getAttribute('data-mode')); };
    });
    document.getElementById('authForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var f = formData(ev.target);
      var btn = ev.target.querySelector('button');
      btn.disabled = true;
      document.getElementById('err').innerHTML = '';
      try {
        if (mode === 'signup') {
          var r = await sb.auth.signUp({
            email: f.email, password: f.password,
            options: { data: { full_name: f.name, account_type: f.account_type }, emailRedirectTo: location.origin + '/app/' }
          });
          if (r.error) throw r.error;
          if (!r.data.session) {
            viewAuth('login', 'Te enviamos un correo para confirmar tu cuenta. Ábrelo y luego entra aquí.');
            return;
          }
        } else {
          var r2 = await sb.auth.signInWithPassword({ email: f.email, password: f.password });
          if (r2.error) throw r2.error;
        }
      } catch (e) {
        document.getElementById('err').innerHTML = '<div class="error">' + esc(errMsg(e)) + '</div>';
        btn.disabled = false;
      }
    };
  }

  // ---------- Vistas: inicio ----------
  async function viewHome() {
    var seq = routeSeq;
    loading();
    // Los eventos se cargan al mismo tiempo que los caballos (lo que vaya saliendo se ve al entrar)
    var data = await Promise.all([loadHorses(), loadEvents(null, 400), loadRepro(),
      window.TrotEventos ? window.TrotEventos.homeSection(6) : '',
      window.TrotPagos ? window.TrotPagos.homeSection() : '',
      window.TrotPension ? window.TrotPension.workSection() : { html: '', count: 0 }]);
    var horses = data[0], events = data[1], repros = data[2], evHtml = data[3], payHtml = data[4], work = data[5];
    var name = (state.profile && state.profile.full_name || '').split(' ')[0];
    var ptype = myProfileType(), prof = PROFILES[ptype] || null;
    var html = '<h1>Hola' + (name ? ', ' + esc(name) : '') + '</h1>' +
      (prof ? '<p class="muted small" style="margin:-6px 0 10px"><a href="#/cuenta" class="tag">' + prof.ic + ' ' + esc(prof.label) + '</a></p>' : '') +
      '<div class="quick">' + homeQuickLinks(ptype) + '</div>';

    // Si trabajo en una pensión (caballerango, personal), lo primero que veo es la pensión y qué come cada caballo
    html += work.html;

    if (!horses.length) {
      if (!work.count) {
        var em = homeEmpty(ptype);
        html += '<div class="card empty"><div class="big">' + em.ic + '</div><h2>' + em.title + '</h2>' +
          '<p>' + em.text + '</p>' +
          '<div class="btn-row" style="justify-content:center">' + em.buttons + '</div></div>';
      }
      html += evHtml;
      shell({ seq: seq,  nav: 'home' }, html);
      return;
    }

    var horseById = {};
    horses.forEach(function (h) { horseById[h.id] = h; });

    // Antes aquí iban todos los pendientes; ahora van los próximos eventos.
    // Los pendientes se siguen viendo en cada caballo y en cada rancho.
    // Pagos de pensión del dueño (solo aparece si alguna pensión le cobra)
    html += payHtml + evHtml;

    var recent = events.slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }).slice(0, 6);
    html += '<div class="section"><div class="section-head"><h2>🔔 Novedades</h2></div>';
    html += recent.length ? '<div class="list">' + recent.map(function (e) {
      return eventCard(e, { horseName: horseById[e.horse_id] && horseById[e.horse_id].name });
    }).join('') + '</div>' : '<div class="card empty small">Aquí verás lo que registre tu equipo.</div>';
    html += '</div>';

    // Criador: sus yeguas y cómo va cada una, a la vista
    if (ptype === 'criador') {
      var reproBy = {};
      repros.forEach(function (r) { reproBy[r.horse_id] = r; });
      var mares = horses.filter(function (h) { return h.sex === 'yegua'; });
      html += '<div class="section"><div class="section-head"><h2>🐣 Yeguas</h2><span class="muted small">' + mares.length + '</span></div>';
      html += mares.length ? '<div class="list">' + mares.map(function (h) {
        var st = REPRO[(reproBy[h.id] || {}).status];
        return '<a class="card horse-row" href="#/caballo/' + h.id + '/reproduccion">' + avatar(h) +
          '<div class="info"><strong>' + esc(h.name) + '</strong><div class="sub">' + (st ? '<span class="tag ' + st.cls + '">' + st.label + '</span>' : '<span class="tag">Sin registrar</span>') + '</div></div><span class="chev">›</span></a>';
      }).join('') + '</div>' : '<div class="card empty small">Cuando agregues una yegua, aquí verás si está vacía, servida o cargada.</div>';
      html += '</div>';
    }

    html += '<div class="section"><div class="section-head"><h2>🐴 ' + (prof && prof.pro ? 'Caballos que atiendo' : 'Mis caballos') + '</h2><a href="#/caballos/nuevo" class="btn small ghost">+ Agregar</a></div>' +
      '<div class="list">' + horses.map(function (h) { return horseRow(h); }).join('') + '</div></div>';
    shell({ seq: seq,  nav: 'home' }, html);
  }

  // Accesos rápidos del inicio: primero lo que más usa cada perfil
  function homeQuickLinks(ptype) {
    var L = {
      contactos: '<a href="#/contactos">👥 ' + (PROFILES[ptype] && PROFILES[ptype].pro ? 'Mis clientes' : 'Contactos') + '</a>',
      pensiones: '<a href="#/pensiones">🏡 ' + (ptype === 'pension' ? 'Mi pensión' : 'Pensiones') + '</a>',
      eventos: '<a href="#/eventos">🏆 Eventos</a>',
      organizar: '<a href="#/organizar">📣 Organizar evento</a>',
      registrar: '<a href="#/registrar">✍️ Registrar visita</a>'
    };
    var order = ptype === 'pension' ? ['pensiones', 'contactos', 'eventos']
      : ptype === 'organizador' ? ['organizar', 'eventos', 'contactos']
      : ptype === 'otro' ? ['eventos', 'contactos', 'pensiones']
      : PROFILES[ptype] && PROFILES[ptype].pro ? ['registrar', 'contactos', 'pensiones', 'eventos']
      : ['contactos', 'pensiones', 'eventos'];
    return order.map(function (k) { return L[k]; }).join('');
  }
  // Pantalla de inicio sin caballos: el mensaje cambia según el perfil
  function homeEmpty(ptype) {
    var add = '<a class="btn" href="#/caballos/nuevo">+ Agregar caballo</a>';
    var pr = PROFILES[ptype];
    if (pr && pr.pro) return { ic: pr.ic, title: 'Aún no tienes caballos que atiendas',
      text: 'Cuando un dueño te invite al equipo de su caballo, aparecerá aquí. También puedes dar de alta el caballo de un cliente y después invitar al dueño.',
      buttons: '<a class="btn" href="#/caballos/nuevo">+ Caballo de un cliente</a>' };
    if (ptype === 'pension') return { ic: '🏡', title: 'Empieza con tu pensión',
      text: 'Crea tu pensión para llevar las dietas, las entregas de alimento y a tu personal. Luego agrega los caballos que viven ahí.',
      buttons: '<a class="btn" href="#/pensiones">🏡 Crear mi pensión</a>' + add.replace('class="btn"', 'class="btn ghost"') };
    if (ptype === 'organizador') return { ic: '🏆', title: 'Publica tu primer evento',
      text: 'Crea tu convocatoria con categorías y cupos, y recibe inscripciones con lista de espera.',
      buttons: '<a class="btn" href="#/organizar">📣 Organizar evento</a>' };
    if (ptype === 'otro') return { ic: '🏆', title: 'Bienvenido a TrotApp',
      text: 'Descubre competencias, cabalgatas y cursos cerca de ti. Si un día tienes caballo, aquí llevas su bitácora, pendientes y equipo.',
      buttons: '<a class="btn" href="#/eventos">🏆 Ver eventos</a>' + add.replace('class="btn"', 'class="btn ghost"') };
    if (ptype === 'criador') return { ic: '🐣', title: 'Aún no tienes caballos',
      text: 'Registra tus yeguas y sementales para llevar celos, servicios, preñeces y potros.',
      buttons: add };
    return { ic: '🐴', title: 'Aún no tienes caballos',
      text: 'Registra tu primer caballo para empezar a llevar su bitácora, pendientes y equipo.', buttons: add };
  }

  // "Míos" = soy el dueño y no lo registré para otra persona (en ese caso creator_role guarda mi papel)
  function isMine(h) { return h.owner_id === uid() && !h.creator_role; }

  // Agrupa los caballos por rancho o pensión (mismo nombre = mismo rancho)
  function groupPlaces(horses) {
    var groups = {}, order = [];
    horses.forEach(function (h) {
      var k = placeKey(h.place_name) || '_';
      if (!groups[k]) { groups[k] = { key: k, name: k === '_' ? 'Sin rancho asignado' : h.place_name.trim(), horses: [] }; order.push(k); }
      groups[k].horses.push(h);
      if (k !== '_' && !groups[k].place) groups[k].place = placeOf(h);
    });
    return order.map(function (k) { return groups[k]; }).sort(function (a, b) {
      if (a.key === '_') return 1; if (b.key === '_') return -1;
      return a.name.localeCompare(b.name, 'es');
    });
  }
  function pendSummary(pend) {
    var late = 0, soon = 0;
    pend.forEach(function (p) { var n = diffDays(today(), p.date); if (n < 0) late++; else if (n <= 7) soon++; });
    if (late) return '<span class="tag red">' + late + (late === 1 ? ' vencido' : ' vencidos') + '</span>';
    if (soon) return '<span class="tag amber">' + soon + ' esta semana</span>';
    return pend.length ? '<span class="tag green">' + pend.length + ' al día</span>' : '<span class="tag">Sin pendientes</span>';
  }

  // Pendientes "guardados" detrás de un botón tipo notificación (se abre y se cierra al picarle)
  function pendNotif(pend, withHorse) {
    var late = pend.filter(function (p) { return diffDays(today(), p.date) < 0; }).length;
    return '<button class="btn ghost small place-notif" id="toggle-pend" aria-expanded="false">🔔 Pendientes' +
      (late ? ' <span class="tag red">' + late + (late === 1 ? ' vencido' : ' vencidos') + '</span>' : '') +
      ' <span class="muted small">' + pend.length + '</span> <span class="chev">▾</span></button>' +
      '<div class="section" id="pend-panel" hidden>' +
      (pend.length ? '<div class="list">' + pend.map(function (p) { return pendRow(p, withHorse); }).join('') + '</div>' : '<div class="card empty small">Sin pendientes.</div>') + '</div>';
  }
  function bindPendNotif() {
    var tbtn = document.getElementById('toggle-pend'), panel = document.getElementById('pend-panel');
    if (tbtn && panel) tbtn.onclick = function () {
      panel.hidden = !panel.hidden;
      tbtn.setAttribute('aria-expanded', String(!panel.hidden));
      tbtn.querySelector('.chev').textContent = panel.hidden ? '▾' : '▴';
    };
  }

  async function viewHorses() {
    var seq = routeSeq;
    loading();
    var data = await Promise.all([loadHorses(), loadEvents(null, 600), loadRepro(), stableLogHorses()]);
    var horses = data[0], events = data[1], repros = data[2];
    // Caballos de la pensión donde trabajo (sin repetir los que ya veo como dueño o equipo)
    var seen = {};
    horses.forEach(function (h) { seen[h.id] = 1; });
    var work = data[3].filter(function (h) { return !seen[h.id]; });
    await attachPhotos(work);
    var workHtml = work.length ? '<div class="section"><h2>🏡 En la pensión donde trabajo</h2><div class="list">' + work.map(function (h) {
      return '<a class="card horse-row" href="#/pension/' + h.stable_id + '/caballo/' + h.id + '">' + avatar(h) +
        '<div class="info"><strong>' + esc(h.name) + '</strong><div class="sub">' + esc(h.stable_name) + (h.owner_name ? ' · Dueño: ' + esc(h.owner_name) : '') + '</div></div><span class="chev">›</span></a>';
    }).join('') + '</div></div>' : '';
    var mode = localStorage.getItem('trotapp_horses_mode') || 'ranchos';
    var hasPlaces = horses.some(function (h) { return placeKey(h.place_name); });
    if (!hasPlaces) mode = 'todos';
    var html = '<div class="section-head"><h1 style="margin:0">Caballos</h1><a href="#/caballos/nuevo" class="btn small">+ Agregar</a></div>';
    if (!horses.length) {
      html += workHtml || '<div class="card empty" style="margin-top:16px"><div class="big">🐴</div><p>Todavía no hay caballos.</p></div>';
      shell({ seq: seq, nav: 'horses' }, html);
      return;
    }
    html += workHtml;
    if (hasPlaces) {
      html += '<div class="tabs seg"><button data-mode="ranchos" class="' + (mode === 'ranchos' ? 'on' : '') + '">🏡 Por rancho</button><button data-mode="todos" class="' + (mode === 'todos' ? 'on' : '') + '">🐴 Todos</button></div>';
    }
    if (mode === 'ranchos') {
      html += '<div class="list" style="margin-top:4px">' + groupPlaces(horses).map(function (g) {
        var pend = pendings(g.horses, events, repros);
        return '<a class="card horse-row" href="#/rancho/' + encodeURIComponent(g.key) + '">' +
          (g.key === '_' ? '<div class="avatar place">❔</div>' : placeAvatar(g.place)) +
          '<div class="info"><strong>' + esc(g.name) + '</strong><div class="sub">' + g.horses.length + (g.horses.length === 1 ? ' caballo · ' : ' caballos · ') +
          esc(g.horses.map(function (h) { return h.name; }).join(', ')) + '</div><div class="badges" style="margin-top:4px">' + pendSummary(pend) + '</div></div>' +
          '<span class="chev">›</span></a>';
      }).join('') + '</div>';
    } else {
      var mine = horses.filter(isMine);
      var shared = horses.filter(function (h) { return !isMine(h); });
      if (mine.length) html += '<div class="section"><h2>Míos</h2><div class="list">' + mine.map(function (h) { return horseRow(h); }).join('') + '</div></div>';
      if (shared.length) html += '<div class="section"><h2>Donde soy parte del equipo</h2><div class="list">' + shared.map(function (h) {
        return horseRow(h, h.owner_id === uid() ? '<div class="sub">⏳ Esperando a que ' + esc(h.owner_name || 'el dueño') + ' acepte</div>' : '');
      }).join('') + '</div></div>';
      if (!hasPlaces) html += '<p class="muted small" style="margin-top:16px">💡 Escribe el rancho o pensión en la ficha de cada caballo (botón Editar) y aquí podrás verlos agrupados por lugar.</p>';
    }
    shell({ seq: seq, nav: 'horses' }, html);
    $app.querySelectorAll('.seg [data-mode]').forEach(function (b) {
      b.onclick = function () { localStorage.setItem('trotapp_horses_mode', b.getAttribute('data-mode')); viewHorses(); };
    });
  }

  // ---------- Vista: un rancho o pensión ----------
  async function viewPlace(key) {
    var seq = routeSeq;
    loading();
    var data = await Promise.all([loadHorses(), loadEvents(null, 600), loadRepro()]);
    var g = groupPlaces(data[0]).filter(function (x) { return x.key === key; })[0];
    if (!g) { shell({ seq: seq, back: '#/caballos', title: 'Rancho' }, '<div class="card empty">Ya no hay caballos en este lugar.</div>'); return; }
    var pend = pendings(g.horses, data[1], data[2]);
    var owners = {};
    function otherOwner(h) { return (h.owner_id !== uid() || h.creator_role) && h.owner_name; }
    g.horses.forEach(function (h) { if (otherOwner(h)) owners[h.owner_name] = 1; });
    var html = '<div class="hero-horse">' + (key === '_' ? '<div class="avatar lg place">❔</div>' : placeAvatar(g.place, true)) + '<div style="min-width:0"><h1>' + esc(g.name) + '</h1>' +
      '<div class="muted small">' + g.horses.length + (g.horses.length === 1 ? ' caballo' : ' caballos') + (Object.keys(owners).length ? ' · Dueños: ' + esc(Object.keys(owners).join(', ')) : '') + '</div>' +
      '</div></div>';
    // Los pendientes van detrás de un botón tipo notificación: primero se ven los caballos
    html += pendNotif(pend, true);
    html += '<div class="section"><h2>🐴 Caballos</h2><div class="list">' + g.horses.map(function (h) {
      return horseRow(h, otherOwner(h) ? '<div class="sub">Dueño: ' + esc(h.owner_name) + '</div>' : '');
    }).join('') + '</div></div>';
    if (key === '_') html += '<p class="muted small" style="margin-top:14px">Para mover un caballo a un rancho, abre su ficha, toca <b>Editar</b> y escribe el rancho o pensión.</p>';
    shell({ seq: seq, back: '#/caballos', title: g.name }, html);
    bindPendNotif();
  }

  // ---------- Vistas: ficha del caballo ----------
  async function getHorse(id) {
    var r = await Promise.all([q(sb.from('horses').select('*').eq('id', id).maybeSingle()), loadPlaces()]);
    var h = r[0];
    if (h) await attachPhotos([h]);
    return h;
  }
  // ¿Qué puedo hacer con este caballo? Dueño o administrador del equipo
  async function myAccess(h) {
    if (h.owner_id === uid()) return { isOwner: true, canManage: true, memberId: null };
    var m = (await q(sb.from('horse_members').select('id, can_manage').eq('horse_id', h.id).eq('user_id', uid())))[0];
    return { isOwner: false, canManage: !!(m && m.can_manage), memberId: m ? m.id : null };
  }
  function horseTabs(h, tab) {
    var tabs = [['ficha', 'Ficha'], ['bitacora', 'Bitácora'], ['alimentacion', 'Alimentación'], ['archivos', 'Archivos'], ['equipo', 'Equipo']];
    if (h.sex === 'yegua') tabs.push(['reproduccion', 'Reproducción']);
    return '<div class="htabs">' + tabs.map(function (t) {
      return '<a href="#/caballo/' + h.id + (t[0] === 'ficha' ? '' : '/' + t[0]) + '" class="' + (tab === t[0] ? 'on' : '') + '">' + t[1] + '</a>';
    }).join('') + '</div>';
  }
  function horseHeader(h) {
    var isOwner = h.owner_id === uid();
    return '<div class="hero-horse">' + avatar(h, true) + '<div style="min-width:0"><h1>' + esc(h.name) + '</h1>' +
      '<div class="muted small">' + esc(horseSub(h) || 'Completa su ficha') + '</div>' +
      '<div class="badges">' + (h.is_registered && h.registration_number ? '<span class="tag green">Reg. ' + esc(h.registration_number) + '</span>' : '') +
      (h.microchip ? '<span class="tag sky">Chip ' + esc(h.microchip) + '</span>' : '') +
      (placeKey(h.place_name) ? '<a class="tag" href="#/rancho/' + encodeURIComponent(placeKey(h.place_name)) + '">' + placeIcon(placeOf(h)) + ' ' + esc(h.place_name) + '</a>' : '') +
      (!isOwner ? '<span class="tag violet">Soy parte del equipo</span>' : h.creator_role ? '<span class="tag amber">⏳ Esperando al dueño</span>' : '') + '</div></div></div>';
  }

  async function viewHorse(id, tab) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id);
    // El personal de la pensión no ve la ficha completa: lo mandamos a la vista del caballo en su pensión (ahí ve la dieta)
    if (!h && window.TrotPension) { var st = await window.TrotPension.feedStable(id); if (st) { go('/pension/' + st + '/caballo/' + id); return; } }
    if (!h) { noHorseAccess(seq); return; }
    var acc = await myAccess(h);
    var isOwner = acc.isOwner, canManage = acc.canManage;
    var action = canManage && tab === 'ficha' ? '<a class="btn small ghost" href="#/caballo/' + h.id + '/editar">Editar</a>' : '';
    var html = horseHeader(h) + horseTabs(h, tab);
    var after = null;

    if (tab === 'ficha') {
      var data = await Promise.all([loadEvents(h.id), loadRepro(h.id)]);
      var pend = pendings([h], data[0], data[1]);
      var transfer = canManage ? (await q(sb.from('horse_members').select('display_name').eq('horse_id', h.id).eq('transfer_ownership', true)))[0] : null;
      if (transfer) html += '<div class="notice" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>👑 <strong>' + esc(transfer.display_name || 'El dueño') + '</strong> aún no se une a TrotApp.</span><a class="btn small" href="#/caballo/' + h.id + '/compartir">Compartir con el dueño</a></div>';
      html += '<a class="btn block" href="#/caballo/' + h.id + '/registrar">+ Registrar algo</a>';
      html += pendNotif(pend, false);
      // Resumen de la alimentación: solo aparece si la pensión te deja verla (mismas reglas que la pestaña Alimentación)
      if (window.TrotPension) html += await window.TrotPension.feedSummary(h.id);
      // Pagos de la pensión: solo aparece si el caballo tiene cobros y puedo verlos
      if (window.TrotPagos) html += await window.TrotPagos.horseSummary(h.id);
      html += '<a class="btn block ghost" style="margin-top:10px" href="#/caballo/' + h.id + '/qr">🔳 QR para la caballeriza</a>';
      html += '<div class="section"><h2>🪪 Identidad</h2><div class="kv">' +
        (h.owner_name ? '<div class="full"><b>Dueño</b><span>' + esc(h.owner_name) + (transfer ? ' · aún no se une' : '') + '</span></div>' : '') +
        (h.place_name ? '<div class="full"><b>Rancho o pensión</b><span>' + esc(h.place_name) + '</span></div>' : '') +
        kv('Raza', h.breed) + kv('Color', h.color) + kv('Sexo', h.sex && SEX[h.sex]) +
        kv('Edad', h.birth_date ? age(h.birth_date) + ' (' + fmt(h.birth_date) + ')' : null) +
        kv('Registro', h.is_registered ? 'Sí' + (h.registration_number ? ' · ' + h.registration_number : '') : 'No') +
        kv('Microchip', h.microchip) +
        (h.markings ? '<div class="full"><b>Señas particulares</b><span>' + esc(h.markings) + '</span></div>' : '') +
        '</div></div>';
      html += '<div class="section"><h2>🌳 Genealogía</h2><div class="tree">' +
        '<div><small>Abuelos paternos</small>' + esc(h.sire_sire || '—') + ' · ' + esc(h.sire_dam || '—') + '</div>' +
        '<div><small>Abuelos maternos</small>' + esc(h.dam_sire || '—') + ' · ' + esc(h.dam_dam || '—') + '</div>' +
        '<div><small>Padre</small>' + esc(h.sire || '—') + '</div>' +
        '<div><small>Madre</small>' + esc(h.dam || '—') + '</div>' +
        '<div class="me">🐴 ' + esc(h.name) + '</div></div></div>';
      // Opciones para dejar de ver el caballo: el dueño lo elimina, el equipo se sale
      if (isOwner) {
        html += '<div class="section card"><h2>🗑️ Eliminar caballo</h2>' +
          '<p class="muted small">Si ya no lo necesitas en TrotApp, elimínalo. Se borra su ficha, bitácora, archivos y equipo para todos. No se puede deshacer.</p>' +
          (!h.creator_role ? '<p class="muted small">¿Lo vendiste o en realidad es de otra persona? Mejor <a href="#/caballo/' + h.id + '/traspasar">traspásalo a su dueño</a> y así no se pierde su historial.</p>' : '') +
          '<button class="btn danger block" type="button" id="delHorseFicha">Eliminar a ' + esc(h.name) + '</button></div>';
      } else if (acc.memberId) {
        html += '<div class="section card"><h2>🚪 Salir del equipo</h2>' +
          '<p class="muted small">Si ya no trabajas con ' + esc(h.name) + ', sal de su equipo y dejará de aparecerte. Su información no se borra: el dueño la conserva y puede volver a invitarte.</p>' +
          '<button class="btn danger block" type="button" id="leaveHorseFicha">Salir del equipo de ' + esc(h.name) + '</button></div>';
      }
      after = function () {
        var del = document.getElementById('delHorseFicha');
        if (del) del.onclick = function () { deleteHorse(h); };
        var leave = document.getElementById('leaveHorseFicha');
        if (leave) leave.onclick = function () { leaveTeam(h, acc.memberId); };
        bindPendNotif();
      };
    }

    if (tab === 'bitacora') {
      var evs = await loadEvents(h.id);
      var myMemberId = acc.memberId;
      html += '<a class="btn block" href="#/caballo/' + h.id + '/registrar">+ Registrar algo</a>';
      html += '<div class="section">' + (evs.length ? '<div class="list">' + evs.map(function (e) { return eventCard(e, { canDelete: true, isOwner: isOwner, myMemberId: myMemberId }); }).join('') + '</div>'
        : '<div class="card empty small">Todavía no hay registros. Empieza con la última visita del veterinario o el último herraje.</div>') + '</div>';
      after = function () {
        $app.querySelectorAll('[data-del-event]').forEach(function (b) {
          b.onclick = async function () {
            if (!confirm('¿Borrar este registro?')) return;
            try { await q(sb.from('horse_events').delete().eq('id', b.getAttribute('data-del-event'))); toast('Registro borrado'); viewHorse(id, 'bitacora'); }
            catch (e) { alert(errMsg(e)); }
          };
        });
      };
    }

    if (tab === 'archivos') {
      var docs = await q(sb.from('horse_documents').select('*').eq('horse_id', h.id).order('doc_date', { ascending: false }).order('created_at', { ascending: false }));
      var urls = {};
      if (docs.length) {
        var su = await sb.storage.from('horse-docs').createSignedUrls(docs.map(function (d) { return d.file_path; }), 3600);
        (su.data || []).forEach(function (x) { if (x.signedUrl) urls[x.path] = x.signedUrl; });
      }
      html += '<form id="docForm" class="card"><h2>📎 Subir archivo</h2><p class="muted small">Recetas, radiografías, estudios, facturas o cualquier papel importante de ' + esc(h.name) + '. Fotos o PDF de hasta 15 MB. Lo ve todo el equipo.</p><div id="err"></div>' +
        '<div class="field"><label>Archivo</label><input type="file" name="file" accept="image/*,application/pdf,.pdf,.heic" required></div>' +
        '<div class="grid2"><div class="field"><label>Tipo</label><select name="kind">' + Object.keys(DOC_KINDS).map(function (k) { return '<option value="' + k + '">' + DOC_KINDS[k].ic + ' ' + DOC_KINDS[k].label + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>Fecha</label><input type="date" name="doc_date" value="' + today() + '" required></div></div>' +
        '<div class="field"><label>Título</label><input name="title" maxlength="120" required placeholder="Ej. Receta antiinflamatorio, Rx mano izquierda"></div>' +
        '<div class="field"><label>Notas <span class="opt">opcional</span></label><textarea name="notes" maxlength="1000" style="min-height:60px"></textarea></div>' +
        '<button class="btn block" type="submit">Subir archivo</button></form>';
      html += '<div class="section">' + (docs.length ? '<div class="list">' + docs.map(function (d) {
        var k = DOC_KINDS[d.kind] || DOC_KINDS.otro, url = urls[d.file_path];
        var isImg = /^image\//.test(d.mime_type || '') && !/hei[cf]/.test(d.mime_type || '');
        var who = d.uploaded_by === uid() ? 'Tú' : (d.uploaded_by_name || 'Equipo');
        var canDel = d.uploaded_by === uid() || canManage;
        return '<div class="card doc">' +
          (url ? '<a class="doc-thumb" href="' + esc(url) + '" target="_blank" rel="noopener">' + (isImg ? '<img src="' + esc(url) + '" alt="">' : k.ic) + '</a>' : '<div class="doc-thumb">' + k.ic + '</div>') +
          '<div class="ev-body"><div class="ev-top"><strong>' + esc(d.title) + '</strong><span class="ev-meta">' + fmtShort(d.doc_date) + '</span></div>' +
          '<div class="ev-meta">' + esc(k.label) + ' · ' + esc(who) + (d.size_bytes ? ' · ' + fmtSize(d.size_bytes) : '') + '</div>' +
          (d.notes ? '<p class="small" style="margin:6px 0 0;white-space:pre-wrap">' + esc(d.notes) + '</p>' : '') +
          '<div class="btn-row" style="margin-top:8px">' + (url ? '<a class="btn ghost small" href="' + esc(url) + '" target="_blank" rel="noopener">Abrir</a>' : '') +
          (canDel ? '<button class="btn danger small" data-del-doc="' + d.id + '">Borrar</button>' : '') + '</div></div></div>';
      }).join('') + '</div>' : '<div class="card empty small">Aún no hay archivos. Sube la última receta o radiografía para tenerla siempre a la mano.</div>') + '</div>';
      after = function () {
        var f = document.getElementById('docForm');
        f.onsubmit = async function (ev) {
          ev.preventDefault();
          var d = formData(f), file = f.file.files[0];
          var btn = f.querySelector('button[type=submit]');
          document.getElementById('err').innerHTML = '';
          btn.disabled = true; btn.textContent = 'Subiendo…';
          try {
            await uploadDoc(h, file, d);
            toast('Archivo guardado 📎');
            viewHorse(id, 'archivos');
          } catch (e) {
            document.getElementById('err').innerHTML = '<div class="error">' + esc(errMsg(e)) + '</div>';
            btn.disabled = false; btn.textContent = 'Subir archivo';
          }
        };
        $app.querySelectorAll('[data-del-doc]').forEach(function (b) {
          b.onclick = async function () {
            if (!confirm('¿Borrar este archivo? Nadie del equipo podrá verlo.')) return;
            var doc = docs.filter(function (x) { return x.id === b.getAttribute('data-del-doc'); })[0];
            try {
              await q(sb.from('horse_documents').delete().eq('id', doc.id));
              await sb.storage.from('horse-docs').remove([doc.file_path]);
              toast('Archivo borrado'); viewHorse(id, 'archivos');
            } catch (e) { alert(errMsg(e)); }
          };
        });
      };
    }

    if (tab === 'equipo') {
      var team = await q(sb.rpc('horse_team', { hid: h.id }));
      var invites = canManage ? await q(sb.from('horse_members').select('id, invite_token').eq('horse_id', h.id).is('user_id', null)) : [];
      var tokenById = {};
      invites.forEach(function (m) { tokenById[m.id] = m.invite_token; });
      var pendingOwner = team.filter(function (m) { return m.transfer; })[0];
      html += '<div class="list">';
      if (pendingOwner) {
        html += '<div class="card member"><div class="av">🧑‍💼</div><div class="info"><strong>' + (isOwner ? 'Tú' : 'Quien registró el caballo') + '</strong><div class="muted small">Administra la ficha hasta que el dueño acepte</div></div><span class="tag sky">Administra</span></div>';
      } else {
        html += '<div class="card member"><div class="av">🧑‍💼</div><div class="info"><strong>' + (isOwner ? 'Tú' : esc(h.owner_name || 'Dueño del caballo')) + '</strong><div class="muted small">Dueño · ve y edita todo</div></div><span class="tag green">Dueño</span></div>';
      }
      team.forEach(function (m) {
        var link = tokenById[m.id] ? inviteLink(tokenById[m.id]) : null;
        var hasWa = !m.is_me && waNumber(m.phone);
        if (m.transfer) {
          html += '<div class="card"><div class="member"><div class="av">👑</div><div class="info"><strong>' + esc(m.display_name || 'Dueño') + '</strong>' +
            '<div class="muted small">Dueño · aún no se une</div></div><span class="tag amber">Pendiente</span></div>' +
            '<div class="btn-row" style="margin-top:10px">' +
            (canManage && link ? '<a class="btn small" target="_blank" rel="noopener" href="' + esc(waOwnerLink(m.display_name, h.name, link, m.phone)) + '">Enviar al dueño por WhatsApp</a><button class="btn small ghost" data-copy="' + esc(link) + '">Copiar enlace</button>' : '') +
            (isOwner ? '<button class="btn small danger" data-cancel-transfer="' + m.id + '">Cancelar traspaso</button>' : '') +
            '</div></div>';
          return;
        }
        var r = ROLES[m.role] || ROLES.dueno;
        var canRemove = isOwner || (canManage && !m.can_manage);
        html += '<div class="card"><div class="member"><div class="av">' + r.ic + '</div><div class="info"><strong>' + esc(m.is_me ? 'Tú' : (m.display_name || r.label)) + '</strong>' +
          '<div class="muted small">' + esc(r.label) + ' · ' + (m.accepted ? 'En TrotApp' : 'Aún no acepta') + (m.phone && !m.is_me ? ' · ' + esc(m.phone) : '') + '</div>' +
          '<div class="badges" style="margin-top:4px">' + (m.can_manage ? '<span class="tag sky">🔑 Administra</span>' : '') +
          '<span class="tag ' + (m.accepted ? 'green' : 'amber') + '">' + (m.accepted ? 'Activo' : 'Pendiente') + '</span></div></div></div>' +
          (isOwner ? '<label class="check-row manage-row"><input type="checkbox" data-manage="' + m.id + '"' + (m.can_manage ? ' checked' : '') + '> Puede administrar la información de ' + esc(h.name) + '</label>' : '') +
          '<div class="btn-row" style="margin-top:10px">' +
          (canManage && !m.accepted && link ? '<a class="btn small" target="_blank" rel="noopener" href="' + esc(waLink(m.display_name, r.label, h.name, link, m.phone)) + '">Enviar invitación por WhatsApp</a><button class="btn small ghost" data-copy="' + esc(link) + '">Copiar enlace</button>' : '') +
          (hasWa && m.accepted ? '<a class="btn small ghost" target="_blank" rel="noopener" href="' + esc(waUrl(m.phone)) + '">💬 WhatsApp</a>' : '') +
          (m.user_id && !m.is_me ? '<a class="btn small ghost" href="#/contacto/' + m.user_id + '">Ver perfil</a>' : '') +
          (m.is_me && !isOwner ? '<button class="btn small danger" data-leave="' + m.id + '">Salir del equipo</button>' : '') +
          (!m.is_me && canRemove ? '<button class="btn small danger" data-remove="' + m.id + '">Quitar</button>' : '') +
          '</div></div>';
      });
      html += '</div>';
      if (canManage) {
        var contacts = await loadContacts();
        var inTeam = {};
        team.forEach(function (m) { if (m.user_id) inTeam[m.user_id] = 1; });
        inTeam[h.owner_id] = 1;
        var addable = contacts.filter(function (c) { return c.user_id && !inTeam[c.user_id]; });
        html += '<div class="section card"><h2>Invitar a alguien</h2><p class="muted small">Se crea un enlace único. Mándalo por WhatsApp: la persona entra o crea su cuenta y queda en el equipo de ' + esc(h.name) + '.</p>' +
          '<form id="inviteForm"><div class="grid2"><div class="field"><label>Rol</label><select name="role">' +
          TEAM_ROLES.map(function (k) { return '<option value="' + k + '">' + ROLES[k].ic + ' ' + ROLES[k].label + '</option>'; }).join('') +
          '</select></div><div class="field"><label>Nombre</label><input name="display_name" maxlength="100" placeholder="Ej. Dra. Ramírez" required></div></div>' +
          '<div class="field"><label>WhatsApp <span class="opt">opcional, para mandarle el enlace directo</span></label><input name="phone" type="tel" maxlength="30" placeholder="Ej. 55 1234 5678"></div>' +
          (isOwner ? '<label class="check-row" style="margin-bottom:14px"><input type="checkbox" name="can_manage"> Puede administrar la información de ' + esc(h.name) + '</label>' : '') +
          '<button class="btn block" type="submit">Crear invitación</button></form></div>';
        if (addable.length) {
          html += '<div class="section card"><h2>Agregar de tus contactos</h2><p class="muted small">Personas que ya usan TrotApp con tus otros caballos. Quedan en el equipo al momento, sin enlace.</p>' +
            '<form id="contactForm"><div class="grid2"><div class="field"><label>Persona</label><select name="contact">' +
            addable.map(function (c) { return '<option value="' + c.user_id + '" data-role="' + c.role + '">' + esc(c.name) + ' · ' + esc((ROLES[c.role] || ROLES.dueno).label) + '</option>'; }).join('') +
            '</select></div><div class="field"><label>Rol con ' + esc(h.name) + '</label><select name="role">' +
            TEAM_ROLES.map(function (k) { return '<option value="' + k + '"' + (k === addable[0].role ? ' selected' : '') + '>' + ROLES[k].ic + ' ' + ROLES[k].label + '</option>'; }).join('') +
            '</select></div></div>' +
            (isOwner ? '<label class="check-row" style="margin-bottom:14px"><input type="checkbox" name="can_manage"> Puede administrar la información de ' + esc(h.name) + '</label>' : '') +
            '<button class="btn block ghost" type="submit">Agregar al equipo</button></form></div>';
        }
        if (isOwner && !pendingOwner) {
          html += '<div class="section card"><h2>👑 Traspasar a otro dueño</h2><p class="muted small">Si lo vendiste, o si en realidad el caballo es de otra persona (y tú lo cuidas, lo hierras o lo tienes en tu pensión), pásale la propiedad. Recibe toda la información y el equipo sigue igual.</p>' +
            '<a class="btn block ghost" href="#/caballo/' + h.id + '/traspasar">Traspasar a otro dueño</a></div>';
        }
        html += '<p class="muted small" style="margin-top:14px">🔑 <b>Administrar</b> = editar la ficha y la foto, invitar o quitar gente y borrar archivos. Solo el dueño decide quién administra y solo el dueño puede borrar el caballo.</p>';
      } else {
        html += '<p class="muted small" style="margin-top:14px">Solo el dueño o quien administra puede invitar o quitar personas del equipo.</p>';
      }
      after = function () {
        $app.querySelectorAll('[data-copy]').forEach(function (b) {
          b.onclick = function () { copy(b.getAttribute('data-copy')); };
        });
        $app.querySelectorAll('[data-remove]').forEach(function (b) {
          b.onclick = async function () {
            if (!confirm('¿Quitar a esta persona del equipo? Ya no podrá ver a ' + h.name + '.')) return;
            try { await q(sb.from('horse_members').delete().eq('id', b.getAttribute('data-remove'))); toast('Persona quitada'); viewHorse(id, 'equipo'); }
            catch (e) { alert(errMsg(e)); }
          };
        });
        $app.querySelectorAll('[data-cancel-transfer]').forEach(function (b) {
          b.onclick = async function () {
            if (!confirm('¿Cancelar el traspaso? El enlace que mandaste dejará de funcionar y ' + h.name + ' seguirá siendo tuyo.')) return;
            try {
              await q(sb.from('horse_members').delete().eq('id', b.getAttribute('data-cancel-transfer')));
              await q(sb.from('horses').update({ creator_role: null, owner_name: myName() }).eq('id', h.id));
              toast('Traspaso cancelado'); viewHorse(id, 'equipo');
            } catch (e) { alert(errMsg(e)); }
          };
        });
        $app.querySelectorAll('[data-leave]').forEach(function (b) {
          b.onclick = function () { leaveTeam(h, b.getAttribute('data-leave')); };
        });
        $app.querySelectorAll('[data-manage]').forEach(function (c) {
          c.onchange = async function () {
            try { await q(sb.from('horse_members').update({ can_manage: c.checked }).eq('id', c.getAttribute('data-manage'))); toast(c.checked ? 'Ahora puede administrar' : 'Ya no administra'); viewHorse(id, 'equipo'); }
            catch (e) { c.checked = !c.checked; alert(errMsg(e)); }
          };
        });
        var f = document.getElementById('inviteForm');
        if (f) f.onsubmit = async function (ev) {
          ev.preventDefault();
          var d = formData(f);
          var row = { horse_id: h.id, role: d.role, display_name: d.display_name, phone: nul(d.phone) };
          if (isOwner) row.can_manage = !!(f.can_manage && f.can_manage.checked);
          try {
            await q(sb.from('horse_members').insert(row));
            toast('Invitación creada. Ahora envíala por WhatsApp.');
            viewHorse(id, 'equipo');
          } catch (e) { alert(errMsg(e)); }
        };
        var cf = document.getElementById('contactForm');
        if (cf) {
          cf.contact.onchange = function () { cf.role.value = cf.contact.selectedOptions[0].getAttribute('data-role'); };
          cf.onsubmit = async function (ev) {
            ev.preventDefault();
            try {
              await q(sb.rpc('add_contact_to_horse', { hid: h.id, contact: cf.contact.value, member_role: cf.role.value, manage: !!(cf.can_manage && cf.can_manage.checked) }));
              toast('Agregado al equipo ✓');
              viewHorse(id, 'equipo');
            } catch (e) { alert(errMsg(e)); }
          };
        }
      };
    }

    if (tab === 'reproduccion') {
      var rows = await loadRepro(h.id);
      var r = rows[0] || { status: 'vacia' };
      html += reproSummary(r);
      html += '<form id="reproForm" class="section card"><h2>Actualizar</h2>' +
        '<div class="field"><label>Estado</label><select name="status">' + Object.keys(REPRO).map(function (k) { return '<option value="' + k + '"' + (r.status === k ? ' selected' : '') + '>' + REPRO[k].label + '</option>'; }).join('') + '</select></div>' +
        '<div class="grid2">' +
        '<div class="field"><label>Última actividad (celo) <span class="opt">opcional</span></label><input type="date" name="last_heat_date" value="' + esc(r.last_heat_date || '') + '"></div>' +
        '<div class="field"><label>¿Cuándo le toca caballo? <span class="opt">opcional</span></label><input type="date" name="next_service_date" value="' + esc(r.next_service_date || '') + '"></div>' +
        '<div class="field"><label>Fecha de servicio <span class="opt">opcional</span></label><input type="date" name="service_date" value="' + esc(r.service_date || '') + '"></div>' +
        '<div class="field"><label>Semental <span class="opt">opcional</span></label><input name="stallion" maxlength="80" value="' + esc(r.stallion || '') + '" placeholder="Nombre del semental"></div>' +
        '<div class="field"><label>Confirmación de preñez <span class="opt">opcional</span></label><input type="date" name="confirmed_date" value="' + esc(r.confirmed_date || '') + '"></div>' +
        '</div>' +
        '<div class="field"><label>Notas <span class="opt">opcional</span></label><textarea name="notes" maxlength="1000">' + esc(r.notes || '') + '</textarea></div>' +
        '<button class="btn block" type="submit">Guardar</button></form>';
      after = function () {
        var f = document.getElementById('reproForm');
        f.onsubmit = async function (ev) {
          ev.preventDefault();
          var d = formData(f);
          var row = {
            horse_id: h.id, status: d.status, last_heat_date: nul(d.last_heat_date), next_service_date: nul(d.next_service_date),
            service_date: nul(d.service_date), stallion: nul(d.stallion), confirmed_date: nul(d.confirmed_date), notes: nul(d.notes),
            updated_by: uid(), updated_at: new Date().toISOString()
          };
          try {
            await q(sb.from('reproduction').upsert(row, { onConflict: 'horse_id' }));
            var parts = [];
            if (row.stallion) parts.push('Semental: ' + row.stallion);
            if (row.service_date) parts.push('Servida el ' + fmt(row.service_date));
            if (row.status === 'cargada' && row.service_date) parts.push(diffDays(row.service_date, today()) + ' días de gestación');
            if (row.next_service_date) parts.push('Le toca caballo el ' + fmt(row.next_service_date));
            await q(sb.from('horse_events').insert({
              horse_id: h.id, type: 'reproduccion', event_date: today(), title: 'Estado: ' + REPRO[row.status].label,
              findings: parts.join('\n') || null, treatment: row.notes, created_by_name: myName()
            }));
            toast('Reproducción actualizada');
            viewHorse(id, 'reproduccion');
          } catch (e) { alert(errMsg(e)); }
        };
      };
    }

    shell({ seq: seq,  back: '#/caballos', title: h.name, action: action }, html);
    if (after) after();
  }
  function kv(label, value) { return '<div><b>' + esc(label) + '</b><span>' + esc(value || '—') + '</span></div>'; }
  function reproSummary(r) {
    var st = REPRO[r.status] || REPRO.vacia;
    var html = '<div class="card"><div class="section-head"><h2 style="margin:0">🤰 Estado reproductivo</h2><span class="tag ' + st.cls + '">' + st.label + '</span></div>';
    if ((r.status === 'cargada' || r.status === 'servida') && r.service_date) {
      var days = diffDays(r.service_date, today());
      var pct = Math.max(0, Math.min(100, Math.round(days / GESTATION_DAYS * 100)));
      html += '<div class="kv" style="margin-top:12px">' + kv('Servida con', r.stallion) + kv('Fecha de servicio', fmt(r.service_date)) +
        kv('Gestación', days + ' días · ' + Math.floor(days / 30.44) + ' meses') + kv('Parto probable', fmt(addDays(r.service_date, GESTATION_DAYS))) + '</div>' +
        (r.status === 'cargada' ? '<div class="bar"><i style="width:' + pct + '%"></i></div><span class="muted small">' + pct + '% de la gestación (≈ ' + GESTATION_DAYS + ' días)</span>' : '');
    } else {
      html += '<div class="kv" style="margin-top:12px">' + kv('Última actividad', r.last_heat_date && fmt(r.last_heat_date)) + kv('Le toca caballo', r.next_service_date && fmt(r.next_service_date)) + '</div>';
    }
    if (r.notes) html += '<p class="small" style="margin-top:10px">' + esc(r.notes) + '</p>';
    return html + '</div>';
  }
  function inviteLink(token) { return location.origin + '/app/#/invitacion/' + token; }
  function waOwnerLink(name, horse, link, phone, sale) {
    if (sale) return waUrl(phone, 'Hola' + (name ? ' ' + name : '') + ', te paso a ' + horse + ' en TrotApp con todo su historial: ficha, visitas del veterinario, herrajes, vacunas, archivos y pendientes. Entra con este enlace, crea tu cuenta y quedará a tu nombre: ' + link);
    var msg = 'Hola' + (name ? ' ' + name : '') + ', registré a ' + horse + ' en TrotApp para que tengas toda su información a la mano: su ficha, visitas del veterinario, herrajes, vacunas y pendientes. Entra con este enlace, crea tu cuenta y quedará a tu nombre: ' + link;
    return waUrl(phone, msg);
  }
  function waLink(name, role, horse, link, phone) {
    var msg = 'Hola' + (name ? ' ' + name : '') + ', te invito a ser parte del equipo de ' + horse + ' (' + role.toLowerCase() + ') en TrotApp, para que registres lo que le hagas y todos estemos enterados: ' + link;
    return waUrl(phone, msg);
  }
  function copy(text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('Enlace copiado'); }, function () { prompt('Copia el enlace:', text); });
    else prompt('Copia el enlace:', text);
  }

  // ---------- Vistas: crear / editar caballo ----------
  // Mensaje cuando alguien abre un caballo que no puede ver (por ejemplo, escaneó el QR de otra caballeriza)
  function noHorseAccess(seq) {
    shell({ seq: seq, back: '#/caballos', title: 'Caballo' },
      '<div class="card empty"><div class="big">🔒</div>' +
      '<p><strong>No tienes acceso a este caballo.</strong></p>' +
      '<p class="muted small">Si lo cuidas o lo atiendes, pídele al dueño o al administrador que te invite a su equipo en TrotApp. Si trabajas en su pensión, pide que te den de alta como personal.</p>' +
      '<a class="btn" href="#/">Ir al inicio</a></div>');
  }

  // ---------- QR para la caballeriza ----------
  // El QR lleva a la ficha del caballo. Usamos el dominio desde donde se abrió la app (location.origin),
  // así cuando TrotApp cambie de dominio los QR nuevos salen con el dominio nuevo sin tocar código.
  function horseUrl(id) { return location.origin + '/app/#/caballo/' + id; }
  // La librería del QR solo se descarga cuando alguien abre esta pantalla
  var qrLib = null;
  function loadQrLib() {
    if (window.qrcode) return Promise.resolve();
    if (!qrLib) qrLib = new Promise(function (ok, fail) {
      var s = document.createElement('script');
      s.src = '/app/vendor/qrcode-generator-2.0.4.js';
      s.onload = ok;
      s.onerror = function () { qrLib = null; fail(new Error('No se pudo cargar el generador de QR. Revisa tu conexión.')); };
      document.head.appendChild(s);
    });
    return qrLib;
  }
  // Dibuja el QR como SVG (se ve nítido al imprimir en cualquier tamaño)
  function qrSvg(text) {
    var qr = window.qrcode(0, 'M'); // 0 = tamaño automático, M = aguanta ~15% de daño (polvo, rayones)
    qr.addData(text);
    qr.make();
    var n = qr.getModuleCount(), m = 4, d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (n + 2 * m) + ' ' + (n + 2 * m) + '" shape-rendering="crispEdges" role="img" aria-label="Código QR">' +
      '<rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  async function viewHorseQR(id) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id);
    if (!h) { noHorseAccess(seq); return; }
    await loadQrLib();
    var url = horseUrl(h.id);
    var html =
      '<p class="muted small no-print">Imprime esta hoja y pégala en la caballeriza de ' + esc(h.name) + '. Quien la escanee con la cámara del celular abrirá su ficha en TrotApp. Solo verá la información quien sea parte de su equipo o del personal de su pensión.</p>' +
      '<div class="qr-sheet">' +
      '<img class="qr-logo" src="/brand/logo.png?v=3" alt="TrotApp">' +
      '<h1 class="qr-name">' + esc(h.name) + '</h1>' +
      (h.place_name ? '<div class="qr-place">' + placeIcon(placeOf(h), 'qr-place-logo') + ' <span>' + esc(h.place_name) + '</span></div>' : '') +
      '<div class="qr-code">' + qrSvg(url) + '</div>' +
      '<div class="qr-help">Escanea con la cámara de tu celular para ver su ficha, alimentación y bitácora</div>' +
      '<div class="qr-url">' + esc(url) + '</div>' +
      '</div>' +
      '<div class="btn-row no-print" style="margin-top:16px"><button class="btn" type="button" id="qrPrint">🖨️ Imprimir</button><button class="btn ghost" type="button" id="qrCopy">Copiar enlace</button></div>';
    shell({ seq: seq, back: '#/caballo/' + h.id, title: 'QR de ' + h.name }, html);
    document.getElementById('qrPrint').onclick = function () { window.print(); };
    document.getElementById('qrCopy').onclick = function () { copy(url); };
  }

  async function viewHorseForm(id) {
    var seq = routeSeq;
    var h = {}, acc = { isOwner: true, canManage: true };
    loading();
    if (id) {
      h = await getHorse(id);
      acc = h ? await myAccess(h) : acc;
      if (!h || !acc.canManage) { shell({ seq: seq,  back: '#/caballos', title: 'Editar' }, '<div class="card empty">Solo el dueño o quien administra puede editar la ficha.</div>'); return; }
    }
    // Si el dueño aún no acepta el caballo, quien lo dio de alta puede corregir su nombre y WhatsApp
    var pendingInv = id && acc.isOwner ? (await q(sb.from('horse_members').select('id, display_name, phone').eq('horse_id', id).eq('transfer_ownership', true).is('user_id', null)))[0] : null;
    // Nombres de ranchos que ya existen, para no escribirlos distinto cada vez
    var placeNames = [], seenPlaces = {};
    (await q(sb.from('horses').select('place_name').not('place_name', 'is', null))).forEach(function (x) {
      var k = placeKey(x.place_name);
      if (k && !seenPlaces[k]) { seenPlaces[k] = 1; placeNames.push(x.place_name.trim()); }
    });
    function inp(name, label, opts) {
      opts = opts || {};
      return '<div class="field"><label>' + label + (opts.req ? '' : ' <span class="opt">opcional</span>') + '</label><input name="' + name + '" type="' + (opts.type || 'text') + '" maxlength="' + (opts.max || 80) + '" value="' + esc(h[name] || '') + '" placeholder="' + esc(opts.ph || '') + '"' + (opts.req ? ' required' : '') + '></div>';
    }
    var html = '<form id="horseForm"><div id="err"></div>' +
      '<div class="field"><label>Foto <span class="opt">opcional</span></label><div id="framer"></div><input type="file" name="photo" accept="image/*"></div>' +
      (!id ? '<fieldset><legend>¿Cuál es tu papel con este caballo?</legend>' +
        '<div class="field"><select name="creator_role">' +
        ['dueno', 'veterinario', 'herrero', 'caballerango', 'pension', 'hipico', 'entrenador', 'administrador'].map(function (k) {
          var mine = (PROFILES[myProfileType()] || PROFILES.dueno).role;
          return '<option value="' + k + '"' + (k === mine ? ' selected' : '') + '>' + ROLES[k].ic + ' ' + (k === 'dueno' ? 'Soy el dueño' : ROLES[k].label) + '</option>';
        }).join('') + '</select></div>' +
        '<div id="ownerOther" class="hidden"><p class="small" style="margin-top:0"><b>¿Quién es el dueño?</b></p><div class="grid2">' +
        '<div class="field"><label>Nombre del dueño</label><input name="owner_name" maxlength="100" placeholder="Ej. Mariana Torres"></div>' +
        '<div class="field"><label>WhatsApp del dueño <span class="opt">opcional</span></label><input name="owner_phone" type="tel" maxlength="30" placeholder="Ej. 55 1234 5678"></div>' +
        '</div><p class="muted small" style="margin-top:0">Al guardar te daremos un enlace para invitar al dueño a TrotApp. Cuando lo acepte, el caballo pasará a su cuenta y tú seguirás en su equipo, administrando la información (el dueño puede cambiarlo).</p></div>' +
        '</fieldset>' : '') +
      (pendingInv ? '<fieldset><legend>👑 Dueño (aún no acepta)</legend><div class="grid2">' +
        '<div class="field"><label>Nombre del dueño</label><input name="owner_name" maxlength="100" required value="' + esc(pendingInv.display_name || h.owner_name || '') + '" placeholder="Ej. Mariana Torres"></div>' +
        '<div class="field"><label>WhatsApp del dueño <span class="opt">opcional</span></label><input name="owner_phone" type="tel" maxlength="30" value="' + esc(pendingInv.phone || '') + '" placeholder="Ej. 55 1234 5678"></div>' +
        '</div><p class="muted small" style="margin-top:0">Puedes corregir estos datos mientras el dueño no acepte. Cuando acepte, solo él podrá cambiarlos.</p></fieldset>' : '') +
      inp('name', 'Nombre', { req: true, ph: 'Ej. Canela del Valle' }) +
      '<div class="grid2">' + inp('breed', 'Raza', { ph: 'Cuarto de Milla, Azteca…' }) + inp('color', 'Color', { ph: 'Alazán, tordillo…', max: 60 }) +
      '<div class="field"><label>Sexo</label><select name="sex"><option value="">Selecciona…</option>' + Object.keys(SEX).map(function (k) { return '<option value="' + k + '"' + (h.sex === k ? ' selected' : '') + '>' + SEX[k] + '</option>'; }).join('') + '</select></div>' +
      inp('birth_date', 'Fecha de nacimiento', { type: 'date' }) + '</div>' +
      '<div class="field"><label>🏡 Rancho o pensión donde vive <span class="opt">opcional</span></label><input name="place_name" list="placeList" maxlength="80" value="' + esc(h.place_name || '') + '" placeholder="Ej. Pensión Los Encinos" autocomplete="off">' +
      '<datalist id="placeList">' + placeNames.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist></div>' +
      '<fieldset><legend>Identificación</legend><label class="check-row" style="margin-bottom:12px"><input type="checkbox" name="is_registered"' + (h.is_registered ? ' checked' : '') + '> Tiene registro</label>' +
      '<div class="grid2">' + inp('registration_number', 'Número de registro', { max: 60 }) + inp('microchip', 'Número de microchip', { max: 40 }) + '</div>' +
      '<div class="field"><label>Señas particulares <span class="opt">opcional</span></label><textarea name="markings" maxlength="500" placeholder="Estrella en la frente, calcetín blanco en la mano izquierda…">' + esc(h.markings || '') + '</textarea></div></fieldset>' +
      '<fieldset><legend>Genealogía</legend><div class="grid2">' + inp('sire', 'Padre') + inp('dam', 'Madre') +
      inp('sire_sire', 'Abuelo paterno') + inp('sire_dam', 'Abuela paterna') + inp('dam_sire', 'Abuelo materno') + inp('dam_dam', 'Abuela materna') + '</div></fieldset>' +
      '<button class="btn block" type="submit">' + (id ? 'Guardar cambios' : 'Guardar caballo') + '</button>' +
      (id && acc.isOwner ? '<button class="btn danger block" type="button" id="delHorse" style="margin-top:10px">Eliminar caballo</button>' : '') +
      '</form>';
    shell({ seq: seq,  back: id ? '#/caballo/' + id : '#/caballos', title: id ? 'Editar ' + h.name : 'Nuevo caballo' }, html);

    var form = document.getElementById('horseForm');
    var framer = photoFramer(document.getElementById('framer'), h.photo_url, h);
    form.photo.onchange = function () { var fl = form.photo.files[0]; framer.setUrl(fl ? URL.createObjectURL(fl) : h.photo_url); };
    var ownerOther = document.getElementById('ownerOther');
    if (ownerOther) form.creator_role.onchange = function () {
      var other = form.creator_role.value !== 'dueno';
      ownerOther.classList.toggle('hidden', !other);
      form.owner_name.required = other;
    };
    if (ownerOther) form.creator_role.onchange(); // el papel ya viene elegido según el perfil de la cuenta
    form.onsubmit = async function (ev) {
      ev.preventDefault();
      var d = formData(form);
      var btn = form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Guardando…';
      var row = {
        name: d.name, breed: nul(d.breed), color: nul(d.color), sex: nul(d.sex), birth_date: nul(d.birth_date),
        is_registered: form.is_registered.checked, registration_number: nul(d.registration_number), microchip: nul(d.microchip),
        markings: nul(d.markings), sire: nul(d.sire), dam: nul(d.dam), sire_sire: nul(d.sire_sire), sire_dam: nul(d.sire_dam),
        dam_sire: nul(d.dam_sire), dam_dam: nul(d.dam_dam), place_name: nul(d.place_name)
      };
      // Encuadre: solo se manda si cambió (así lo demás funciona aunque falte correr el SQL del encuadre)
      var fr = framer.get(), old = framing(h);
      if (fr.photo_x !== old.photo_x || fr.photo_y !== old.photo_y || fr.photo_zoom !== old.photo_zoom) {
        row.photo_x = fr.photo_x; row.photo_y = fr.photo_y; row.photo_zoom = fr.photo_zoom;
      }
      var forOther = !id && d.creator_role && d.creator_role !== 'dueno';
      if (forOther) { row.owner_name = d.owner_name; row.creator_role = d.creator_role; }
      if (!id && !forOther) row.owner_name = myName();
      if (pendingInv) row.owner_name = d.owner_name;
      try {
        var saved = id
          ? (await q(sb.from('horses').update(row).eq('id', id).select().single()))
          : (await q(sb.from('horses').insert(row).select().single()));
        var file = form.photo.files[0];
        if (file) {
          var blob = await resizeImage(file, 1200);
          var path = saved.id + '/' + Date.now() + '.jpg';
          var up = await sb.storage.from('horse-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
          if (up.error) throw up.error;
          if (h.photo_path) await sb.storage.from('horse-photos').remove([h.photo_path]);
          await q(sb.from('horses').update({ photo_path: path }).eq('id', saved.id));
        }
        if (pendingInv) {
          await q(sb.from('horse_members').update({ display_name: d.owner_name, phone: nul(d.owner_phone) }).eq('id', pendingInv.id));
        }
        if (forOther) {
          await q(sb.from('horse_members').insert({ horse_id: saved.id, role: 'dueno', display_name: d.owner_name, phone: nul(d.owner_phone), transfer_ownership: true }));
          go('/caballo/' + saved.id + '/compartir');
          return;
        }
        toast(id ? 'Cambios guardados' : 'Caballo registrado 🐴');
        go('/caballo/' + saved.id);
      } catch (e) {
        document.getElementById('err').innerHTML = '<div class="error">' + esc(errMsg(e)) + '</div>';
        btn.disabled = false; btn.textContent = id ? 'Guardar cambios' : 'Guardar caballo';
        window.scrollTo(0, 0);
      }
    };
    var del = document.getElementById('delHorse');
    if (del) del.onclick = function () { deleteHorse(h); };
  }
  // Eliminar un caballo (solo el dueño): borra la ficha y, con ella, bitácora, equipo y archivos
  async function deleteHorse(h) {
    if (!confirm('¿Eliminar a ' + h.name + '?\n\nSe borra su ficha, bitácora, archivos y equipo para todos. Esto no se puede deshacer.')) return;
    try {
      // Primero borramos foto y archivos: las reglas de Supabase solo dejan borrarlos mientras el caballo existe
      var docs = await q(sb.from('horse_documents').select('file_path').eq('horse_id', h.id));
      if (h.photo_path) await sb.storage.from('horse-photos').remove([h.photo_path]);
      if (docs.length) await sb.storage.from('horse-docs').remove(docs.map(function (d) { return d.file_path; }));
      var deleted = await q(sb.from('horses').delete().eq('id', h.id).select('id'));
      if (!deleted.length) { alert('No se pudo eliminar. Solo el dueño puede eliminar el caballo.'); return; }
      toast('Caballo eliminado');
      go('/caballos');
    } catch (e) { alert(errMsg(e)); }
  }
  // Salir del equipo de un caballo (cualquiera que no sea el dueño)
  async function leaveTeam(h, memberId) {
    if (!confirm('¿Salir del equipo de ' + h.name + '?\n\nDejará de aparecerte. Su información no se borra y el dueño puede volver a invitarte.')) return;
    try {
      await q(sb.from('horse_members').delete().eq('id', memberId));
      toast('Saliste del equipo de ' + h.name);
      go('/caballos');
    } catch (e) { alert(errMsg(e)); }
  }
  function resizeImage(file, max, quality, type) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) { URL.revokeObjectURL(img.src); b ? resolve(b) : reject(new Error('No se pudo procesar la foto')); }, type || 'image/jpeg', quality || 0.85);
      };
      img.onerror = function () { reject(new Error('No se pudo leer la foto')); };
      img.src = URL.createObjectURL(file);
    });
  }

  // ---------- Vistas: registrar ----------
  // Caballos de las pensiones donde trabajo (o que administro): su personal también escribe en la bitácora.
  // hid = id de un caballo → regresa solo ese (o null si no vive en una de mis pensiones)
  async function stableLogHorses(hid) {
    try { return await q(sb.rpc('stable_log_horses', hid ? { hid: hid } : {})); }
    catch (e) { if (e === STALE) throw e; return []; } // si la base aún no tiene la función, la app sigue igual
  }
  async function viewPickHorse() {
    var seq = routeSeq;
    loading();
    var r = await Promise.all([loadHorses(), stableLogHorses()]);
    var horses = r[0], mine = {};
    horses.forEach(function (h) { mine[h.id] = 1; });
    var fromStables = r[1].filter(function (h) { return !mine[h.id]; });
    await attachPhotos(fromStables);
    if (horses.length + fromStables.length === 1) { go('/caballo/' + (horses[0] || fromStables[0]).id + '/registrar'); return; }
    var html = '<h1>¿A qué caballo?</h1>' + (horses.length ? '<div class="list">' + horses.map(function (h) {
      return horseRow(h).replace('href="#/caballo/' + h.id + '"', 'href="#/caballo/' + h.id + '/registrar"');
    }).join('') + '</div>' : fromStables.length ? '' : '<div class="card empty">Primero <a href="#/caballos/nuevo">agrega un caballo</a>.</div>');
    if (fromStables.length) html += '<div class="section"><h2>🏡 En la pensión donde trabajo</h2><div class="list">' + fromStables.map(function (h) {
      return '<a class="card horse-row" href="#/caballo/' + h.id + '/registrar">' + avatar(h) +
        '<div class="info"><strong>' + esc(h.name) + '</strong><div class="sub">' + esc(h.stable_name) + (h.owner_name ? ' · Dueño: ' + esc(h.owner_name) : '') + '</div></div><span class="chev">›</span></a>';
    }).join('') + '</div></div>';
    shell({ seq: seq,  back: '#/', title: 'Registrar' }, html);
  }
  async function viewPickType(id) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id), sh = null;
    // El personal de la pensión no ve la ficha completa, pero sí registra en la bitácora
    if (!h) { sh = (await stableLogHorses(id))[0]; h = sh; }
    if (!h) { go('/caballos'); return; }
    var types = ['veterinaria', 'herraje', 'vacuna', 'desparasitacion', 'entrenamiento', 'otro'];
    if (h.sex === 'yegua') types.splice(4, 0, 'reproduccion');
    var html = '<h1>¿Qué quieres registrar?</h1><p class="muted">Para ' + esc(h.name) + '</p><div class="type-grid">' +
      types.map(function (k) { return '<a href="#/caballo/' + h.id + '/registrar/' + k + '"><span>' + TYPES[k].ic + '</span>' + TYPES[k].label + '</a>'; }).join('') + '</div>';
    if (h.sex === 'yegua' && !sh) html += '<p class="small muted" style="margin-top:14px">Para cambiar si está cargada, el semental o los días de gestación, usa la pestaña <a href="#/caballo/' + h.id + '/reproduccion">Reproducción</a>.</p>';
    shell({ seq: seq,  back: sh ? '#/pension/' + sh.stable_id + '/caballo/' + id + '/bitacora' : '#/caballo/' + id, title: 'Registrar' }, html);
  }
  async function viewEventForm(id, type, eventId) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id), sh = null;
    // Personal de la pensión: registra sin ver la ficha completa; su registro lo ven el dueño y todo el equipo
    if (!h) { sh = (await stableLogHorses(id))[0]; h = sh; }
    if (!h) { go('/caballos'); return; }
    var logHome = sh ? '/pension/' + sh.stable_id + '/caballo/' + id + '/bitacora' : '/caballo/' + id + '/bitacora';
    var e = null;
    if (eventId) {
      e = await q(sb.from('horse_events').select('*').eq('id', eventId).maybeSingle());
      if (!e) { go(logHome); return; }
      type = e.type;
    }
    var t = TYPES[type];
    if (!t) { go('/caballo/' + id + '/registrar'); return; }
    var isOwner = h.owner_id === uid();
    var canSetPerms = !sh && (!e || e.created_by === uid() || isOwner);
    var team = [];
    if (canSetPerms) {
      var fullTeam = await q(sb.rpc('horse_team', { hid: h.id }));
      var pendingOwner = fullTeam.filter(function (m) { return m.transfer; })[0];
      team = fullTeam.filter(function (m) { return !m.is_me && !m.transfer; });
    }
    // Solo quien hizo el registro puede ocultarlo al dueño, y solo si no es el dueño definitivo
    var realOwner = isOwner && !pendingOwner;
    var canHideOwner = canSetPerms && !realOwner && (!e || e.created_by === uid());
    var ownerLabel = (pendingOwner && pendingOwner.display_name) || h.owner_name || 'el dueño';
    var v = e || { event_date: today(), next_date: t.defNext ? addDays(today(), t.defNext) : '', visible_to: null, editors: [] };
    var editors = v.editors || [];

    var perms = '';
    if (canSetPerms) {
      perms = '<fieldset><legend>👁️ ¿Quién puede verlo y editarlo?</legend>' +
        '<p class="muted small" style="margin-top:0">' + (realOwner ? 'Tú, como dueño, siempre puedes ver y editar.' : 'Tú siempre puedes ver y editar.' + (canHideOwner ? ' El dueño también, a menos que se lo ocultes.' : '')) + '</p>' +
        (canHideOwner ? '<label class="check-row hide-owner"><input type="checkbox" name="hidden_from_owner"' + ((e && e.hidden_from_owner) ? ' checked' : '') + '> <span>🙈 Ocultar a ' + esc(ownerLabel) + ' (dueño)<small class="muted">Solo lo verá el equipo que marques abajo.</small></span></label>' : '') +
        (team.length ? '<div class="perm-head"><span></span><span>Ver</span><span>Editar</span></div>' +
          team.map(function (m) {
            var r = ROLES[m.role] || ROLES.dueno;
            var sees = v.visible_to == null || v.visible_to.indexOf(m.id) >= 0 || editors.indexOf(m.id) >= 0;
            var edits = editors.indexOf(m.id) >= 0;
            return '<div class="perm-row"><span><strong>' + esc(m.display_name || r.label) + '</strong><small class="muted">' + r.ic + ' ' + esc(r.label) + (m.accepted ? '' : ' · pendiente') + '</small></span>' +
              '<input type="checkbox" data-see="' + m.id + '"' + (sees ? ' checked' : '') + ' aria-label="Puede ver">' +
              '<input type="checkbox" data-edit="' + m.id + '"' + (edits ? ' checked' : '') + ' aria-label="Puede editar"></div>';
          }).join('') +
          '<div class="btn-row" style="margin:10px 0 12px"><button type="button" class="btn small ghost" id="permAll">Todos ven</button><button type="button" class="btn small ghost" id="permNone">Nadie del equipo</button></div>'
          : '<p class="small">Aún no hay más personas en el equipo. ' + (isOwner ? '<a href="#/caballo/' + h.id + '/equipo">Invita a alguien</a>.' : '') + '</p>') +
        '</fieldset>';
    }

    var html = '<div style="display:flex;gap:12px;align-items:center;margin-bottom:14px"><div class="ev-ic" style="background:' + t.bg + ';width:48px;height:48px;font-size:1.5rem">' + t.ic + '</div><div><h1 style="margin:0">' + esc(t.label) + '</h1><div class="muted small">' + esc(h.name) + (e ? ' · Editando registro' : '') + '</div></div></div>' +
      '<form id="evForm" class="card"><div id="err"></div>' +
      '<div class="field"><label>Fecha</label><input type="date" name="event_date" value="' + esc(v.event_date || today()) + '" required></div>' +
      '<div class="field"><label>' + esc(t.title) + ' <span class="opt">opcional</span></label><input name="title" maxlength="120" value="' + esc(v.title || '') + '" placeholder="' + esc(t.titlePh) + '"></div>' +
      (t.findings ? '<div class="field"><label>' + esc(t.findings) + ' <span class="opt">opcional</span></label><textarea name="findings" maxlength="2000">' + esc(v.findings || '') + '</textarea></div>' : '') +
      '<div class="field"><label>' + esc(t.treatment) + ' <span class="opt">opcional</span></label><textarea name="treatment" maxlength="2000">' + esc(v.treatment || '') + '</textarea></div>' +
      '<div class="field"><label>' + esc(t.next) + ' <span class="opt">opcional, crea un pendiente</span></label><input type="date" name="next_date" value="' + esc(v.next_date || '') + '">' +
      '<div class="btn-row" style="margin-top:8px">' + t.quick.map(function (n) { return '<button type="button" class="btn small ghost" data-quick="' + n + '">' + quickLabel(n) + '</button>'; }).join('') +
      '<button type="button" class="btn small ghost" data-quick="0">Sin fecha</button></div></div>' +
      perms +
      (sh ? '<p class="muted small">👁️ Lo verán ' + (h.owner_name ? esc(h.owner_name) + ' (dueño)' : 'el dueño') + ', su equipo y ' + esc(sh.stable_name) + '.</p>' : '') +
      '<button class="btn block" type="submit">' + (e ? 'Guardar cambios' : 'Guardar') + '</button></form>';
    shell({ seq: seq,  back: e ? '#' + logHome : '#/caballo/' + id + '/registrar', title: e ? 'Editar registro' : 'Registrar' }, html);

    var form = document.getElementById('evForm');
    form.querySelectorAll('[data-quick]').forEach(function (b) {
      b.onclick = function () {
        var n = +b.getAttribute('data-quick');
        form.next_date.value = n ? addDays(form.event_date.value || today(), n) : '';
      };
    });
    // Editar implica ver; quitar "ver" quita "editar"
    form.querySelectorAll('[data-edit]').forEach(function (c) {
      c.onchange = function () { if (c.checked) form.querySelector('[data-see="' + c.getAttribute('data-edit') + '"]').checked = true; };
    });
    form.querySelectorAll('[data-see]').forEach(function (c) {
      c.onchange = function () { if (!c.checked) form.querySelector('[data-edit="' + c.getAttribute('data-see') + '"]').checked = false; };
    });
    var all = document.getElementById('permAll'), none = document.getElementById('permNone');
    if (all) all.onclick = function () { form.querySelectorAll('[data-see]').forEach(function (c) { c.checked = true; }); };
    if (none) none.onclick = function () { form.querySelectorAll('[data-see],[data-edit]').forEach(function (c) { c.checked = false; }); };

    form.onsubmit = async function (ev) {
      ev.preventDefault();
      var d = formData(form);
      var btn = form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Guardando…';
      var row = {
        event_date: d.event_date, title: nul(d.title), findings: nul(d.findings),
        treatment: nul(d.treatment), next_date: nul(d.next_date)
      };
      if (canSetPerms) {
        var seeIds = [], allSee = true, editIds = [];
        form.querySelectorAll('[data-see]').forEach(function (c) { if (c.checked) seeIds.push(c.getAttribute('data-see')); else allSee = false; });
        form.querySelectorAll('[data-edit]').forEach(function (c) { if (c.checked) editIds.push(c.getAttribute('data-edit')); });
        row.visible_to = allSee ? null : seeIds;
        if (canHideOwner) row.hidden_from_owner = form.hidden_from_owner.checked;
        row.editors = editIds;
      }
      try {
        if (e) {
          await q(sb.from('horse_events').update(row).eq('id', e.id));
          toast('Cambios guardados ✓');
        } else {
          row.horse_id = id; row.type = type; row.created_by_name = myName();
          await q(sb.from('horse_events').insert(row));
          toast('Registro guardado ✓');
        }
        go(logHome);
      } catch (err) {
        document.getElementById('err').innerHTML = '<div class="error">' + esc(errMsg(err)) + '</div>';
        btn.disabled = false; btn.textContent = e ? 'Guardar cambios' : 'Guardar';
        window.scrollTo(0, 0);
      }
    };
  }
  function quickLabel(n) {
    if (n === 1) return 'Mañana';
    if (n < 7) return 'En ' + n + ' días';
    if (n % 7 === 0 && n <= 56) return n / 7 + (n === 7 ? ' semana' : ' semanas');
    if (n === 365) return '1 año';
    return Math.round(n / 30) + (Math.round(n / 30) === 1 ? ' mes' : ' meses');
  }

  // ---------- Vista: traspasar a otro dueño ----------
  async function viewTransfer(id) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id);
    if (!h || h.owner_id !== uid()) { go('/caballo/' + id); return; }
    var pending = (await q(sb.from('horse_members').select('id').eq('horse_id', id).eq('transfer_ownership', true)))[0];
    if (pending) { go('/caballo/' + id + '/compartir'); return; }
    var html = '<div class="hero-horse">' + avatar(h, true) + '<div><h1>Traspasar a ' + esc(h.name) + '</h1><div class="muted small">Pásale la propiedad a otra persona con todo su historial.</div></div></div>' +
      '<form id="trForm" class="card section"><div id="err"></div>' +
      '<div class="grid2"><div class="field"><label>Nombre del nuevo dueño</label><input name="owner_name" maxlength="100" required placeholder="Ej. Mariana Torres"></div>' +
      '<div class="field"><label>Su WhatsApp <span class="opt">opcional</span></label><input name="phone" type="tel" maxlength="30" placeholder="Ej. 55 1234 5678"></div></div>' +
      '<fieldset><legend>¿Y tú?</legend>' +
      '<label class="check-row" style="margin-bottom:10px;align-items:flex-start"><input type="radio" name="keep" value="no" checked> <span>Lo vendí o ya no lo atiendo<small class="muted" style="display:block;font-weight:400">Cuando acepte, dejas de ver y administrar a ' + esc(h.name) + '.</small></span></label>' +
      '<label class="check-row" style="margin-bottom:12px;align-items:flex-start"><input type="radio" name="keep" value="yes"> <span>Sigo con él, en su equipo<small class="muted" style="display:block;font-weight:400">Por ejemplo, si es de otra persona y tú lo cuidas o lo tienes en tu pensión. Sigues administrando (el dueño lo puede cambiar).</small></span></label>' +
      '<div id="keepRole" class="field hidden"><label>Tu papel con ' + esc(h.name) + '</label><select name="role">' +
      ['pension', 'caballerango', 'veterinario', 'herrero', 'hipico', 'entrenador', 'administrador'].map(function (k) { return '<option value="' + k + '">' + ROLES[k].ic + ' ' + ROLES[k].label + '</option>'; }).join('') +
      '</select></div></fieldset>' +
      '<p class="muted small">El equipo, la bitácora, los archivos y los pendientes se quedan igual. Hasta que el nuevo dueño acepte, tú sigues siendo el dueño y puedes cancelar el traspaso.</p>' +
      '<button class="btn block" type="submit">Crear enlace de traspaso</button></form>';
    shell({ seq: seq, back: '#/caballo/' + id + '/equipo', title: 'Traspasar' }, html);
    var f = document.getElementById('trForm');
    f.querySelectorAll('[name=keep]').forEach(function (r) {
      r.onchange = function () { document.getElementById('keepRole').classList.toggle('hidden', f.keep.value !== 'yes'); };
    });
    f.onsubmit = async function (ev) {
      ev.preventDefault();
      var d = formData(f), keep = f.keep.value === 'yes';
      var btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await q(sb.from('horse_members').insert({ horse_id: h.id, role: 'dueno', display_name: d.owner_name, phone: nul(d.phone), transfer_ownership: true, transfer_keep: keep }));
        await q(sb.from('horses').update({ owner_name: d.owner_name, creator_role: keep ? d.role : null }).eq('id', h.id));
        go('/caballo/' + h.id + '/compartir');
      } catch (e) {
        document.getElementById('err').innerHTML = '<div class="error">' + esc(errMsg(e)) + '</div>';
        btn.disabled = false;
      }
    };
  }

  // ---------- Vista: compartir con el dueño ----------
  async function viewShareOwner(id) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id);
    if (!h || !(await myAccess(h)).canManage) { go('/caballo/' + id); return; }
    var inv = (await q(sb.from('horse_members').select('*').eq('horse_id', id).eq('transfer_ownership', true)))[0];
    if (!inv) { go('/caballo/' + id); return; }
    var link = inviteLink(inv.invite_token);
    var owner = inv.display_name || h.owner_name || 'el dueño';
    var sale = inv.transfer_keep === false;
    shell({ seq: seq,  back: '#/caballo/' + id, title: 'Compartir' },
      '<div class="card" style="text-align:center;padding:26px 18px">' + '<div style="display:flex;justify-content:center;margin-bottom:12px">' + avatar(h, true) + '</div>' +
      (sale ? '<h1>Traspaso de ' + esc(h.name) + ' listo para enviar</h1>' +
        '<p class="muted">Manda este enlace a <strong>' + esc(owner) + '</strong>. Cuando cree su cuenta y acepte, ' + esc(h.name) + ' pasará a su nombre con todo su historial, y tú dejarás de verlo. El resto del equipo sigue igual.</p>'
      : '<h1>¡Listo! ' + esc(h.name) + ' ya está en TrotApp 🎉</h1>' +
        '<p class="muted">Ahora compártelo con <strong>' + esc(owner) + '</strong>. Cuando cree su cuenta con este enlace, el caballo pasará a su nombre y tú seguirás en su equipo como <strong>' + esc((ROLES[h.creator_role] || ROLES.caballerango).label.toLowerCase()) + '</strong>, administrando la información.</p>') +
      '<a class="btn block" target="_blank" rel="noopener" href="' + esc(waOwnerLink(owner, h.name, link, inv.phone, sale)) + '">📲 Enviar a ' + esc(owner) + ' por WhatsApp</a>' +
      '<button class="btn ghost block" style="margin-top:10px" data-copy="' + esc(link) + '">Copiar enlace</button>' +
      (navigator.share ? '<button class="btn ghost block" style="margin-top:10px" id="nativeShare">Compartir por otra app</button>' : '') +
      '<a class="btn ghost block" style="margin-top:10px;border:0" href="#/caballo/' + id + '">Lo haré después</a>' +
      '</div>' +
      '<p class="muted small" style="margin-top:14px;text-align:center">Mientras ' + esc(owner) + ' no acepte, tú sigues administrando la ficha. También encontrarás este enlace en la pestaña <a href="#/caballo/' + id + '/equipo">Equipo</a>.</p>');
    $app.querySelector('[data-copy]').onclick = function () { copy(link); };
    var ns = document.getElementById('nativeShare');
    if (ns) ns.onclick = function () {
      navigator.share({ title: 'TrotApp · ' + h.name, text: 'Registré a ' + h.name + ' en TrotApp. Entra y crea tu cuenta para que quede a tu nombre:', url: link }).catch(function () {});
    };
  }

  // ---------- Archivos ----------
  async function uploadDoc(h, file, d) {
    if (!file) throw new Error('Elige un archivo');
    var ext = (file.name.split('.').pop() || '').toLowerCase().slice(0, 5);
    var type = file.type || ({ pdf: 'application/pdf', heic: 'image/heic', heif: 'image/heif', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[ext] || '';
    if (!/^image\/(jpeg|png|webp|heic|heif)$|^application\/pdf$/.test(type)) throw new Error('Solo se pueden subir fotos (JPG, PNG, HEIC) o PDF.');
    var blob = file;
    // Fotos muy pesadas se achican un poco (sin perder detalle para leer una radiografía)
    if (/^image\/(jpeg|png|webp)$/.test(type) && file.size > 4 * 1048576) {
      try { blob = await resizeImage(file, 2400, 0.9); type = 'image/jpeg'; ext = 'jpg'; } catch (e) { blob = file; }
    }
    if (blob.size > 15 * 1048576) throw new Error('El archivo pesa más de 15 MB. Prueba con una foto más ligera o un PDF más pequeño.');
    var rand = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
    var path = h.id + '/' + rand + (ext ? '.' + ext : '');
    var up = await sb.storage.from('horse-docs').upload(path, blob, { contentType: type });
    if (up.error) throw up.error;
    try {
      await q(sb.from('horse_documents').insert({
        horse_id: h.id, kind: d.kind || 'otro', title: d.title, notes: nul(d.notes), doc_date: d.doc_date || today(),
        file_path: path, file_name: file.name.slice(0, 200), mime_type: type, size_bytes: blob.size, uploaded_by_name: myName()
      }));
    } catch (e) {
      await sb.storage.from('horse-docs').remove([path]);
      throw e;
    }
  }

  // ---------- Contactos ----------
  // Junta a cada persona (aunque trabaje con varios caballos) en un solo contacto
  async function loadContacts() {
    var rows = await q(sb.rpc('my_contacts'));
    var byKey = {}, list = [];
    rows.forEach(function (r) {
      var key = r.user_id || ('p-' + placeKey(r.display_name) + '-' + r.role);
      var c = byKey[key];
      if (!c) {
        c = byKey[key] = { key: key, user_id: r.user_id, name: r.display_name || (ROLES[r.role] || ROLES.dueno).label, role: r.role, roles: [], phone: r.phone, accepted: r.accepted, horses: [] };
        list.push(c);
      }
      if (c.roles.indexOf(r.role) < 0) c.roles.push(r.role);
      if (!c.phone && r.phone) c.phone = r.phone;
      c.horses.push({ id: r.horse_id, name: r.horse_name, place: r.place_name, role: r.role, is_owner: r.is_owner, can_manage: r.can_manage, accepted: r.accepted });
    });
    return list.sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
  }
  function initials(name) {
    return esc(String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase());
  }

  async function viewContacts() {
    var seq = routeSeq;
    loading();
    var contacts = await loadContacts();
    var filter = sessionStorage.getItem('trotapp_contact_filter') || 'todos';
    var present = [];
    contacts.forEach(function (c) { c.roles.forEach(function (r) { if (present.indexOf(r) < 0) present.push(r); }); });
    present.sort(function (a, b) { return Object.keys(ROLES).indexOf(a) - Object.keys(ROLES).indexOf(b); });
    if (filter !== 'todos' && present.indexOf(filter) < 0) filter = 'todos';
    var html = '<h1>Contactos</h1><p class="muted" style="margin-top:-4px">La gente que trabaja con tus caballos.</p>';
    if (!contacts.length) {
      html += '<div class="card empty"><div class="big">👥</div><p>Aún no tienes contactos. Invita a tu veterinario, herrero o caballerango desde la pestaña <b>Equipo</b> de cada caballo.</p><a class="btn" href="#/caballos">Ir a mis caballos</a></div>';
      shell({ seq: seq, nav: 'contacts' }, html);
      return;
    }
    html += '<input id="cSearch" type="search" placeholder="🔎 Buscar por nombre o caballo" style="margin-bottom:10px">';
    if (present.length > 1) {
      html += '<div class="htabs" style="margin-top:0">' + ['todos'].concat(present).map(function (r) {
        return '<a href="#" data-filter="' + r + '" class="' + (filter === r ? 'on' : '') + '">' + (r === 'todos' ? 'Todos' : ROLES[r].ic + ' ' + ROLES[r].label) + '</a>';
      }).join('') + '</div>';
    }
    html += '<div class="list" id="cList">' + contacts.map(function (c) {
      var show = filter === 'todos' || c.roles.indexOf(filter) >= 0;
      var search = placeKey(c.name + ' ' + c.horses.map(function (x) { return x.name + ' ' + (x.place || ''); }).join(' '));
      return '<div class="card contact' + (show ? '' : ' hidden') + '" data-roles="' + c.roles.join(' ') + '" data-search="' + esc(search) + '">' +
        '<a class="member" href="#/contacto/' + encodeURIComponent(c.key) + '" style="text-decoration:none;color:inherit">' +
        '<div class="av initials">' + initials(c.name) + '</div><div class="info"><strong>' + esc(c.name) + '</strong>' +
        '<div class="muted small">' + c.roles.map(function (r) { return (ROLES[r] || ROLES.dueno).ic + ' ' + esc((ROLES[r] || ROLES.dueno).label); }).join(' · ') + '</div>' +
        '<div class="muted small">🐴 ' + esc(c.horses.map(function (x) { return x.name; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ')) + '</div></div>' +
        (c.accepted ? '' : '<span class="tag amber">Pendiente</span>') + '</a>' +
        (waNumber(c.phone) ? '<a class="wa-btn" target="_blank" rel="noopener" href="' + esc(waUrl(c.phone)) + '" aria-label="WhatsApp">💬</a>' : '') +
        '</div>';
    }).join('') + '</div>';
    shell({ seq: seq, nav: 'contacts' }, html);
    var cards = $app.querySelectorAll('.contact');
    function apply() {
      var t = placeKey(document.getElementById('cSearch').value);
      cards.forEach(function (el) {
        var okRole = filter === 'todos' || (' ' + el.getAttribute('data-roles') + ' ').indexOf(' ' + filter + ' ') >= 0;
        el.classList.toggle('hidden', !(okRole && (!t || el.getAttribute('data-search').indexOf(t) >= 0)));
      });
    }
    document.getElementById('cSearch').oninput = apply;
    $app.querySelectorAll('[data-filter]').forEach(function (a) {
      a.onclick = function (ev) {
        ev.preventDefault();
        filter = a.getAttribute('data-filter');
        sessionStorage.setItem('trotapp_contact_filter', filter);
        $app.querySelectorAll('[data-filter]').forEach(function (x) { x.classList.toggle('on', x === a); });
        apply();
      };
    });
  }

  async function viewContact(key) {
    var seq = routeSeq;
    loading();
    var lc = await Promise.all([loadContacts(), loadPlaces()]);
    var c = lc[0].filter(function (x) { return x.key === key; })[0];
    if (!c) { shell({ seq: seq, back: '#/contactos', title: 'Contacto' }, '<div class="card empty">Esta persona ya no trabaja con tus caballos.</div>'); return; }
    var wa = waNumber(c.phone);
    var places = [];
    c.horses.forEach(function (x) { if (x.place && places.indexOf(x.place) < 0) places.push(x.place); });
    var html = '<div class="card" style="text-align:center;padding:24px 16px"><div class="av initials big-av">' + initials(c.name) + '</div>' +
      '<h1 style="margin:10px 0 4px">' + esc(c.name) + '</h1>' +
      '<div class="badges" style="justify-content:center">' + c.roles.map(function (r) { var x = ROLES[r] || ROLES.dueno; return '<span class="tag green">' + x.ic + ' ' + esc(x.label) + '</span>'; }).join('') +
      (c.accepted ? '' : '<span class="tag amber">Aún no se une a TrotApp</span>') + '</div>' +
      (c.phone ? '<p class="muted" style="margin:10px 0 0">📱 ' + esc(c.phone) + '</p>' : '<p class="muted small" style="margin:10px 0 0">Sin teléfono registrado.</p>') +
      (wa ? '<div class="btn-row" style="justify-content:center;margin-top:12px"><a class="btn" target="_blank" rel="noopener" href="' + esc(waUrl(c.phone)) + '">💬 WhatsApp</a><a class="btn ghost" href="tel:+' + esc(wa) + '">📞 Llamar</a></div>' : '') +
      '</div>';
    if (places.length) html += '<div class="section"><h2>🏡 Ranchos y pensiones</h2><div class="badges">' + places.map(function (p) { return '<a class="tag sky" href="#/rancho/' + encodeURIComponent(placeKey(p)) + '">' + placeIcon(placeCache.byName[placeKey(p)]) + ' ' + esc(p) + '</a>'; }).join('') + '</div></div>';
    html += '<div class="section"><h2>🐴 Caballos con los que trabaja</h2><div class="list">' + c.horses.map(function (x) {
      var r = ROLES[x.role] || ROLES.dueno;
      return '<a class="card horse-row" href="#/caballo/' + x.id + '/equipo"><div class="avatar">🐴</div><div class="info"><strong>' + esc(x.name) + '</strong>' +
        '<div class="sub">' + (x.is_owner ? '👑 Dueño' : r.ic + ' ' + esc(r.label)) + (x.can_manage && !x.is_owner ? ' · Administra' : '') + (x.place ? ' · ' + esc(x.place) : '') + '</div></div><span class="chev">›</span></a>';
    }).join('') + '</div></div>';
    shell({ seq: seq, back: '#/contactos', title: c.name }, html);
  }

  // ---------- Vistas: invitación ----------
  async function viewInvite(token) {
    var seq = routeSeq;
    loading();
    var info;
    try { info = (await q(sb.rpc('invite_info', { token: token })))[0]; } catch (e) { info = null; }
    sessionStorage.removeItem('trotapp_invite');
    if (!info) { shell({ seq: seq,  back: '#/', title: 'Invitación' }, '<div class="card empty"><div class="big">🔗</div><p>Esta invitación no es válida o fue borrada. Pide al dueño un enlace nuevo.</p></div>'); return; }
    if (info.used) { shell({ seq: seq,  back: '#/', title: 'Invitación' }, '<div class="card empty"><div class="big">🔒</div><p>Esta invitación ya la usó otra persona. Pide al dueño un enlace nuevo.</p></div>'); return; }
    var r = ROLES[info.role] || ROLES.dueno;
    if (info.transfer) {
      shell({ seq: seq,  back: '#/', title: 'Invitación' },
        '<div class="card" style="text-align:center"><div style="font-size:2.6rem">👑</div><h1>' + esc(info.horse_name) + ' te espera</h1>' +
        '<p class="muted"><strong>' + esc(info.invited_by || 'Alguien') + '</strong> ' + (info.transfer_keep === false ? 'te traspasa a ' + esc(info.horse_name) + ' con todo su historial' : 'registró a ' + esc(info.horse_name) + ' en TrotApp') + '. Acepta para que quede a tu nombre: verás su ficha, las visitas del veterinario, herrajes, vacunas, archivos y pendientes.</p>' +
        '<div id="err"></div><button class="btn block" id="accept">Aceptar, es mi caballo</button></div>');
      document.getElementById('accept').onclick = async function () {
        try {
          var hid = await q(sb.rpc('accept_invite', { token: token, member_name: myName() }));
          toast('¡' + info.horse_name + ' ya está a tu nombre! 🐴');
          go('/caballo/' + hid);
        } catch (e) { document.getElementById('err').innerHTML = '<div class="error">' + esc(errMsg(e)) + '</div>'; }
      };
      return;
    }
    shell({ seq: seq,  back: '#/', title: 'Invitación' },
      '<div class="card" style="text-align:center"><div style="font-size:2.6rem">' + r.ic + '</div><h1>Te invitaron al equipo de ' + esc(info.horse_name) + '</h1>' +
      '<p class="muted">Como <strong>' + esc(r.label.toLowerCase()) + '</strong>. Podrás ver su ficha y registrar lo que le hagas.</p>' +
      '<div id="err"></div><button class="btn block" id="accept">Aceptar invitación</button></div>');
    document.getElementById('accept').onclick = async function () {
      try {
        var horseId = await q(sb.rpc('accept_invite', { token: token, member_name: myName() }));
        toast('¡Bienvenido al equipo!');
        go('/caballo/' + horseId);
      } catch (e) {
        document.getElementById('err').innerHTML = '<div class="error">' + esc(errMsg(e)) + '</div>';
      }
    };
  }

  async function saveProfileType(type) {
    state.profile = await q(sb.from('profiles').update({ account_type: type }).eq('id', uid()).select().single());
  }
  function viewPickProfile() {
    var seq = routeSeq;
    shell({ seq: seq, nav: 'home' },
      '<h1>¿Cómo usas TrotApp?</h1><p class="muted">Así te mostramos primero lo que más te sirve. Lo puedes cambiar cuando quieras en Cuenta.</p>' +
      '<div id="err"></div><form id="pickProfile">' + profilePicker('') +
      '<button class="btn block" type="submit">Continuar</button></form>' +
      '<p style="text-align:center"><button class="btn ghost small" id="skipProfile">Ahora no</button></p>');
    document.getElementById('pickProfile').onsubmit = async function (ev) {
      ev.preventDefault();
      var btn = ev.target.querySelector('button[type=submit]');
      btn.disabled = true;
      try { await saveProfileType(formData(ev.target).account_type); toast('¡Listo!'); route(); }
      catch (e) { document.getElementById('err').innerHTML = '<div class="error">' + esc(errMsg(e)) + '</div>'; btn.disabled = false; }
    };
    document.getElementById('skipProfile').onclick = function () { sessionStorage.setItem('trotapp_skip_profile', '1'); route(); };
  }

  // ---------- Vistas: cuenta ----------
  function viewAccount() {
    var seq = routeSeq;
    var p = state.profile || {};
    shell({ seq: seq,  nav: 'account' },
      '<h1>Tu cuenta</h1>' +
      '<form id="profileForm" class="card"><div class="field"><label>Tu nombre</label><input name="full_name" maxlength="100" value="' + esc(p.full_name || '') + '" placeholder="Así te verá tu equipo"></div>' +
      '<div class="field"><label>WhatsApp <span class="opt">opcional, lo ve el equipo de tus caballos</span></label><input name="phone" type="tel" maxlength="30" value="' + esc(p.phone || '') + '" placeholder="Ej. 55 1234 5678"></div>' +
      ('account_type' in p ? '<div class="field"><label>¿Cómo usas TrotApp?</label><select name="account_type"><option value="">Elige uno…</option>' +
        Object.keys(PROFILES).map(function (k) { return '<option value="' + k + '"' + (p.account_type === k ? ' selected' : '') + '>' + PROFILES[k].ic + ' ' + PROFILES[k].label + '</option>'; }).join('') +
        '</select></div>' : '') +
      '<p class="muted small">Correo: ' + esc(state.session.user.email) + '</p><button class="btn" type="submit">Guardar</button></form>' +
      '<a class="section card horse-row" href="#/contactos"><div class="avatar place">👥</div><div class="info"><strong>Contactos</strong><div class="sub">La gente que trabaja con tus caballos</div></div><span class="chev">›</span></a>' +
      '<a class="section card horse-row" href="#/pensiones"><div class="avatar place">🏡</div><div class="info"><strong>Pensiones</strong><div class="sub">Dietas, entregas de alimento y personal de tu pensión</div></div><span class="chev">›</span></a>' +
      '<a class="section card horse-row" href="#/reportes"><div class="avatar place">📊</div><div class="info"><strong>Reportes</strong><div class="sub">Resumen de cada mes para imprimir o mandar</div></div><span class="chev">›</span></a>' +
      '<a class="section card horse-row" href="#/configuracion"><div class="avatar place">⚙️</div><div class="info"><strong>Configuración</strong><div class="sub">Contraseña, instalar en el celular y datos de ejemplo</div></div><span class="chev">›</span></a>' +
      '<div class="section btn-row"><button class="btn danger" id="logout">Cerrar sesión</button><a class="btn ghost" href="/">Página de TrotApp</a></div>');
    document.getElementById('profileForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var d = formData(ev.target);
      try {
        var row = { full_name: nul(d.full_name), phone: nul(d.phone) };
        if ('account_type' in p && d.account_type) row.account_type = d.account_type;
        state.profile = await q(sb.from('profiles').update(row).eq('id', uid()).select().single());
        toast('Datos guardados');
      } catch (e) { alert(errMsg(e)); }
    };
    document.getElementById('logout').onclick = async function () { await sb.auth.signOut(); };
  }

  // ---------- Datos de ejemplo ----------
  async function seedDemo(ev) {
    if (!confirm('¿Agregar 3 caballos de ejemplo a tu cuenta? Son inventados y te aparecerán como tuyos hasta que los elimines.')) return;
    var btn = ev && ev.target;
    if (btn) { btn.disabled = true; btn.textContent = 'Cargando…'; }
    var t = today();
    try {
      var horses = await q(sb.from('horses').insert([
        { name: 'Canela del Valle', breed: 'Cuarto de Milla', color: 'Alazana', sex: 'yegua', birth_date: addDays(t, -7 * 365 - 40), is_registered: true, registration_number: '48213-CR', microchip: '985112004563219', markings: 'Estrella en la frente y calcetín blanco en la mano izquierda.', sire: 'Tornado Bay', dam: 'Luna Real', sire_sire: 'Thunder', sire_dam: 'Bella Bay', dam_sire: 'Rey Sol', dam_dam: 'Perla' },
        { name: 'Relámpago', breed: 'Azteca', color: 'Tordillo', sex: 'semental', birth_date: addDays(t, -9 * 365 - 120), is_registered: true, registration_number: 'AZ-10577', microchip: '985112004871102', sire: 'Huracán', dam: 'Estrella Fugaz' },
        { name: 'Trueno', breed: 'Criollo', color: 'Bayo', sex: 'castrado', birth_date: addDays(t, -12 * 365), is_registered: false, markings: 'Cicatriz pequeña en el anca derecha.' }
      ]).select());
      var c = horses[0].id, r = horses[1].id, tr = horses[2].id;
      await q(sb.from('horse_events').insert([
        { horse_id: c, type: 'veterinaria', event_date: addDays(t, -1), title: 'Revisión por cojera leve', findings: 'Leve inflamación en la mano izquierda. Sin fractura.', treatment: 'Antiinflamatorio 5 días y hielo dos veces al día.', next_date: addDays(t, 6), created_by_name: 'Dra. Ramírez' },
        { horse_id: c, type: 'herraje', event_date: addDays(t, -33), title: 'Herraje completo', treatment: 'Herraduras normales en las cuatro patas.', next_date: addDays(t, 9), created_by_name: 'Don Luis' },
        { horse_id: c, type: 'vacuna', event_date: addDays(t, -165), title: 'Influenza', next_date: addDays(t, 15), created_by_name: 'Dra. Ramírez' },
        { horse_id: c, type: 'desparasitacion', event_date: addDays(t, -95), title: 'Ivermectina', treatment: 'Dosis según peso (500 kg).', next_date: addDays(t, -5), created_by_name: 'Pedro' },
        { horse_id: c, type: 'reproduccion', event_date: addDays(t, -198), title: 'Confirmación de preñez', findings: 'Ecografía positiva. Gestación de 16 días.', next_date: addDays(t, 24), created_by_name: 'Dra. Ramírez' },
        { horse_id: r, type: 'herraje', event_date: addDays(t, -20), title: 'Herraje de manos', next_date: addDays(t, 22), created_by_name: 'Don Luis' },
        { horse_id: r, type: 'vacuna', event_date: addDays(t, -40), title: 'Tétanos', next_date: addDays(t, 325), created_by_name: 'Dra. Ramírez' },
        { horse_id: r, type: 'entrenamiento', event_date: addDays(t, -2), title: 'Trabajo en pista', treatment: '40 minutos, buen ánimo.', created_by_name: 'Andrés' },
        { horse_id: tr, type: 'veterinaria', event_date: addDays(t, -12), title: 'Revisión dental', findings: 'Puntas de esmalte en muelas superiores.', treatment: 'Limado dental.', next_date: addDays(t, 170), created_by_name: 'Dra. Ramírez' },
        { horse_id: tr, type: 'desparasitacion', event_date: addDays(t, -80), title: 'Fenbendazol', next_date: addDays(t, 10), created_by_name: 'Pedro' }
      ]));
      await q(sb.from('reproduction').insert({ horse_id: c, status: 'cargada', last_heat_date: addDays(t, -218), service_date: addDays(t, -214), stallion: 'Tornado Gold', confirmed_date: addDays(t, -198), notes: 'Buena condición corporal. Bajar intensidad del trabajo.' }));
      await q(sb.from('horse_members').insert([
        { horse_id: c, role: 'veterinario', display_name: 'Dra. Ramírez' },
        { horse_id: c, role: 'herrero', display_name: 'Don Luis' },
        { horse_id: c, role: 'caballerango', display_name: 'Pedro' },
        { horse_id: c, role: 'entrenador', display_name: 'Andrés' }
      ]));
      toast('Datos de ejemplo listos 🐴');
      if (location.hash === '#/' || location.hash === '' || location.hash === '#') viewHome(); else go('/');
    } catch (e) {
      alert(errMsg(e));
      if (btn) { btn.disabled = false; btn.textContent = 'Cargar ejemplo'; }
    }
  }

  // ---------- Router ----------
  async function route() {
    var seq = ++routeSeq;
    var path = (location.hash || '#/').slice(1) || '/';
    var parts = path.split('/').filter(Boolean);

    if (parts[0] === 'invitacion' && parts[1] && !state.session) {
      sessionStorage.setItem('trotapp_invite', parts[1]);
    }
    // Eventos: se pueden ver sin cuenta (la lógica vive en eventos.js)
    if (window.TrotEventos && window.TrotEventos.handles(parts)) {
      try { return await window.TrotEventos.route(parts); }
      catch (e) { return showRouteError(e, seq); }
    }
    // Pagos de la pensión (la lógica vive en pagos.js)
    if (window.TrotPagos && window.TrotPagos.handles(parts)) {
      try { return await window.TrotPagos.route(parts); }
      catch (e) { return showRouteError(e, seq); }
    }
    // Pensión: dietas, entregas de alimento y personal (la lógica vive en pension.js)
    if (window.TrotPension && window.TrotPension.handles(parts)) {
      try { return await window.TrotPension.route(parts); }
      catch (e) { return showRouteError(e, seq); }
    }
    if (parts[0] === 'crear-cuenta') { if (state.session) go('/'); else viewAuth('signup'); return; }
    if (parts[0] === 'entrar') {
      // Después de entrar, regresar a donde estaba (por ejemplo, la ficha de un evento)
      if (state.session) { var back = sessionStorage.getItem('trotapp_back') || '/'; sessionStorage.removeItem('trotapp_back'); go(back); return; }
      viewAuth(); return;
    }
    if (!state.session) {
      // Llegó escaneando un QR: recordamos el caballo por si crea cuenta y confirma su correo en otra pestaña
      if (parts[0] === 'caballo' && parts[1]) localStorage.setItem('trotapp_qr_back', JSON.stringify({ path: path, t: Date.now() }));
      viewAuth(); return;
    }
    // Ya entró: si venía de un QR (hace menos de un día) y cayó en el inicio, lo llevamos al caballo
    var qrBack = null;
    try { qrBack = JSON.parse(localStorage.getItem('trotapp_qr_back') || 'null'); } catch (e) { /* dato viejo: se ignora */ }
    if (qrBack) {
      localStorage.removeItem('trotapp_qr_back');
      if (!parts.length && qrBack.path && Date.now() - qrBack.t < 864e5) { go(qrBack.path); return; }
    }

    var pending = sessionStorage.getItem('trotapp_invite');
    if (pending && parts[0] !== 'invitacion') { go('/invitacion/' + pending); return; }

    // Cuentas que ya existían antes de los perfiles: les preguntamos una vez cómo usan TrotApp.
    // (Si la base de datos aún no tiene la columna account_type, no se pregunta.)
    if (state.profile && 'account_type' in state.profile && !state.profile.account_type &&
        !sessionStorage.getItem('trotapp_skip_profile') && parts[0] !== 'cuenta' && parts[0] !== 'invitacion') {
      return viewPickProfile();
    }

    try {
      if (!parts.length) return await viewHome();
      if (parts[0] === 'caballos' && parts[1] === 'nuevo') return await viewHorseForm(null);
      if (parts[0] === 'caballos') return await viewHorses();
      if (parts[0] === 'registrar') return await viewPickHorse();
      if (parts[0] === 'cuenta') return viewAccount();
      // Menú ☰ y configuración (menu.js) · Reportes del mes (reportes.js)
      if (window.TrotMenu && window.TrotMenu.handles(parts)) return await window.TrotMenu.route(parts);
      if (window.TrotReportes && window.TrotReportes.handles(parts)) return await window.TrotReportes.route(parts);
      if (parts[0] === 'contactos') return await viewContacts();
      if (parts[0] === 'contacto' && parts[1]) return await viewContact(decodeURIComponent(parts[1]));
      if (parts[0] === 'rancho' && parts[1]) return await viewPlace(decodeURIComponent(parts[1]));
      if (parts[0] === 'invitacion' && parts[1]) return await viewInvite(parts[1]);
      if (parts[0] === 'caballo' && parts[1]) {
        var id = parts[1], tab = parts[2] || 'ficha';
        if (tab === 'editar') return await viewHorseForm(id);
        if (tab === 'registrar' && parts[3]) return await viewEventForm(id, parts[3]);
        if (tab === 'registro' && parts[3]) return await viewEventForm(id, null, parts[3]);
        if (tab === 'compartir') return await viewShareOwner(id);
        if (tab === 'traspasar') return await viewTransfer(id);
        if (tab === 'qr') return await viewHorseQR(id);
        if (tab === 'alimentacion') return await window.TrotPension.viewHorseFeed(id);
        if (tab === 'registrar') return await viewPickType(id);
        if (['ficha', 'bitacora', 'archivos', 'equipo', 'reproduccion'].indexOf(tab) >= 0) return await viewHorse(id, tab);
      }
      go('/');
    } catch (e) {
      showRouteError(e, seq);
    }
  }
  function showRouteError(e, seq) {
    if (e === STALE || seq !== routeSeq) return;
    console.error(e);
    shell({ seq: seq,  back: '#/', title: 'Error' }, '<div class="card empty"><div class="big">⚠️</div><p>' + esc(errMsg(e)) + '</p><button class="btn" onclick="location.reload()">Reintentar</button></div>');
  }

  async function loadProfile() {
    if (!state.session) { state.profile = null; return; }
    try { state.profile = await q(sb.from('profiles').select('*').eq('id', uid()).maybeSingle()); }
    catch (e) { state.profile = null; }
  }

  // Herramientas compartidas con otros módulos (eventos.js) para no duplicar código
  window.Trot = {
    sb: sb, state: state, STALE: STALE, MONTHS: MONTHS, ROLES: ROLES, PROFILES: PROFILES, TYPES: TYPES, myProfileType: myProfileType, seedDemo: seedDemo,
    seq: function () { return routeSeq; },
    esc: esc, q: q, fmt: fmt, fmtShort: fmtShort, parse: parse, toStr: toStr, today: today, addDays: addDays, diffDays: diffDays,
    toast: toast, errMsg: errMsg, go: go, formData: formData, nul: nul, uid: uid, myName: myName,
    waNumber: waNumber, waUrl: waUrl, placeKey: placeKey, fmtSize: fmtSize, initials: initials,
    shell: shell, loading: loading, updateBell: updateBell, viewAuth: viewAuth, loadHorses: loadHorses, resizeImage: resizeImage,
    getHorse: getHorse, myAccess: myAccess, eventCard: eventCard, horseHeader: horseHeader, horseTabs: horseTabs, avatar: avatar, photoFramer: photoFramer, attachPhotos: attachPhotos, copy: copy,
    loadPlaces: loadPlaces, placeLogoUrl: placeLogoUrl, placeIcon: placeIcon, placeAvatar: placeAvatar,
    placeById: function (id) { return (id && placeCache.byId[id]) || null; }
  };

  window.addEventListener('unhandledrejection', function (ev) { if (ev.reason === STALE) ev.preventDefault(); });
  window.addEventListener('hashchange', route);
  // onAuthStateChange se dispara al abrir la app (INITIAL_SESSION) y en cada entrada/salida.
  var started = false;
  sb.auth.onAuthStateChange(function (event, session) {
    var before = state.session && state.session.user.id;
    var after = session && session.user.id;
    state.session = session;
    if (!started || before !== after) {
      started = true;
      // Esperar fuera del callback para no bloquear el cliente de Supabase
      setTimeout(async function () {
        await loadProfile();
        if (event === 'SIGNED_OUT') location.hash = '#/';
        route();
      }, 0);
    }
  });
})();
