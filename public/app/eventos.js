/* TrotApp · Módulo de EVENTOS
 * Rutas: #/eventos (descubrir) · #/evento/:id (ficha) · #/organizar… (panel del organizador, en eventos-organizar.js)
 * Se pueden ver sin cuenta. Usa las herramientas de app.js a través de window.Trot.
 * Datos: tablas ev_* en Supabase (ver supabase/migrations/20261215000000_eventos_mvp.sql)
 */
(function () {
  'use strict';

  var TZ = 'America/Mexico_City';
  var MEDIA_BUCKET = 'event-media';

  // Filtros de la pantalla Descubrir (se conservan mientras la app está abierta)
  var filters = { text: '', discipline: '', state: '', city: '', when: 'todas', from: '', to: '', open: false, free: false, near: false };
  var myPos = null; // { lat, lng } si la persona dio permiso de ubicación

  function T() { return window.Trot; }

  // ---------- Utilidades ----------
  function mediaUrl(path) {
    if (!path) return null;
    return T().sb.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
  }
  function dateRange(a, b) {
    var t = T();
    if (!b || a === b) return t.fmt(a);
    var da = t.parse(a), db = t.parse(b);
    if (da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth()) {
      return da.getDate() + '–' + db.getDate() + ' ' + t.MONTHS[db.getMonth()] + ' ' + db.getFullYear();
    }
    return t.fmtShort(a) + ' – ' + t.fmt(b);
  }
  function fmtDateTime(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleString('es-MX', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }
  function money(n, cur) {
    n = Number(n || 0);
    if (!n) return 'Gratis';
    return '$' + n.toLocaleString('es-MX', { maximumFractionDigits: 2 }) + ' ' + (cur || 'MXN');
  }
  // Distancia aproximada en km entre dos puntos (fórmula del haversine)
  function km(a, b) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function evPos(e) { return e.lat != null && e.lng != null ? { lat: Number(e.lat), lng: Number(e.lng) } : null; }
  function norm(v) { return T().placeKey(v); }

  // ¿Cómo están las inscripciones de un evento? → { text, cls }
  function regState(e) {
    var now = Date.now();
    if (e.status === 'borrador') return { text: 'Borrador · solo tú lo ves', cls: 'gray' };
    if (e.status === 'cancelado') return { text: 'Cancelado', cls: 'red' };
    if (e.status === 'finalizado' || e.end_date < T().today()) return { text: 'Finalizado', cls: 'gray' };
    if (e.status === 'pausado') return { text: 'Inscripciones pausadas', cls: 'amber' };
    if (e.status === 'cerrado') return { text: 'Inscripciones cerradas', cls: 'gray' };
    var cats = e.ev_categories || [];
    if (e.registration_closes_at && new Date(e.registration_closes_at).getTime() <= now) return { text: 'Inscripciones cerradas', cls: 'gray' };
    var open = cats.some(function (c) { return catOpen(c, e) === 'open'; });
    if (open) return { text: 'Inscripciones abiertas', cls: 'green' };
    var soon = cats.filter(function (c) { return catOpen(c, e) === 'soon'; })
      .map(function (c) { return c.opens_at; }).sort()[0];
    if (soon) return { text: 'Abren ' + fmtDateTime(soon), cls: 'amber' };
    return { text: cats.length ? 'Inscripciones cerradas' : 'Próximamente', cls: 'gray' };
  }
  // Estado de un grupo: 'open' | 'soon' | 'closed'
  function catOpen(c, e) {
    var now = Date.now();
    if (e.status !== 'publicado') return 'closed';
    if (e.registration_closes_at && new Date(e.registration_closes_at).getTime() <= now) return 'closed';
    if (c.closes_at && new Date(c.closes_at).getTime() <= now) return 'closed';
    if (e.end_date < T().today()) return 'closed';
    if (c.opens_at && new Date(c.opens_at).getTime() > now) return 'soon';
    return 'open';
  }
  function isFree(e) { return (e.ev_categories || []).every(function (c) { return !Number(c.price); }); }

  function backToEvents() { return '#/eventos'; }

  // ---------- Datos ----------
  var disciplinesCache = null;
  async function loadDisciplines() {
    if (!disciplinesCache) {
      disciplinesCache = await T().q(T().sb.from('ev_disciplines').select('*').order('sort'));
    }
    return disciplinesCache;
  }
  async function loadUpcoming() {
    // Eventos que no han terminado (los borradores solo los ve su organizador y aquí no se muestran)
    return T().q(T().sb.from('ev_events')
      .select('id, title, discipline_id, poster_path, start_date, end_date, city, state, region, venue_name, lat, lng, status, registration_closes_at, published_at,' +
              ' ev_organizers(name), ev_categories(price, opens_at, closes_at)')
      .in('status', ['publicado', 'pausado', 'cerrado', 'cancelado'])
      .gte('end_date', T().today())
      .order('start_date').limit(300));
  }

  // ---------- Plantillas ----------
  function poster(e, disc, big) {
    var url = mediaUrl(e.poster_path);
    var d = T().parse(e.start_date);
    return '<div class="ev-poster' + (big ? ' big' : '') + '">' +
      (url ? '<img src="' + T().esc(url) + '" alt="" loading="lazy">' : '<div class="ev-poster-ph">' + T().esc((disc && disc.icon) || '🐴') + '</div>') +
      (big ? '' : '<div class="ev-date"><b>' + d.getDate() + '</b>' + T().MONTHS[d.getMonth()] + '</div>') +
      '</div>';
  }
  function eventCardHtml(e, discById) {
    var t = T(), disc = discById[e.discipline_id];
    var st = regState(e);
    var dist = myPos && evPos(e) ? Math.round(km(myPos, evPos(e))) : null;
    return '<a class="ev-card" href="#/evento/' + e.id + '">' + poster(e, disc) +
      '<div class="ev-card-body">' +
      '<div class="ev-card-disc">' + t.esc(disc ? disc.icon + ' ' + disc.name : '') + '</div>' +
      '<strong>' + t.esc(e.title) + '</strong>' +
      '<div class="muted small">📅 ' + t.esc(dateRange(e.start_date, e.end_date)) + '</div>' +
      '<div class="muted small">📍 ' + t.esc(e.city + ', ' + e.state) + (dist != null ? ' · a ' + dist + ' km' : '') + '</div>' +
      (e.ev_organizers ? '<div class="muted small">👤 ' + t.esc(e.ev_organizers.name) + '</div>' : '') +
      '<div class="badges"><span class="tag ' + st.cls + '">' + t.esc(st.text) + '</span>' + (isFree(e) && (e.ev_categories || []).length ? '<span class="tag sky">Gratis</span>' : '') + '</div>' +
      '</div></a>';
  }

  // ---------- Filtros ----------
  function weekendRange() {
    // Viernes a domingo de esta semana (si ya es fin de semana, desde hoy)
    var t = T(), dow = new Date().getDay(); // 0 domingo … 6 sábado
    var start = (dow === 0 || dow >= 5) ? t.today() : t.addDays(t.today(), 5 - dow);
    return [start, t.addDays(t.today(), (7 - dow) % 7)];
  }
  function monthRange() {
    var d = new Date();
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return [T().today(), T().toStr(last)];
  }
  function applyFilters(events) {
    var f = filters, txt = norm(f.text), range = null;
    if (f.when === 'finde') range = weekendRange();
    else if (f.when === 'mes') range = monthRange();
    else if (f.when === 'rango' && (f.from || f.to)) range = [f.from || '0000-01-01', f.to || '9999-12-31'];
    var list = events.filter(function (e) {
      if (f.discipline && e.discipline_id !== f.discipline) return false;
      if (f.state && norm(e.state) !== f.state) return false;
      if (f.city && norm(e.city) !== f.city) return false;
      if (range && (e.end_date < range[0] || e.start_date > range[1])) return false;
      if (f.open && regState(e).cls !== 'green') return false;
      if (f.free && !isFree(e)) return false;
      if (f.near && !evPos(e)) return false;
      if (txt && norm([e.title, e.city, e.state, e.region, e.venue_name, e.ev_organizers && e.ev_organizers.name].join(' ')).indexOf(txt) < 0) return false;
      return true;
    });
    if (f.near && myPos) {
      list.sort(function (a, b) { return km(myPos, evPos(a)) - km(myPos, evPos(b)); });
    }
    return list;
  }
  function optionsFrom(events, field, onlyState) {
    var seen = {}, out = [];
    events.forEach(function (e) {
      if (onlyState && norm(e.state) !== onlyState) return;
      var k = norm(e[field]);
      if (k && !seen[k]) { seen[k] = true; out.push({ key: k, label: e[field].trim() }); }
    });
    return out.sort(function (a, b) { return a.label.localeCompare(b.label, 'es'); });
  }

  // ---------- Vista: descubrir ----------
  async function viewDiscover() {
    var t = T(), seq = t.seq();
    t.loading();
    var data = await Promise.all([loadDisciplines(), loadUpcoming()]);
    var discs = data[0], events = data[1];
    var discById = {};
    discs.forEach(function (d) { discById[d.id] = d; });

    var html = '<div class="section-head" style="margin-bottom:4px"><h1 style="margin:0">Eventos</h1>' +
      '<div class="btn-row">' + (t.state.session ? '<a class="btn small ghost" href="#/mis-eventos">🎟️ Mis inscripciones</a>' : '') +
      '<a class="btn small ghost" href="#/organizar">📣 Organizar</a></div></div>' +
      '<p class="muted" style="margin:0 0 12px">Lazadas, barriles, charreadas y más, cerca de ti.</p>' +
      '<input id="evSearch" type="search" placeholder="🔎 Buscar por nombre, ciudad u organizador" value="' + t.esc(filters.text) + '">' +
      '<div class="htabs ev-chips" id="evDisc">' +
      '<a href="#" data-disc="" class="' + (!filters.discipline ? 'on' : '') + '">Todas</a>' +
      discs.map(function (d) {
        return '<a href="#" data-disc="' + t.esc(d.id) + '" class="' + (filters.discipline === d.id ? 'on' : '') + '">' + t.esc(d.icon + ' ' + d.name) + '</a>';
      }).join('') + '</div>' +
      '<div class="htabs ev-chips small-chips" id="evWhen">' +
      [['todas', 'Cualquier fecha'], ['finde', 'Este fin de semana'], ['mes', 'Este mes'], ['rango', 'Elegir fechas']].map(function (w) {
        return '<a href="#" data-when="' + w[0] + '" class="' + (filters.when === w[0] ? 'on' : '') + '">' + w[1] + '</a>';
      }).join('') +
      '<a href="#" data-toggle="open" class="' + (filters.open ? 'on' : '') + '">✅ Inscripciones abiertas</a>' +
      '<a href="#" data-toggle="free" class="' + (filters.free ? 'on' : '') + '">Gratis</a>' +
      '<a href="#" data-toggle="near" class="' + (filters.near ? 'on' : '') + '">📍 Cerca de mí</a>' +
      '</div>' +
      '<div class="grid2 ev-range' + (filters.when === 'rango' ? '' : ' hidden') + '" id="evRange">' +
      '<div class="field"><label>Desde</label><input type="date" id="evFrom" value="' + t.esc(filters.from) + '"></div>' +
      '<div class="field"><label>Hasta</label><input type="date" id="evTo" value="' + t.esc(filters.to) + '"></div></div>' +
      '<div class="grid2 ev-places">' +
      '<select id="evState" aria-label="Estado"><option value="">Todos los estados</option>' +
      optionsFrom(events, 'state').map(function (o) { return '<option value="' + t.esc(o.key) + '"' + (filters.state === o.key ? ' selected' : '') + '>' + t.esc(o.label) + '</option>'; }).join('') + '</select>' +
      '<select id="evCity" aria-label="Ciudad"><option value="">Todas las ciudades</option>' +
      optionsFrom(events, 'city', filters.state).map(function (o) { return '<option value="' + t.esc(o.key) + '"' + (filters.city === o.key ? ' selected' : '') + '>' + t.esc(o.label) + '</option>'; }).join('') + '</select>' +
      '</div>' +
      '<div id="evNearMsg"></div>' +
      '<div id="evList" class="ev-grid"></div>';
    t.shell({ seq: seq, nav: 'events' }, html);

    function render() {
      var list = applyFilters(events);
      var el = document.getElementById('evList');
      if (!el) return;
      if (!events.length) {
        el.innerHTML = '<div class="card empty ev-empty"><div class="big">🏆</div><h2>Todavía no hay eventos publicados</h2>' +
          '<p>Muy pronto aquí verás lazadas, barriles, charreadas y más eventos ecuestres cerca de ti.</p></div>';
        return;
      }
      el.innerHTML = list.length ? list.map(function (e) { return eventCardHtml(e, discById); }).join('')
        : '<div class="card empty ev-empty"><div class="big">🔎</div><p>No hay eventos con esos filtros.</p><button class="btn ghost small" id="evClear">Quitar filtros</button></div>';
      var clear = document.getElementById('evClear');
      if (clear) clear.onclick = function () {
        filters = { text: '', discipline: '', state: '', city: '', when: 'todas', from: '', to: '', open: false, free: false, near: false };
        viewDiscover();
      };
    }
    render();

    var $ = function (id) { return document.getElementById(id); };
    $('evSearch').oninput = function () { filters.text = this.value; render(); };
    document.querySelectorAll('[data-disc]').forEach(function (a) {
      a.onclick = function (ev) {
        ev.preventDefault();
        filters.discipline = a.getAttribute('data-disc');
        document.querySelectorAll('[data-disc]').forEach(function (x) { x.classList.toggle('on', x === a); });
        render();
      };
    });
    document.querySelectorAll('[data-when]').forEach(function (a) {
      a.onclick = function (ev) {
        ev.preventDefault();
        filters.when = a.getAttribute('data-when');
        document.querySelectorAll('[data-when]').forEach(function (x) { x.classList.toggle('on', x === a); });
        $('evRange').classList.toggle('hidden', filters.when !== 'rango');
        render();
      };
    });
    $('evFrom').onchange = function () { filters.from = this.value; render(); };
    $('evTo').onchange = function () { filters.to = this.value; render(); };
    $('evState').onchange = function () {
      filters.state = this.value; filters.city = '';
      $('evCity').innerHTML = '<option value="">Todas las ciudades</option>' + optionsFrom(events, 'city', filters.state).map(function (o) {
        return '<option value="' + t.esc(o.key) + '">' + t.esc(o.label) + '</option>';
      }).join('');
      render();
    };
    $('evCity').onchange = function () { filters.city = this.value; render(); };
    document.querySelectorAll('[data-toggle]').forEach(function (a) {
      a.onclick = function (ev) {
        ev.preventDefault();
        var k = a.getAttribute('data-toggle');
        filters[k] = !filters[k];
        a.classList.toggle('on', filters[k]);
        if (k === 'near' && filters.near && !myPos) { askLocation(a); return; }
        render();
      };
    });

    function askLocation(chip) {
      var msg = $('evNearMsg');
      if (!navigator.geolocation) {
        filters.near = false; chip.classList.remove('on');
        msg.innerHTML = '<div class="error">Tu navegador no permite saber tu ubicación.</div>';
        return;
      }
      msg.innerHTML = '<p class="muted small">Buscando tu ubicación… (no la guardamos)</p>';
      navigator.geolocation.getCurrentPosition(function (p) {
        myPos = { lat: p.coords.latitude, lng: p.coords.longitude };
        if (msg) msg.innerHTML = '';
        render();
      }, function () {
        filters.near = false; chip.classList.remove('on');
        if (msg) msg.innerHTML = '<div class="error">No pudimos saber tu ubicación. Revisa el permiso de ubicación del navegador.</div>';
        render();
      }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
    }
  }

  // ---------- Vista: ficha del evento ----------
  async function viewEvent(id) {
    var t = T(), seq = t.seq();
    t.loading();
    // Primero se vencen las ofertas de lugar sin respuesta, para mostrar los cupos al día
    try { await t.sb.rpc('ev_expire_offers', { p_event: id }); } catch (e) { /* no es grave */ }
    var data = await Promise.all([
      loadDisciplines(),
      t.q(t.sb.from('ev_events').select('*, ev_organizers(user_id, name, city, state, phone, email, logo_path), ev_categories(*, ev_slots(*))').eq('id', id).maybeSingle()),
      t.q(t.sb.rpc('ev_slot_counts', { p_event: id })),
      t.q(t.sb.rpc('ev_public_entries', { p_event: id }))
    ]);
    var discs = data[0], e = data[1], counts = data[2] || [], entries = data[3] || [];
    if (!e) {
      t.shell({ seq: seq, back: backToEvents(), title: 'Evento', nav: 'events' },
        '<div class="card empty"><div class="big">🔎</div><p>Este evento no existe o todavía no se publica.</p><a class="btn" href="#/eventos">Ver eventos</a></div>');
      return;
    }
    var disc = discs.filter(function (d) { return d.id === e.discipline_id; })[0];
    var st = regState(e);
    var countBySlot = {};
    counts.forEach(function (c) { countBySlot[c.slot_id] = c; });
    var entriesBySlot = {};
    entries.forEach(function (x) { (entriesBySlot[x.slot_id] = entriesBySlot[x.slot_id] || []).push(x); });
    var org = e.ev_organizers || {};
    var phone = e.contact_phone || org.phone;
    var cats = (e.ev_categories || []).slice().sort(function (a, b) { return a.sort - b.sort || a.name.localeCompare(b.name, 'es'); });

    var mapQuery = evPos(e) ? e.lat + ',' + e.lng : [e.venue_name, e.address, e.city, e.state, 'México'].filter(Boolean).join(', ');
    var mapUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(mapQuery);
    var shareUrl = location.origin + '/app/#/evento/' + e.id;
    var shareText = e.title + ' · ' + dateRange(e.start_date, e.end_date) + ' · ' + e.city + ', ' + e.state + '\n' + shareUrl;

    var html = poster(e, disc, true) +
      '<div class="ev-head">' +
      '<div class="ev-card-disc">' + t.esc(disc ? disc.icon + ' ' + disc.name : '') + '</div>' +
      '<h1>' + t.esc(e.title) + '</h1>' +
      '<div class="badges"><span class="tag ' + st.cls + '">' + t.esc(st.text) + '</span></div>' +
      (e.status === 'cancelado' && e.cancel_reason ? '<div class="error" style="margin-top:10px">' + t.esc(e.cancel_reason) + '</div>' : '') +
      '</div>' +
      '<div class="kv" style="margin-top:14px">' +
      '<div class="full"><b>Fecha</b><span>📅 ' + t.esc(dateRange(e.start_date, e.end_date)) + '</span></div>' +
      (e.schedule ? '<div class="full"><b>Horario</b><span>🕘 ' + t.esc(e.schedule) + '</span></div>' : '') +
      '<div class="full"><b>Lugar</b><span>📍 ' + t.esc([e.venue_name, e.address].filter(Boolean).join(' · ') || '') +
      '<br>' + t.esc(e.city + ', ' + e.state + (e.region ? ' (' + e.region + ')' : '')) + '</span></div>' +
      (e.registration_closes_at ? '<div class="full"><b>Fecha límite de inscripción</b><span>' + t.esc(fmtDateTime(e.registration_closes_at)) + '</span></div>' : '') +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px">' +
      '<a class="btn ghost small" target="_blank" rel="noopener" href="' + t.esc(mapUrl) + '">🗺️ Cómo llegar</a>' +
      '<a class="btn ghost small" id="evShare" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(shareText) + '">📤 Compartir</a>' +
      (e.rules_path ? '<a class="btn ghost small" target="_blank" rel="noopener" href="' + t.esc(mediaUrl(e.rules_path)) + '">📄 Reglamento</a>' : '') +
      '</div>';

    if (e.description) html += '<div class="section"><h2>Acerca del evento</h2><p class="pre">' + t.esc(e.description) + '</p></div>';
    if (e.requirements) html += '<div class="section"><h2>Requisitos</h2><p class="pre">' + t.esc(e.requirements) + '</p></div>';

    // Grupos y cupos
    html += '<div class="section"><div class="section-head"><h2>Grupos e inscripciones</h2></div>';
    if (!cats.length) html += '<div class="card empty small">El organizador aún no publica los grupos.</div>';
    html += '<div class="list">' + cats.map(function (c) {
      var state = catOpen(c, e);
      var slots = (c.ev_slots || []).slice().sort(function (a, b) { return a.sort - b.sort; });
      var info = [];
      info.push(money(c.price, c.currency));
      if (c.entry_type === 'equipo') info.push('Por equipos' + (c.team_size ? ' de ' + c.team_size : ''));
      if (c.approval_mode === 'manual') info.push('Requiere aprobación');
      var when = state === 'soon' ? 'Abre ' + fmtDateTime(c.opens_at)
        : state === 'open' ? (c.closes_at ? 'Cierra ' + fmtDateTime(c.closes_at) : 'Inscripciones abiertas')
        : 'Inscripciones cerradas';
      return '<div class="card ev-cat">' +
        '<div class="ev-top"><strong>' + t.esc(c.name) + '</strong><span class="tag ' + (state === 'open' ? 'green' : state === 'soon' ? 'amber' : 'gray') + '">' + t.esc(when) + '</span></div>' +
        '<div class="muted small">' + t.esc(info.join(' · ')) + '</div>' +
        (c.requirements ? '<p class="small pre" style="margin:8px 0 0">' + t.esc(c.requirements) + '</p>' : '') +
        needsLine(c) +
        slots.map(function (s) {
          var k = countBySlot[s.id] || { occupied: 0, waiting: 0, capacity: s.capacity };
          var pct = Math.min(100, Math.round(100 * k.occupied / Math.max(1, s.capacity)));
          var full = k.occupied >= s.capacity;
          var list = entriesBySlot[s.id] || [];
          var inn = list.filter(function (x) { return x.status !== 'en_espera'; });
          var wait = list.filter(function (x) { return x.status === 'en_espera'; });
          return '<div class="ev-slot">' +
            '<div class="ev-top"><span><b>' + t.esc(s.name) + '</b></span><span class="small ' + (full ? 'warn-text' : 'muted') + '">' +
            k.occupied + ' de ' + s.capacity + (full ? ' · lleno' : '') + (k.waiting ? ' · ' + k.waiting + ' en espera' : '') + '</span></div>' +
            '<div class="bar"><i style="width:' + pct + '%' + (full ? ';background:var(--warn)' : '') + '"></i></div>' +
            joinButton(e, c, s, state, full, list) +
            (list.length ? '<details class="ev-people"><summary>Ver inscritos' + (wait.length ? ' y lista de espera' : '') + '</summary>' +
              '<ol>' + inn.map(function (x) { return personLi(x); }).join('') + '</ol>' +
              (wait.length ? '<div class="muted small" style="margin-top:6px"><b>Lista de espera</b></div><ol>' + wait.map(function (x) { return personLi(x); }).join('') + '</ol>' : '') +
              '</details>' : '') +
            '</div>';
        }).join('') +
        '</div>';
    }).join('') + '</div></div>';

    // Rol de competencia (solo los grupos con horarios publicados)
    var sched = [];
    try { var rs = await t.sb.rpc('ev_public_schedule', { p_event: id }); sched = rs.data || []; } catch (er) { sched = []; }
    if (sched.length) {
      var byCat = {};
      sched.forEach(function (x) { (byCat[x.category_name] = byCat[x.category_name] || []).push(x); });
      html += '<div class="section card ev-schedule"><h2>🗓️ Rol de competencia</h2>' + Object.keys(byCat).map(function (k) {
        return '<h3 style="margin:12px 0 6px">' + t.esc(k) + '</h3><table><thead><tr><th>Grupo</th><th>Hora</th><th>#</th><th>Participante</th></tr></thead><tbody>' +
          byCat[k].map(function (x) {
            return '<tr class="' + (x.is_mine ? 'me' : '') + '"><td>' + t.esc(x.draw_group || '') + '</td><td>' + t.esc(x.draw_time ? fmtDateTime(x.draw_time) : '') + '</td><td>' + (x.draw_order || '') + '</td>' +
              '<td>' + t.esc(x.display_name) + (x.horse_name ? ' <span class="muted">· ' + t.esc(x.horse_name) + '</span>' : '') + '</td></tr>';
          }).join('') + '</tbody></table>';
      }).join('') + '</div>';
    }

    // Organizador
    html += '<div class="section card"><h2>Organiza</h2><div class="contact"><div class="member"><div class="av initials">' + t.initials(org.name || e.contact_name) + '</div>' +
      '<div class="info"><strong>' + t.esc(org.name || '') + '</strong>' +
      (e.contact_name ? '<div class="muted small">Contacto: ' + t.esc(e.contact_name) + '</div>' : '') +
      (org.city ? '<div class="muted small">' + t.esc([org.city, org.state].filter(Boolean).join(', ')) + '</div>' : '') +
      '</div></div>' +
      (t.waNumber(phone) ? '<a class="wa-btn" target="_blank" rel="noopener" href="' + t.esc(t.waUrl(phone, 'Hola, vi en TrotApp el evento "' + e.title + '".')) + '" aria-label="WhatsApp">💬</a>' : '') +
      '</div>' +
      (e.contact_email ? '<p class="small" style="margin:10px 0 0">✉️ <a href="mailto:' + t.esc(e.contact_email) + '">' + t.esc(e.contact_email) + '</a></p>' : '') +
      '</div>';

    if (org.user_id && org.user_id === t.uid()) {
      html = '<div class="notice ev-owner">Eres el organizador de este evento. <a href="#/organizar/' + e.id + '">Administrar →</a></div>' + html;
    }
    t.shell({ seq: seq, back: backToEvents(), title: e.title, nav: 'events' }, html);

    // Sin cuenta: después de entrar regresa a la inscripción
    document.querySelectorAll('[data-back]').forEach(function (a) {
      a.onclick = function () { sessionStorage.setItem('trotapp_back', a.getAttribute('data-back')); };
    });
    // En el celular, usar el menú de compartir del teléfono si existe
    var share = document.getElementById('evShare');
    if (share && navigator.share) {
      share.onclick = function (ev) {
        ev.preventDefault();
        navigator.share({ title: e.title, text: e.title + ' · ' + dateRange(e.start_date, e.end_date), url: shareUrl }).catch(function () {});
      };
    }
  }
  function needsDocs(c) { return (c.doc_requirements || []).length > 0 || c.payment_mode === 'comprobante'; }
  // "Pide: foto del registro, fotos del caballo (4), comprobante de pago"
  function needsLine(c) {
    if (!needsDocs(c)) return '';
    var items = (c.doc_requirements || []).map(function (r) { return r.label + (r.min > 1 ? ' (' + r.min + ')' : ''); });
    if (c.payment_mode === 'comprobante') items.push('comprobante de pago');
    return '<div class="ev-needs">📋 Se inscribe en la app. Pide: ' + T().esc(items.join(', ')) + '</div>';
  }
  // Botón para inscribirse a un cupo (o lo que ya tengo en él)
  function joinButton(e, c, s, state, full, list) {
    var t = T();
    var mineAll = list.filter(function (x) { return x.is_me; });
    var mine = mineAll[0];
    var docs = needsDocs(c);
    var href = '#/evento/' + e.id + '/inscribirme/' + s.id;
    if (mine) {
      var lbl = { confirmada: '✅ Estás inscrito', pendiente: docs ? '📋 Ver mi inscripción' : '⏳ Esperando aprobación', ofrecida: '🎉 Tienes un lugar ofrecido', en_espera: '⏳ Lugar ' + mine.wait_position + ' en la lista de espera' }[mine.status];
      if (mineAll.length > 1) lbl = '✅ Tienes ' + mineAll.length + ' inscripciones aquí';
      return '<div class="ev-join"><a class="tag ' + (mine.status === 'confirmada' ? 'green' : mine.status === 'ofrecida' ? 'sky' : 'amber') + '" href="#/mis-eventos">' + lbl + ' ›</a>' +
        (docs && state === 'open' ? ' <a class="btn ghost small" href="' + href + '">+ Inscribir otro caballo</a>' : '') + '</div>';
    }
    if (state !== 'open') return '';
    var label = full ? 'Entrar a la lista de espera' : docs ? 'Inscribir mi caballo' : (c.approval_mode === 'manual' ? 'Solicitar lugar' : 'Inscribirme');
    if (!t.state.session) {
      return '<div class="ev-join"><a class="btn small' + (full ? ' ghost' : '') + '" href="#/entrar" data-back="' + t.esc(href.slice(1)) + '">' + label + '</a> <span class="muted small">Necesitas una cuenta gratis</span></div>';
    }
    return '<div class="ev-join"><a class="btn small' + (full ? ' ghost' : '') + '" href="' + href + '">' + label + '</a></div>';
  }
  function personLi(x) {
    var t = T();
    return '<li' + (x.is_me ? ' class="me"' : '') + '>' + t.esc(x.display_name) +
      (x.horse_name ? ' <span class="muted">· ' + t.esc(x.horse_name) + '</span>' : '') +
      (x.team_members ? ' <span class="muted">· ' + t.esc(x.team_members) + '</span>' : '') +
      (x.status === 'pendiente' ? ' <span class="tag amber">Por aprobar</span>' : '') +
      (x.status === 'ofrecida' ? ' <span class="tag sky">Lugar ofrecido</span>' : '') +
      (x.is_me ? ' <span class="tag green">Tú</span>' : '') + '</li>';
  }

  // ---------- Sección "Próximos eventos" del Inicio ----------
  // Devuelve el HTML con los siguientes eventos (los más cercanos primero), en una tira que se desliza de lado.
  // Si algo falla, regresa '' para que el Inicio cargue de todos modos.
  async function homeSection(max) {
    try {
      var data = await Promise.all([loadUpcoming(), loadDisciplines()]);
      var discById = {};
      data[1].forEach(function (d) { discById[d.id] = d; });
      var list = data[0].filter(function (e) { return e.status !== 'cancelado'; }).slice(0, max || 6);
      var weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
      var html = '<div class="section"><div class="section-head"><h2>🏆 Próximos eventos</h2><a href="#/eventos" class="btn small ghost">Ver todos</a></div>';
      if (!list.length) {
        return html + '<div class="card empty small">Por ahora no hay eventos publicados. Cuando alguien publique uno, lo verás aquí. ' +
          '<a href="#/organizar">¿Organizas uno?</a></div></div>';
      }
      html += '<div class="ev-strip">' + list.map(function (e) {
        var card = eventCardHtml(e, discById);
        // Etiqueta "Nuevo" para lo publicado en la última semana
        if (e.published_at && new Date(e.published_at).getTime() > weekAgo) {
          card = card.replace('<div class="badges">', '<div class="badges"><span class="tag copper">Nuevo</span>');
        }
        return card;
      }).join('') + '</div></div>';
      return html;
    } catch (err) {
      console.warn('No se pudieron cargar los eventos del inicio', err);
      return '';
    }
  }

  // ---------- Enrutador del módulo ----------
  window.TrotEventos = {
    handles: function (parts) {
      return parts[0] === 'eventos' || (parts[0] === 'evento' && !!parts[1]) || parts[0] === 'organizar' || parts[0] === 'mis-eventos' || parts[0] === 'avisos' || (parts[0] === 'inscripcion' && !!parts[1]);
    },
    route: async function (parts) {
      if (parts[0] === 'eventos') return viewDiscover();
      if (parts[0] === 'evento' && !parts[2]) return viewEvent(parts[1]);
      // Lo demás necesita cuenta: después de entrar regresa aquí
      if (!T().state.session) { sessionStorage.setItem('trotapp_back', '/' + parts.join('/')); T().go('/entrar'); return; }
      if (parts[0] === 'evento' && parts[2] === 'inscribirme' && parts[3]) return window.TrotInscripcion.viewRegister(parts[1], parts[3]);
      if (parts[0] === 'mis-eventos') return window.TrotInscripcion.viewMine();
      if (parts[0] === 'inscripcion') return window.TrotExpediente.viewEntry(parts[1]);
      if (parts[0] === 'avisos') return window.TrotAvisos.viewNotices();
      if (parts[0] === 'organizar') return window.TrotOrganizar.route(parts.slice(1));
      T().go('/eventos');
    },
    homeSection: homeSection,
    // Herramientas para eventos-organizar.js
    util: { mediaUrl: mediaUrl, dateRange: dateRange, fmtDateTime: fmtDateTime, money: money, regState: regState, loadDisciplines: loadDisciplines, MEDIA_BUCKET: MEDIA_BUCKET, TZ: TZ }
  };
})();
