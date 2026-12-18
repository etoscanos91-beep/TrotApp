/* TrotApp · EVENTOS · Expediente de una inscripción y horarios
 * Rutas (piden cuenta):
 *   #/inscripcion/:id                       expediente: requisitos, fotos, comprobante, revisión, folio y horario.
 *                                           Lo ven quien inscribió, el dueño del caballo y el organizador (cada quien con sus botones).
 *   #/organizar/:evento/horarios/:grupo     el organizador asigna grupo, hora y orden y publica los horarios
 * Toda la lógica vive en la base: ev_add_doc, ev_remove_doc, ev_submit_entry, ev_request_changes, ev_review_entry,
 * ev_set_draw, ev_publish_schedule (ver supabase/migrations/20261224000000_eventos_expediente.sql).
 */
(function () {
  'use strict';

  var BUCKET = 'event-entry-docs';
  function T() { return window.Trot; }
  function U() { return window.TrotEventos.util; }

  // Requisitos que el organizador puede agregar con un toque
  var PRESETS = [
    { key: 'registro', label: 'Foto del registro del caballo', min: 1, hint: 'Que se lea completo el número de registro' },
    { key: 'fotos_caballo', label: 'Fotos del caballo', min: 4, hint: 'Frente, atrás, lado izquierdo y lado derecho' },
    { key: 'ine_jinete', label: 'Identificación del jinete', min: 1, hint: 'INE o credencial de la federación' },
    { key: 'certificado_salud', label: 'Certificado de salud o Coggins', min: 1, hint: 'Vigente a la fecha del evento' },
    { key: 'carta_responsiva', label: 'Carta responsiva firmada', min: 1, hint: '' }
  ];

  var REVIEW = {
    falta_documentos: { label: 'Falta completar documentos', cls: 'amber', ic: '📋' },
    en_revision: { label: 'En revisión del organizador', cls: 'sky', ic: '⏳' },
    corregir: { label: 'Hay que corregir algo', cls: 'red', ic: '⚠️' },
    aprobada: { label: 'Aprobada', cls: 'green', ic: '✅' }
  };

  // ---------- Archivos ----------
  async function signedUrls(paths) {
    var urls = {};
    if (!paths.length) return urls;
    var r = await T().sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
    (r.data || []).forEach(function (x) { if (x.signedUrl) urls[x.path] = x.signedUrl; });
    return urls;
  }
  // Sube a event-entry-docs/<evento>/<inscripción>/<archivo> y lo registra en el expediente
  async function uploadDoc(d, key, file) {
    var t = T();
    var isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf && !/^image\//.test(file.type || '') && !/\.(hei[cf])$/i.test(file.name)) throw new Error('Sube una foto o un PDF.');
    var blob = file, type = isPdf ? 'application/pdf' : (file.type || 'image/heic'), ext = (file.name.split('.').pop() || 'jpg').toLowerCase().slice(0, 5);
    if (/^image\/(jpeg|png|webp)$/.test(type)) {
      try { blob = await t.resizeImage(file, 2000, 0.88); type = 'image/jpeg'; ext = 'jpg'; } catch (e) { blob = file; }
    }
    if (blob.size > 10 * 1048576) throw new Error('El archivo pesa más de 10 MB. Prueba con una foto más ligera.');
    var rand = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
    var path = d.event_id + '/' + d.entry_id + '/' + rand + '.' + ext;
    var up = await t.sb.storage.from(BUCKET).upload(path, blob, { contentType: type });
    if (up.error) throw up.error;
    try {
      await t.q(t.sb.rpc('ev_add_doc', { p_entry: d.entry_id, p_key: key, p_path: path, p_name: file.name, p_mime: type }));
    } catch (er) {
      t.sb.storage.from(BUCKET).remove([path]);
      throw er;
    }
  }

  // ---------- Pasos ----------
  function steps(d) {
    var done = {
      lugar: ['pendiente', 'confirmada'].indexOf(d.status) >= 0,
      docs: d.review_status === 'en_revision' || d.review_status === 'aprobada' || d.status === 'confirmada',
      ok: d.status === 'confirmada',
      hora: d.status === 'confirmada' && d.schedule_published
    };
    var list = [
      ['Lugar apartado', done.lugar],
      [d.payment_mode === 'comprobante' ? 'Documentos y pago' : 'Documentos', done.docs],
      ['Inscripción confirmada', done.ok],
      ['Grupo y horario', done.hora]
    ];
    var current = list.findIndex(function (s) { return !s[1]; });
    return '<ol class="xp-steps">' + list.map(function (s, i) {
      return '<li class="' + (s[1] ? 'done' : i === current ? 'now' : '') + '"><span>' + (s[1] ? '✓' : i + 1) + '</span>' + T().esc(s[0]) + '</li>';
    }).join('') + '</ol>';
  }

  function thumb(doc, url, canDelete, reviewer) {
    var t = T(), isPdf = /pdf/.test(doc.mime || '') || /\.pdf$/i.test(doc.path);
    var cls = doc.state === 'rechazado' ? ' bad' : doc.state === 'ok' ? ' ok' : '';
    return '<div class="xp-file' + cls + '">' +
      '<a href="' + t.esc(url || '#') + '" target="_blank" rel="noopener">' +
      (isPdf || !url ? '<div class="xp-pdf">📄<small>' + t.esc((doc.file_name || 'Archivo').slice(0, 18)) + '</small></div>' : '<img src="' + t.esc(url) + '" alt="" loading="lazy">') + '</a>' +
      (doc.state === 'rechazado' ? '<div class="xp-flag">No sirve</div>' : doc.state === 'ok' ? '<div class="xp-flag ok">✓</div>' : '') +
      (canDelete ? '<button type="button" class="xp-del" data-del="' + doc.id + '" aria-label="Quitar">✕</button>' : '') +
      (reviewer ? '<label class="xp-pick"><input type="checkbox" data-bad="' + doc.id + '"> No sirve</label>' : '') +
      '</div>';
  }

  // ---------- Expediente ----------
  async function viewEntry(id) {
    var t = T(), seq = t.seq();
    t.loading();
    var rows = await t.q(t.sb.rpc('ev_entry_detail', { p_entry: id }));
    var d = rows && rows[0];
    if (!d) {
      t.shell({ seq: seq, back: '#/mis-eventos', title: 'Inscripción', nav: 'events' }, '<div class="card empty">No encontramos esta inscripción o no tienes acceso.</div>');
      return;
    }
    var docs = await t.q(t.sb.from('ev_entry_docs').select('*').eq('entry_id', id).order('created_at'));
    var urls = await signedUrls(docs.map(function (x) { return x.path; }));
    var organizer = !d.mine && !d.is_horse_owner;
    var reviewer = organizer && d.status === 'pendiente' && d.review_status !== 'aprobada';
    var reqs = (d.doc_requirements || []).slice();
    if (d.payment_mode === 'comprobante') reqs.push({ key: 'pago', label: 'Comprobante de pago', min: 1, hint: '', pay: true });
    var byKey = {};
    docs.forEach(function (x) { (byKey[x.req_key] = byKey[x.req_key] || []).push(x); });
    var missing = reqs.filter(function (r) {
      return (byKey[r.key] || []).filter(function (x) { return x.state !== 'rechazado'; }).length < r.min;
    });
    var rs = REVIEW[d.review_status];
    var back = organizer ? '#/organizar/' + d.event_id + '/inscritos/' + d.category_id : '#/mis-eventos';

    var html = '<div class="ev-card-disc">' + t.esc(d.event_title) + '</div>' +
      '<h1 style="margin:4px 0">' + t.esc(d.horse_name ? '🐴 ' + d.horse_name : d.display_name) + '</h1>' +
      '<div class="muted">' + t.esc(d.category_name + (d.slot_name && d.slot_name !== 'General' ? ' · ' + d.slot_name : '') + ' · ' + U().dateRange(d.start_date, d.end_date) + ' · ' + d.city) + '</div>' +
      '<div class="badges" style="margin-top:8px">' +
      (d.status === 'confirmada' ? '<span class="tag green">✅ Inscrito · Folio ' + t.esc(d.folio) + '</span>'
        : d.status === 'en_espera' ? '<span class="tag amber">⏳ Lugar ' + d.wait_position + ' en la lista de espera</span>'
        : d.status === 'ofrecida' ? '<span class="tag sky">🎉 Tienes un lugar ofrecido</span>'
        : ['cancelada', 'rechazada', 'vencida', 'retirada'].indexOf(d.status) >= 0 ? '<span class="tag red">' + t.esc((window.TrotInscripcion.ENTRY[d.status] || {}).label || d.status) + '</span>'
        : rs ? '<span class="tag ' + rs.cls + '">' + rs.ic + ' ' + rs.label + '</span>' : '<span class="tag amber">⏳ Esperando aprobación</span>') +
      '</div>';

    if (d.is_horse_owner && !d.mine) {
      html += '<div class="notice" style="margin-top:12px">👤 Es tu caballo. Lo inscribió <b>' + t.esc(d.display_name) + '</b>. Aquí ves todo lo que pasa con la inscripción y te llegan los mismos avisos.</div>';
    }
    if (d.review_status) html += steps(d);

    // Confirmada: constancia
    if (d.status === 'confirmada') {
      html += '<div class="card xp-proof" id="proof"><div class="xp-proof-head"><span class="big">🎟️</span><div><strong>Constancia de inscripción</strong>' +
        '<div class="muted small">Muéstrala si te la piden en el evento</div></div></div>' +
        '<div class="kv">' +
        '<div><b>Folio</b><span class="xp-folio">' + t.esc(d.folio) + '</span></div>' +
        '<div><b>Confirmada</b><span>' + t.esc(U().fmtDateTime(d.confirmed_at)) + '</span></div>' +
        '<div class="full"><b>Evento</b><span>' + t.esc(d.event_title + ' · ' + d.category_name) + '</span></div>' +
        '<div><b>Caballo</b><span>' + t.esc(d.horse_name || '—') + '</span></div>' +
        '<div><b>Inscrito por</b><span>' + t.esc(d.display_name) + '</span></div>' +
        (Number(d.amount) ? '<div><b>Entrada</b><span>' + t.esc(U().money(d.amount, d.currency)) + '</span></div>' +
          '<div><b>Pago</b><span>' + (d.payment_status === 'pagado' ? '✅ Pagado' : 'Directo con el organizador') + '</span></div>' : '') +
        '</div><div class="btn-row" style="margin-top:12px"><button class="btn ghost small" id="printProof">🖨️ Imprimir o guardar PDF</button></div></div>';
    }

    // Horario
    if (d.status === 'confirmada' && (d.schedule_published || organizer) && (d.draw_group || d.draw_time)) {
      html += '<div class="section card xp-draw"><h2>🗓️ Tu grupo y horario</h2>' + (organizer && !d.schedule_published ? '<p class="muted small">Aún no lo publicas: el participante todavía no lo ve.</p>' : '') +
        '<div class="kv">' +
        (d.draw_group ? '<div><b>Grupo</b><span>' + t.esc(d.draw_group) + '</span></div>' : '') +
        (d.draw_order ? '<div><b>Orden de salida</b><span>' + d.draw_order + '</span></div>' : '') +
        (d.draw_time ? '<div class="full"><b>Día y hora</b><span>🕘 ' + t.esc(fmtLong(d.draw_time)) + '</span></div>' : '') +
        (d.draw_note ? '<div class="full"><b>Indicaciones</b><span>' + t.esc(d.draw_note) + '</span></div>' : '') +
        '</div></div>';
    } else if (d.status === 'confirmada' && !organizer) {
      html += '<div class="section card muted small">🗓️ Cuando el organizador publique los grupos y horarios te llegará un aviso y los verás aquí.</div>';
    }

    // Corrección pedida
    if (d.review_status === 'corregir' && d.review_note) {
      html += '<div class="error" style="margin-top:14px"><b>El organizador pide:</b> ' + t.esc(d.review_note) + '</div>';
    }
    if (d.status === 'en_espera' && d.review_status) {
      html += '<div class="notice warn" style="margin-top:14px">Estás en la lista de espera. Puedes ir subiendo tus documentos; los mandas a revisión cuando se libere tu lugar.</div>';
    }

    // Requisitos y archivos
    if (reqs.length) {
      html += '<div class="section"><div class="section-head"><h2>📋 Requisitos</h2>' +
        (d.editable ? '<span class="muted small">' + (missing.length ? 'Faltan ' + missing.length : 'Todo listo') + '</span>' : '') + '</div>' +
        '<div id="xpErr"></div><div class="list">' + reqs.map(function (r) {
          var files = byKey[r.key] || [];
          var good = files.filter(function (x) { return x.state !== 'rechazado'; }).length;
          var complete = good >= r.min;
          return '<div class="card xp-req' + (complete ? ' complete' : '') + '">' +
            '<div class="ev-top"><strong>' + (r.pay ? '🧾 ' : '') + t.esc(r.label) + (r.min > 1 ? ' (' + r.min + ')' : '') + '</strong>' +
            '<span class="tag ' + (complete ? 'green' : 'amber') + '">' + (complete ? '✓ ' : '') + good + ' de ' + r.min + '</span></div>' +
            (r.hint ? '<div class="muted small">' + t.esc(r.hint) + '</div>' : '') +
            (r.pay ? '<div class="xp-pay"><div><b>Monto:</b> ' + t.esc(U().money(d.amount || d.price, d.currency)) + '</div>' +
              (d.payment_instructions ? '<div class="pre small">' + t.esc(d.payment_instructions) + '</div>' : '') + '</div>' : '') +
            '<div class="xp-files">' + files.map(function (x) { return thumb(x, urls[x.path], d.editable, reviewer); }).join('') +
            (d.editable ? '<label class="xp-add">📷<span>Agregar</span><input type="file" accept="image/*,application/pdf" ' + (r.min > 1 ? 'multiple ' : '') + 'data-key="' + t.esc(r.key) + '" hidden></label>' : '') +
            '</div></div>';
        }).join('') + '</div></div>';
    }

    // Acciones de quien inscribió
    if (d.mine && d.editable && d.status === 'pendiente') {
      html += '<button class="btn block" id="submitXp"' + (missing.length ? ' disabled' : '') + '>' +
        (d.review_status === 'corregir' ? 'Mandar correcciones al organizador' : 'Enviar a revisión') + '</button>' +
        (missing.length ? '<p class="muted small" style="text-align:center">Falta: ' + t.esc(missing.map(function (r) { return r.label; }).join(', ')) + '</p>' : '');
    } else if (d.review_status === 'en_revision' && !organizer) {
      html += '<div class="notice" style="margin-top:12px">⏳ El organizador está revisando tus documentos' + (d.submitted_at ? ' (los mandaste el ' + t.esc(U().fmtDateTime(d.submitted_at)) + ')' : '') + '. Te avisamos aquí en cuanto responda.</div>';
    }

    // Organizador: revisar
    if (reviewer) {
      html += '<div class="section card"><h2>Revisión</h2>' +
        '<div class="kv"><div><b>Participante</b><span>' + t.esc(d.display_name) + '</span></div>' +
        (d.phone ? '<div><b>WhatsApp</b><span>' + t.esc(d.phone) + '</span></div>' : '') +
        (d.horse_owner_name ? '<div class="full"><b>Dueño del caballo</b><span>' + t.esc(d.horse_owner_name) + ' (en TrotApp, recibe los avisos)</span></div>' : '') +
        (d.owner_name || d.owner_phone ? '<div class="full"><b>Dueño del caballo</b><span>' + t.esc([d.owner_name, d.owner_phone].filter(Boolean).join(' · ')) + '</span></div>' : '') +
        '</div>' +
        (d.review_status === 'falta_documentos' ? '<p class="small muted">Todavía no te manda el expediente completo. Si ya lo verificaste por otro medio (por ejemplo, pagó en efectivo en la oficina) puedes aprobarlo de todos modos.</p>' : '') +
        (d.review_status === 'corregir' ? '<p class="small muted">Ya le pediste correcciones. Te avisamos cuando las mande.</p>' : '') +
        '<div class="field"><label>Mensaje para el participante <span class="opt">obligatorio si pides corrección</span></label><textarea id="revNote" maxlength="1000" placeholder="Ej. La foto del registro sale borrosa, súbela otra vez"></textarea></div>' +
        '<p class="muted small">Para pedir que cambie un archivo, marca “No sirve” en ese archivo.</p>' +
        '<div class="btn-row"><button class="btn" id="approveXp">✅ Aprobar inscripción</button>' +
        '<button class="btn ghost" id="changesXp">Pedir corrección</button>' +
        '<button class="btn danger small" id="rejectXp">Rechazar</button></div>' +
        (d.payment_mode === 'comprobante' ? '<p class="muted small" style="margin-bottom:0">Al aprobar, el pago queda marcado como recibido. Revisa en tu banco que el depósito sí llegó.</p>' : '') +
        '</div>';
    }

    // Contacto con el organizador
    if (!organizer && t.waNumber(d.contact_phone)) {
      html += '<div class="section"><a class="btn ghost small" target="_blank" rel="noopener" href="' +
        t.esc(t.waUrl(d.contact_phone, 'Hola, tengo una duda sobre mi inscripción en ' + d.event_title + (d.horse_name ? ' (caballo ' + d.horse_name + ')' : '') + (d.folio ? ', folio ' + d.folio : '') + '.')) +
        '">💬 Escribir al organizador</a></div>';
    }
    html += '<div class="section"><a class="btn ghost small" href="#/evento/' + d.event_id + '">Ver el evento</a></div>';

    t.shell({ seq: seq, back: back, title: 'Inscripción', nav: 'events' }, html);
    bindEntry(d, reviewer);
  }

  function fmtLong(ts) {
    return new Date(ts).toLocaleString('es-MX', { timeZone: U().TZ, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  }
  function err(e) {
    var el = document.getElementById('xpErr') || document.querySelector('main .wrap');
    if (el) { el.innerHTML = '<div class="error">' + T().esc(T().errMsg(e)) + '</div>'; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    else alert(T().errMsg(e));
  }

  function bindEntry(d, reviewer) {
    var t = T();
    var pr = document.getElementById('printProof');
    if (pr) pr.onclick = function () { document.body.classList.add('print-proof'); window.print(); setTimeout(function () { document.body.classList.remove('print-proof'); }, 500); };

    document.querySelectorAll('input[type=file][data-key]').forEach(function (inp) {
      inp.onchange = async function () {
        var files = Array.prototype.slice.call(inp.files || []);
        if (!files.length) return;
        var box = inp.closest('.xp-add');
        box.classList.add('busy'); box.querySelector('span').textContent = 'Subiendo…';
        try {
          for (var i = 0; i < files.length; i++) await uploadDoc(d, inp.getAttribute('data-key'), files[i]);
          t.toast(files.length > 1 ? files.length + ' archivos subidos' : 'Archivo subido');
          viewEntry(d.entry_id);
        } catch (e) { err(e); box.classList.remove('busy'); box.querySelector('span').textContent = 'Agregar'; }
      };
    });
    document.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = async function (ev) {
        ev.preventDefault();
        if (!confirm('¿Quitar este archivo?')) return;
        b.disabled = true;
        try {
          var path = await t.q(t.sb.rpc('ev_remove_doc', { p_doc: b.getAttribute('data-del') }));
          if (path) await t.sb.storage.from(BUCKET).remove([path]);
          viewEntry(d.entry_id);
        } catch (e) { err(e); b.disabled = false; }
      };
    });
    var sub = document.getElementById('submitXp');
    if (sub) sub.onclick = async function () {
      sub.disabled = true; sub.textContent = 'Enviando…';
      try {
        await t.q(t.sb.rpc('ev_submit_entry', { p_entry: d.entry_id }));
        t.toast('Listo: el organizador ya tiene tu expediente');
        viewEntry(d.entry_id);
      } catch (e) { err(e); sub.disabled = false; sub.textContent = 'Intentar de nuevo'; }
    };
    if (!reviewer) return;
    var note = function () { return (document.getElementById('revNote').value || '').trim(); };
    document.getElementById('approveXp').onclick = async function () {
      if (!confirm('¿Aprobar la inscripción' + (d.horse_name ? ' de ' + d.horse_name : '') + '? Le llegará la confirmación con su folio' + (d.horse_owner_name ? ' a quien inscribió y al dueño del caballo.' : '.'))) return;
      try {
        await t.q(t.sb.rpc('ev_review_entry', { p_entry: d.entry_id, p_approve: true, p_note: note() || null }));
        t.toast('Inscripción confirmada');
        viewEntry(d.entry_id);
      } catch (e) { err(e); }
    };
    document.getElementById('changesXp').onclick = async function () {
      var bad = Array.prototype.map.call(document.querySelectorAll('[data-bad]:checked'), function (c) { return c.getAttribute('data-bad'); });
      if (!note() && !bad.length) { err(new Error('Escribe qué hay que corregir o marca los archivos que no sirven.')); return; }
      try {
        await t.q(t.sb.rpc('ev_request_changes', { p_entry: d.entry_id, p_note: note() || null, p_bad_docs: bad }));
        t.toast('Le avisamos que corrija');
        viewEntry(d.entry_id);
      } catch (e) { err(e); }
    };
    document.getElementById('rejectXp').onclick = async function () {
      if (!note()) { err(new Error('Escribe el motivo del rechazo en el mensaje.')); return; }
      if (!confirm('¿Rechazar la inscripción? Su lugar pasará al siguiente de la lista de espera.')) return;
      try {
        await t.q(t.sb.rpc('ev_review_entry', { p_entry: d.entry_id, p_approve: false, p_note: note() }));
        t.toast('Inscripción rechazada');
        t.go('/organizar/' + d.event_id + '/inscritos/' + d.category_id);
      } catch (e) { err(e); }
    };
  }

  // ---------- Organizador: grupos y horarios ----------
  function toLocalInput(ts) {
    if (!ts) return '';
    var d = new Date(ts), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  async function viewSchedule(eventId, catId) {
    var t = T(), seq = t.seq();
    t.loading();
    var data = await Promise.all([
      t.q(t.sb.from('ev_events').select('id, title, organizer_id, ev_categories(*)').eq('id', eventId).maybeSingle()),
      t.q(t.sb.from('ev_entries').select('*').eq('category_id', catId).eq('status', 'confirmada').order('draw_time', { nullsFirst: false }).order('draw_order', { nullsFirst: false }).order('requested_at'))
    ]);
    var e = data[0], list = data[1] || [];
    var c = e && (e.ev_categories || []).filter(function (x) { return x.id === catId; })[0];
    if (!e || !c) { t.shell({ seq: seq, back: '#/organizar', title: 'Horarios' }, '<div class="card empty">No encontramos este grupo.</div>'); return; }
    var html = '<div class="ev-card-disc">' + t.esc(e.title) + '</div><h1 style="margin:4px 0">🗓️ Grupos y horarios</h1>' +
      '<div class="muted">' + t.esc(c.name) + ' · ' + list.length + (list.length === 1 ? ' inscrito confirmado' : ' inscritos confirmados') + '</div>' +
      (c.schedule_published_at ? '<div class="notice" style="margin-top:12px">✅ Publicados el ' + t.esc(U().fmtDateTime(c.schedule_published_at)) + '. Si cambias algo y guardas, a esa persona le llega un aviso.</div>'
        : '<div class="notice warn" style="margin-top:12px">Todavía no los publicas. Asigna grupo y hora, guarda, y cuando estén listos toca “Publicar y avisar”.</div>') +
      '<div id="xpErr"></div>';
    if (!list.length) html += '<div class="card empty">Aún no hay inscripciones confirmadas en este grupo.</div>';
    else {
      html += '<div class="field" style="margin-top:12px"><label>Llenar rápido: misma fecha y hora para los marcados</label><div class="btn-row"><input type="datetime-local" id="bulkTime"><input id="bulkGroup" maxlength="60" placeholder="Grupo" style="max-width:120px"><button class="btn ghost small" id="bulkApply" type="button">Aplicar a marcados</button></div></div>' +
        '<form id="drawForm"><div class="list">' + list.map(function (x) {
          return '<div class="card xp-draw-row" data-id="' + x.id + '">' +
            '<label class="check-row"><input type="checkbox" class="pick"> <b>' + t.esc(x.horse_name || x.display_name) + '</b> <span class="muted small">' + t.esc(x.horse_name ? '· ' + x.display_name : '') + '</span></label>' +
            '<div class="grid3"><div class="field"><label>Grupo</label><input class="g" maxlength="60" value="' + t.esc(x.draw_group || '') + '" placeholder="Ej. Grupo 1"></div>' +
            '<div class="field"><label>Orden</label><input class="o" type="number" min="1" max="10000" value="' + t.esc(x.draw_order || '') + '"></div>' +
            '<div class="field"><label>Día y hora</label><input class="h" type="datetime-local" value="' + t.esc(toLocalInput(x.draw_time)) + '"></div></div>' +
            '<div class="field" style="margin-bottom:0"><input class="n" maxlength="300" value="' + t.esc(x.draw_note || '') + '" placeholder="Indicaciones (opcional): presentarse 1 h antes, corral 3…"></div>' +
            '</div>';
        }).join('') + '</div>' +
        '<button class="btn block" type="submit" style="margin-top:12px">Guardar</button>' +
        '<button class="btn block' + (c.schedule_published_at ? ' ghost' : '') + '" type="button" id="publishDraw" style="margin-top:10px">' + (c.schedule_published_at ? 'Volver a avisar a todos' : '📣 Publicar y avisar a todos') + '</button></form>';
    }
    t.shell({ seq: seq, back: '#/organizar/' + eventId + '/inscritos/' + catId, title: 'Horarios', nav: 'events' }, html);
    if (!list.length) return;

    var original = {};
    list.forEach(function (x) { original[x.id] = x; });
    document.getElementById('bulkApply').onclick = function () {
      var h = document.getElementById('bulkTime').value, g = document.getElementById('bulkGroup').value;
      document.querySelectorAll('.xp-draw-row').forEach(function (r) {
        if (!r.querySelector('.pick').checked) return;
        if (h) r.querySelector('.h').value = h;
        if (g) r.querySelector('.g').value = g;
      });
    };
    async function save() {
      var rows = document.querySelectorAll('.xp-draw-row'), n = 0;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i], id = r.getAttribute('data-id'), o = original[id];
        var g = r.querySelector('.g').value.trim() || null, ord = r.querySelector('.o').value ? Number(r.querySelector('.o').value) : null;
        var hv = r.querySelector('.h').value, h = hv ? new Date(hv).toISOString() : null, note = r.querySelector('.n').value.trim() || null;
        var same = (o.draw_group || null) === g && (o.draw_order || null) === ord && (o.draw_note || null) === note &&
          ((o.draw_time ? new Date(o.draw_time).getTime() : null) === (h ? new Date(h).getTime() : null));
        if (same) continue;
        await t.q(t.sb.rpc('ev_set_draw', { p_entry: id, p_group: g, p_time: h, p_order: ord, p_note: note }));
        n++;
      }
      return n;
    }
    document.getElementById('drawForm').onsubmit = async function (ev) {
      ev.preventDefault();
      try { var n = await save(); t.toast(n ? 'Guardado' : 'No hubo cambios'); viewSchedule(eventId, catId); } catch (e) { err(e); }
    };
    document.getElementById('publishDraw').onclick = async function () {
      if (!confirm('¿Publicar los grupos y horarios? Les llegará un aviso a todos los inscritos confirmados (y a los dueños de los caballos).')) return;
      try {
        await save();
        var n = await t.q(t.sb.rpc('ev_publish_schedule', { p_category: catId }));
        t.toast('Publicado. Avisamos a ' + n + (n === 1 ? ' inscrito' : ' inscritos'));
        viewSchedule(eventId, catId);
      } catch (e) { err(e); }
    };
  }

  window.TrotExpediente = { viewEntry: viewEntry, viewSchedule: viewSchedule, PRESETS: PRESETS, REVIEW: REVIEW };
})();
