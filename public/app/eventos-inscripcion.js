/* TrotApp · EVENTOS · Inscripción del competidor
 * Rutas (piden cuenta):
 *   #/evento/:id/inscribirme/:cupo   formulario de inscripción
 *   #/mis-eventos                    mis inscripciones, lugar en la espera, aceptar un lugar liberado, cancelar
 * Toda la lógica de cupos vive en la base (funciones ev_register, ev_cancel, ev_accept_offer).
 */
(function () {
  'use strict';

  function T() { return window.Trot; }
  function U() { return window.TrotEventos.util; }

  var ENTRY = {
    confirmada: { label: 'Confirmada', cls: 'green', ic: '✅' },
    pendiente: { label: 'Esperando aprobación', cls: 'amber', ic: '⏳' },
    en_espera: { label: 'En lista de espera', cls: 'amber', ic: '⏳' },
    ofrecida: { label: '¡Lugar ofrecido!', cls: 'sky', ic: '🎉' },
    cancelada: { label: 'Cancelada', cls: 'gray', ic: '✖️' },
    rechazada: { label: 'No aprobada', cls: 'red', ic: '✖️' },
    vencida: { label: 'Venció el plazo', cls: 'gray', ic: '⌛' },
    retirada: { label: 'Retirada por el organizador', cls: 'red', ic: '✖️' }
  };
  var ACTIVE = ['confirmada', 'pendiente', 'en_espera', 'ofrecida'];

  function timeLeft(ts) {
    var mins = Math.round((new Date(ts).getTime() - Date.now()) / 60000);
    if (mins <= 0) return 'venció';
    if (mins < 60) return 'quedan ' + mins + ' min';
    var h = Math.floor(mins / 60);
    return 'quedan ' + h + ' h' + (h < 6 && mins % 60 ? ' ' + (mins % 60) + ' min' : '');
  }

  // ---------- Formulario de inscripción ----------
  async function viewRegister(eventId, slotId) {
    var t = T(), seq = t.seq();
    t.loading();
    var data = await Promise.all([
      t.q(t.sb.from('ev_events').select('id, title, start_date, end_date, city, state, status, registration_closes_at, requirements, rules_path, ev_categories(*, ev_slots(*))').eq('id', eventId).maybeSingle()),
      t.q(t.sb.rpc('ev_slot_counts', { p_event: eventId })),
      t.loadHorses().catch(function () { return []; })
    ]);
    var e = data[0], counts = data[1] || [], horses = data[2] || [];
    var c = null, s = null;
    (e && e.ev_categories || []).forEach(function (cat) {
      (cat.ev_slots || []).forEach(function (sl) { if (sl.id === slotId) { c = cat; s = sl; } });
    });
    if (!e || !s) {
      t.shell({ seq: seq, back: '#/evento/' + eventId, title: 'Inscripción', nav: 'events' }, '<div class="card empty">Este grupo ya no existe.</div>');
      return;
    }
    var k = counts.filter(function (x) { return x.slot_id === slotId; })[0] || { occupied: 0, waiting: 0 };
    var full = k.occupied >= s.capacity || k.waiting > 0;
    var p = t.state.profile || {};
    var team = c.entry_type === 'equipo';
    var reqs = c.doc_requirements || [];
    var needsDocs = reqs.length > 0 || c.payment_mode === 'comprobante';
    var myId = t.uid();

    var html = '<div class="ev-card-disc">' + t.esc(e.title) + '</div>' +
      '<h1 style="margin:4px 0">' + t.esc(c.name + (c.ev_slots.length > 1 ? ' · ' + s.name : '')) + '</h1>' +
      '<div class="muted">' + t.esc(U().dateRange(e.start_date, e.end_date) + ' · ' + e.city + ', ' + e.state) + '</div>' +
      '<div class="kv" style="margin-top:14px">' +
      '<div><b>Inscripción</b><span>' + t.esc(U().money(c.price, c.currency)) + '</span></div>' +
      '<div><b>Lugares</b><span>' + k.occupied + ' de ' + s.capacity + (k.waiting ? ' · ' + k.waiting + ' en espera' : '') + '</span></div></div>' +
      (needsDocs ? '<div class="section card"><h2>📋 Lo que vas a necesitar</h2>' +
        '<p class="small muted" style="margin-top:0">Primero apartas tu lugar; luego subes todo desde tu celular y el organizador lo revisa. Te avisamos aquí cuando quede confirmado.</p><ul class="small" style="margin:0;padding-left:18px">' +
        reqs.map(function (r) { return '<li>' + t.esc(r.label + (r.min > 1 ? ' (' + r.min + ')' : '')) + (r.hint ? ' <span class="muted">· ' + t.esc(r.hint) + '</span>' : '') + '</li>'; }).join('') +
        (c.payment_mode === 'comprobante' ? '<li>🧾 Comprobante de pago de ' + t.esc(U().money(c.price, c.currency)) + '</li>' : '') + '</ul></div>' : '') +
      (full ? '<div class="notice warn" style="margin-top:12px">Este cupo está lleno. Si te inscribes entras a la <b>lista de espera</b> en orden de llegada; si alguien cancela, te avisamos y tienes ' + c.offer_hours + ' h para aceptar el lugar.</div>'
        : c.approval_mode === 'manual' && !needsDocs ? '<div class="notice warn" style="margin-top:12px">El organizador revisa cada solicitud. Tu lugar queda apartado mientras decide.</div>' : '') +
      (c.requirements || e.requirements ? '<div class="section card"><h2>Requisitos</h2>' +
        (c.requirements ? '<p class="small pre">' + t.esc(c.requirements) + '</p>' : '') +
        (e.requirements ? '<p class="small pre">' + t.esc(e.requirements) + '</p>' : '') +
        (e.rules_path ? '<a class="small" target="_blank" rel="noopener" href="' + t.esc(U().mediaUrl(e.rules_path)) + '">📄 Ver reglamento</a>' : '') + '</div>' : '') +
      '<form id="regForm" class="section"><div id="regErr"></div>' +
      '<div class="field"><label>' + (team ? 'Nombre del capitán del equipo' : 'Tu nombre como aparecerá en la lista') + '</label><input name="display_name" required maxlength="100" value="' + t.esc(p.full_name || '') + '"></div>' +
      '<div class="field"><label>WhatsApp <span class="opt">solo lo ve el organizador</span></label><input name="phone" type="tel" maxlength="30" value="' + t.esc(p.phone || '') + '" placeholder="Ej. 477 123 4567"></div>' +
      (team ? '<div class="field"><label>Integrantes del equipo' + (c.team_size ? ' (' + c.team_size + ')' : '') + '</label><textarea name="team_members" required maxlength="500" placeholder="Nombres de tus compañeros"></textarea></div>' : '') +
      '<div class="field"><label>Caballo ' + (needsDocs ? '' : '<span class="opt">opcional</span>') + '</label><select name="horse" id="horseSel"' + (needsDocs ? ' required' : '') + '>' +
      '<option value="">' + (needsDocs ? 'Elige el caballo…' : 'Sin especificar') + '</option>' +
      horses.map(function (h) { return '<option value="' + t.esc(h.id) + '">🐴 ' + t.esc(h.name) + (h.owner_id !== myId ? ' (de otro dueño)' : '') + '</option>'; }).join('') +
      '<option value="_otro">Otro (escribir nombre)</option></select>' +
      (needsDocs ? '<small class="muted">Si el caballo está en TrotApp y no es tuyo, a su dueño también le llegan los avisos.</small>' : '') + '</div>' +
      '<div class="field hidden" id="horseNameF"><label>Nombre del caballo</label><input name="horse_name" maxlength="80"></div>' +
      (needsDocs ? '<div class="hidden" id="ownerF"><div class="grid2"><div class="field"><label>Dueño del caballo <span class="opt">si no eres tú</span></label><input name="owner_name" maxlength="100"></div>' +
        '<div class="field"><label>WhatsApp del dueño <span class="opt">opcional</span></label><input name="owner_phone" type="tel" maxlength="30"></div></div></div>' : '') +
      '<div class="field"><label>Notas para el organizador <span class="opt">opcional</span></label><textarea name="notes" maxlength="500"></textarea></div>' +
      '<label class="check-row" style="margin-bottom:16px;align-items:flex-start"><input type="checkbox" name="ok" required> <span>Cumplo con los requisitos y acepto el reglamento del evento.</span></label>' +
      '<button class="btn block" type="submit">' + (full ? 'Entrar a la lista de espera' : needsDocs ? 'Apartar lugar y subir documentos' : c.approval_mode === 'manual' ? 'Enviar solicitud' : 'Confirmar inscripción') + '</button>' +
      (Number(c.price) && c.payment_mode !== 'comprobante' ? '<p class="muted small" style="text-align:center;margin-top:8px">El pago se hace directo con el organizador.</p>' : '') +
      '</form>';
    t.shell({ seq: seq, back: '#/evento/' + eventId, title: 'Inscripción', nav: 'events' }, html);

    document.getElementById('horseSel').onchange = function () {
      var v = this.value;
      document.getElementById('horseNameF').classList.toggle('hidden', v !== '_otro');
      var of = document.getElementById('ownerF');
      // Datos del dueño solo si el caballo no está en TrotApp (si está, el dueño ya recibe los avisos)
      if (of) of.classList.toggle('hidden', v !== '_otro');
      document.querySelector('[name=horse_name]').required = needsDocs && v === '_otro';
    };
    document.getElementById('regForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var d = t.formData(ev.target), btn = ev.target.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        var r = await t.q(t.sb.rpc('ev_register', {
          p_slot: slotId,
          p_display_name: d.display_name,
          p_phone: t.nul(d.phone),
          p_horse_id: d.horse && d.horse !== '_otro' ? d.horse : null,
          p_horse_name: d.horse === '_otro' ? t.nul(d.horse_name) : null,
          p_team_members: t.nul(d.team_members),
          p_notes: t.nul(d.notes)
        }));
        r = Array.isArray(r) ? r[0] : r;
        // Guardar el WhatsApp en el perfil si no lo tenía (para la próxima vez)
        if (d.phone && !p.phone && p.id) {
          t.sb.from('profiles').update({ phone: d.phone }).eq('id', p.id).then(function () { p.phone = d.phone; });
        }
        if (needsDocs && (t.nul(d.owner_name) || t.nul(d.owner_phone))) {
          try { await t.q(t.sb.rpc('ev_set_entry_owner', { p_entry: r.entry_id, p_owner_name: t.nul(d.owner_name), p_owner_phone: t.nul(d.owner_phone) })); } catch (er2) { /* no es grave */ }
        }
        if (needsDocs) {
          history.replaceState(null, '', '#/evento/' + e.id);
          t.toast(r.status === 'en_espera' ? 'Estás en la lista de espera' : 'Lugar apartado. Ahora sube tus documentos');
          t.go('/inscripcion/' + r.entry_id);
          return;
        }
        showResult(e, c, s, r);
      } catch (er) {
        var el = document.getElementById('regErr');
        el.innerHTML = '<div class="error">' + t.esc(t.errMsg(er)) + '</div>';
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        btn.disabled = false; btn.textContent = 'Intentar de nuevo';
      }
    };
  }

  function showResult(e, c, s, r) {
    var t = T();
    var msg = {
      confirmada: ['✅', '¡Estás inscrito!', 'Tu lugar en ' + c.name + ' (' + s.name + ') está confirmado.'],
      pendiente: ['⏳', 'Solicitud enviada', 'Tu lugar queda apartado. Te avisaremos cuando el organizador la revise.'],
      en_espera: ['📋', 'Estás en la lista de espera', 'Tu lugar en la lista: ' + r.wait_position + '. Si alguien cancela te avisamos aquí en TrotApp y tendrás ' + c.offer_hours + ' h para aceptar.']
    }[r.status] || ['✅', 'Listo', ''];
    // Que el enlace ya no sea el del formulario: si recarga, ve la ficha con su lugar
    history.replaceState(null, '', '#/evento/' + e.id);
    t.shell({ seq: t.seq(), back: '#/evento/' + e.id, title: 'Inscripción', nav: 'events' },
      '<div class="card empty ev-result"><div class="big">' + msg[0] + '</div><h2>' + t.esc(msg[1]) + '</h2><p>' + t.esc(msg[2]) + '</p>' +
      '<div class="btn-row" style="justify-content:center"><a class="btn" href="#/mis-eventos">Mis inscripciones</a><a class="btn ghost" href="#/evento/' + e.id + '">Volver al evento</a></div></div>');
  }

  // ---------- Mis inscripciones ----------
  // ev_my_inscriptions incluye las de mis caballos que inscribió otra persona; si aún no se corre el SQL nuevo, usa la anterior
  var hasNew = true;
  async function myList() {
    var t = T();
    if (hasNew) {
      var r = await t.sb.rpc('ev_my_inscriptions');
      if (!r.error) return r.data || [];
      hasNew = false;
    }
    return (await t.q(t.sb.rpc('ev_my_entries'))).map(function (x) { x.mine = true; return x; });
  }
  async function viewMine() {
    var t = T(), seq = t.seq();
    t.loading();
    var list = await myList();
    // Si alguna oferta ya venció, actualizarla antes de mostrarla
    var stale = list.filter(function (x) { return x.status === 'ofrecida' && new Date(x.offer_expires_at).getTime() <= Date.now(); });
    if (stale.length) {
      var ids = stale.map(function (x) { return x.event_id; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
      await Promise.all(ids.map(function (id) { return t.sb.rpc('ev_expire_offers', { p_event: id }); }));
      list = await myList();
    }
    var active = list.filter(function (x) { return ACTIVE.indexOf(x.status) >= 0 && x.end_date >= t.today() && x.event_status !== 'cancelado'; });
    var past = list.filter(function (x) { return active.indexOf(x) < 0; });
    active.sort(function (a, b) { return (a.status === 'ofrecida' ? -1 : 0) - (b.status === 'ofrecida' ? -1 : 0) || (a.start_date < b.start_date ? -1 : 1); });

    var html = '<div class="section-head"><h1 style="margin:0">Mis inscripciones</h1><a class="btn small ghost" href="#/eventos">Ver eventos</a></div>';
    if (!list.length) {
      html += '<div class="card empty"><div class="big">🏆</div><p>Aún no te inscribes a ningún evento.</p><a class="btn" href="#/eventos">Descubrir eventos</a></div>';
    }
    if (active.length) html += '<div class="list">' + active.map(entryCard).join('') + '</div>';
    if (past.length) html += '<div class="section"><h2>Historial</h2><div class="list">' + past.map(entryCard).join('') + '</div></div>';
    t.shell({ seq: seq, back: '#/eventos', title: 'Mis inscripciones', nav: 'events' }, html);

    document.querySelectorAll('[data-act]').forEach(function (b) {
      b.onclick = async function () {
        var act = b.getAttribute('data-act'), id = b.getAttribute('data-id');
        if (act === 'cancel' && !confirm('¿Cancelar tu inscripción? Tu lugar pasará a la siguiente persona de la lista de espera.')) return;
        if (act === 'decline' && !confirm('¿Rechazar el lugar? Pasará a la siguiente persona de la lista.')) return;
        b.disabled = true;
        try {
          if (act === 'accept') {
            var st = await t.q(t.sb.rpc('ev_accept_offer', { p_entry: id }));
            t.toast(st === 'pendiente' ? 'Aceptado. Falta la aprobación del organizador' : '¡Lugar confirmado!');
          } else {
            await t.q(t.sb.rpc('ev_cancel', { p_entry: id }));
            t.toast(act === 'decline' ? 'Lugar rechazado' : 'Inscripción cancelada');
          }
        } catch (er) { alert(t.errMsg(er)); }
        viewMine();
      };
    });
  }
  function entryCard(x) {
    var t = T(), st = ENTRY[x.status] || ENTRY.confirmada;
    var active = ACTIVE.indexOf(x.status) >= 0 && x.end_date >= t.today() && x.event_status !== 'cancelado';
    var url = U().mediaUrl(x.poster_path);
    var rv = window.TrotExpediente && window.TrotExpediente.REVIEW[x.review_status];
    var html = '<div class="card ev-entry' + (x.status === 'ofrecida' && active ? ' offer' : '') + '">' +
      '<a class="horse-row" href="' + (hasNew ? '#/inscripcion/' + x.entry_id : '#/evento/' + x.event_id) + '">' +
      '<div class="avatar ev-thumb">' + (url ? '<img src="' + t.esc(url) + '" alt="">' : '🏆') + '</div>' +
      '<div class="info"><strong>' + t.esc(x.event_title) + '</strong>' +
      '<div class="sub">' + t.esc(U().dateRange(x.start_date, x.end_date) + ' · ' + x.city) + '</div>' +
      '<div class="sub">' + t.esc(x.category_name + ' · ' + x.slot_name + (x.horse_name ? ' · 🐴 ' + x.horse_name : '')) + '</div></div><span class="chev">›</span></a>' +
      (x.mine === false ? '<div class="sub">👤 Tu caballo · lo inscribió ' + t.esc(x.display_name) + '</div>' : '') +
      '<div class="badges">' +
      (x.status === 'pendiente' && rv ? '<span class="tag ' + rv.cls + '">' + rv.ic + ' ' + rv.label + '</span>' : '<span class="tag ' + st.cls + '">' + st.ic + ' ' + st.label + '</span>') +
      (x.folio ? '<span class="tag">🎟️ ' + t.esc(x.folio) + '</span>' : '') +
      (x.draw_group || x.draw_time ? '<span class="tag sky">🗓️ ' + t.esc([x.draw_group, x.draw_time ? U().fmtDateTime(x.draw_time) : ''].filter(Boolean).join(' · ')) + '</span>' : '') +
      (x.status === 'en_espera' ? '<span class="tag">Lugar ' + x.wait_position + ' en la espera</span>' : '') +
      (x.event_status === 'cancelado' ? '<span class="tag red">Evento cancelado</span>' : '') + '</div>';
    if (active && x.mine !== false && x.status === 'pendiente' && (x.review_status === 'falta_documentos' || x.review_status === 'corregir')) {
      html += '<div class="btn-row" style="margin-top:10px"><a class="btn small" href="#/inscripcion/' + x.entry_id + '">' + (x.review_status === 'corregir' ? 'Corregir' : 'Subir documentos') + '</a>' +
        '<button class="btn ghost small" data-act="cancel" data-id="' + x.entry_id + '">Cancelar</button></div>';
      return html + '</div>';
    }
    if (x.mine === false) return html + '</div>';
    if (active && x.status === 'ofrecida') {
      html += '<p class="small" style="margin:10px 0 8px">Se liberó un lugar para ti. Acéptalo antes del <b>' + t.esc(U().fmtDateTime(x.offer_expires_at)) + '</b> (' + timeLeft(x.offer_expires_at) + ').</p>' +
        '<div class="btn-row"><button class="btn small" data-act="accept" data-id="' + x.entry_id + '">Aceptar lugar</button>' +
        '<button class="btn ghost small" data-act="decline" data-id="' + x.entry_id + '">No puedo ir</button></div>';
    } else if (active) {
      html += '<div class="btn-row" style="margin-top:10px"><button class="btn danger small" data-act="cancel" data-id="' + x.entry_id + '">Cancelar inscripción</button></div>';
    }
    return html + '</div>';
  }

  window.TrotInscripcion = { viewRegister: viewRegister, viewMine: viewMine, ENTRY: ENTRY };
})();
