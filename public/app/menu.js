/* TrotApp · MENÚ (las 3 rayitas ☰ de arriba a la derecha) y CONFIGURACIÓN
 * - El botón lo pone app.js en la barra de arriba de todas las pantallas (función shell).
 * - Al tocarlo se abre un panel desde la derecha con:
 *     1) Tu nombre y tu perfil, con "Cambiar" para pasar, por ejemplo, de Dueño a Pensión en un toque.
 *     2) "Para tu perfil": los atajos que más usa ese perfil (cambian solos al cambiar de perfil).
 *     3) "Todo TrotApp": Inicio, Caballos, Eventos, Reportes, Pensiones, Contactos, Avisos.
 *     4) "Tu cuenta": Mi cuenta, Configuración, Página de TrotApp y Cerrar sesión.
 *   Sin cuenta: Entrar, Crear cuenta y Ver eventos (para quien solo quiere mirar).
 * - Ruta #/configuracion: contraseña, instalar en el celular y datos de ejemplo.
 * Usa las herramientas de app.js a través de window.Trot.
 */
(function () {
  'use strict';

  function T() { return window.Trot; }
  function esc(v) { return T().esc(v); }

  // ---------- Qué va en "Para tu perfil" ----------
  // Cada perfil ve primero lo que más usa. [ícono, texto, enlace]
  var FOR_PROFILE = {
    dueno: [['🐴', 'Mis caballos', '#/caballos'], ['➕', 'Agregar caballo', '#/caballos/nuevo'], ['✍️', 'Registrar algo', '#/registrar'], ['📊', 'Reporte del mes', '#/reportes']],
    criador: [['🤰', 'Yeguas y reproducción', '#/caballos'], ['➕', 'Agregar caballo o potro', '#/caballos/nuevo'], ['✍️', 'Registrar chequeo', '#/registrar'], ['📊', 'Reporte del mes', '#/reportes']],
    veterinario: [['✍️', 'Registrar visita', '#/registrar'], ['🐴', 'Caballos que atiendo', '#/caballos'], ['👥', 'Mis clientes', '#/contactos'], ['📊', 'Reporte del mes', '#/reportes']],
    herrero: [['✍️', 'Registrar herraje', '#/registrar'], ['🐴', 'Caballos que atiendo', '#/caballos'], ['👥', 'Mis clientes', '#/contactos'], ['📊', 'Reporte del mes', '#/reportes']],
    entrenador: [['✍️', 'Registrar entrenamiento', '#/registrar'], ['🐴', 'Caballos que entreno', '#/caballos'], ['👥', 'Mis clientes', '#/contactos'], ['🏆', 'Eventos', '#/eventos']],
    caballerango: [['🏡', 'La pensión donde trabajo', '#/pensiones'], ['✍️', 'Registrar en la bitácora', '#/registrar'], ['🐴', 'Caballos que cuido', '#/caballos']],
    pension: [['🏡', 'Mi pensión, rancho o hípico', '#/pensiones'], ['📊', 'Reporte mensual', '#/reportes'], ['🐴', 'Caballos', '#/caballos'], ['👥', 'Dueños y equipo', '#/contactos']],
    organizador: [['📣', 'Organizar evento', '#/organizar'], ['🏆', 'Ver eventos', '#/eventos'], ['🎟️', 'Mis inscripciones', '#/mis-eventos']],
    otro: [['🏆', 'Descubrir eventos', '#/eventos'], ['🎟️', 'Mis inscripciones', '#/mis-eventos'], ['➕', 'Registrar mi primer caballo', '#/caballos/nuevo']]
  };
  var ALL = [
    ['🏠', 'Inicio', '#/'],
    ['🐴', 'Caballos', '#/caballos'],
    ['🏆', 'Eventos', '#/eventos'],
    ['📊', 'Reportes', '#/reportes'],
    ['🏡', 'Pensiones y ranchos', '#/pensiones'],
    ['👥', 'Contactos', '#/contactos'],
    ['🔔', 'Avisos', '#/avisos']
  ];

  function link(it) {
    var here = (location.hash || '#/') === it[2];
    return '<a class="mn-link' + (here ? ' on' : '') + '" href="' + it[2] + '"><span class="mn-ic">' + it[0] + '</span><span>' + esc(it[1]) + '</span></a>';
  }

  // ---------- Contenido del panel ----------
  function drawerHtml() {
    var t = T(), st = t.state;
    var html = '<div class="mn-head"><button class="mn-close" data-mn-close aria-label="Cerrar menú">✕</button>';
    if (!st.session) {
      html += '<picture><source srcset="/brand/logo-dark.png?v=3" media="(prefers-color-scheme: dark)"><img class="mn-logo" src="/brand/logo.png?v=3" alt="TrotApp"></picture>' +
        '<p class="muted small">¿Te gustan los caballos? Mira los eventos sin cuenta, o crea tu cuenta gratis para llevar a tus caballos.</p></div>' +
        '<div class="mn-body"><div class="mn-sec">' +
        link(['👤', 'Entrar', '#/entrar']) +
        link(['➕', 'Crear cuenta', '#/crear-cuenta']) +
        link(['🏆', 'Ver eventos', '#/eventos']) +
        '<a class="mn-link" href="/"><span class="mn-ic">🐴</span><span>Conoce TrotApp</span></a>' +
        '</div></div>';
      return html;
    }
    var p = st.profile || {};
    var ptype = t.myProfileType();
    var pr = t.PROFILES[ptype];
    var hasType = 'account_type' in p; // si aún no se corre el SQL de perfiles, no se ofrece cambiar
    html += '<div class="mn-user"><div class="mn-av">' + t.initials(p.full_name || st.session.user.email) + '</div>' +
      '<div class="mn-who"><strong>' + esc(p.full_name || 'Tu cuenta') + '</strong><span class="muted small">' + esc(st.session.user.email) + '</span></div></div>' +
      (hasType ? '<button class="mn-profile" data-mn-switch aria-expanded="false"><span class="mn-ic">' + (pr ? pr.ic : '❔') + '</span>' +
        '<span class="mn-pt"><small>Tu perfil</small><b>' + esc(pr ? pr.label : 'Elige tu perfil') + '</b></span><span class="mn-change">Cambiar ›</span></button>' +
        '<div class="mn-profiles hidden" id="mnProfiles"><p class="muted small">¿Cómo vas a usar TrotApp ahora? Cambia lo que ves primero; tus permisos en cada caballo no cambian.</p>' +
        Object.keys(t.PROFILES).map(function (k) {
          var x = t.PROFILES[k];
          return '<button class="mn-pick' + (k === ptype ? ' on' : '') + '" data-mn-type="' + k + '"><span class="mn-ic">' + x.ic + '</span><span class="mn-pt"><b>' + esc(x.label) + '</b><small>' + esc(x.desc) + '</small></span>' + (k === ptype ? '<span class="mn-check">✓</span>' : '') + '</button>';
        }).join('') + '</div>' : '') +
      '</div>';
    html += '<div class="mn-body">';
    var mine = FOR_PROFILE[ptype];
    if (mine) html += '<div class="mn-sec"><h3>Para tu perfil</h3>' + mine.map(link).join('') + '</div>';
    html += '<div class="mn-sec"><h3>Todo TrotApp</h3>' + ALL.map(link).join('') + '</div>';
    html += '<div class="mn-sec"><h3>Tu cuenta</h3>' +
      link(['👤', 'Mi cuenta', '#/cuenta']) +
      link(['⚙️', 'Configuración', '#/configuracion']) +
      '<a class="mn-link" href="/"><span class="mn-ic">🐴</span><span>Página de TrotApp</span></a>' +
      '<button class="mn-link danger" data-mn-logout><span class="mn-ic">🚪</span><span>Cerrar sesión</span></button>' +
      '</div></div>';
    return html;
  }

  // ---------- Abrir y cerrar ----------
  var lastFocus = null;
  function open() {
    var d = document.getElementById('mnDrawer');
    if (!d) {
      d = document.createElement('div');
      d.id = 'mnDrawer';
      d.className = 'mn-wrap';
      d.innerHTML = '<div class="mn-shade" data-mn-close></div><aside class="mn-panel" role="dialog" aria-modal="true" aria-label="Menú"></aside>';
      document.body.appendChild(d);
      d.addEventListener('click', onClick);
    }
    d.querySelector('.mn-panel').innerHTML = drawerHtml();
    lastFocus = document.activeElement;
    d.classList.add('open');
    document.body.classList.add('mn-lock');
    var b = document.getElementById('mnBtn');
    if (b) b.setAttribute('aria-expanded', 'true');
    setTimeout(function () { var c = d.querySelector('.mn-close'); if (c) c.focus(); }, 50);
  }
  function close() {
    var d = document.getElementById('mnDrawer');
    if (!d || !d.classList.contains('open')) return;
    d.classList.remove('open');
    document.body.classList.remove('mn-lock');
    var b = document.getElementById('mnBtn');
    if (b) b.setAttribute('aria-expanded', 'false');
    if (lastFocus && lastFocus.focus && document.body.contains(lastFocus)) lastFocus.focus();
  }

  async function onClick(ev) {
    var t = T();
    var el = ev.target.closest('[data-mn-close],[data-mn-switch],[data-mn-type],[data-mn-logout],a');
    if (!el) return;
    if (el.hasAttribute('data-mn-close')) { close(); return; }
    if (el.hasAttribute('data-mn-switch')) {
      var box = document.getElementById('mnProfiles');
      var show = box.classList.contains('hidden');
      box.classList.toggle('hidden', !show);
      el.setAttribute('aria-expanded', String(show));
      return;
    }
    if (el.hasAttribute('data-mn-type')) {
      var type = el.getAttribute('data-mn-type');
      if (type === t.myProfileType()) { close(); return; }
      el.disabled = true;
      try {
        t.state.profile = await t.q(t.sb.from('profiles').update({ account_type: type }).eq('id', t.uid()).select().single());
        t.toast('Ahora usas TrotApp como ' + t.PROFILES[type].label);
        close();
        // Volver al inicio para ver los accesos del nuevo perfil
        if ((location.hash || '#/') === '#/' || location.hash === '#') window.dispatchEvent(new HashChangeEvent('hashchange')); else t.go('/');
      } catch (e) { el.disabled = false; alert(t.errMsg(e)); }
      return;
    }
    if (el.hasAttribute('data-mn-logout')) {
      close();
      await t.sb.auth.signOut();
      return;
    }
    // Cualquier enlace: cerrar el menú (si ya estás en esa pantalla, solo se cierra)
    close();
  }

  document.addEventListener('click', function (ev) {
    if (ev.target.closest('#mnBtn')) { ev.preventDefault(); open(); }
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') close(); });
  window.addEventListener('hashchange', close);

  // Botón de las 3 rayitas (lo pone app.js en la barra de arriba)
  function button() {
    return '<button class="mn-btn" id="mnBtn" aria-label="Abrir menú" aria-expanded="false" aria-haspopup="dialog"><span></span><span></span><span></span></button>';
  }

  // ---------- Configuración ----------
  function viewSettings() {
    var t = T(), seq = t.seq();
    if (!t.state.session) { t.go('/entrar'); return; }
    var standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    t.shell({ seq: seq, back: '#/', title: 'Configuración' },
      '<h1>⚙️ Configuración</h1>' +
      '<div class="section card"><h2>🔑 Contraseña</h2><p class="muted small">Cámbiala cuando quieras. Te pediremos la nueva dos veces para evitar errores.</p>' +
      '<div id="pwErr"></div><form id="pwForm" autocomplete="off">' +
      '<div class="field"><label>Contraseña nueva</label><input name="pw" type="password" minlength="6" required autocomplete="new-password" placeholder="Mínimo 6 caracteres"></div>' +
      '<div class="field"><label>Escríbela otra vez</label><input name="pw2" type="password" minlength="6" required autocomplete="new-password"></div>' +
      '<button class="btn" type="submit">Cambiar contraseña</button></form></div>' +
      '<div class="section card"><h2>📱 Instalar en tu celular</h2>' +
      (standalone ? '<p class="muted small">✅ Ya tienes TrotApp instalada como app.</p>'
        : '<p class="muted small"><b>iPhone (Safari):</b> toca Compartir y luego <b>“Agregar a inicio”</b>.<br><b>Android (Chrome):</b> abre el menú ⋮ y elige <b>“Instalar app”</b> o <b>“Agregar a pantalla de inicio”</b>.<br>TrotApp quedará como una app más.</p>') + '</div>' +
      '<div class="section card"><h2>🐴 Datos de ejemplo</h2><p class="muted small">Solo para hacer una demostración: agrega a tu cuenta 3 caballos inventados (Canela del Valle, Relámpago y Trueno) con historial. Después puedes eliminarlos desde su ficha.</p><button class="btn ghost" id="seed">Cargar ejemplo</button></div>' +
      '<div class="section card"><h2>🔒 Privacidad</h2><p class="muted small">Cada caballo solo lo ve su dueño y la gente de su equipo. Lo que ve cada quien lo decide el papel que tiene en el equipo de ese caballo, no tu perfil.</p>' +
      '<a class="btn ghost small" href="#/cuenta">👤 Ir a mi cuenta</a></div>' +
      '<p class="muted small" style="text-align:center;margin-top:20px">TrotApp · versión de prueba</p>');
    document.getElementById('pwForm').onsubmit = async function (ev) {
      ev.preventDefault();
      var f = ev.target, err = document.getElementById('pwErr');
      err.innerHTML = '';
      if (f.pw.value !== f.pw2.value) { err.innerHTML = '<div class="error">Las dos contraseñas no son iguales.</div>'; return; }
      var btn = f.querySelector('button');
      btn.disabled = true;
      try {
        var r = await t.sb.auth.updateUser({ password: f.pw.value });
        if (r.error) throw r.error;
        f.reset();
        t.toast('Contraseña cambiada ✓');
      } catch (e) { err.innerHTML = '<div class="error">' + esc(t.errMsg(e)) + '</div>'; }
      btn.disabled = false;
    };
    document.getElementById('seed').onclick = t.seedDemo;
  }

  window.TrotMenu = {
    button: button,
    open: open,
    close: close,
    handles: function (parts) { return parts[0] === 'configuracion'; },
    route: function () { return viewSettings(); }
  };
})();
