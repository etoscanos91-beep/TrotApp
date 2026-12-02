/* TrotApp · MVP
 * App web (sin compilación) que usa Supabase para usuarios, datos y fotos.
 * Rutas con "#": #/ (inicio), #/caballos, #/caballo/:id/:pestaña, #/cuenta, #/invitacion/:token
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
    entrenador: { label: 'Entrenador', ic: '🏇' }
  };
  var TYPES = {
    veterinaria: { label: 'Visita veterinaria', ic: '🩺', cls: 'green', bg: '#e6f6ee', next: 'Próxima revisión', title: 'Motivo de la visita', titlePh: 'Revisión general, cojera, cólico…', findings: '¿Qué encontró?', treatment: '¿Qué le hizo? / Tratamiento', quick: [7, 14, 30] },
    herraje: { label: 'Herraje', ic: '🔨', cls: 'amber', bg: '#fff4dc', next: 'Próximo herraje', title: 'Tipo de herraje', titlePh: 'Herraje completo, recorte…', treatment: 'Observaciones', quick: [35, 42, 56], defNext: 42 },
    vacuna: { label: 'Vacuna', ic: '💉', cls: 'sky', bg: '#e6f0fd', next: 'Próximo refuerzo', title: 'Vacuna', titlePh: 'Influenza, tétanos, encefalitis…', treatment: 'Observaciones', quick: [30, 180, 365], defNext: 180 },
    desparasitacion: { label: 'Desparasitación', ic: '🪱', cls: 'violet', bg: '#efeafd', next: 'Próxima desparasitación', title: 'Producto', titlePh: 'Ivermectina, fenbendazol…', treatment: 'Dosis / observaciones', quick: [60, 90, 120], defNext: 90 },
    reproduccion: { label: 'Chequeo reproductivo', ic: '🤰', cls: 'rose', bg: '#fde8ee', next: 'Próximo chequeo', title: 'Motivo', titlePh: 'Palpación, ecografía…', findings: 'Resultado', treatment: 'Indicaciones', quick: [7, 14, 30] },
    entrenamiento: { label: 'Entrenamiento', ic: '🏇', cls: '', bg: '#f1ede4', next: 'Próxima sesión', title: 'Actividad', titlePh: 'Trabajo en pista, cabalgata…', treatment: 'Notas', quick: [1, 2, 7] },
    otro: { label: 'Otro', ic: '📝', cls: '', bg: '#f6f9f7', next: 'Recordatorio', title: 'Título', titlePh: '¿Qué pasó?', treatment: 'Notas', quick: [7, 30] }
  };
  var REPRO = {
    vacia: { label: 'Vacía', cls: '' },
    en_celo: { label: 'Con actividad (celo)', cls: 'amber' },
    servida: { label: 'Servida', cls: 'violet' },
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
    return m;
  }
  function go(path) { location.hash = '#' + path; }
  function formData(form) {
    var o = {};
    new FormData(form).forEach(function (v, k) { if (typeof v === 'string') o[k] = v.trim(); });
    return o;
  }
  function nul(v) { return v === '' || v == null ? null : v; }

  // ---------- Datos ----------
  async function q(promise) {
    var r = await promise;
    if (r.error) throw r.error;
    return r.data;
  }
  async function loadHorses() {
    var horses = await q(sb.from('horses').select('*').order('name'));
    await attachPhotos(horses);
    return horses;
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
        items.push({ horse: h, date: r.next_service_date, ic: '🐎', bg: '#fde8ee', label: 'Le toca caballo' });
      }
      if (r.status === 'cargada' && r.service_date) {
        items.push({ horse: h, date: addDays(r.service_date, GESTATION_DAYS), ic: '🍼', bg: '#fde8ee', label: 'Parto probable' });
      }
    });
    items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return items;
  }

  // ---------- Plantillas ----------
  function avatar(h, big) {
    return '<div class="avatar' + (big ? ' lg' : '') + '">' + (h.photo_url ? '<img src="' + esc(h.photo_url) + '" alt="">' : '🐴') + '</div>';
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
    var top = opts.back
      ? '<button class="back" onclick="history.length > 1 ? history.back() : (location.hash = \'' + esc(opts.back) + '\')" aria-label="Regresar">‹</button><div class="title">' + esc(opts.title || '') + '</div>'
      : '<a class="brand" href="#/"><img src="/favicon.svg" alt="">TrotApp</a><div class="title"></div>';
    $app.innerHTML =
      '<header class="topbar"><div class="wrap">' + top + (opts.action || '') + '</div></header>' +
      '<main><div class="wrap">' + content + '</div></main>' +
      '<nav class="bottom"><div class="wrap">' +
      '<a href="#/" class="' + (nav === 'home' ? 'on' : '') + '"><span>🏠</span>Inicio</a>' +
      '<a href="#/caballos" class="' + (nav === 'horses' ? 'on' : '') + '"><span>🐴</span>Caballos</a>' +
      '<a href="#/registrar" class="plus"><span>+</span>Registrar</a>' +
      '<a href="#/cuenta" class="' + (nav === 'account' ? 'on' : '') + '"><span>👤</span>Cuenta</a>' +
      '</div></nav>';
    window.scrollTo(0, 0);
  }
  function loading() { $app.innerHTML = '<div class="loading">Cargando… 🐴</div>'; }

  // ---------- Vistas: acceso ----------
  function viewAuth(mode, message) {
    mode = mode || 'login';
    $app.innerHTML =
      '<div class="auth"><div class="card">' +
      '<img class="logo" src="/favicon.svg" alt="">' +
      '<h1>TrotApp</h1><p class="muted">La información de tu caballo, a la mano.</p>' +
      (sessionStorage.getItem('trotapp_invite') ? '<div class="notice">Te invitaron a un equipo. Entra o crea tu cuenta para aceptar.</div>' : '') +
      '<div class="tabs"><button data-mode="login" class="' + (mode === 'login' ? 'on' : '') + '">Entrar</button><button data-mode="signup" class="' + (mode === 'signup' ? 'on' : '') + '">Crear cuenta</button></div>' +
      (message ? '<div class="notice">' + esc(message) + '</div>' : '') +
      '<div id="err"></div>' +
      '<form id="authForm">' +
      (mode === 'signup' ? '<div class="field"><label>Tu nombre</label><input name="name" required maxlength="100" placeholder="Ej. Mariana Torres" autocomplete="name"></div>' : '') +
      '<div class="field"><label>Correo</label><input name="email" type="email" required autocomplete="email" placeholder="tu@correo.com"></div>' +
      '<div class="field"><label>Contraseña</label><input name="password" type="password" required minlength="6" autocomplete="' + (mode === 'signup' ? 'new-password' : 'current-password') + '" placeholder="Mínimo 6 caracteres"></div>' +
      '<button class="btn block" type="submit">' + (mode === 'signup' ? 'Crear cuenta' : 'Entrar') + '</button>' +
      '</form>' +
      '<p class="small muted" style="margin-top:16px;text-align:center"><a href="/">← Volver a la página de TrotApp</a></p>' +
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
            options: { data: { full_name: f.name }, emailRedirectTo: location.origin + '/app/' }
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
    var data = await Promise.all([loadHorses(), loadEvents(null, 400), loadRepro()]);
    var horses = data[0], events = data[1], repros = data[2];
    var name = (state.profile && state.profile.full_name || '').split(' ')[0];
    var html = '<h1>Hola' + (name ? ', ' + esc(name) : '') + ' 👋</h1>';

    if (!horses.length) {
      html += '<div class="card empty"><div class="big">🐴</div><h2>Aún no tienes caballos</h2>' +
        '<p>Registra tu primer caballo o carga datos de ejemplo para ver cómo funciona TrotApp.</p>' +
        '<div class="btn-row" style="justify-content:center"><a class="btn" href="#/caballos/nuevo">+ Agregar caballo</a>' +
        '<button class="btn ghost" id="seed">Cargar ejemplo</button></div></div>';
      shell({ seq: seq,  nav: 'home' }, html);
      document.getElementById('seed').onclick = seedDemo;
      return;
    }

    var pend = pendings(horses, events, repros);
    var horseById = {};
    horses.forEach(function (h) { horseById[h.id] = h; });

    html += '<div class="section"><div class="section-head"><h2>📅 Pendientes</h2><span class="muted small">' + pend.length + '</span></div>';
    html += pend.length ? '<div class="list">' + pend.slice(0, 8).map(function (p) { return pendRow(p, true); }).join('') + '</div>'
      : '<div class="card empty small">No hay pendientes. Al registrar un herraje, vacuna o visita, pon la “próxima fecha” y aparecerá aquí.</div>';
    html += '</div>';

    var recent = events.slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }).slice(0, 6);
    html += '<div class="section"><div class="section-head"><h2>🔔 Novedades</h2></div>';
    html += recent.length ? '<div class="list">' + recent.map(function (e) {
      return eventCard(e, { horseName: horseById[e.horse_id] && horseById[e.horse_id].name });
    }).join('') + '</div>' : '<div class="card empty small">Aquí verás lo que registre tu equipo.</div>';
    html += '</div>';

    html += '<div class="section"><div class="section-head"><h2>🐴 Mis caballos</h2><a href="#/caballos/nuevo" class="btn small ghost">+ Agregar</a></div>' +
      '<div class="list">' + horses.map(function (h) { return horseRow(h); }).join('') + '</div></div>';
    shell({ seq: seq,  nav: 'home' }, html);
  }

  async function viewHorses() {
    var seq = routeSeq;
    loading();
    var horses = await loadHorses();
    var mine = horses.filter(function (h) { return h.owner_id === uid(); });
    var shared = horses.filter(function (h) { return h.owner_id !== uid(); });
    var html = '<div class="section-head"><h1 style="margin:0">Caballos</h1><a href="#/caballos/nuevo" class="btn small">+ Agregar</a></div>';
    if (!horses.length) html += '<div class="card empty" style="margin-top:16px"><div class="big">🐴</div><p>Todavía no hay caballos.</p></div>';
    if (mine.length) html += '<div class="section"><h2>Míos</h2><div class="list">' + mine.map(function (h) { return horseRow(h); }).join('') + '</div></div>';
    if (shared.length) html += '<div class="section"><h2>Donde soy parte del equipo</h2><div class="list">' + shared.map(function (h) { return horseRow(h); }).join('') + '</div></div>';
    shell({ seq: seq,  nav: 'horses' }, html);
  }

  // ---------- Vistas: ficha del caballo ----------
  async function getHorse(id) {
    var h = await q(sb.from('horses').select('*').eq('id', id).maybeSingle());
    if (h) await attachPhotos([h]);
    return h;
  }
  function horseTabs(h, tab) {
    var tabs = [['ficha', 'Ficha'], ['bitacora', 'Bitácora'], ['equipo', 'Equipo']];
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
      (!isOwner ? '<span class="tag violet">Soy parte del equipo</span>' : '') + '</div></div></div>';
  }

  async function viewHorse(id, tab) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id);
    if (!h) { shell({ seq: seq,  back: '#/caballos', title: 'Caballo' }, '<div class="card empty">No encontramos este caballo o no tienes acceso.</div>'); return; }
    var isOwner = h.owner_id === uid();
    var action = isOwner && tab === 'ficha' ? '<a class="btn small ghost" href="#/caballo/' + h.id + '/editar">Editar</a>' : '';
    var html = horseHeader(h) + horseTabs(h, tab);
    var after = null;

    if (tab === 'ficha') {
      var data = await Promise.all([loadEvents(h.id), loadRepro(h.id)]);
      var pend = pendings([h], data[0], data[1]);
      var transfer = isOwner ? (await q(sb.from('horse_members').select('display_name').eq('horse_id', h.id).eq('transfer_ownership', true)))[0] : null;
      if (transfer) html += '<div class="notice" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>👑 <strong>' + esc(transfer.display_name || 'El dueño') + '</strong> aún no se une a TrotApp.</span><a class="btn small" href="#/caballo/' + h.id + '/compartir">Compartir con el dueño</a></div>';
      html += '<a class="btn block" href="#/caballo/' + h.id + '/registrar">+ Registrar algo</a>';
      html += '<div class="section"><h2>📅 Pendientes</h2>' + (pend.length ? '<div class="list">' + pend.map(function (p) { return pendRow(p, false); }).join('') + '</div>' : '<div class="card empty small">Sin pendientes.</div>') + '</div>';
      html += '<div class="section"><h2>🪪 Identidad</h2><div class="kv">' +
        (h.owner_name ? '<div class="full"><b>Dueño</b><span>' + esc(h.owner_name) + (transfer ? ' · aún no se une' : '') + '</span></div>' : '') +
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
    }

    if (tab === 'bitacora') {
      var evs = await loadEvents(h.id);
      var myMemberId = isOwner ? null : await q(sb.rpc('my_member_id', { hid: h.id }));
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

    if (tab === 'equipo') {
      var team = await q(sb.rpc('horse_team', { hid: h.id }));
      var invites = isOwner ? await q(sb.from('horse_members').select('id, invite_token, role, display_name, user_id').eq('horse_id', h.id)) : [];
      var tokenById = {};
      invites.forEach(function (m) { tokenById[m.id] = m.invite_token; });
      html += '<div class="list">';
      var pendingOwner = team.filter(function (m) { return m.transfer; })[0];
      if (pendingOwner) {
        html += '<div class="card member"><div class="av">🧑‍💼</div><div class="info"><strong>' + (isOwner ? 'Tú' : 'Quien registró el caballo') + '</strong><div class="muted small">Administra la ficha hasta que el dueño acepte</div></div><span class="tag sky">Administra</span></div>';
      } else {
        html += '<div class="card member"><div class="av">🧑‍💼</div><div class="info"><strong>' + (isOwner ? 'Tú' : esc(h.owner_name || 'Dueño del caballo')) + '</strong><div class="muted small">Dueño · ve y edita todo</div></div><span class="tag green">Dueño</span></div>';
      }
      team.forEach(function (m) {
        if (m.transfer) {
          var olink = tokenById[m.id] ? inviteLink(tokenById[m.id]) : null;
          html += '<div class="card"><div class="member"><div class="av">👑</div><div class="info"><strong>' + esc(m.display_name || 'Dueño') + '</strong>' +
            '<div class="muted small">Dueño · aún no se une</div></div><span class="tag amber">Pendiente</span></div>' +
            (isOwner && olink ? '<div class="btn-row" style="margin-top:10px"><a class="btn small" target="_blank" rel="noopener" href="' + esc(waOwnerLink(m.display_name, h.name, olink)) + '">Enviar al dueño por WhatsApp</a><button class="btn small ghost" data-copy="' + esc(olink) + '">Copiar enlace</button></div>' : '') +
            '</div>';
          return;
        }
        var r = ROLES[m.role] || ROLES.dueno;
        var link = tokenById[m.id] ? inviteLink(tokenById[m.id]) : null;
        html += '<div class="card"><div class="member"><div class="av">' + r.ic + '</div><div class="info"><strong>' + esc(m.is_me ? 'Tú' : (m.display_name || r.label)) + '</strong>' +
          '<div class="muted small">' + esc(r.label) + ' · ' + (m.accepted ? 'Activo' : 'Invitación pendiente') + '</div></div>' +
          '<span class="tag ' + (m.accepted ? 'green' : 'amber') + '">' + (m.accepted ? 'Activo' : 'Pendiente') + '</span></div>' +
          (isOwner ? '<div class="btn-row" style="margin-top:10px">' +
            (!m.accepted && link ? '<a class="btn small" target="_blank" rel="noopener" href="' + esc(waLink(m.display_name, r.label, h.name, link)) + '">Enviar por WhatsApp</a><button class="btn small ghost" data-copy="' + esc(link) + '">Copiar enlace</button>' : '') +
            '<button class="btn small danger" data-remove="' + m.id + '">Quitar</button></div>' : '') +
          '</div>';
      });
      html += '</div>';
      if (isOwner) {
        html += '<div class="section card"><h2>Invitar a alguien</h2><p class="muted small">Se crea un enlace único. Mándalo por WhatsApp: la persona entra o crea su cuenta y queda en el equipo de ' + esc(h.name) + '.</p>' +
          '<form id="inviteForm"><div class="grid2"><div class="field"><label>Rol</label><select name="role">' +
          ['administrador', 'veterinario', 'herrero', 'caballerango', 'entrenador', 'dueno'].map(function (k) { return '<option value="' + k + '">' + ROLES[k].label + '</option>'; }).join('') +
          '</select></div><div class="field"><label>Nombre</label><input name="display_name" maxlength="100" placeholder="Ej. Dra. Ramírez" required></div></div>' +
          '<button class="btn block" type="submit">Crear invitación</button></form></div>';
      } else {
        html += '<p class="muted small" style="margin-top:14px">Solo el dueño puede invitar o quitar personas del equipo.</p>';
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
        var f = document.getElementById('inviteForm');
        if (f) f.onsubmit = async function (ev) {
          ev.preventDefault();
          var d = formData(f);
          try {
            await q(sb.from('horse_members').insert({ horse_id: h.id, role: d.role, display_name: d.display_name }));
            toast('Invitación creada. Ahora envíala por WhatsApp.');
            viewHorse(id, 'equipo');
          } catch (e) { alert(errMsg(e)); }
        };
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
  function waOwnerLink(name, horse, link) {
    var msg = 'Hola' + (name ? ' ' + name : '') + ', registré a ' + horse + ' en TrotApp para que tengas toda su información a la mano: su ficha, visitas del veterinario, herrajes, vacunas y pendientes. Entra con este enlace, crea tu cuenta y quedará a tu nombre: ' + link;
    return 'https://wa.me/?text=' + encodeURIComponent(msg);
  }
  function waLink(name, role, horse, link) {
    var msg = 'Hola' + (name ? ' ' + name : '') + ', te invito a ser ' + role.toLowerCase() + ' de ' + horse + ' en TrotApp, para que registres lo que le hagas y todos estemos enterados: ' + link;
    return 'https://wa.me/?text=' + encodeURIComponent(msg);
  }
  function copy(text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('Enlace copiado'); }, function () { prompt('Copia el enlace:', text); });
    else prompt('Copia el enlace:', text);
  }

  // ---------- Vistas: crear / editar caballo ----------
  async function viewHorseForm(id) {
    var seq = routeSeq;
    var h = {};
    if (id) {
      loading();
      h = await getHorse(id);
      if (!h || h.owner_id !== uid()) { shell({ seq: seq,  back: '#/caballos', title: 'Editar' }, '<div class="card empty">Solo el dueño puede editar la ficha.</div>'); return; }
    }
    function inp(name, label, opts) {
      opts = opts || {};
      return '<div class="field"><label>' + label + (opts.req ? '' : ' <span class="opt">opcional</span>') + '</label><input name="' + name + '" type="' + (opts.type || 'text') + '" maxlength="' + (opts.max || 80) + '" value="' + esc(h[name] || '') + '" placeholder="' + esc(opts.ph || '') + '"' + (opts.req ? ' required' : '') + '></div>';
    }
    var html = '<form id="horseForm"><div id="err"></div>' +
      '<div class="field"><label>Foto <span class="opt">opcional</span></label><div style="display:flex;gap:12px;align-items:center">' + avatar(h) + '<input type="file" name="photo" accept="image/*"></div></div>' +
      (!id ? '<fieldset><legend>¿Quién es el dueño?</legend>' +
        '<label class="check-row" style="margin-bottom:10px"><input type="radio" name="owner_mode" value="me" checked> Yo soy el dueño</label>' +
        '<label class="check-row" style="margin-bottom:12px"><input type="radio" name="owner_mode" value="other"> Es de otra persona</label>' +
        '<div id="ownerOther" class="hidden"><div class="grid2">' +
        '<div class="field"><label>Nombre del dueño</label><input name="owner_name" maxlength="100" placeholder="Ej. Mariana Torres"></div>' +
        '<div class="field"><label>Tu papel con este caballo</label><select name="creator_role">' +
        ['administrador', 'caballerango', 'veterinario', 'herrero', 'entrenador'].map(function (k) { return '<option value="' + k + '">' + ROLES[k].label + '</option>'; }).join('') +
        '</select></div></div><p class="muted small" style="margin-top:0">Al guardar te daremos un enlace para mandárselo al dueño. Cuando lo acepte, el caballo pasará a su cuenta y tú seguirás en su equipo.</p></div>' +
        '</fieldset>' : '') +
      inp('name', 'Nombre', { req: true, ph: 'Ej. Canela del Valle' }) +
      '<div class="grid2">' + inp('breed', 'Raza', { ph: 'Cuarto de Milla, Azteca…' }) + inp('color', 'Color', { ph: 'Alazán, tordillo…', max: 60 }) +
      '<div class="field"><label>Sexo</label><select name="sex"><option value="">Selecciona…</option>' + Object.keys(SEX).map(function (k) { return '<option value="' + k + '"' + (h.sex === k ? ' selected' : '') + '>' + SEX[k] + '</option>'; }).join('') + '</select></div>' +
      inp('birth_date', 'Fecha de nacimiento', { type: 'date' }) + '</div>' +
      '<fieldset><legend>Identificación</legend><label class="check-row" style="margin-bottom:12px"><input type="checkbox" name="is_registered"' + (h.is_registered ? ' checked' : '') + '> Tiene registro</label>' +
      '<div class="grid2">' + inp('registration_number', 'Número de registro', { max: 60 }) + inp('microchip', 'Número de microchip', { max: 40 }) + '</div>' +
      '<div class="field"><label>Señas particulares <span class="opt">opcional</span></label><textarea name="markings" maxlength="500" placeholder="Estrella en la frente, calcetín blanco en la mano izquierda…">' + esc(h.markings || '') + '</textarea></div></fieldset>' +
      '<fieldset><legend>Genealogía</legend><div class="grid2">' + inp('sire', 'Padre') + inp('dam', 'Madre') +
      inp('sire_sire', 'Abuelo paterno') + inp('sire_dam', 'Abuela paterna') + inp('dam_sire', 'Abuelo materno') + inp('dam_dam', 'Abuela materna') + '</div></fieldset>' +
      '<button class="btn block" type="submit">' + (id ? 'Guardar cambios' : 'Guardar caballo') + '</button>' +
      (id ? '<button class="btn danger block" type="button" id="delHorse" style="margin-top:10px">Borrar caballo</button>' : '') +
      '</form>';
    shell({ seq: seq,  back: id ? '#/caballo/' + id : '#/caballos', title: id ? 'Editar ' + h.name : 'Nuevo caballo' }, html);

    var form = document.getElementById('horseForm');
    var ownerOther = document.getElementById('ownerOther');
    if (ownerOther) form.querySelectorAll('[name=owner_mode]').forEach(function (r) {
      r.onchange = function () {
        var other = form.owner_mode.value === 'other';
        ownerOther.classList.toggle('hidden', !other);
        form.owner_name.required = other;
      };
    });
    form.onsubmit = async function (ev) {
      ev.preventDefault();
      var d = formData(form);
      var btn = form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Guardando…';
      var row = {
        name: d.name, breed: nul(d.breed), color: nul(d.color), sex: nul(d.sex), birth_date: nul(d.birth_date),
        is_registered: form.is_registered.checked, registration_number: nul(d.registration_number), microchip: nul(d.microchip),
        markings: nul(d.markings), sire: nul(d.sire), dam: nul(d.dam), sire_sire: nul(d.sire_sire), sire_dam: nul(d.sire_dam),
        dam_sire: nul(d.dam_sire), dam_dam: nul(d.dam_dam)
      };
      var forOther = !id && d.owner_mode === 'other';
      if (forOther) { row.owner_name = d.owner_name; row.creator_role = d.creator_role; }
      if (!id && !forOther) row.owner_name = myName();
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
        if (forOther) {
          await q(sb.from('horse_members').insert({ horse_id: saved.id, role: 'dueno', display_name: d.owner_name, transfer_ownership: true }));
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
    if (del) del.onclick = async function () {
      if (!confirm('¿Borrar a ' + h.name + ' y todo su historial? Esto no se puede deshacer.')) return;
      try {
        if (h.photo_path) await sb.storage.from('horse-photos').remove([h.photo_path]);
        await q(sb.from('horses').delete().eq('id', id));
        toast('Caballo borrado');
        go('/caballos');
      } catch (e) { alert(errMsg(e)); }
    };
  }
  function resizeImage(file, max) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) { URL.revokeObjectURL(img.src); b ? resolve(b) : reject(new Error('No se pudo procesar la foto')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { reject(new Error('No se pudo leer la foto')); };
      img.src = URL.createObjectURL(file);
    });
  }

  // ---------- Vistas: registrar ----------
  async function viewPickHorse() {
    var seq = routeSeq;
    loading();
    var horses = await loadHorses();
    if (horses.length === 1) { go('/caballo/' + horses[0].id + '/registrar'); return; }
    var html = '<h1>¿A qué caballo?</h1>' + (horses.length ? '<div class="list">' + horses.map(function (h) {
      return horseRow(h).replace('href="#/caballo/' + h.id + '"', 'href="#/caballo/' + h.id + '/registrar"');
    }).join('') + '</div>' : '<div class="card empty">Primero <a href="#/caballos/nuevo">agrega un caballo</a>.</div>');
    shell({ seq: seq,  back: '#/', title: 'Registrar' }, html);
  }
  async function viewPickType(id) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id);
    if (!h) { go('/caballos'); return; }
    var types = ['veterinaria', 'herraje', 'vacuna', 'desparasitacion', 'entrenamiento', 'otro'];
    if (h.sex === 'yegua') types.splice(4, 0, 'reproduccion');
    var html = '<h1>¿Qué quieres registrar?</h1><p class="muted">Para ' + esc(h.name) + '</p><div class="type-grid">' +
      types.map(function (k) { return '<a href="#/caballo/' + h.id + '/registrar/' + k + '"><span>' + TYPES[k].ic + '</span>' + TYPES[k].label + '</a>'; }).join('') + '</div>';
    if (h.sex === 'yegua') html += '<p class="small muted" style="margin-top:14px">Para cambiar si está cargada, el semental o los días de gestación, usa la pestaña <a href="#/caballo/' + h.id + '/reproduccion">Reproducción</a>.</p>';
    shell({ seq: seq,  back: '#/caballo/' + id, title: 'Registrar' }, html);
  }
  async function viewEventForm(id, type, eventId) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id);
    if (!h) { go('/caballos'); return; }
    var e = null;
    if (eventId) {
      e = await q(sb.from('horse_events').select('*').eq('id', eventId).maybeSingle());
      if (!e) { go('/caballo/' + id + '/bitacora'); return; }
      type = e.type;
    }
    var t = TYPES[type];
    if (!t) { go('/caballo/' + id + '/registrar'); return; }
    var isOwner = h.owner_id === uid();
    var canSetPerms = !e || e.created_by === uid() || isOwner;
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
      '<button class="btn block" type="submit">' + (e ? 'Guardar cambios' : 'Guardar') + '</button></form>';
    shell({ seq: seq,  back: e ? '#/caballo/' + id + '/bitacora' : '#/caballo/' + id + '/registrar', title: e ? 'Editar registro' : 'Registrar' }, html);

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
        go('/caballo/' + id + '/bitacora');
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

  // ---------- Vista: compartir con el dueño ----------
  async function viewShareOwner(id) {
    var seq = routeSeq;
    loading();
    var h = await getHorse(id);
    if (!h || h.owner_id !== uid()) { go('/caballo/' + id); return; }
    var inv = (await q(sb.from('horse_members').select('invite_token, display_name').eq('horse_id', id).eq('transfer_ownership', true)))[0];
    if (!inv) { go('/caballo/' + id); return; }
    var link = inviteLink(inv.invite_token);
    var owner = inv.display_name || h.owner_name || 'el dueño';
    shell({ seq: seq,  back: '#/caballo/' + id, title: 'Compartir' },
      '<div class="card" style="text-align:center;padding:26px 18px">' + '<div style="display:flex;justify-content:center;margin-bottom:12px">' + avatar(h, true) + '</div>' +
      '<h1>¡Listo! ' + esc(h.name) + ' ya está en TrotApp 🎉</h1>' +
      '<p class="muted">Ahora compártelo con <strong>' + esc(owner) + '</strong>. Cuando cree su cuenta con este enlace, el caballo pasará a su nombre y tú seguirás en su equipo como <strong>' + esc((ROLES[h.creator_role] || ROLES.caballerango).label.toLowerCase()) + '</strong>.</p>' +
      '<a class="btn block" target="_blank" rel="noopener" href="' + esc(waOwnerLink(owner, h.name, link)) + '">📲 Enviar a ' + esc(owner) + ' por WhatsApp</a>' +
      '<button class="btn ghost block" style="margin-top:10px" data-copy="' + esc(link) + '">Copiar enlace</button>' +
      (navigator.share ? '<button class="btn ghost block" style="margin-top:10px" id="nativeShare">Compartir por otra app</button>' : '') +
      '<a class="btn ghost block" style="margin-top:10px;border:0" href="#/caballo/' + id + '">Lo haré después</a>' +
      '</div>' +
      '<p class="muted small" style="margin-top:14px;text-align:center">Mientras el dueño no acepte, tú administras la ficha. También encontrarás este enlace en la pestaña <a href="#/caballo/' + id + '/equipo">Equipo</a>.</p>');
    $app.querySelector('[data-copy]').onclick = function () { copy(link); };
    var ns = document.getElementById('nativeShare');
    if (ns) ns.onclick = function () {
      navigator.share({ title: 'TrotApp · ' + h.name, text: 'Registré a ' + h.name + ' en TrotApp. Entra y crea tu cuenta para que quede a tu nombre:', url: link }).catch(function () {});
    };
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
        '<p class="muted"><strong>' + esc(info.invited_by || 'Alguien') + '</strong> registró a ' + esc(info.horse_name) + ' en TrotApp. Acepta para que quede a tu nombre: verás su ficha, las visitas del veterinario, herrajes, vacunas y pendientes.</p>' +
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

  // ---------- Vistas: cuenta ----------
  function viewAccount() {
    var seq = routeSeq;
    var p = state.profile || {};
    shell({ seq: seq,  nav: 'account' },
      '<h1>Tu cuenta</h1>' +
      '<form id="profileForm" class="card"><div class="field"><label>Tu nombre</label><input name="full_name" maxlength="100" value="' + esc(p.full_name || '') + '" placeholder="Así te verá tu equipo"></div>' +
      '<p class="muted small">Correo: ' + esc(state.session.user.email) + '</p><button class="btn" type="submit">Guardar</button></form>' +
      '<div class="section card"><h2>Datos de ejemplo</h2><p class="muted small">Agrega 3 caballos con historial, una yegua cargada y pendientes, ideal para hacer una demostración.</p><button class="btn ghost" id="seed">Cargar ejemplo</button></div>' +
      '<div class="section card"><h2>Instalar en tu celular</h2><p class="muted small">En el navegador de tu celular abre el menú y elige <strong>“Agregar a pantalla de inicio”</strong>. TrotApp quedará como una app más.</p></div>' +
      '<div class="section btn-row"><button class="btn danger" id="logout">Cerrar sesión</button><a class="btn ghost" href="/">Página de TrotApp</a></div>');
    document.getElementById('profileForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var d = formData(ev.target);
      try {
        state.profile = await q(sb.from('profiles').update({ full_name: nul(d.full_name) }).eq('id', uid()).select().single());
        toast('Nombre guardado');
      } catch (e) { alert(errMsg(e)); }
    };
    document.getElementById('seed').onclick = seedDemo;
    document.getElementById('logout').onclick = async function () { await sb.auth.signOut(); };
  }

  // ---------- Datos de ejemplo ----------
  async function seedDemo(ev) {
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
    if (!state.session) { viewAuth(); return; }

    var pending = sessionStorage.getItem('trotapp_invite');
    if (pending && parts[0] !== 'invitacion') { go('/invitacion/' + pending); return; }

    try {
      if (!parts.length) return await viewHome();
      if (parts[0] === 'caballos' && parts[1] === 'nuevo') return await viewHorseForm(null);
      if (parts[0] === 'caballos') return await viewHorses();
      if (parts[0] === 'registrar') return await viewPickHorse();
      if (parts[0] === 'cuenta') return viewAccount();
      if (parts[0] === 'invitacion' && parts[1]) return await viewInvite(parts[1]);
      if (parts[0] === 'caballo' && parts[1]) {
        var id = parts[1], tab = parts[2] || 'ficha';
        if (tab === 'editar') return await viewHorseForm(id);
        if (tab === 'registrar' && parts[3]) return await viewEventForm(id, parts[3]);
        if (tab === 'registro' && parts[3]) return await viewEventForm(id, null, parts[3]);
        if (tab === 'compartir') return await viewShareOwner(id);
        if (tab === 'registrar') return await viewPickType(id);
        if (['ficha', 'bitacora', 'equipo', 'reproduccion'].indexOf(tab) >= 0) return await viewHorse(id, tab);
      }
      go('/');
    } catch (e) {
      if (e === STALE || seq !== routeSeq) return;
      console.error(e);
      shell({ seq: seq,  back: '#/', title: 'Error' }, '<div class="card empty"><div class="big">⚠️</div><p>' + esc(errMsg(e)) + '</p><button class="btn" onclick="location.reload()">Reintentar</button></div>');
    }
  }

  async function loadProfile() {
    if (!state.session) { state.profile = null; return; }
    try { state.profile = await q(sb.from('profiles').select('*').eq('id', uid()).maybeSingle()); }
    catch (e) { state.profile = null; }
  }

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
