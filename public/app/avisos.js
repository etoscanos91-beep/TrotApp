/* TrotApp · Avisos dentro de la app
 * Ruta: #/avisos (pide cuenta). Los avisos los crea la base de datos (inscripciones, lugares liberados,
 * cambios de fecha o lugar, cancelaciones…). Cada quien solo ve los suyos.
 */
(function () {
  'use strict';

  function T() { return window.Trot; }

  var ICONS = {
    inscripcion: '🎟️', lugar_liberado: '🎉', oferta_vencida: '⌛', aprobada: '✅', rechazada: '✖️', retirada: '✖️',
    solicitud_nueva: '📝', lugar_aceptado: '🙌', evento_cancelado: '🚫', inscripciones_pausadas: '⏸️',
    cambio_fecha: '📅', cambio_lugar: '📍',
    pago_proximo: '💳', pago_vencido: '⚠️', pago_por_confirmar: '🧾', pago_confirmado: '✅',
    dieta_cambiada: '🥕'
  };
  function ago(ts) {
    var mins = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
    if (mins < 1) return 'ahora';
    if (mins < 60) return 'hace ' + mins + ' min';
    var h = Math.round(mins / 60);
    if (h < 24) return 'hace ' + h + ' h';
    var d = Math.round(h / 24);
    return d < 30 ? 'hace ' + d + (d === 1 ? ' día' : ' días') : T().fmt(String(ts).slice(0, 10));
  }

  async function viewNotices() {
    var t = T(), seq = t.seq();
    t.loading();
    var list = await t.q(t.sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(100));
    var unread = list.filter(function (n) { return !n.read_at; }).length;
    var html = '<div class="section-head"><h1 style="margin:0">Avisos</h1>' +
      (unread ? '<span class="tag green">' + unread + (unread === 1 ? ' nuevo' : ' nuevos') + '</span>' : '') + '</div>';
    if (!list.length) {
      html += '<div class="card empty"><div class="big">🔔</div><p>No tienes avisos. Aquí te avisaremos de tus inscripciones, cambios en los eventos y pagos de la pensión.</p></div>';
    } else {
      html += '<div class="list">' + list.map(function (n) {
        var inner = '<div class="ev-ic" style="background:var(--soft)">' + (ICONS[n.kind] || '🔔') + '</div>' +
          '<div class="info"><strong>' + t.esc(n.title) + '</strong>' + (n.body ? '<div class="small">' + t.esc(n.body) + '</div>' : '') +
          '<div class="muted small">' + ago(n.created_at) + '</div></div>';
        var cls = 'card notif' + (n.read_at ? '' : ' unread');
        return /^#\/[\w\-\/]*$/.test(n.link || '') ? '<a class="' + cls + '" href="' + t.esc(n.link) + '">' + inner + '<span class="chev">›</span></a>' : '<div class="' + cls + '">' + inner + '</div>';
      }).join('') + '</div>';
    }
    t.shell({ seq: seq, back: '#/', title: 'Avisos' }, html);
    // Al verlos, quedan como leídos (se siguen viendo resaltados hasta salir de la pantalla)
    if (unread) {
      try {
        await t.q(t.sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null));
        t.updateBell();
      } catch (e) { /* no es grave */ }
    }
  }

  window.TrotAvisos = { viewNotices: viewNotices };
})();
