/* TrotApp · Módulo de PENSIÓN: alimentación de cada caballo y personal de la pensión
 * Rutas: #/pensiones (mis pensiones) · #/pension/:id (dietas) · #/pension/:id/personal (solicitudes y bajas)
 *        #/pension/:id/cobros (cuotas y pagos de cada caballo; la arma pagos.js)
 *        #/pension/:id/caballo/:hid (alimentación de un caballo, para el personal)
 *        #/pension/:id/caballo/:hid/bitacora (bitácora de ese caballo: el personal la ve y registra)
 *        #/caballo/:id/alimentacion (pestaña en la ficha del caballo) · #/unirme/:código (pedir entrar)
 * Usa las herramientas de app.js a través de window.Trot.
 * Datos: stables, stable_staff, horse_diets, feed_logs (ver supabase/migrations/20261217000000_pension_alimentacion.sql)
 */
(function () {
  'use strict';

  var PHOTO_BUCKET = 'feed-photos';
  var WEEK = 7 * 24 * 3600; // las fotos de evidencia que se mandan por WhatsApp duran 7 días
  var DIET = [
    ['morning', '🌅 Mañana', 'Ej. 2 kg de avena + 1 pala de salvado'],
    ['midday', '☀️ Mediodía', 'Ej. 1 paca de alfalfa'],
    ['evening', '🌙 Tarde / noche', 'Ej. 2 kg de alimento comercial + heno'],
    ['supplements', '💊 Suplementos', 'Ej. Electrolitos los días de trabajo'],
    ['notes', '📝 Indicaciones', 'Ej. Remojar el alimento, no darle maíz…']
  ];
  var KINDS = {
    entrega: { label: 'Llegó alimento', ic: '📦', bg: 'var(--ev-vet)' },
    agotado: { label: 'Se acabó', ic: '⚠️', bg: 'var(--ev-repro)' }
  };

  // Tipo de lugar (columna stables.kind)
  var PLACE_KINDS = { pension: 'Pensión', rancho: 'Rancho', hipico: 'Hípico' };
  var LOGO_BUCKET = 'place-logos';

  function T() { return window.Trot; }
  function esc(v) { return T().esc(v); }

  // ---------- Datos ----------
  async function myStables() { return T().q(T().sb.rpc('my_stables')); }
  async function feedInfo(hid) { return (await T().q(T().sb.rpc('horse_feed_info', { hid: hid })))[0] || null; }
  async function photoUrls(paths, secs) {
    var urls = {};
    if (!paths.length) return urls;
    var r = await T().sb.storage.from(PHOTO_BUCKET).createSignedUrls(paths, secs || 3600);
    (r.data || []).forEach(function (x) { if (x.signedUrl) urls[x.path] = x.signedUrl; });
    return urls;
  }
  // Encuadre de la foto y si puedo cambiarla (la pensión no siempre puede leer la ficha del caballo)
  async function attachFraming(list) {
    var by = {};
    if (!list.length) return by;
    var r = await T().sb.rpc('horse_photo_info', { hids: list.map(function (x) { return x.horse_id; }) });
    if (r.error) return by; // si aún no se corre el SQL de la foto, todo se ve como antes
    (r.data || []).forEach(function (x) { by[x.horse_id] = x; });
    list.forEach(function (x) {
      var f = by[x.horse_id];
      if (f) { x.photo_x = f.photo_x; x.photo_y = f.photo_y; x.photo_zoom = f.photo_zoom; x.can_change_photo = f.can_change; }
    });
    return by;
  }
  // Historial de cambios a la dieta (si aún no se corre el SQL nuevo, regresa vacío y el personal no ve el botón Cambiar)
  var staffCanEdit = true;
  async function dietChanges(hid) {
    var r = await T().sb.from('diet_changes').select('*').eq('horse_id', hid).order('created_at', { ascending: false }).limit(30);
    if (r.error) { staffCanEdit = false; return []; }
    staffCanEdit = true;
    return r.data || [];
  }
  function changeCard(c) {
    var b = c.before || {}, a = c.after || {}, t = T();
    var rows = DIET.filter(function (f) { return (b[f[0]] || '') !== (a[f[0]] || ''); }).map(function (f) {
      return '<b>' + f[1] + '</b><p>' + (b[f[0]] ? '<s class="muted">' + esc(b[f[0]]) + '</s><br>' : '') + (a[f[0]] ? esc(a[f[0]]) : '<span class="muted">(vacío)</span>') + '</p>';
    }).join('');
    var when = new Date(c.created_at);
    return '<div class="card"><div class="ev-top"><strong>' + esc(c.changed_by === t.uid() ? 'Tú' : (c.changed_by_name || 'Alguien')) + '</strong>' +
      '<span class="ev-meta">' + t.fmtShort(t.toStr(when)) + ' · ' + when.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' }) + '</span></div>' +
      (c.reason ? '<p class="small" style="margin:4px 0 0">💬 ' + esc(c.reason) + '</p>' : '') +
      (rows ? '<div class="ev-detail">' + rows + '</div>' : '') + '</div>';
  }

  // ---------- Inicio del personal: la pensión donde trabajo y lo que come cada caballo ----------
  // Regresa { html, count }. Solo pensiones donde trabajo (aprobado), no las que administro.
  async function workSection() {
    var t = T();
    try {
      var list = (await myStables()).filter(function (s) { return !s.is_admin && s.status === 'aprobado'; });
      if (!list.length) return { html: '', count: 0 };
      var boards = await Promise.all(list.map(function (s) { return t.q(t.sb.rpc('stable_board', { sid: s.id })); }));
      var all = [].concat.apply([], boards);
      await Promise.all([t.attachPhotos(all), attachFraming(all), t.loadPlaces()]);
      var html = list.map(function (s, i) {
        var board = boards[i];
        return '<div class="section"><div class="section-head"><h2>' + t.placeIcon(t.placeById(s.id)) + ' ' + esc(s.name) + '</h2>' +
          '<a class="btn small ghost" href="#/pension/' + s.id + '">Ver pensión</a></div>' +
          '<p class="muted small" style="margin:-4px 0 10px">Donde trabajo · ' + board.length + (board.length === 1 ? ' caballo' : ' caballos') + '. Toca un caballo para ver o cambiar su dieta.</p>' +
          (board.length ? '<div class="list">' + board.map(function (b) {
            return '<a class="card" href="#/pension/' + s.id + '/caballo/' + b.horse_id + '" style="display:block;color:inherit;text-decoration:none">' +
              '<div class="member">' + t.avatar(b) + '<div class="info"><strong>' + esc(b.name) + '</strong>' +
              '<div class="muted small">' + (b.owner_name ? 'Dueño: ' + esc(b.owner_name) : '') + '</div></div><span class="chev">›</span></div>' +
              dietList(b) + '</a>';
          }).join('') + '</div>' : '<div class="card empty small">El administrador todavía no agrega caballos.</div>') + '</div>';
      }).join('');
      return { html: html, count: all.length, stables: list, horses: all };
    } catch (e) {
      if (e === T().STALE) throw e;
      return { html: '', count: 0 };
    }
  }

  function joinLink(code) { return location.origin + '/app/#/unirme/' + code; }
  function hasDiet(d) { return DIET.some(function (f) { return d && d[f[0]]; }); }
  function dietList(d) {
    if (!hasDiet(d)) return '<p class="muted small" style="margin:6px 0 0">Sin dieta capturada todavía.</p>';
    return '<div class="ev-detail">' + DIET.filter(function (f) { return d[f[0]]; }).map(function (f) {
      return '<b>' + f[1] + '</b><p>' + esc(d[f[0]]) + '</p>';
    }).join('') + '</div>';
  }

  // ---------- Mis pensiones ----------
  async function viewStables() {
    var t = T(), seq = t.seq();
    t.loading();
    var r = await Promise.all([myStables(), t.loadPlaces()]);
    var list = r[0];
    var admin = list.filter(function (s) { return s.is_admin; });
    var work = list.filter(function (s) { return !s.is_admin && s.status === 'aprobado'; });
    var waiting = list.filter(function (s) { return !s.is_admin && s.status === 'pendiente'; });
    function row(s, sub) {
      return '<a class="card horse-row" href="#/pension/' + s.id + '">' + t.placeAvatar(t.placeById(s.id)) + '<div class="info"><strong>' + esc(s.name) + '</strong>' +
        '<div class="sub">' + sub + '</div></div><span class="chev">›</span></a>';
    }
    var html = '<h1>Pensiones</h1><p class="muted small">Dietas de cada caballo, entregas de alimento y el personal que trabaja en tu pensión.</p>';
    if (admin.length) html += '<div class="section"><h2>Las que administro</h2><div class="list">' + admin.map(function (s) {
      return row(s, s.horses + (s.horses === 1 ? ' caballo' : ' caballos') + (s.pending ? ' · <span class="tag amber">' + s.pending + (s.pending === 1 ? ' solicitud' : ' solicitudes') + '</span>' : ''));
    }).join('') + '</div></div>';
    if (work.length) html += '<div class="section"><h2>Donde trabajo</h2><div class="list">' + work.map(function (s) {
      return row(s, s.horses + (s.horses === 1 ? ' caballo' : ' caballos') + ' · Administra ' + esc(s.admin_name));
    }).join('') + '</div></div>';
    if (waiting.length) html += '<div class="section"><h2>Solicitudes enviadas</h2><div class="list">' + waiting.map(function (s) {
      return '<div class="card"><div class="member"><div class="av">⏳</div><div class="info"><strong>' + esc(s.name) + '</strong>' +
        '<div class="muted small">Esperando a que ' + esc(s.admin_name) + ' te apruebe</div></div></div>' +
        '<div class="btn-row" style="margin-top:10px"><button class="btn small danger" data-cancel="' + s.id + '">Cancelar solicitud</button></div></div>';
    }).join('') + '</div></div>';
    html += '<form id="joinForm" class="section card"><h2>👷 Trabajo en una pensión</h2><p class="muted small">Pide al administrador el código de la pensión (o su enlace) y escríbelo aquí. Cuando te apruebe verás qué darle de comer a cada caballo.</p>' +
      '<div class="field"><label>Código de la pensión</label><input name="code" maxlength="12" required placeholder="Ej. 7K2QXP" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase;letter-spacing:.15em"></div>' +
      '<button class="btn block ghost" type="submit">Buscar pensión</button></form>';
    html += '<form id="newStable" class="section card"><h2>🏡 Administro una pensión, rancho o hípico</h2><p class="muted small">Crea tu lugar para capturar la dieta de cada caballo, registrar el alimento que llega y darle acceso a tu personal.</p><div id="err"></div>' +
      '<div class="grid2"><div class="field"><label>Nombre</label><input name="name" maxlength="80" required placeholder="Ej. Pensión Los Encinos"></div>' +
      '<div class="field"><label>Es un…</label><select name="kind">' + Object.keys(PLACE_KINDS).map(function (k) { return '<option value="' + k + '">' + PLACE_KINDS[k] + '</option>'; }).join('') + '</select></div></div>' +
      '<p class="muted small" style="margin-top:0">Después podrás subir el logo del lugar.</p>' +
      '<button class="btn block" type="submit">Crear pensión</button></form>';
    t.shell({ seq: seq, back: '#/', title: 'Pensiones' }, html);

    document.getElementById('joinForm').onsubmit = function (ev) {
      ev.preventDefault();
      var code = ev.target.code.value.replace(/[^0-9a-z]/gi, '').toUpperCase();
      if (code) t.go('/unirme/' + code);
    };
    document.getElementById('newStable').onsubmit = async function (ev) {
      ev.preventDefault();
      var btn = ev.target.querySelector('button'); btn.disabled = true;
      try {
        var s = await t.q(t.sb.from('stables').insert({ name: ev.target.name.value.trim(), kind: ev.target.kind.value }).select('id').single());
        t.toast('Pensión creada 🏡');
        t.go('/pension/' + s.id);
      } catch (e) {
        document.getElementById('err').innerHTML = '<div class="error">' + esc(t.errMsg(e)) + '</div>';
        btn.disabled = false;
      }
    };
    $all('[data-cancel]').forEach(function (b) {
      b.onclick = async function () {
        if (!confirm('¿Cancelar tu solicitud?')) return;
        try { await t.q(t.sb.from('stable_staff').delete().eq('stable_id', b.getAttribute('data-cancel')).eq('user_id', t.uid())); viewStables(); }
        catch (e) { alert(t.errMsg(e)); }
      };
    });
  }
  function $all(sel) { return document.querySelectorAll(sel); }

  // ---------- Pedir entrar con el código ----------
  async function viewJoin(code) {
    var t = T(), seq = t.seq();
    t.loading();
    var s = (await t.q(t.sb.rpc('stable_by_code', { code: code })))[0];
    if (!s) { t.shell({ seq: seq, back: '#/pensiones', title: 'Pensión' }, '<div class="card empty"><div class="big">🔎</div><p>No encontramos una pensión con el código <b>' + esc(code) + '</b>. Revísalo con el administrador; quizá lo cambió.</p><a class="btn ghost" href="#/pensiones">Volver</a></div>'); return; }
    if (s.i_am_admin || s.my_status === 'aprobado') { t.go('/pension/' + s.id); return; }
    if (s.my_status === 'pendiente') {
      t.shell({ seq: seq, back: '#/pensiones', title: 'Pensión' }, '<div class="card empty"><div class="big">⏳</div><h2>' + esc(s.name) + '</h2><p>Ya pediste entrar. En cuanto ' + esc(s.admin_name) + ' te apruebe, la verás en <a href="#/pensiones">Pensiones</a>.</p></div>');
      return;
    }
    var p = t.state.profile || {};
    t.shell({ seq: seq, back: '#/pensiones', title: 'Pensión' },
      '<form id="reqForm" class="card"><div style="text-align:center"><div style="font-size:2.6rem">🏡</div><h1>' + esc(s.name) + '</h1>' +
      '<p class="muted">Pide acceso para ver qué darle de comer a cada caballo, registrar el alimento que llega y anotar en su bitácora. ' + esc(s.admin_name) + ' tiene que aprobarte.</p></div><div id="err"></div>' +
      '<div class="field"><label>Tu nombre</label><input name="name" maxlength="100" required value="' + esc(p.full_name || '') + '" placeholder="Así te verá el administrador"></div>' +
      '<div class="field"><label>WhatsApp <span class="opt">opcional</span></label><input name="phone" type="tel" maxlength="30" value="' + esc(p.phone || '') + '" placeholder="Ej. 55 1234 5678"></div>' +
      '<button class="btn block" type="submit">Pedir acceso</button></form>');
    document.getElementById('reqForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var d = t.formData(ev.target);
      try {
        await t.q(t.sb.rpc('request_stable_join', { code: code, member_name: d.name, member_phone: t.nul(d.phone) }));
        t.toast('Solicitud enviada ✓');
        viewJoin(code);
      } catch (e) { document.getElementById('err').innerHTML = '<div class="error">' + esc(t.errMsg(e)) + '</div>'; }
    };
  }

  // ---------- Una pensión: dietas y personal ----------
  async function viewStable(sid, tab) {
    var t = T(), seq = t.seq();
    t.loading();
    var r0 = await Promise.all([myStables(), t.loadPlaces()]);
    var s = r0[0].filter(function (x) { return x.id === sid; })[0];
    var place = t.placeById(sid) || {};
    if (!s || (!s.is_admin && s.status !== 'aprobado')) {
      t.shell({ seq: seq, back: '#/pensiones', title: 'Pensión' }, '<div class="card empty"><div class="big">🔒</div><p>' + (s ? 'Tu solicitud aún no está aprobada.' : 'Ya no tienes acceso a esta pensión.') + '</p></div>');
      return;
    }
    tab = s.is_admin && (tab === 'personal' || tab === 'cobros') ? tab : 'dietas';
    var html = '<div class="hero-horse">' + t.placeAvatar(place, true) + '<div style="min-width:0"><h1>' + esc(s.name) + '</h1>' +
      '<div class="muted small">' + (PLACE_KINDS[place.kind] ? PLACE_KINDS[place.kind] + ' · ' : '') + s.horses + (s.horses === 1 ? ' caballo' : ' caballos') + (s.is_admin ? ' · Tú administras' : ' · Administra ' + esc(s.admin_name)) + '</div>' +
      // Solo el administrador cambia el logo y el tipo de lugar
      (s.is_admin ? '<div class="logo-tools"><label class="btn small ghost" style="margin:0">📷 ' + (place.logo_path ? 'Cambiar logo' : 'Subir logo') +
        '<input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp" hidden></label>' +
        (place.logo_path ? '<button class="btn small ghost" type="button" id="logoDel">Quitar logo</button>' : '') +
        (place.id ? '<select id="placeKind" aria-label="Tipo de lugar">' + Object.keys(PLACE_KINDS).map(function (k) { return '<option value="' + k + '"' + (place.kind === k ? ' selected' : '') + '>' + PLACE_KINDS[k] + '</option>'; }).join('') + '</select>' : '') +
        '</div>' : '') +
      '</div></div>';
    if (s.is_admin) html += '<div class="htabs"><a href="#/pension/' + sid + '" class="' + (tab === 'dietas' ? 'on' : '') + '">Dietas</a>' +
      '<a href="#/pension/' + sid + '/cobros" class="' + (tab === 'cobros' ? 'on' : '') + '">💳 Cobros</a>' +
      '<a href="#/pension/' + sid + '/personal" class="' + (tab === 'personal' ? 'on' : '') + '">Personal' + (s.pending ? ' (' + s.pending + ')' : '') + '</a></div>';
    var after;

    if (tab === 'dietas') {
      var board = await t.q(t.sb.rpc('stable_board', { sid: sid }));
      await Promise.all([t.attachPhotos(board), attachFraming(board)]);
      html += '<div class="section"><div class="section-head"><h2>🥕 Qué come cada caballo</h2><span class="muted small">' + board.length + '</span></div>';
      html += board.length ? '<div class="list">' + board.map(function (b) {
        var k = b.last_kind && KINDS[b.last_kind];
        return '<a class="card" href="#/pension/' + sid + '/caballo/' + b.horse_id + '" style="display:block;color:inherit;text-decoration:none">' +
          '<div class="member">' + t.avatar(b) + '<div class="info"><strong>' + esc(b.name) + '</strong>' +
          '<div class="muted small">' + (b.owner_name ? 'Dueño: ' + esc(b.owner_name) : '') + '</div>' +
          '<div class="badges" style="margin-top:4px">' + (k ? '<span class="tag ' + (b.last_kind === 'agotado' ? 'red' : 'green') + '">' + k.ic + ' ' + esc(k.label) + ': ' + esc(b.last_item) + ' · ' + t.fmtShort(b.last_date) + '</span>' : '') +
          (s.is_admin && hasDiet(b) && !b.owner_can_see ? '<span class="tag violet">🙈 Oculta al dueño</span>' : '') + '</div></div><span class="chev">›</span></div>' +
          dietList(b) + '</a>';
      }).join('') + '</div>' : '<div class="card empty small">' + (s.is_admin ? 'Todavía no hay caballos en tu pensión. Agrégalos aquí abajo.' : 'El administrador todavía no agrega caballos.') + '</div>';
      html += '</div>';

      if (s.is_admin) {
        // Caballos que administro y no están en esta pensión
        var data = await Promise.all([t.loadHorses(), t.q(t.sb.from('horse_members').select('horse_id').eq('user_id', t.uid()).eq('can_manage', true))]);
        var managed = {};
        data[1].forEach(function (m) { managed[m.horse_id] = 1; });
        var addable = data[0].filter(function (h) { return (h.owner_id === t.uid() || managed[h.id]) && h.stable_id !== sid; });
        if (addable.length) {
          html += '<form id="addHorses" class="section card"><h2>➕ Agregar caballos a la pensión</h2><p class="muted small">Solo aparecen los caballos que tú administras. Su rancho cambia a “' + esc(s.name) + '”.</p>' +
            addable.map(function (h) { return '<label class="check-row" style="margin-bottom:10px"><input type="checkbox" name="h" value="' + h.id + '"> ' + esc(h.name) + (h.place_name ? ' <span class="muted small">· ' + esc(h.place_name) + '</span>' : '') + '</label>'; }).join('') +
            '<button class="btn block ghost" type="submit">Agregar</button></form>';
        } else {
          html += '<p class="muted small" style="margin-top:14px">💡 Para agregar un caballo a tu pensión primero tienes que administrarlo: regístralo tú (botón “+ Agregar” en Caballos) o pide al dueño que te dé permiso de administrar en su equipo.</p>';
        }
      } else {
        html += '<div class="section card"><h2>🚪 Salir de la pensión</h2><p class="muted small">Si ya no trabajas aquí, sal y dejarás de ver los caballos de ' + esc(s.name) + '.</p><button class="btn danger block" id="leave">Salir de ' + esc(s.name) + '</button></div>';
      }
      after = function () {
        var f = document.getElementById('addHorses');
        if (f) f.onsubmit = async function (ev) {
          ev.preventDefault();
          var ids = Array.prototype.map.call(f.querySelectorAll('input[name=h]:checked'), function (c) { return c.value; });
          if (!ids.length) return;
          try {
            for (var i = 0; i < ids.length; i++) await t.q(t.sb.rpc('set_horse_stable', { hid: ids[i], sid: sid }));
            t.toast(ids.length === 1 ? 'Caballo agregado' : ids.length + ' caballos agregados');
            viewStable(sid);
          } catch (e) { alert(t.errMsg(e)); }
        };
        var l = document.getElementById('leave');
        if (l) l.onclick = async function () {
          if (!confirm('¿Salir de ' + s.name + '? Para volver tendrás que pedir acceso otra vez.')) return;
          try { await t.q(t.sb.from('stable_staff').delete().eq('stable_id', sid).eq('user_id', t.uid())); t.toast('Saliste de la pensión'); t.go('/pensiones'); }
          catch (e) { alert(t.errMsg(e)); }
        };
      };
    }

    // Cobros: cuota de cada caballo, lo que deben y pagos (la lógica vive en pagos.js)
    if (tab === 'cobros') {
      var cob = window.TrotPagos ? await window.TrotPagos.stableSection(sid) : { html: '' };
      html += cob.html;
    }

    if (tab === 'personal') {
      var staff = await t.q(t.sb.from('stable_staff').select('*').eq('stable_id', sid).order('requested_at'));
      var pending = staff.filter(function (x) { return x.status === 'pendiente'; });
      var active = staff.filter(function (x) { return x.status === 'aprobado'; });
      var link = joinLink(s.join_code);
      var invite = 'Hola, para ver la dieta y la bitácora de los caballos de ' + s.name + ' descarga TrotApp, crea tu cuenta y pide acceso con este enlace: ' + link + ' (código ' + s.join_code + ')';
      function person(x, buttons) {
        return '<div class="card"><div class="member"><div class="av initials">' + t.initials(x.display_name || '?') + '</div><div class="info"><strong>' + esc(x.display_name || 'Sin nombre') + '</strong>' +
          '<div class="muted small">' + (x.phone ? esc(x.phone) + ' · ' : '') + (x.status === 'aprobado' ? 'Desde ' + t.fmt(String(x.approved_at || x.requested_at).slice(0, 10)) : 'Pidió entrar ' + t.fmt(String(x.requested_at).slice(0, 10))) + '</div></div></div>' +
          '<div class="btn-row" style="margin-top:10px">' + buttons + (x.phone && t.waNumber(x.phone) ? '<a class="btn small ghost" target="_blank" rel="noopener" href="' + esc(t.waUrl(x.phone)) + '">💬 WhatsApp</a>' : '') + '</div></div>';
      }
      html += '<div class="section card"><h2>👷 Invitar a tu personal</h2><p class="muted small">Manda este enlace al trabajador. Descarga la app, crea su cuenta y pide acceso; tú lo apruebas aquí. Verá la dieta de todos los caballos de la pensión, registrará el alimento que llega y podrá escribir en su bitácora (ve lo que el equipo comparte con todos). No ve archivos ni datos de contacto de los dueños.</p>' +
        '<div style="text-align:center;margin:12px 0"><span class="muted small">Código</span><div style="font-size:2rem;font-weight:800;letter-spacing:.2em">' + esc(s.join_code) + '</div></div>' +
        '<div class="btn-row"><a class="btn small" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(invite) + '">Mandar por WhatsApp</a>' +
        '<button class="btn small ghost" id="copyLink">Copiar enlace</button><button class="btn small ghost" id="newCode">Cambiar código</button></div></div>';
      html += '<div class="section"><div class="section-head"><h2>⏳ Solicitudes</h2><span class="muted small">' + pending.length + '</span></div>' +
        (pending.length ? '<div class="list">' + pending.map(function (x) {
          return person(x, '<button class="btn small" data-approve="' + x.id + '">Aprobar</button><button class="btn small danger" data-reject="' + x.id + '">Rechazar</button>');
        }).join('') + '</div>' : '<div class="card empty small">No hay solicitudes nuevas.</div>') + '</div>';
      html += '<div class="section"><div class="section-head"><h2>✅ Personal con acceso</h2><span class="muted small">' + active.length + '</span></div>' +
        (active.length ? '<div class="list">' + active.map(function (x) {
          return person(x, '<button class="btn small danger" data-remove="' + x.id + '" data-name="' + esc(x.display_name || '') + '">Dar de baja</button>');
        }).join('') + '</div>' : '<div class="card empty small">Aún no hay personal aprobado.</div>') + '</div>';
      after = function () {
        document.getElementById('copyLink').onclick = function () { t.copy(link); };
        document.getElementById('newCode').onclick = async function () {
          if (!confirm('¿Cambiar el código? El enlace anterior dejará de servir (quien ya tiene acceso lo conserva).')) return;
          try { await t.q(t.sb.rpc('new_stable_code', { sid: sid })); t.toast('Código nuevo listo'); viewStable(sid, 'personal'); }
          catch (e) { alert(t.errMsg(e)); }
        };
        $all('[data-approve]').forEach(function (b) {
          b.onclick = async function () {
            try { await t.q(t.sb.rpc('approve_stable_staff', { staff_id: b.getAttribute('data-approve') })); t.toast('Acceso aprobado ✓'); viewStable(sid, 'personal'); }
            catch (e) { alert(t.errMsg(e)); }
          };
        });
        $all('[data-reject],[data-remove]').forEach(function (b) {
          b.onclick = async function () {
            var rid = b.getAttribute('data-reject') || b.getAttribute('data-remove');
            var msg = b.hasAttribute('data-reject') ? '¿Rechazar esta solicitud?' : '¿Dar de baja a ' + (b.getAttribute('data-name') || 'esta persona') + '? Dejará de ver los caballos de la pensión al momento.';
            if (!confirm(msg)) return;
            try { await t.q(t.sb.from('stable_staff').delete().eq('id', rid)); t.toast(b.hasAttribute('data-reject') ? 'Solicitud rechazada' : 'Dado de baja'); viewStable(sid, 'personal'); }
            catch (e) { alert(t.errMsg(e)); }
          };
        });
      };
    }

    t.shell({ seq: seq, back: '#/pensiones', title: s.name }, html);
    if (s.is_admin) bindLogoTools(sid, place, tab);
    if (after) after();
  }

  // ---------- Logo del lugar (solo el administrador) ----------
  // Se guarda en la carpeta pública place-logos/<id del lugar>/logo-<fecha>.png|jpg
  function bindLogoTools(sid, place, tab) {
    var t = T();
    var file = document.getElementById('logoFile');
    if (file) file.onchange = async function () {
      var f = file.files[0];
      if (!f) return;
      try {
        // PNG conserva el fondo transparente; lo demás se guarda como JPG. Máximo 600 px.
        var png = f.type === 'image/png';
        var type = png ? 'image/png' : 'image/jpeg', ext = png ? 'png' : 'jpg', blob;
        try { blob = await t.resizeImage(f, 600, 0.9, type); } catch (e) { blob = f; type = f.type; ext = (f.name.split('.').pop() || 'jpg').toLowerCase(); }
        var path = sid + '/logo-' + Date.now() + '.' + ext;
        var up = await t.sb.storage.from(LOGO_BUCKET).upload(path, blob, { contentType: type });
        if (up.error) throw up.error;
        await t.q(t.sb.from('stables').update({ logo_path: path }).eq('id', sid));
        if (place.logo_path) await t.sb.storage.from(LOGO_BUCKET).remove([place.logo_path]);
        t.toast('Logo guardado ✓');
        viewStable(sid, tab);
      } catch (e) { alert(t.errMsg(e)); }
    };
    var del = document.getElementById('logoDel');
    if (del) del.onclick = async function () {
      if (!confirm('¿Quitar el logo? Volverá a verse la casita 🏡.')) return;
      try {
        await t.q(t.sb.from('stables').update({ logo_path: null }).eq('id', sid));
        await t.sb.storage.from(LOGO_BUCKET).remove([place.logo_path]);
        t.toast('Logo quitado');
        viewStable(sid, tab);
      } catch (e) { alert(t.errMsg(e)); }
    };
    var kind = document.getElementById('placeKind');
    if (kind) kind.onchange = async function () {
      try { await t.q(t.sb.from('stables').update({ kind: kind.value }).eq('id', sid)); t.toast('Guardado ✓'); viewStable(sid, tab); }
      catch (e) { alert(t.errMsg(e)); }
    };
  }

  // ---------- Alimentación de un caballo ----------
  // Desde la ficha (#/caballo/:id/alimentacion) o desde la pensión (#/pension/:sid/caballo/:hid)
  async function viewHorseFeed(hid, fromStable) {
    var t = T(), seq = t.seq();
    t.loading();
    var info = await feedInfo(hid);
    var h = fromStable ? null : await t.getHorse(hid);
    if (!fromStable && !h) {
      // El personal de la pensión no ve la ficha completa: lo mandamos a la vista de la pensión
      if (info && info.stable_id) { t.go('/pension/' + info.stable_id + '/caballo/' + hid); return; }
      t.shell({ seq: seq, back: '#/caballos', title: 'Caballo' }, '<div class="card empty">No encontramos este caballo o no tienes acceso.</div>');
      return;
    }
    var acc = h ? await t.myAccess(h) : { canManage: false, isOwner: false };
    var back = fromStable ? '#/pension/' + fromStable : '#/caballos';
    var html = h ? t.horseHeader(h) + t.horseTabs(h, 'alimentacion') : '';
    if (!info) {
      html += '<div class="card empty"><div class="big">🙈</div><p>La pensión no comparte la alimentación de ' + esc(h ? h.name : 'este caballo') + '. Si quieres verla, pídeselo al administrador de la pensión.</p></div>';
      t.shell({ seq: seq, back: back, title: h ? h.name : 'Alimentación' }, html);
      return;
    }
    if (!h) {
      await Promise.all([t.attachPhotos([info]), t.loadPlaces(), attachFraming([info])]);
      html += '<div class="hero-horse">' + t.avatar(info, true) + '<div style="min-width:0"><h1>' + esc(info.name) + '</h1><div class="muted small">' +
        (info.owner_name ? 'Dueño: ' + esc(info.owner_name) : '') + '</div><div class="badges"><span class="tag">' + t.placeIcon(t.placeById(info.stable_id)) + ' ' + esc(info.stable_name || '') + '</span>' +
        (info.can_change_photo ? '<button class="btn small ghost" type="button" id="photoOpen">📷 ' + (info.photo_url ? 'Ajustar o cambiar foto' : 'Subir foto') + '</button>' : '') + '</div></div></div>';
      if (fromStable) html += stableHorseTabs(fromStable, hid, 'alimentacion');
      // El administrador de la pensión acomoda o cambia la foto (solo la foto: no toca otros datos del dueño)
      if (info.can_change_photo) {
        html += '<form id="photoForm" class="card hidden" style="margin-bottom:14px"><h2>📷 Foto de ' + esc(info.name) + '</h2>' +
          '<p class="muted small">Acomoda la foto o sube otra. ' + (info.owner_name ? esc(info.owner_name) : 'El dueño') + ' y su equipo verán el cambio. La foto anterior del dueño no se borra.</p>' +
          '<div id="photoErr"></div><div id="framer"></div>' +
          '<div class="field"><label>Subir otra foto <span class="opt">opcional</span></label><input type="file" name="photo" accept="image/*"></div>' +
          '<div class="btn-row"><button class="btn" type="submit">Guardar foto</button><button class="btn ghost" type="button" id="photoCancel">Cancelar</button></div></form>';
      }
    }
    var data = await Promise.all([
      t.q(t.sb.from('horse_diets').select('*').eq('horse_id', hid).maybeSingle()),
      t.q(t.sb.from('feed_logs').select('*').eq('horse_id', hid).order('log_date', { ascending: false }).order('created_at', { ascending: false }).limit(60)),
      info.stable_id || !acc.canManage ? Promise.resolve([]) : myStables(),
      dietChanges(hid)
    ]);
    var diet = data[0] || {}, logs = data[1], changes = data[3];
    // El personal de la pensión (caballerango) también puede cambiar la dieta: el administrador recibe un aviso
    var staffEdit = !!(info.stable_id && !info.can_edit && info.can_log && staffCanEdit);
    var adminStables = data[2].filter(function (s) { return s.is_admin; });
    var urls = await photoUrls(logs.filter(function (l) { return l.photo_path; }).map(function (l) { return l.photo_path; }), WEEK);
    var horseName = info.name;

    // Pensión
    if (info.stable_id) {
      var canRemove = acc.canManage || info.can_edit;
      html += '<div class="notice" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>' + t.placeIcon(t.placeById(info.stable_id)) + ' Está en <strong>' + esc(info.stable_name) + '</strong>' +
        (info.can_edit ? '' : staffEdit ? '. Si te dan una indicación nueva, cambia la dieta aquí y el administrador recibirá un aviso.' : '. La dieta la captura su administrador.') + '</span>' + (canRemove ? '<button class="btn small ghost" id="outStable">Sacar de la pensión</button>' : '') + '</div>';
    } else if (adminStables.length) {
      html += '<form id="inStable" class="card" style="margin-bottom:14px"><h2>🏡 ¿Vive en tu pensión?</h2><p class="muted small">Agrégalo y tu personal verá su dieta. Tú decides si el dueño la ve.</p>' +
        '<div class="btn-row"><select name="sid" style="flex:1">' + adminStables.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('') + '</select>' +
        '<button class="btn small" type="submit">Agregar</button></div></form>';
    }

    // Dieta
    if (info.can_edit) {
      html += '<form id="dietForm" class="card"><h2>🥕 Dieta de ' + esc(horseName) + '</h2>' +
        (diet.updated_at ? '<p class="muted small">Actualizada ' + t.fmt(String(diet.updated_at).slice(0, 10)) + (diet.updated_by_name ? ' por ' + esc(diet.updated_by_name) : '') + '</p>' : '<p class="muted small">Escribe qué le toca en cada comida. Llena solo lo que aplique.</p>') +
        DIET.map(function (f) {
          return '<div class="field"><label>' + f[1] + '</label><textarea name="' + f[0] + '" maxlength="' + (f[0] === 'notes' ? 1000 : 500) + '" style="min-height:52px" placeholder="' + esc(f[2]) + '">' + esc(diet[f[0]] || '') + '</textarea></div>';
        }).join('') +
        (info.stable_id ? '<label class="check-row" style="margin-bottom:14px"><input type="checkbox" name="owner_can_see"' + (diet.owner_can_see === false ? '' : ' checked') + '> El dueño' + (info.owner_name ? ' (' + esc(info.owner_name) + ')' : '') + ' puede ver la alimentación</label>' : '') +
        '<button class="btn block" type="submit">Guardar dieta</button></form>';
    } else if (staffEdit) {
      html += '<div class="card" id="dietView"><div class="section-head"><h2>🥕 Dieta de ' + esc(horseName) + '</h2>' +
        '<button class="btn small ghost" type="button" id="dietEdit">✏️ Cambiar</button></div>' +
        (diet.updated_at ? '<p class="muted small" style="margin:0">Actualizada ' + t.fmt(String(diet.updated_at).slice(0, 10)) + (diet.updated_by_name ? ' por ' + esc(diet.updated_by_name) : '') + '</p>' : '') +
        dietList(diet) + '</div>' +
        '<form id="staffDietForm" class="card hidden"><h2>✏️ Cambiar dieta de ' + esc(horseName) + '</h2>' +
        '<p class="muted small">Úsalo cuando te den una indicación nueva (por ejemplo, el dueño). El administrador de ' + esc(info.stable_name || 'la pensión') + ' recibirá un aviso con el cambio.</p>' +
        DIET.map(function (f) {
          return '<div class="field"><label>' + f[1] + '</label><textarea name="' + f[0] + '" maxlength="' + (f[0] === 'notes' ? 1000 : 500) + '" style="min-height:52px" placeholder="' + esc(f[2]) + '">' + esc(diet[f[0]] || '') + '</textarea></div>';
        }).join('') +
        '<div class="field"><label>¿Quién lo pidió o por qué? <span class="opt">recomendado</span></label><input name="reason" maxlength="300" placeholder="Ej. Lo pidió ' + esc(info.owner_name || 'el dueño') + ' por WhatsApp"></div>' +
        '<div class="btn-row"><button class="btn" type="submit">Guardar y avisar</button><button class="btn ghost" type="button" id="dietCancel">Cancelar</button></div></form>';
    } else {
      html += '<div class="card"><h2>🥕 Dieta de ' + esc(horseName) + '</h2>' + dietList(diet) + '</div>';
    }

    // Historial de cambios a la dieta (quién la cambió y por qué)
    if (changes.length) {
      html += '<div class="section"><button class="btn ghost small place-notif" type="button" id="toggle-changes" aria-expanded="false">🕓 Cambios a la dieta <span class="muted small">' + changes.length + '</span> <span class="chev">▾</span></button>' +
        '<div id="changes-panel" hidden><div class="list" style="margin-top:8px">' + changes.map(changeCard).join('') + '</div></div></div>';
    }

    // Registrar entrega o "se acabó"
    if (info.can_log) {
      html += '<form id="logForm" class="section card"><h2>📦 Registrar alimento</h2><div id="err"></div>' +
        '<div class="tabs seg" style="margin-top:6px"><button type="button" data-kind="entrega" class="on">📦 Llegó alimento</button><button type="button" data-kind="agotado">⚠️ Se acabó</button></div>' +
        '<input type="hidden" name="kind" value="entrega">' +
        '<div class="grid2"><div class="field"><label>¿Qué?</label><input name="item" maxlength="120" required placeholder="Ej. Avena, alfalfa, alimento comercial"></div>' +
        '<div class="field" id="qtyField"><label>Cantidad <span class="opt">opcional</span></label><input name="quantity" maxlength="60" placeholder="Ej. 3 bultos de 25 kg"></div></div>' +
        '<div class="grid2"><div class="field"><label>Fecha</label><input type="date" name="log_date" value="' + t.today() + '" required></div>' +
        '<div class="field"><label>Foto de evidencia <span class="opt">opcional</span></label><input type="file" name="photo" accept="image/*"></div></div>' +
        '<div class="field"><label>Notas <span class="opt">opcional</span></label><textarea name="notes" maxlength="1000" style="min-height:52px" placeholder="Ej. Lo trajo el chofer del dueño"></textarea></div>' +
        '<button class="btn block" type="submit">Guardar</button></form>';
    }

    // Historial
    html += '<div class="section"><h2>🧾 Entregas y avisos</h2>' + (logs.length ? '<div class="list">' + logs.map(function (l) {
      var k = KINDS[l.kind] || KINDS.entrega, url = l.photo_path && urls[l.photo_path];
      var who = l.created_by === t.uid() ? 'Tú' : (l.created_by_name || 'Pensión');
      var canDel = l.created_by === t.uid() || info.can_edit;
      var notify = l.kind === 'agotado' && info.can_edit && !info.i_am_owner;
      return '<div class="card doc">' +
        (url ? '<a class="doc-thumb" href="' + esc(url) + '" target="_blank" rel="noopener"><img src="' + esc(url) + '" alt=""></a>' : '<div class="doc-thumb" style="background:' + k.bg + '">' + k.ic + '</div>') +
        '<div class="ev-body"><div class="ev-top"><strong>' + esc(k.label) + ': ' + esc(l.item) + '</strong><span class="ev-meta">' + t.fmtShort(l.log_date) + '</span></div>' +
        '<div class="ev-meta">' + (l.quantity ? esc(l.quantity) + ' · ' : '') + esc(who) + '</div>' +
        (l.notes ? '<p class="small" style="margin:6px 0 0;white-space:pre-wrap">' + esc(l.notes) + '</p>' : '') +
        (notify || canDel ? '<div class="btn-row" style="margin-top:8px">' +
          (notify ? '<a class="btn small" target="_blank" rel="noopener" href="' + esc(waNotice(info, l, url)) + '">💬 Avisar al dueño</a>' +
            (url && navigator.canShare ? '<button class="btn small ghost" data-share="' + l.id + '">📤 Mandar con foto</button>' : '') : '') +
          (canDel ? '<button class="btn small danger" data-del-log="' + l.id + '">Borrar</button>' : '') + '</div>' : '') +
        '</div></div>';
    }).join('') + '</div>' : '<div class="card empty small">Aún no hay registros. Anota aquí cada vez que llegue alimento para ' + esc(horseName) + ' o cuando se acabe.</div>') + '</div>';
    if (info.can_log && !info.can_edit) html += '<p class="muted small" style="margin-top:12px">Cuando marques “Se acabó”, el administrador podrá avisarle al dueño con tu foto como evidencia.</p>';
    if (info.can_edit && !info.i_am_owner && !info.owner_phone && info.stable_id) html += '<p class="muted small" style="margin-top:12px">💡 El dueño no tiene WhatsApp guardado en TrotApp: al avisarle tendrás que elegir su chat.</p>';

    t.shell({ seq: seq, back: back, title: horseName }, html);
    bindFeed(hid, fromStable, info, diet, logs, urls);
  }

  // ---------- Bitácora de un caballo, vista desde la pensión ----------
  // El personal ve los registros abiertos a todo el equipo (los mismos que ve el dueño) y registra lo que pasa.
  function stableHorseTabs(sid, hid, tab) {
    var base = '#/pension/' + sid + '/caballo/' + hid;
    return '<div class="htabs"><a href="' + base + '" class="' + (tab === 'alimentacion' ? 'on' : '') + '">Alimentación</a>' +
      '<a href="' + base + '/bitacora" class="' + (tab === 'bitacora' ? 'on' : '') + '">Bitácora</a></div>';
  }
  async function viewHorseLog(hid, sid) {
    var t = T(), seq = t.seq();
    t.loading();
    var r = await Promise.all([
      t.q(t.sb.rpc('stable_log_horses', { hid: hid })),
      t.q(t.sb.from('horse_events').select('*').eq('horse_id', hid).order('event_date', { ascending: false }).order('created_at', { ascending: false }).limit(300)),
      t.loadPlaces()
    ]);
    var h = r[0][0], evs = r[1], back = '#/pension/' + sid;
    if (!h) {
      t.shell({ seq: seq, back: back, title: 'Bitácora' }, '<div class="card empty"><div class="big">🔒</div><p>Este caballo ya no está en tu pensión o ya no trabajas ahí.</p></div>');
      return;
    }
    h.horse_id = h.id;
    await Promise.all([t.attachPhotos([h]), attachFraming([h])]);
    var html = '<div class="hero-horse">' + t.avatar(h, true) + '<div style="min-width:0"><h1>' + esc(h.name) + '</h1><div class="muted small">' +
      (h.owner_name ? 'Dueño: ' + esc(h.owner_name) : '') + '</div><div class="badges"><span class="tag">' + t.placeIcon(t.placeById(h.stable_id)) + ' ' + esc(h.stable_name) + '</span></div></div></div>' +
      stableHorseTabs(sid, hid, 'bitacora') +
      '<a class="btn block" href="#/caballo/' + hid + '/registrar">+ Registrar algo</a>' +
      '<p class="muted small" style="margin:8px 0 0">Lo que registres lo verán ' + (h.owner_name ? esc(h.owner_name) + ' (dueño)' : 'el dueño') + ' y su equipo. Aquí ves los registros que el equipo comparte con todos.</p>';
    html += '<div class="section">' + (evs.length ? '<div class="list">' + evs.map(function (e) {
      return t.eventCard(e, { canDelete: true, isOwner: false, myMemberId: null });
    }).join('') + '</div>' : '<div class="card empty small">Todavía no hay registros. Anota aquí lo que pase con ' + esc(h.name) + ': si cojea, si no comió, cuando vino el herrero…</div>') + '</div>';
    t.shell({ seq: seq, back: back, title: h.name }, html);
    $all('[data-del-event]').forEach(function (b) {
      b.onclick = async function () {
        if (!confirm('¿Borrar este registro?')) return;
        try { await t.q(t.sb.from('horse_events').delete().eq('id', b.getAttribute('data-del-event'))); t.toast('Registro borrado'); viewHorseLog(hid, sid); }
        catch (e) { alert(t.errMsg(e)); }
      };
    });
  }

  function noticeText(info, l, url) {
    return 'Hola' + (info.owner_name ? ' ' + info.owner_name : '') + ', te aviso que a ' + info.name + ' se le acabó ' + l.item.toLowerCase() +
      ' (' + T().fmt(l.log_date) + ').' + (l.notes ? ' ' + l.notes : '') + (url ? '\nFoto: ' + url : '') +
      '\nPor favor envía más cuando puedas. — ' + T().myName() + (info.stable_name ? ', ' + info.stable_name : '');
  }
  function waNotice(info, l, url) {
    var msg = noticeText(info, l, url);
    return T().waNumber(info.owner_phone) ? T().waUrl(info.owner_phone, msg) : 'https://wa.me/?text=' + encodeURIComponent(msg);
  }

  function bindFeed(hid, fromStable, info, diet, logs, urls) {
    var t = T();
    function reload() { viewHorseFeed(hid, fromStable); }
    var pf = document.getElementById('photoForm');
    if (pf) {
      var framer = t.photoFramer(document.getElementById('framer'), info.photo_url, info);
      document.getElementById('photoOpen').onclick = function () { pf.classList.toggle('hidden'); };
      document.getElementById('photoCancel').onclick = function () { reload(); };
      pf.photo.onchange = function () { var fl = pf.photo.files[0]; framer.setUrl(fl ? URL.createObjectURL(fl) : info.photo_url); };
      pf.onsubmit = async function (ev) {
        ev.preventDefault();
        var file = pf.photo.files[0], fr = framer.get(), err = document.getElementById('photoErr');
        if (!file && !info.photo_path) { err.innerHTML = '<div class="error">Elige una foto primero.</div>'; return; }
        var btn = pf.querySelector('button[type=submit]');
        btn.disabled = true; btn.textContent = 'Guardando…'; err.innerHTML = '';
        try {
          var path = null;
          if (file) {
            var blob = await t.resizeImage(file, 1200);
            path = hid + '/' + Date.now() + '.jpg';
            var up = await t.sb.storage.from('horse-photos').upload(path, blob, { contentType: 'image/jpeg' });
            if (up.error) throw up.error;
          }
          var prev = await t.q(t.sb.rpc('set_horse_photo', { hid: hid, path: path, x: fr.photo_x, y: fr.photo_y, zoom: fr.photo_zoom }));
          // Si la foto anterior la subió la pensión, se borra; la del dueño Supabase no deja borrarla y se queda guardada
          if (prev) await t.sb.storage.from('horse-photos').remove([prev]);
          t.toast('Foto guardada 📷');
          reload();
        } catch (e) {
          if (path) await t.sb.storage.from('horse-photos').remove([path]);
          err.innerHTML = '<div class="error">' + esc(t.errMsg(e)) + '</div>';
          btn.disabled = false; btn.textContent = 'Guardar foto';
        }
      };
    }
    var out = document.getElementById('outStable');
    if (out) out.onclick = async function () {
      if (!confirm('¿Sacar a ' + info.name + ' de ' + info.stable_name + '? El personal de la pensión dejará de ver su dieta.')) return;
      try { await t.q(t.sb.rpc('set_horse_stable', { hid: hid, sid: null })); t.toast('Ya no está en la pensión'); if (fromStable) t.go('/pension/' + fromStable); else reload(); }
      catch (e) { alert(t.errMsg(e)); }
    };
    var ins = document.getElementById('inStable');
    if (ins) ins.onsubmit = async function (ev) {
      ev.preventDefault();
      try { await t.q(t.sb.rpc('set_horse_stable', { hid: hid, sid: ins.sid.value })); t.toast('Agregado a la pensión 🏡'); reload(); }
      catch (e) { alert(t.errMsg(e)); }
    };
    var sf = document.getElementById('staffDietForm');
    if (sf) {
      document.getElementById('dietEdit').onclick = function () { sf.classList.remove('hidden'); document.getElementById('dietView').classList.add('hidden'); sf.scrollIntoView({ behavior: 'smooth' }); };
      document.getElementById('dietCancel').onclick = function () { reload(); };
      sf.onsubmit = async function (ev) {
        ev.preventDefault();
        var d = t.formData(sf), btn = sf.querySelector('button[type=submit]');
        btn.disabled = true; btn.textContent = 'Guardando…';
        try {
          await t.q(t.sb.rpc('staff_update_diet', { hid: hid, p_morning: d.morning, p_midday: d.midday, p_evening: d.evening,
            p_supplements: d.supplements, p_notes: d.notes, p_reason: t.nul(d.reason) }));
          t.toast('Dieta guardada. Le avisamos al administrador 🥕');
          reload();
        } catch (e) { alert(t.errMsg(e)); btn.disabled = false; btn.textContent = 'Guardar y avisar'; }
      };
    }
    var tc = document.getElementById('toggle-changes'), cp = document.getElementById('changes-panel');
    if (tc && cp) tc.onclick = function () {
      cp.hidden = !cp.hidden;
      tc.setAttribute('aria-expanded', String(!cp.hidden));
      tc.querySelector('.chev').textContent = cp.hidden ? '▾' : '▴';
    };
    var df = document.getElementById('dietForm');
    if (df) df.onsubmit = async function (ev) {
      ev.preventDefault();
      var d = t.formData(df);
      var row = { horse_id: hid, updated_by_name: t.myName() };
      DIET.forEach(function (f) { row[f[0]] = t.nul(d[f[0]]); });
      if (df.owner_can_see) row.owner_can_see = df.owner_can_see.checked;
      try { await t.q(t.sb.from('horse_diets').upsert(row, { onConflict: 'horse_id' })); t.toast('Dieta guardada 🥕'); reload(); }
      catch (e) { alert(t.errMsg(e)); }
    };
    var lf = document.getElementById('logForm');
    if (lf) {
      lf.querySelectorAll('[data-kind]').forEach(function (b) {
        b.onclick = function () {
          lf.querySelectorAll('[data-kind]').forEach(function (x) { x.classList.toggle('on', x === b); });
          lf.kind.value = b.getAttribute('data-kind');
          lf.item.placeholder = lf.kind.value === 'agotado' ? '¿Qué se acabó? Ej. Avena' : 'Ej. Avena, alfalfa, alimento comercial';
          lf.notes.placeholder = lf.kind.value === 'agotado' ? 'Ej. Le queda para 2 días' : 'Ej. Lo trajo el chofer del dueño';
        };
      });
      lf.onsubmit = async function (ev) {
        ev.preventDefault();
        var d = t.formData(lf), file = lf.photo.files[0];
        var btn = lf.querySelector('button[type=submit]');
        btn.disabled = true; btn.textContent = 'Guardando…';
        document.getElementById('err').innerHTML = '';
        var path = null;
        try {
          if (file) path = await uploadPhoto(hid, file);
          await t.q(t.sb.from('feed_logs').insert({
            horse_id: hid, kind: d.kind, item: d.item, quantity: t.nul(d.quantity), notes: t.nul(d.notes),
            log_date: d.log_date || t.today(), photo_path: path, created_by_name: t.myName()
          }));
          t.toast(d.kind === 'agotado' ? (info.can_edit ? 'Guardado. Ahora avísale al dueño 👇' : 'Guardado. El administrador ya lo puede ver') : 'Entrega guardada 📦');
          reload();
        } catch (e) {
          if (path) await t.sb.storage.from(PHOTO_BUCKET).remove([path]);
          document.getElementById('err').innerHTML = '<div class="error">' + esc(t.errMsg(e)) + '</div>';
          btn.disabled = false; btn.textContent = 'Guardar';
        }
      };
    }
    $all('[data-del-log]').forEach(function (b) {
      b.onclick = async function () {
        if (!confirm('¿Borrar este registro?')) return;
        var l = logs.filter(function (x) { return x.id === b.getAttribute('data-del-log'); })[0];
        try {
          await t.q(t.sb.from('feed_logs').delete().eq('id', l.id));
          if (l.photo_path) await t.sb.storage.from(PHOTO_BUCKET).remove([l.photo_path]);
          t.toast('Registro borrado'); reload();
        } catch (e) { alert(t.errMsg(e)); }
      };
    });
    // Compartir la foto como archivo (en el celular se elige WhatsApp y el chat del dueño)
    $all('[data-share]').forEach(function (b) {
      b.onclick = async function () {
        var l = logs.filter(function (x) { return x.id === b.getAttribute('data-share'); })[0];
        var text = noticeText(info, l, null);
        try {
          var blob = await (await fetch(urls[l.photo_path])).blob();
          var f = new File([blob], 'evidencia-' + l.log_date + '.jpg', { type: blob.type || 'image/jpeg' });
          if (navigator.canShare({ files: [f] })) await navigator.share({ files: [f], text: text });
          else window.open(waNotice(info, l, urls[l.photo_path]), '_blank');
        } catch (e) {
          if (e && e.name === 'AbortError') return; // la persona cerró el menú
          window.open(waNotice(info, l, urls[l.photo_path]), '_blank');
        }
      };
    });
  }

  async function uploadPhoto(hid, file) {
    var t = T();
    if (!/^image\//.test(file.type || '') && !/\.(hei[cf])$/i.test(file.name)) throw new Error('La evidencia tiene que ser una foto.');
    var blob = file, type = file.type || 'image/heic', ext = (file.name.split('.').pop() || 'jpg').toLowerCase().slice(0, 5);
    if (/^image\/(jpeg|png|webp)$/.test(type)) {
      try { blob = await t.resizeImage(file, 1600, 0.85); type = 'image/jpeg'; ext = 'jpg'; } catch (e) { blob = file; }
    }
    if (blob.size > 8 * 1048576) throw new Error('La foto pesa más de 8 MB. Prueba con otra más ligera.');
    var rand = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
    var path = hid + '/' + rand + '.' + ext;
    var up = await t.sb.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: type });
    if (up.error) throw up.error;
    return path;
  }

  // ---------- Alimentación en la Ficha del caballo ----------
  // Resumen de la dieta para la Ficha del caballo. Si no tienes permiso de verla, no se muestra nada.
  async function feedSummary(hid) {
    try {
      var info = await feedInfo(hid);
      if (!info) return '';
      var diet = (await T().q(T().sb.from('horse_diets').select('*').eq('horse_id', hid).maybeSingle())) || {};
      return '<div class="section card"><div class="section-head"><h2>🥕 Alimentación</h2><a class="btn small ghost" href="#/caballo/' + hid + '/alimentacion">Ver todo</a></div>' +
        (info.stable_name ? '<p class="muted small" style="margin:0">' + T().placeIcon(T().placeById(info.stable_id)) + ' ' + esc(info.stable_name) + '</p>' : '') + dietList(diet) + '</div>';
    } catch (e) {
      if (e === T().STALE) throw e;
      return ''; // si falla, la ficha se muestra igual sin la alimentación
    }
  }
  // ¿Este caballo está en una pensión donde puedo ver su alimentación? Regresa el id de la pensión
  async function feedStable(hid) {
    try { var info = await feedInfo(hid); return info && info.stable_id; } catch (e) { if (e === T().STALE) throw e; return null; }
  }

  // ---------- Enrutador del módulo ----------
  window.TrotPension = {
    feedSummary: feedSummary,
    feedStable: feedStable,
    workSection: workSection,
    handles: function (parts) {
      return parts[0] === 'pensiones' || (parts[0] === 'pension' && !!parts[1]) || (parts[0] === 'unirme' && !!parts[1]);
    },
    route: async function (parts) {
      // Todo necesita cuenta: después de entrar regresa aquí (por ejemplo, al enlace para pedir acceso)
      if (!T().state.session) { sessionStorage.setItem('trotapp_back', '/' + parts.join('/')); T().go('/entrar'); return; }
      if (parts[0] === 'pensiones') return viewStables();
      if (parts[0] === 'unirme') return viewJoin(decodeURIComponent(parts[1]).replace(/[^0-9a-z]/gi, '').toUpperCase());
      if (parts[0] === 'pension' && parts[2] === 'caballo' && parts[3] && parts[4] === 'bitacora') return viewHorseLog(parts[3], parts[1]);
      if (parts[0] === 'pension' && parts[2] === 'caballo' && parts[3]) return viewHorseFeed(parts[3], parts[1]);
      return viewStable(parts[1], parts[2]);
    },
    viewHorseFeed: viewHorseFeed
  };
})();
