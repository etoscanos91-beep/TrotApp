/* TrotApp · EVENTOS · Panel del organizador
 * Rutas (todas piden cuenta):
 *   #/organizar                      mis eventos (o registro como organizador)
 *   #/organizar/perfil               editar mi perfil de organizador
 *   #/organizar/nuevo                crear evento
 *   #/organizar/:id                  administrar evento (estado, grupos y cupos)
 *   #/organizar/:id/editar           editar convocatoria
 *   #/organizar/:id/grupo/nuevo      agregar grupo con sus cupos
 *   #/organizar/:id/grupo/:cid       editar grupo y cupos
 *   #/organizar/:id/inscritos        inscritos, aprobar o rechazar, lista de espera e historial
 */
(function () {
  'use strict';

  function T() { return window.Trot; }
  function U() { return window.TrotEventos.util; }

  var STATUS = {
    borrador: { label: 'Borrador', cls: 'gray' },
    publicado: { label: 'Publicado', cls: 'green' },
    pausado: { label: 'Inscripciones pausadas', cls: 'amber' },
    cerrado: { label: 'Inscripciones cerradas', cls: 'gray' },
    finalizado: { label: 'Finalizado', cls: 'gray' },
    cancelado: { label: 'Cancelado', cls: 'red' }
  };
  var MX_STATES = ['Aguascalientes', 'Baja California', 'Baja California Sur', 'Campeche', 'Chiapas', 'Chihuahua', 'Ciudad de México',
    'Coahuila', 'Colima', 'Durango', 'Estado de México', 'Guanajuato', 'Guerrero', 'Hidalgo', 'Jalisco', 'Michoacán', 'Morelos', 'Nayarit',
    'Nuevo León', 'Oaxaca', 'Puebla', 'Querétaro', 'Quintana Roo', 'San Luis Potosí', 'Sinaloa', 'Sonora', 'Tabasco', 'Tamaulipas',
    'Tlaxcala', 'Veracruz', 'Yucatán', 'Zacatecas'];

  // ---------- Utilidades ----------
  // Fecha y hora guardada (ISO) → valor para <input type="datetime-local"> en la hora del teléfono
  function toLocalInput(ts) {
    if (!ts) return '';
    var d = new Date(ts), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fromLocalInput(v) { return v ? new Date(v).toISOString() : null; }
  // "21.1234, -101.6789" o un enlace de Google Maps (…@21.1234,-101.6789,15z / …!3d21.1!4d-101.6) → { lat, lng }
  function parseCoords(v) {
    v = String(v || '');
    var g = v.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    var m = g || v.match(/(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/);
    if (!m) return null;
    var lat = Number(m[1]), lng = Number(m[2]);
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
  }
  function randomName(ext) {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + '.' + ext;
  }
  function err(e) { return '<div class="error">' + T().esc(T().errMsg(e)) + '</div>'; }
  function showErr(id, e) { var el = document.getElementById(id); if (el) { el.innerHTML = err(e); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }

  async function myOrganizer() {
    var t = T();
    return t.q(t.sb.from('ev_organizers').select('*').eq('user_id', t.uid()).maybeSingle());
  }
  async function loadMyEvent(id) {
    var t = T();
    var e = await t.q(t.sb.from('ev_events').select('*, ev_categories(*, ev_slots(*))').eq('id', id).maybeSingle());
    return e;
  }

  // ---------- Perfil de organizador ----------
  function organizerForm(o, first) {
    var t = T();
    o = o || {};
    return '<form id="orgForm" class="card">' +
      '<div id="orgErr"></div>' +
      '<div class="field"><label>Nombre del organizador</label><input name="name" required minlength="2" maxlength="100" value="' + t.esc(o.name || '') + '" placeholder="Ej. Lazadas del Bajío"></div>' +
      '<div class="field"><label>Descripción <span class="opt">opcional</span></label><textarea name="description" maxlength="1000" placeholder="Quiénes son y qué eventos organizan">' + t.esc(o.description || '') + '</textarea></div>' +
      '<div class="grid2"><div class="field"><label>Ciudad</label><input name="city" maxlength="80" value="' + t.esc(o.city || '') + '"></div>' +
      '<div class="field"><label>Estado</label>' + stateSelect('state', o.state) + '</div></div>' +
      '<div class="grid2"><div class="field"><label>WhatsApp de contacto</label><input name="phone" type="tel" maxlength="30" value="' + t.esc(o.phone || '') + '" placeholder="Ej. 477 123 4567"></div>' +
      '<div class="field"><label>Correo de contacto <span class="opt">opcional</span></label><input name="email" type="email" maxlength="254" value="' + t.esc(o.email || '') + '"></div></div>' +
      '<p class="muted small">Esta información es pública: la verá cualquiera que consulte tus eventos.</p>' +
      '<button class="btn" type="submit">' + (first ? 'Enviar solicitud' : 'Guardar') + '</button></form>';
  }
  // Nombre de estado del buscador ("Michoacán de Ocampo", "México") → el de nuestra lista
  function matchState(name) {
    if (!name) return null;
    var norm = function (x) { return x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
    var n = norm(name);
    if (n === 'mexico' || n === 'estado de mexico') return 'Estado de México';
    if (n.indexOf('ciudad de mexico') === 0) return 'Ciudad de México';
    var hit = MX_STATES.filter(function (s) { return n.indexOf(norm(s)) === 0; }).sort(function (a, b) { return b.length - a.length; })[0];
    return hit || null;
  }
  function stateSelect(name, value) {
    var t = T();
    return '<select name="' + name + '"><option value="">Elige…</option>' + MX_STATES.map(function (s) {
      return '<option' + (value === s ? ' selected' : '') + '>' + t.esc(s) + '</option>';
    }).join('') + (value && MX_STATES.indexOf(value) < 0 ? '<option selected>' + t.esc(value) + '</option>' : '') + '</select>';
  }
  function bindOrganizerForm(o) {
    var t = T();
    document.getElementById('orgForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var d = t.formData(ev.target), btn = ev.target.querySelector('button[type=submit]');
      btn.disabled = true;
      var row = { name: d.name, description: t.nul(d.description), city: t.nul(d.city), state: t.nul(d.state), phone: t.nul(d.phone), email: t.nul(d.email) };
      try {
        if (o) await t.q(t.sb.from('ev_organizers').update(row).eq('id', o.id));
        else await t.q(t.sb.from('ev_organizers').insert(row));
        t.toast(o ? 'Perfil guardado' : 'Solicitud enviada');
        if (location.hash === '#/organizar') viewHome(); else t.go('/organizar'); // mismo enlace: volver a dibujar
      } catch (e) { showErr('orgErr', e); btn.disabled = false; }
    };
  }
  async function viewOrganizerProfile() {
    var t = T(), seq = t.seq();
    t.loading();
    var o = await myOrganizer();
    t.shell({ seq: seq, back: '#/organizar', title: 'Perfil de organizador', nav: 'events' }, organizerForm(o, !o));
    bindOrganizerForm(o);
  }

  // ---------- Mis eventos ----------
  async function viewHome() {
    var t = T(), seq = t.seq();
    t.loading();
    var o = await myOrganizer();
    if (!o) {
      t.shell({ seq: seq, back: '#/eventos', title: 'Organizar eventos', nav: 'events' },
        '<h1>Organiza tus eventos en TrotApp</h1>' +
        '<p class="muted">Publica convocatorias, configura grupos y cupos, y recibe inscripciones con lista de espera automática. ' +
        'Primero crea tu perfil de organizador. En cuanto lo guardes podrás publicar tus eventos.</p>' +
        organizerForm(null, true));
      bindOrganizerForm(null);
      return;
    }
    var events = await t.q(t.sb.from('ev_events').select('id, title, status, start_date, end_date, city, state, poster_path, discipline_id')
      .eq('organizer_id', o.id).order('start_date', { ascending: false }));
    var html = '<div class="section-head"><h1 style="margin:0">Mis eventos</h1><a class="btn small" href="#/organizar/nuevo">+ Crear evento</a></div>' +
      (o.approved ? '' : '<div class="notice warn">🚫 Tu perfil de organizador está suspendido, por eso no puedes publicar eventos. Si crees que es un error, escríbenos.</div>') +
      '<a class="card horse-row" href="#/organizar/perfil" style="margin-bottom:14px"><div class="av initials">' + t.initials(o.name) + '</div>' +
      '<div class="info"><strong>' + t.esc(o.name) + '</strong><div class="sub">' + t.esc([o.city, o.state].filter(Boolean).join(', ') || 'Editar perfil') + '</div></div>' +
      (o.approved ? '<span class="chev">›</span>' : '<span class="tag red">Suspendido</span>') + '</a>';
    if (!events.length) {
      html += '<div class="card empty"><div class="big">📣</div><p>Aún no tienes eventos.</p><a class="btn" href="#/organizar/nuevo">Crear mi primer evento</a></div>';
    } else {
      html += '<div class="list">' + events.map(function (e) {
        var s = STATUS[e.status] || STATUS.borrador;
        var url = U().mediaUrl(e.poster_path);
        return '<a class="card horse-row" href="#/organizar/' + e.id + '">' +
          '<div class="avatar ev-thumb">' + (url ? '<img src="' + t.esc(url) + '" alt="">' : '🏆') + '</div>' +
          '<div class="info"><strong>' + t.esc(e.title) + '</strong><div class="sub">' + t.esc(U().dateRange(e.start_date, e.end_date) + ' · ' + e.city) + '</div>' +
          '<div class="badges" style="margin-top:4px"><span class="tag ' + s.cls + '">' + s.label + '</span></div></div><span class="chev">›</span></a>';
      }).join('') + '</div>';
    }
    t.shell({ seq: seq, back: '#/eventos', title: 'Organizar', nav: 'events' }, html);
  }

  // ---------- Crear / editar convocatoria ----------
  async function viewEventForm(id) {
    var t = T(), seq = t.seq();
    t.loading();
    var data = await Promise.all([myOrganizer(), U().loadDisciplines(), id ? loadMyEvent(id) : null]);
    var o = data[0], discs = data[1], e = data[2];
    if (!o) { t.go('/organizar'); return; }
    if (id && !e) { t.shell({ seq: seq, back: '#/organizar', title: 'Evento' }, '<div class="card empty">No encontramos este evento.</div>'); return; }
    e = e || {};
    var poster = U().mediaUrl(e.poster_path);
    var coords = e.lat != null ? e.lat + ', ' + e.lng : '';
    var html = '<form id="evForm">' + '<div id="evErr"></div>' +
      '<fieldset><legend>Datos generales</legend>' +
      '<div class="field"><label>Nombre del evento</label><input name="title" required minlength="3" maxlength="120" value="' + t.esc(e.title || '') + '" placeholder="Ej. Lazada Navideña del Bajío"></div>' +
      '<div class="field"><label>Disciplina</label><select name="discipline_id" required>' + discs.map(function (d) {
        return '<option value="' + t.esc(d.id) + '"' + (e.discipline_id === d.id ? ' selected' : '') + '>' + t.esc(d.icon + ' ' + d.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label>Cartel o imagen <span class="opt">JPG, PNG o WEBP</span></label>' +
      '<div class="ev-poster-edit">' + (poster ? '<img id="posterPrev" src="' + t.esc(poster) + '" alt="">' : '<img id="posterPrev" class="hidden" alt="">') +
      '<input type="file" name="poster" accept="image/jpeg,image/png,image/webp" id="posterIn"></div></div>' +
      '<div class="field"><label>Descripción <span class="opt">opcional</span></label><textarea name="description" maxlength="5000" placeholder="De qué trata, premios, ambiente…">' + t.esc(e.description || '') + '</textarea></div>' +
      '</fieldset>' +
      '<fieldset><legend>Fecha y horario</legend>' +
      '<div class="grid2"><div class="field"><label>Empieza</label><input type="date" name="start_date" required value="' + t.esc(e.start_date || '') + '"></div>' +
      '<div class="field"><label>Termina <span class="opt">si dura varios días</span></label><input type="date" name="end_date" value="' + t.esc(e.end_date && e.end_date !== e.start_date ? e.end_date : '') + '"></div></div>' +
      '<div class="field"><label>Horario <span class="opt">opcional</span></label><input name="schedule" maxlength="300" value="' + t.esc(e.schedule || '') + '" placeholder="Ej. Sábado 9:00 a 19:00, domingo 8:00 a 15:00"></div>' +
      '<div class="field"><label>Fecha límite de inscripción <span class="opt">opcional, aplica a todos los grupos</span></label><input type="datetime-local" name="registration_closes_at" value="' + t.esc(toLocalInput(e.registration_closes_at)) + '"></div>' +
      '</fieldset>' +
      '<fieldset><legend>Ubicación</legend>' +
      '<div class="field"><label>Busca el lugar en el mapa <span class="opt">llena ciudad y estado por ti</span></label>' +
      '<div id="mapPick" class="map-pick"></div>' +
      '<div class="btn-row" style="flex-wrap:nowrap;margin-top:8px"><input name="coords" id="coordsIn" value="' + t.esc(coords) + '" placeholder="Se llena solo al marcar el mapa" aria-label="Coordenadas">' +
      '<button type="button" class="btn ghost small" id="hereBtn" style="flex:none">📍 Estoy aquí</button></div>' +
      '<p class="muted small" style="margin:6px 0 0">Si el lugar no aparece en el buscador, búscalo en Google Maps y pega aquí el enlace o las coordenadas.</p></div>' +
      '<div class="field"><label>Lugar <span class="opt">opcional</span></label><input name="venue_name" maxlength="120" value="' + t.esc(e.venue_name || '') + '" placeholder="Ej. Lienzo charro El Pitayo"></div>' +
      '<div class="field"><label>Dirección <span class="opt">opcional</span></label><input name="address" maxlength="300" value="' + t.esc(e.address || '') + '"></div>' +
      '<div class="grid2"><div class="field"><label>Ciudad</label><input name="city" required minlength="2" maxlength="80" value="' + t.esc(e.city || o.city || '') + '"></div>' +
      '<div class="field"><label>Estado</label>' + stateSelect('state', e.state || o.state).replace('<select ', '<select required ') + '</div></div>' +
      '<div class="field"><label>Zona o región <span class="opt">opcional</span></label><input name="region" maxlength="60" value="' + t.esc(e.region || '') + '" placeholder="Ej. Bajío, Altos de Jalisco"></div>' +
      '</fieldset>' +
      '<fieldset><legend>Contacto y requisitos</legend>' +
      '<div class="grid2"><div class="field"><label>Persona de contacto <span class="opt">opcional</span></label><input name="contact_name" maxlength="100" value="' + t.esc(e.contact_name || '') + '"></div>' +
      '<div class="field"><label>WhatsApp <span class="opt">si es otro al del perfil</span></label><input name="contact_phone" type="tel" maxlength="30" value="' + t.esc(e.contact_phone || '') + '"></div></div>' +
      '<div class="field"><label>Correo <span class="opt">opcional</span></label><input name="contact_email" type="email" maxlength="254" value="' + t.esc(e.contact_email || '') + '"></div>' +
      '<div class="field"><label>Requisitos generales <span class="opt">opcional</span></label><textarea name="requirements" maxlength="3000" placeholder="Documentos, credenciales, vacunas del caballo…">' + t.esc(e.requirements || '') + '</textarea></div>' +
      '<div class="field"><label>Reglamento <span class="opt">PDF, máximo 15 MB</span></label>' +
      (e.rules_path ? '<p class="small" style="margin:0 0 6px">📄 <a target="_blank" rel="noopener" href="' + t.esc(U().mediaUrl(e.rules_path)) + '">' + t.esc(e.rules_name || 'Reglamento actual') + '</a></p>' : '') +
      '<input type="file" name="rules" accept="application/pdf"></div>' +
      '</fieldset>' +
      '<button class="btn block" type="submit">' + (id ? 'Guardar cambios' : 'Crear evento (borrador)') + '</button>' +
      (id ? '' : '<p class="muted small" style="text-align:center;margin-top:8px">Después agregas los grupos y cupos, y lo publicas cuando esté listo.</p>') +
      '</form>';
    t.shell({ seq: seq, back: id ? '#/organizar/' + id : '#/organizar', title: id ? 'Editar evento' : 'Nuevo evento', nav: 'events' }, html);

    var posterIn = document.getElementById('posterIn');
    posterIn.onchange = function () {
      var f = posterIn.files[0], img = document.getElementById('posterPrev');
      if (f) { img.src = URL.createObjectURL(f); img.classList.remove('hidden'); }
    };
    var coordsIn = document.getElementById('coordsIn'), evForm = document.getElementById('evForm');
    var picker = window.TrotMapa ? window.TrotMapa.picker(document.getElementById('mapPick'), {
      lat: e.lat, lng: e.lng,
      // En el buscador solo tomamos enlaces de Google Maps o coordenadas con decimales (no "Rancho 5, 3")
      parse: function (v) { return /google\.|goo\.gl|^\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+\s*$/i.test(v) ? parseCoords(v) : null; },
      onPick: function (lat, lng, info) {
        coordsIn.value = lat + ', ' + lng;
        if (!info) return;
        // Ciudad y estado salen del lugar elegido; nombre y dirección solo si están vacíos
        var f = evForm.elements;
        if (!f.venue_name.value.trim() && info.name) f.venue_name.value = info.name.slice(0, 120);
        if (!f.address.value.trim() && info.address) f.address.value = info.address.slice(0, 300);
        if (info.city) f.city.value = info.city.slice(0, 80);
        var st = matchState(info.state);
        if (st) f.state.value = st;
      }
    }) : null;
    coordsIn.onchange = function () {
      var c = parseCoords(coordsIn.value);
      if (c) { coordsIn.value = c.lat + ', ' + c.lng; if (picker) picker.setPoint(c.lat, c.lng); }
      else if (window.TrotMapa && window.TrotMapa.isShortLink(coordsIn.value)) {
        t.toast('Ese enlace corto no trae la ubicación. Ábrelo y copia la dirección completa del navegador.');
      }
    };
    document.getElementById('hereBtn').onclick = function () {
      if (!navigator.geolocation) { t.toast('Tu navegador no permite saber tu ubicación'); return; }
      navigator.geolocation.getCurrentPosition(function (p) {
        var lat = Math.round(p.coords.latitude * 1e6) / 1e6, lng = Math.round(p.coords.longitude * 1e6) / 1e6;
        coordsIn.value = lat + ', ' + lng;
        if (picker) picker.setPoint(lat, lng);
      }, function () { t.toast('No pudimos saber tu ubicación'); }, { enableHighAccuracy: true, timeout: 15000 });
    };

    document.getElementById('evForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var form = ev.target, d = t.formData(form), btn = form.querySelector('button[type=submit]');
      var c = null;
      if (d.coords) {
        c = parseCoords(d.coords);
        if (!c) { showErr('evErr', new Error('Las coordenadas no se entienden. Deben verse así: 21.1234, -101.6789')); return; }
      }
      if (d.end_date && d.end_date < d.start_date) { showErr('evErr', new Error('La fecha de término no puede ser antes del inicio.')); return; }
      btn.disabled = true; btn.textContent = 'Guardando…';
      try {
        var row = {
          title: d.title, discipline_id: d.discipline_id, description: t.nul(d.description),
          start_date: d.start_date, end_date: d.end_date || d.start_date, schedule: t.nul(d.schedule),
          registration_closes_at: fromLocalInput(d.registration_closes_at),
          venue_name: t.nul(d.venue_name), address: t.nul(d.address), city: d.city, state: d.state, region: t.nul(d.region),
          lat: c ? c.lat : null, lng: c ? c.lng : null,
          contact_name: t.nul(d.contact_name), contact_phone: t.nul(d.contact_phone), contact_email: t.nul(d.contact_email),
          requirements: t.nul(d.requirements)
        };
        // Archivos: carpeta event-media/<id del organizador>/
        var pf = form.poster.files[0];
        if (pf) {
          var blob = await t.resizeImage(pf, 1600, 0.85);
          var ppath = o.id + '/' + randomName('jpg');
          var up = await t.sb.storage.from(U().MEDIA_BUCKET).upload(ppath, blob, { contentType: 'image/jpeg' });
          if (up.error) throw up.error;
          row.poster_path = ppath;
        }
        var rf = form.rules.files[0];
        if (rf) {
          if (rf.type !== 'application/pdf') throw new Error('El reglamento debe ser un PDF.');
          if (rf.size > 15728640) throw new Error('El reglamento pesa más de 15 MB.');
          var rpath = o.id + '/' + randomName('pdf');
          var up2 = await t.sb.storage.from(U().MEDIA_BUCKET).upload(rpath, rf, { contentType: 'application/pdf' });
          if (up2.error) throw up2.error;
          row.rules_path = rpath; row.rules_name = rf.name.slice(0, 200);
        }
        var saved;
        if (id) {
          saved = await t.q(t.sb.from('ev_events').update(row).eq('id', id).select('id').single());
          // Borrar los archivos que se reemplazaron (si falla no pasa nada)
          var old = [];
          if (row.poster_path && e.poster_path) old.push(e.poster_path);
          if (row.rules_path && e.rules_path) old.push(e.rules_path);
          if (old.length) t.sb.storage.from(U().MEDIA_BUCKET).remove(old);
        } else {
          row.organizer_id = o.id;
          saved = await t.q(t.sb.from('ev_events').insert(row).select('id').single());
        }
        t.toast(id ? 'Cambios guardados' : 'Evento creado');
        t.go('/organizar/' + saved.id);
      } catch (e2) {
        showErr('evErr', e2);
        btn.disabled = false; btn.textContent = id ? 'Guardar cambios' : 'Crear evento (borrador)';
      }
    };
  }

  // ---------- Administrar un evento ----------
  async function viewManage(id) {
    var t = T(), seq = t.seq();
    t.loading();
    var data = await Promise.all([myOrganizer(), loadMyEvent(id), U().loadDisciplines(), t.q(t.sb.rpc('ev_slot_counts', { p_event: id }))]);
    var o = data[0], e = data[1], discs = data[2], counts = data[3] || [];
    if (!o || !e || e.organizer_id !== o.id) {
      t.shell({ seq: seq, back: '#/organizar', title: 'Evento' }, '<div class="card empty">No encontramos este evento entre los tuyos.</div>');
      return;
    }
    var disc = discs.filter(function (d) { return d.id === e.discipline_id; })[0];
    var s = STATUS[e.status] || STATUS.borrador;
    var countBySlot = {};
    counts.forEach(function (c) { countBySlot[c.slot_id] = c; });
    var cats = (e.ev_categories || []).slice().sort(function (a, b) { return a.sort - b.sort || a.name.localeCompare(b.name, 'es'); });
    var totalIn = 0, totalWait = 0, totalCap = 0;
    counts.forEach(function (c) { totalIn += c.occupied; totalWait += c.waiting; totalCap += c.capacity; });

    var actions = [];
    if (e.status === 'borrador') actions.push(['publicado', '🚀 Publicar', 'btn']);
    if (e.status === 'publicado') actions.push(['pausado', '⏸️ Pausar inscripciones', 'btn ghost'], ['cerrado', '🔒 Cerrar inscripciones', 'btn ghost']);
    if (e.status === 'pausado') actions.push(['publicado', '▶️ Reanudar inscripciones', 'btn'], ['cerrado', '🔒 Cerrar inscripciones', 'btn ghost']);
    if (e.status === 'cerrado') actions.push(['publicado', '🔓 Reabrir inscripciones', 'btn ghost'], ['finalizado', '🏁 Marcar como finalizado', 'btn ghost']);
    if (['publicado', 'pausado', 'cerrado'].indexOf(e.status) >= 0) actions.push(['cancelado', 'Cancelar evento', 'btn danger']);

    var html = '<div class="ev-card-disc">' + t.esc(disc ? disc.icon + ' ' + disc.name : '') + '</div>' +
      '<h1 style="margin:4px 0">' + t.esc(e.title) + '</h1>' +
      '<div class="muted">' + t.esc(U().dateRange(e.start_date, e.end_date) + ' · ' + e.city + ', ' + e.state) + '</div>' +
      '<div class="badges"><span class="tag ' + s.cls + '">' + s.label + '</span></div>' +
      (e.status === 'borrador' && !o.approved ? '<div class="notice warn" style="margin-top:12px">🚫 Tu perfil de organizador está suspendido, por eso no puedes publicar.</div>' : '') +
      '<div id="stErr" style="margin-top:12px"></div>' +
      (actions.length ? '<div class="btn-row" style="margin-top:12px">' + actions.map(function (a) {
        return '<button class="' + a[2] + ' small" data-status="' + a[0] + '">' + a[1] + '</button>';
      }).join('') + '</div>' : '') +
      '<div class="btn-row" style="margin-top:10px">' +
      '<a class="btn small" href="#/organizar/' + e.id + '/inscritos">👥 Inscritos' + (totalIn + totalWait ? ' (' + (totalIn + totalWait) + ')' : '') + '</a>' +
      '<a class="btn ghost small" href="#/organizar/' + e.id + '/editar">✏️ Editar convocatoria</a>' +
      '<a class="btn ghost small" href="#/evento/' + e.id + '">👁️ Ver como participante</a>' +
      (e.status === 'borrador' ? '<button class="btn danger small" id="delEv">Borrar borrador</button>' : '') +
      '</div>';

    if (counts.length) {
      html += '<div class="kv" style="margin-top:16px;grid-template-columns:repeat(3,1fr)">' +
        '<div><b>Inscritos</b><span>' + totalIn + '</span></div><div><b>En espera</b><span>' + totalWait + '</span></div>' +
        '<div><b>Lugares libres</b><span>' + Math.max(0, totalCap - totalIn) + '</span></div></div>';
    }

    html += '<div class="section"><div class="section-head"><h2>Grupos y cupos</h2><a class="btn small ghost" href="#/organizar/' + e.id + '/grupo/nuevo">+ Agregar grupo</a></div>';
    if (!cats.length) html += '<div class="card empty small">Agrega al menos un grupo con su cupo para poder publicar. Por ejemplo, en una lazada: “#9” con 20 cabeceros y 20 pialadores.</div>';
    html += '<div class="list">' + cats.map(function (c) {
      var slots = (c.ev_slots || []).slice().sort(function (a, b) { return a.sort - b.sort; });
      var info = [U().money(c.price, c.currency)];
      if (c.entry_type === 'equipo') info.push('Por equipos' + (c.team_size ? ' de ' + c.team_size : ''));
      info.push(c.approval_mode === 'manual' ? 'Aprobación manual' : 'Aprobación automática');
      if (c.opens_at) info.push('Abre ' + U().fmtDateTime(c.opens_at));
      if (c.closes_at) info.push('Cierra ' + U().fmtDateTime(c.closes_at));
      return '<a class="card ev-cat" href="#/organizar/' + e.id + '/grupo/' + c.id + '" style="text-decoration:none;color:inherit">' +
        '<div class="ev-top"><strong>' + t.esc(c.name) + '</strong><span class="chev">›</span></div>' +
        '<div class="muted small">' + t.esc(info.join(' · ')) + '</div>' +
        slots.map(function (sl) {
          var k = countBySlot[sl.id] || { occupied: 0, waiting: 0 };
          return '<div class="ev-top small" style="margin-top:6px"><span>' + t.esc(sl.name) + '</span><span class="muted">' + k.occupied + ' de ' + sl.capacity + (k.waiting ? ' · ' + k.waiting + ' en espera' : '') + '</span></div>';
        }).join('') + '</a>';
    }).join('') + '</div></div>';

    t.shell({ seq: seq, back: '#/organizar', title: 'Administrar', nav: 'events' }, html);

    document.querySelectorAll('[data-status]').forEach(function (b) {
      b.onclick = async function () {
        var to = b.getAttribute('data-status'), row = { status: to };
        if (to === 'cancelado') {
          var reason = prompt('¿Por qué se cancela? Se avisará a todos los inscritos.', '');
          if (reason === null) return;
          row.cancel_reason = reason.trim().slice(0, 500) || null;
        } else if (to === 'publicado' && e.status === 'borrador') {
          if (!confirm('¿Publicar el evento? Cualquiera podrá verlo y, si los grupos están abiertos, inscribirse.')) return;
        } else if (to === 'finalizado') {
          if (!confirm('¿Marcar como finalizado? Ya no podrá cambiar de estado.')) return;
        }
        b.disabled = true;
        try {
          await t.q(t.sb.from('ev_events').update(row).eq('id', e.id));
          t.toast(to === 'publicado' && e.status === 'borrador' ? '¡Evento publicado!' : 'Listo');
          viewManage(id);
        } catch (er) { showErr('stErr', er); b.disabled = false; }
      };
    });
    var del = document.getElementById('delEv');
    if (del) del.onclick = async function () {
      if (!confirm('¿Borrar este borrador? No se puede deshacer.')) return;
      try {
        var files = [e.poster_path, e.rules_path].filter(Boolean);
        await t.q(t.sb.from('ev_events').delete().eq('id', e.id));
        if (files.length) t.sb.storage.from(U().MEDIA_BUCKET).remove(files);
        t.toast('Borrador eliminado');
        t.go('/organizar');
      } catch (er) { showErr('stErr', er); }
    };
  }

  // ---------- Grupo (categoría) y sus cupos ----------
  async function viewCategoryForm(eventId, catId) {
    var t = T(), seq = t.seq();
    t.loading();
    var data = await Promise.all([loadMyEvent(eventId), U().loadDisciplines(), t.q(t.sb.rpc('ev_slot_counts', { p_event: eventId }))]);
    var e = data[0], discs = data[1], counts = data[2] || [];
    if (!e) { t.shell({ seq: seq, back: '#/organizar', title: 'Grupo' }, '<div class="card empty">No encontramos este evento.</div>'); return; }
    var c = catId ? (e.ev_categories || []).filter(function (x) { return x.id === catId; })[0] : null;
    if (catId && !c) { t.shell({ seq: seq, back: '#/organizar/' + eventId, title: 'Grupo' }, '<div class="card empty">No encontramos este grupo.</div>'); return; }
    var occ = {};
    counts.forEach(function (k) { occ[k.slot_id] = k.occupied + k.waiting; });

    // Grupo nuevo: se llena con la plantilla de la disciplina
    var disc = discs.filter(function (d) { return d.id === e.discipline_id; })[0] || {};
    var tpl = disc.template || { entry_type: 'individual', slots: ['General'] };
    c = c || {
      name: '', requirements: '', price: 0, opens_at: null, closes_at: null, approval_mode: 'automatica', offer_hours: 24,
      doc_requirements: [], payment_mode: 'directo', payment_instructions: '',
      entry_type: tpl.entry_type || 'individual', team_size: tpl.team_size || null, allow_both_sides: true,
      sort: (e.ev_categories || []).length,
      ev_slots: (tpl.slots || ['General']).map(function (n, i) { return { name: n, capacity: '', sort: i }; })
    };
    var slots = (c.ev_slots || []).slice().sort(function (a, b) { return a.sort - b.sort; });
    var PRESETS = window.TrotExpediente.PRESETS;

    function reqRow(r) {
      return '<div class="req-row" data-key="' + t.esc(r.key || '') + '">' +
        '<input class="rq-label" maxlength="80" required value="' + t.esc(r.label || '') + '" placeholder="Ej. Foto del registro" aria-label="Qué se pide">' +
        '<input class="rq-min" type="number" min="1" max="10" value="' + t.esc(r.min || 1) + '" aria-label="Cuántos archivos" title="Cuántos archivos">' +
        '<button type="button" class="btn ghost small rq-del" aria-label="Quitar">✕</button>' +
        '<input class="rq-hint req-hint" maxlength="200" value="' + t.esc(r.hint || '') + '" placeholder="Indicación (opcional): frente, atrás y lados…" aria-label="Indicación"></div>';
    }

    function slotRow(sl) {
      var taken = sl.id ? occ[sl.id] || 0 : 0;
      return '<div class="slot-row" data-slot-id="' + t.esc(sl.id || '') + '">' +
        '<input class="sl-name" maxlength="60" required value="' + t.esc(sl.name || '') + '" placeholder="Ej. Cabecero" aria-label="Nombre del cupo">' +
        '<input class="sl-cap" type="number" min="1" max="10000" required value="' + t.esc(sl.capacity || '') + '" placeholder="Lugares" aria-label="Lugares">' +
        '<button type="button" class="btn ghost small sl-del" aria-label="Quitar"' + (taken ? ' disabled title="Ya tiene inscritos"' : '') + '>✕</button></div>';
    }

    var html = '<form id="catForm"><div id="catErr"></div>' +
      '<fieldset><legend>Grupo</legend>' +
      '<div class="field"><label>Nombre del grupo</label><input name="name" required maxlength="80" value="' + t.esc(c.name) + '" placeholder="Ej. #9, Abierto, Juvenil"></div>' +
      '<div class="field"><label>Requisitos o condiciones <span class="opt">opcional</span></label><textarea name="requirements" maxlength="2000" placeholder="Ej. Suma máxima de 9 entre cabecero y pialador">' + t.esc(c.requirements || '') + '</textarea></div>' +
      '<div class="grid2"><div class="field"><label>Precio de inscripción (MXN)</label><input name="price" type="number" min="0" step="0.01" value="' + t.esc(c.price || 0) + '"><small class="muted">0 = gratis. El pago por ahora es directo con el organizador.</small></div>' +
      '<div class="field"><label>Tipo de inscripción</label><select name="entry_type" id="entryType">' +
      '<option value="individual"' + (c.entry_type === 'individual' ? ' selected' : '') + '>Individual</option>' +
      '<option value="equipo"' + (c.entry_type === 'equipo' ? ' selected' : '') + '>Por equipos</option></select></div></div>' +
      '<div class="field' + (c.entry_type === 'equipo' ? '' : ' hidden') + '" id="teamSizeF"><label>Integrantes por equipo <span class="opt">opcional</span></label><input name="team_size" type="number" min="2" max="20" value="' + t.esc(c.team_size || '') + '"></div>' +
      '</fieldset>' +
      '<fieldset><legend>📋 Requisitos y pago</legend>' +
      '<p class="muted small" style="margin-top:0">Lo que cada participante debe subir en la app para que su inscripción quede confirmada. Tú revisas cada expediente y lo apruebas o pides que corrija algo.</p>' +
      '<div class="slot-row slot-head req-row"><span>Qué se pide</span><span>Archivos</span><span></span></div>' +
      '<div id="reqList">' + (c.doc_requirements || []).map(reqRow).join('') + '</div>' +
      '<div class="req-presets">' + PRESETS.map(function (pr, i) { return '<button type="button" class="btn ghost small" data-preset="' + i + '">+ ' + t.esc(pr.label) + (pr.min > 1 ? ' (' + pr.min + ')' : '') + '</button>'; }).join('') +
      '<button type="button" class="btn ghost small" data-preset="otro">+ Otro</button></div>' +
      '<div class="field"><label>¿Cómo se paga la inscripción?</label><select name="payment_mode" id="payMode">' +
      '<option value="directo"' + (c.payment_mode !== 'comprobante' ? ' selected' : '') + '>Directo con el organizador (fuera de la app)</option>' +
      '<option value="comprobante"' + (c.payment_mode === 'comprobante' ? ' selected' : '') + '>Depósito o efectivo, y suben el comprobante en la app</option></select></div>' +
      '<div class="field' + (c.payment_mode === 'comprobante' ? '' : ' hidden') + '" id="payInstrF"><label>Datos para pagar</label><textarea name="payment_instructions" maxlength="2000" placeholder="Banco, CLABE, a nombre de quién, o dónde pagar en efectivo">' + t.esc(c.payment_instructions || '') + '</textarea></div>' +
      '<p class="muted small" id="docsNote">Si pides documentos o comprobante, tú apruebas cada inscripción.</p>' +
      '</fieldset>' +
      '<fieldset><legend>Cupos</legend>' +
      '<p class="muted small" style="margin-top:0">Cada cupo tiene su propio límite y su propia lista de espera. En lazo, por ejemplo, un cupo para cabeceros y otro para pialadores. ' +
      (c.entry_type === 'equipo' ? 'En grupos por equipos, cada lugar es un equipo.' : '') + '</p>' +
      '<div class="slot-row slot-head"><span>Nombre del cupo</span><span>Lugares</span><span></span></div>' +
      '<div id="slotList">' + slots.map(slotRow).join('') + '</div>' +
      '<button type="button" class="btn ghost small" id="addSlot" style="margin-bottom:12px">+ Agregar cupo</button>' +
      '<label class="check-row" style="margin-bottom:12px"><input type="checkbox" name="allow_both_sides"' + (c.allow_both_sides ? ' checked' : '') + '> Una persona puede inscribirse en más de un cupo de este grupo</label>' +
      '</fieldset>' +
      '<fieldset><legend>Inscripciones</legend>' +
      '<div class="grid2"><div class="field"><label>Abren <span class="opt">vacío = al publicar</span></label><input type="datetime-local" name="opens_at" value="' + t.esc(toLocalInput(c.opens_at)) + '"></div>' +
      '<div class="field"><label>Cierran <span class="opt">vacío = hasta el evento</span></label><input type="datetime-local" name="closes_at" value="' + t.esc(toLocalInput(c.closes_at)) + '"></div></div>' +
      '<div class="field"><label>¿Cómo se aceptan?</label><select name="approval_mode">' +
      '<option value="automatica"' + (c.approval_mode === 'automatica' ? ' selected' : '') + '>Automática: si hay lugar, queda confirmado</option>' +
      '<option value="manual"' + (c.approval_mode === 'manual' ? ' selected' : '') + '>Manual: tú apruebas cada solicitud (aparta lugar mientras decides)</option></select>' +
      '<small class="muted hidden" id="manualNote">Es manual porque este grupo pide documentos o comprobante.</small></div>' +
      '<div class="field"><label>Plazo para aceptar un lugar liberado</label><select name="offer_hours">' +
      [2, 6, 12, 24, 48, 72].map(function (h) { return '<option value="' + h + '"' + (Number(c.offer_hours) === h ? ' selected' : '') + '>' + h + ' horas</option>'; }).join('') +
      '</select><small class="muted">Si la persona no acepta a tiempo, el lugar pasa al siguiente de la lista de espera.</small></div>' +
      '</fieldset>' +
      '<button class="btn block" type="submit">' + (catId ? 'Guardar grupo' : 'Agregar grupo') + '</button>' +
      (catId ? '<button type="button" class="btn danger block" id="delCat" style="margin-top:10px">Borrar grupo</button>' : '') +
      '</form>';
    t.shell({ seq: seq, back: '#/organizar/' + eventId, title: catId ? 'Editar grupo' : 'Nuevo grupo', nav: 'events' }, html);

    var list = document.getElementById('slotList');
    function bindDel() {
      list.querySelectorAll('.sl-del').forEach(function (b) {
        b.onclick = function () {
          if (list.querySelectorAll('.slot-row').length <= 1) { t.toast('El grupo necesita al menos un cupo'); return; }
          b.closest('.slot-row').remove();
        };
      });
    }
    bindDel();
    var reqList = document.getElementById('reqList');
    var approvalSel = document.querySelector('[name=approval_mode]');
    function syncDocs() {
      var needs = reqList.querySelectorAll('.req-row').length > 0 || document.getElementById('payMode').value === 'comprobante';
      if (needs) approvalSel.value = 'manual';
      approvalSel.disabled = needs;
      document.getElementById('manualNote').classList.toggle('hidden', !needs);
      reqList.querySelectorAll('.rq-del').forEach(function (b) { b.onclick = function () { b.closest('.req-row').remove(); syncDocs(); }; });
    }
    document.querySelectorAll('[data-preset]').forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-preset');
        var pr = k === 'otro' ? { key: '', label: '', min: 1, hint: '' } : PRESETS[Number(k)];
        if (pr.key && reqList.querySelector('[data-key="' + pr.key + '"]')) { t.toast('Ya está en la lista'); return; }
        reqList.insertAdjacentHTML('beforeend', reqRow(pr));
        if (k === 'otro') reqList.lastElementChild.querySelector('.rq-label').focus();
        syncDocs();
      };
    });
    document.getElementById('payMode').onchange = function () {
      document.getElementById('payInstrF').classList.toggle('hidden', this.value !== 'comprobante');
      syncDocs();
    };
    syncDocs();
    document.getElementById('addSlot').onclick = function () {
      list.insertAdjacentHTML('beforeend', slotRow({ name: '', capacity: '' }));
      bindDel();
    };
    document.getElementById('entryType').onchange = function () {
      document.getElementById('teamSizeF').classList.toggle('hidden', this.value !== 'equipo');
    };

    document.getElementById('catForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var form = ev.target, d = t.formData(form), btn = form.querySelector('button[type=submit]');
      var opens = fromLocalInput(d.opens_at), closes = fromLocalInput(d.closes_at);
      if (opens && closes && closes <= opens) { showErr('catErr', new Error('El cierre de inscripciones debe ser después de la apertura.')); return; }
      var rows = Array.prototype.map.call(list.querySelectorAll('.slot-row'), function (r, i) {
        return { id: r.getAttribute('data-slot-id') || null, name: r.querySelector('.sl-name').value.trim(), capacity: Number(r.querySelector('.sl-cap').value), sort: i };
      });
      var reqs = Array.prototype.map.call(reqList.querySelectorAll('.req-row'), function (r) {
        var lbl = r.querySelector('.rq-label').value.trim();
        var key = r.getAttribute('data-key') || lbl.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
        return { key: key, label: lbl, min: Math.max(1, Math.min(10, Number(r.querySelector('.rq-min').value) || 1)), hint: r.querySelector('.rq-hint').value.trim() };
      });
      if (reqs.some(function (r) { return !r.label; })) { showErr('catErr', new Error('Cada requisito necesita decir qué se pide.')); return; }
      if (d.payment_mode === 'comprobante' && !Number(d.price || 0)) { showErr('catErr', new Error('Para pedir comprobante de pago, pon el precio de la inscripción.')); return; }
      var bad = rows.filter(function (r) { return !r.name || !(r.capacity >= 1); });
      if (bad.length) { showErr('catErr', new Error('Cada cupo necesita nombre y número de lugares.')); return; }
      btn.disabled = true;
      var row = {
        name: d.name, requirements: t.nul(d.requirements), price: Number(d.price || 0), entry_type: d.entry_type,
        team_size: d.entry_type === 'equipo' && d.team_size ? Number(d.team_size) : null,
        allow_both_sides: !!form.allow_both_sides.checked, opens_at: opens, closes_at: closes,
        approval_mode: approvalSel.value, offer_hours: Number(d.offer_hours),
        doc_requirements: reqs, payment_mode: d.payment_mode || 'directo', payment_instructions: t.nul(d.payment_instructions)
      };
      try {
        var cid = catId;
        if (catId) await t.q(t.sb.from('ev_categories').update(row).eq('id', catId));
        else {
          row.event_id = eventId; row.sort = c.sort || 0;
          cid = (await t.q(t.sb.from('ev_categories').insert(row).select('id').single())).id;
        }
        // Cupos: quitar los borrados, actualizar los que siguen y crear los nuevos
        var keep = rows.filter(function (r) { return r.id; }).map(function (r) { return r.id; });
        var removed = slots.filter(function (sl) { return sl.id && keep.indexOf(sl.id) < 0; });
        for (var i = 0; i < removed.length; i++) await t.q(t.sb.from('ev_slots').delete().eq('id', removed[i].id));
        for (var j = 0; j < rows.length; j++) {
          var r = rows[j];
          if (r.id) await t.q(t.sb.from('ev_slots').update({ name: r.name, capacity: r.capacity, sort: r.sort }).eq('id', r.id));
          else await t.q(t.sb.from('ev_slots').insert({ category_id: cid, name: r.name, capacity: r.capacity, sort: r.sort }));
        }
        t.toast(catId ? 'Grupo guardado' : 'Grupo agregado');
        t.go('/organizar/' + eventId);
      } catch (er) {
        if (!catId && cid) {
          // El grupo sí se creó pero falló algún cupo: abrirlo para corregir
          t.toast(t.errMsg(er));
          t.go('/organizar/' + eventId + '/grupo/' + cid);
          return;
        }
        showErr('catErr', er); btn.disabled = false;
      }
    };
    var delCat = document.getElementById('delCat');
    if (delCat) delCat.onclick = async function () {
      if (!confirm('¿Borrar este grupo y sus cupos?')) return;
      try {
        await t.q(t.sb.from('ev_categories').delete().eq('id', catId));
        t.toast('Grupo borrado');
        t.go('/organizar/' + eventId);
      } catch (er) { showErr('catErr', er); }
    };
  }

  // ---------- Inscritos ----------
  var ENTRY_LABEL = {
    confirmada: ['Confirmado', 'green'], pendiente: ['Por aprobar', 'amber'], ofrecida: ['Lugar ofrecido', 'sky'], en_espera: ['En espera', 'amber'],
    cancelada: ['Canceló', 'gray'], rechazada: ['Rechazado', 'red'], vencida: ['No respondió a tiempo', 'gray'], retirada: ['Retirado', 'red']
  };
  async function viewEntries(eventId, catFilter) {
    var t = T(), seq = t.seq();
    t.loading();
    try { await t.sb.rpc('ev_expire_offers', { p_event: eventId }); } catch (er) { /* no es grave */ }
    var data = await Promise.all([
      loadMyEvent(eventId),
      t.q(t.sb.from('ev_entries').select('*').eq('event_id', eventId).order('requested_at').order('seq')),
      t.q(t.sb.from('ev_entry_log').select('*').eq('event_id', eventId).order('id'))
    ]);
    var e = data[0], entries = data[1] || [], logs = data[2] || [];
    if (!e || !t.state.session || !(await isMine(e))) {
      t.shell({ seq: seq, back: '#/organizar', title: 'Inscritos' }, '<div class="card empty">No encontramos este evento entre los tuyos.</div>');
      return;
    }
    var cats = (e.ev_categories || []).slice().sort(function (a, b) { return a.sort - b.sort || a.name.localeCompare(b.name, 'es'); });
    var cat = cats.filter(function (c) { return c.id === catFilter; })[0] || cats[0];
    var logBy = {};
    logs.forEach(function (l) { (logBy[l.entry_id] = logBy[l.entry_id] || []).push(l); });
    var pend = entries.filter(function (x) { return x.status === 'pendiente'; }).length;
    var toReview = entries.filter(function (x) { return x.status === 'pendiente' && x.review_status === 'en_revision'; }).length;

    var html = '<div class="ev-card-disc">' + t.esc(e.title) + '</div><h1 style="margin:4px 0 8px">Inscritos</h1>' +
      (toReview ? '<div class="notice warn">📋 Tienes ' + toReview + (toReview === 1 ? ' expediente listo' : ' expedientes listos') + ' para revisar.</div>'
        : pend ? '<div class="notice warn">Tienes ' + pend + (pend === 1 ? ' solicitud' : ' solicitudes') + ' por aprobar.</div>' : '') +
      '<div id="enErr"></div>';
    if (!cats.length) html += '<div class="card empty">Este evento aún no tiene grupos.</div>';
    if (cats.length > 1) {
      html += '<div class="htabs">' + cats.map(function (c) {
        var n = entries.filter(function (x) { return x.category_id === c.id && x.status === 'pendiente'; }).length;
        return '<a href="#/organizar/' + e.id + '/inscritos/' + c.id + '" class="' + (c === cat ? 'on' : '') + '">' + t.esc(c.name) + (n ? ' · ' + n + ' ⏳' : '') + '</a>';
      }).join('') + '</div>';
    }
    if (cat) {
      var confirmedHere = entries.filter(function (x) { return x.category_id === cat.id && x.status === 'confirmada'; }).length;
      html += '<div class="btn-row" style="margin:4px 0 8px"><a class="btn ghost small" href="#/organizar/' + e.id + '/horarios/' + cat.id + '">🗓️ Grupos y horarios' +
        (cat.schedule_published_at ? ' · publicados' : confirmedHere ? ' · ' + confirmedHere + ' por asignar' : '') + '</a></div>';
      var slots = (cat.ev_slots || []).slice().sort(function (a, b) { return a.sort - b.sort; });
      html += slots.map(function (sl) {
        var mine = entries.filter(function (x) { return x.slot_id === sl.id; });
        var inn = mine.filter(function (x) { return ['confirmada', 'pendiente', 'ofrecida'].indexOf(x.status) >= 0; });
        var wait = mine.filter(function (x) { return x.status === 'en_espera'; });
        var old = mine.filter(function (x) { return ['confirmada', 'pendiente', 'ofrecida', 'en_espera'].indexOf(x.status) < 0; });
        return '<div class="section card"><div class="section-head"><h2>' + t.esc(sl.name) + '</h2><span class="muted small">' + inn.length + ' de ' + sl.capacity + (wait.length ? ' · ' + wait.length + ' en espera' : '') + '</span></div>' +
          (inn.length ? inn.map(function (x, i) { return entryRow(x, i + 1, logBy[x.id]); }).join('') : '<p class="muted small">Nadie inscrito todavía.</p>') +
          (wait.length ? '<h3 style="margin-top:14px">Lista de espera</h3><p class="muted small" style="margin-top:-4px">En orden de llegada. Si se libera un lugar, el sistema lo ofrece al primero automáticamente.</p>' +
            wait.map(function (x, i) { return entryRow(x, i + 1, logBy[x.id]); }).join('') : '') +
          (old.length ? '<details class="ev-people"><summary>Historial (' + old.length + ')</summary>' + old.map(function (x) { return entryRow(x, null, logBy[x.id]); }).join('') + '</details>' : '') +
          (inn.length ? '<button class="btn ghost small" data-copy="' + sl.id + '" style="margin-top:10px">📋 Copiar lista</button>' : '') +
          '</div>';
      }).join('');
    }
    t.shell({ seq: seq, back: '#/organizar/' + e.id, title: 'Inscritos', nav: 'events' }, html);

    document.querySelectorAll('[data-copy]').forEach(function (b) {
      b.onclick = function () {
        var sl = b.getAttribute('data-copy');
        var lines = entries.filter(function (x) { return x.slot_id === sl && ['confirmada', 'pendiente', 'ofrecida'].indexOf(x.status) >= 0; })
          .map(function (x, i) { return (i + 1) + '. ' + x.display_name + (x.horse_name ? ' (' + x.horse_name + ')' : '') + (x.team_members ? ' · ' + x.team_members : ''); });
        var text = e.title + ' · ' + cat.name + '\n' + lines.join('\n');
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { t.toast('Lista copiada'); }, function () { prompt('Copia la lista:', text); });
        else prompt('Copia la lista:', text);
      };
    });
    document.querySelectorAll('[data-entry-act]').forEach(function (b) {
      b.onclick = async function () {
        var act = b.getAttribute('data-entry-act'), id = b.getAttribute('data-id'), note = null;
        if (act === 'reject' || act === 'remove') {
          note = prompt(act === 'reject' ? '¿Por qué no se aprueba? (opcional, se le avisará)' : '¿Por qué se retira? (opcional, se le avisará)', '');
          if (note === null) return;
        }
        b.disabled = true;
        try {
          if (act === 'approve') await t.q(t.sb.rpc('ev_review_entry', { p_entry: id, p_approve: true, p_note: null }));
          else if (act === 'reject') await t.q(t.sb.rpc('ev_review_entry', { p_entry: id, p_approve: false, p_note: note || null }));
          else await t.q(t.sb.rpc('ev_remove_entry', { p_entry: id, p_note: note || null }));
          t.toast(act === 'approve' ? 'Aprobado' : act === 'reject' ? 'Rechazado' : 'Retirado');
          viewEntries(eventId, cat.id);
        } catch (er) { showErr('enErr', er); b.disabled = false; }
      };
    });
  }
  async function isMine(e) {
    var o = await myOrganizer();
    return !!o && e.organizer_id === o.id;
  }
  function entryRow(x, num, log) {
    var t = T(), lab = ENTRY_LABEL[x.status] || [x.status, 'gray'];
    var when = new Date(x.requested_at).toLocaleString('es-MX', { timeZone: U().TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit' });
    var acts = '';
    var rv = window.TrotExpediente && window.TrotExpediente.REVIEW[x.review_status];
    if (x.review_status && ['confirmada', 'pendiente', 'en_espera', 'ofrecida'].indexOf(x.status) >= 0) {
      acts = '<a class="btn small' + (x.review_status === 'en_revision' ? '' : ' ghost') + '" href="#/inscripcion/' + x.id + '">' +
        (x.review_status === 'en_revision' ? '📋 Revisar expediente' : '📋 Ver expediente') + '</a>' +
        (x.status !== 'pendiente' ? '<button class="btn danger small" data-entry-act="remove" data-id="' + x.id + '">Retirar</button>' : '');
    } else if (x.status === 'pendiente') {
      acts = '<button class="btn small" data-entry-act="approve" data-id="' + x.id + '">Aprobar</button>' +
        '<button class="btn ghost small" data-entry-act="reject" data-id="' + x.id + '">Rechazar</button>';
    } else if (['confirmada', 'ofrecida', 'en_espera'].indexOf(x.status) >= 0) {
      acts = '<button class="btn danger small" data-entry-act="remove" data-id="' + x.id + '">Retirar</button>';
    }
    return '<div class="entry-row">' + (num ? '<div class="num">' + num + '</div>' : '') +
      '<div class="info"><strong>' + t.esc(x.display_name) + '</strong> ' +
      (x.status === 'pendiente' && rv ? '<span class="tag ' + rv.cls + '">' + rv.label + '</span>' : '<span class="tag ' + lab[1] + '">' + lab[0] + '</span>') +
      (x.status === 'confirmada' && x.seq ? ' <span class="tag">TA-' + String(x.seq).padStart(6, '0') + '</span>' : '') +
      (x.draw_group || x.draw_time ? ' <span class="tag sky">🗓️ ' + t.esc([x.draw_group, x.draw_time ? U().fmtDateTime(x.draw_time) : ''].filter(Boolean).join(' · ')) + '</span>' : '') +
      '<div class="muted small">' + t.esc([x.horse_name ? '🐴 ' + x.horse_name : '', x.team_members ? '👥 ' + x.team_members : ''].filter(Boolean).join(' · ')) + '</div>' +
      (x.notes ? '<div class="small">📝 ' + t.esc(x.notes) + '</div>' : '') +
      '<div class="muted small">Se inscribió el ' + t.esc(when) + (x.status === 'ofrecida' && x.offer_expires_at ? ' · plazo hasta ' + t.esc(U().fmtDateTime(x.offer_expires_at)) : '') + '</div>' +
      (log && log.length > 1 ? '<details><summary class="muted small" style="cursor:pointer">Historial</summary><ul class="entry-log">' + log.map(function (l) {
        return '<li>' + t.esc(U().fmtDateTime(l.created_at)) + ': ' + t.esc((ENTRY_LABEL[l.to_status] || [l.to_status])[0]) + (l.note ? ' · ' + t.esc(l.note) : '') + '</li>';
      }).join('') + '</ul></details>' : '') +
      (acts ? '<div class="btn-row">' + acts + '</div>' : '') + '</div>' +
      (t.waNumber(x.phone) ? '<a class="wa-btn" target="_blank" rel="noopener" href="' + t.esc(t.waUrl(x.phone)) + '" aria-label="WhatsApp">💬</a>' : '') +
      '</div>';
  }

  // ---------- Enrutador ----------
  window.TrotOrganizar = {
    route: async function (parts) {
      if (!parts.length) return viewHome();
      if (parts[0] === 'perfil') return viewOrganizerProfile();
      if (parts[0] === 'nuevo') return viewEventForm(null);
      var id = parts[0];
      if (parts[1] === 'editar') return viewEventForm(id);
      if (parts[1] === 'inscritos') return viewEntries(id, parts[2] || null);
      if (parts[1] === 'horarios' && parts[2]) return window.TrotExpediente.viewSchedule(id, parts[2]);
      if (parts[1] === 'grupo' && parts[2] === 'nuevo') return viewCategoryForm(id, null);
      if (parts[1] === 'grupo' && parts[2]) return viewCategoryForm(id, parts[2]);
      return viewManage(id);
    }
  };
})();
