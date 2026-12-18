/* TrotApp · REPORTES MENSUALES
 * Ruta: #/reportes (este mes, mis caballos) · #/reportes/:alcance/:AAAA-MM
 *   alcance = "mios" (todos los caballos que veo) o el id de una pensión que administro o donde trabajo.
 * Junta lo que pasó en el mes: bitácora por tipo (veterinario, herraje, vacunas…), entregas de alimento,
 * dinero de la pensión (solo quien lo puede ver) y lo que toca el mes siguiente.
 * Se imprime o se guarda en PDF con el botón 🖨️ (el navegador ofrece "Guardar como PDF").
 * No cambia nada en la base de datos: solo lee, y cada quien ve solo lo que ya tiene permiso de ver.
 * Usa las herramientas de app.js a través de window.Trot.
 */
(function () {
  'use strict';

  var MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var COLS = [ // columnas de la tabla por caballo
    ['veterinaria', '🩺', 'Vet.'],
    ['herraje', '🔨', 'Herraje'],
    ['vacuna', '💉', 'Vacunas'],
    ['desparasitacion', '🪱', 'Desp.'],
    ['otros', '📝', 'Otros']
  ];
  var money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

  function T() { return window.Trot; }
  function esc(v) { return T().esc(v); }
  function mxn(n) { return money.format(Number(n) || 0); }
  function monthName(ym) { var p = ym.split('-'); return MONTH_NAMES[+p[1] - 1] + ' ' + p[0]; }
  function thisMonth() { return T().today().slice(0, 7); }
  function monthEnd(ym) { var p = ym.split('-'); var d = new Date(+p[0], +p[1], 0); return T().toStr(d); }
  function shiftMonth(ym, n) { var p = ym.split('-'); var d = new Date(+p[0], +p[1] - 1 + n, 1); return T().toStr(d).slice(0, 7); }
  async function soft(promise) { try { return await T().q(promise); } catch (e) { return null; } } // si falta un SQL, esa parte no sale

  async function viewReport(scope, ym) {
    var t = T(), seq = t.seq();
    if (!t.state.session) { t.go('/entrar'); return; }
    scope = scope || localStorage.getItem('trotapp_report_scope') || 'mios';
    ym = /^\d{4}-\d{2}$/.test(ym || '') ? ym : thisMonth();
    t.loading();

    var stables = (await soft(t.sb.rpc('my_stables'))) || [];
    stables = stables.filter(function (s) { return s.is_admin || s.status === 'aprobado'; });
    var stable = stables.filter(function (s) { return s.id === scope; })[0] || null;
    if (scope !== 'mios' && !stable) scope = 'mios';
    localStorage.setItem('trotapp_report_scope', scope);

    var start = ym + '-01', end = monthEnd(ym), nextEnd = t.addDays(end, 31);

    // Caballos del reporte
    var horses;
    if (stable) {
      var board = (await soft(t.sb.rpc('stable_board', { sid: stable.id }))) || [];
      horses = board.map(function (b) { return { id: b.horse_id, name: b.name, owner_name: b.owner_name }; });
    } else {
      horses = (await t.q(t.sb.from('horses').select('id,name,owner_name').order('name'))) || [];
    }
    var ids = horses.map(function (h) { return h.id; });
    var byId = {};
    horses.forEach(function (h) { byId[h.id] = h; });

    var events = [], feed = [], charges = null, payments = null, staff = null;
    if (ids.length) {
      var r = await Promise.all([
        t.q(t.sb.from('horse_events').select('id,horse_id,type,event_date,title,next_date,created_by_name,created_at')
          .in('horse_id', ids).lte('event_date', end).order('event_date', { ascending: false }).order('created_at', { ascending: false }).limit(2000)),
        soft(t.sb.from('feed_logs').select('horse_id,kind,log_date,item,quantity').in('horse_id', ids).gte('log_date', start).lte('log_date', end)),
        stable ? (stable.is_admin ? soft(t.sb.from('stable_charges').select('horse_id,amount,due_date,concept').eq('stable_id', stable.id).gte('due_date', start).lte('due_date', end)) : null)
          : soft(t.sb.from('stable_charges').select('horse_id,amount,due_date,concept').in('horse_id', ids).gte('due_date', start).lte('due_date', end)),
        stable ? (stable.is_admin ? soft(t.sb.from('stable_payments').select('horse_id,amount,paid_on,status').eq('stable_id', stable.id).gte('paid_on', start).lte('paid_on', end)) : null)
          : soft(t.sb.from('stable_payments').select('horse_id,amount,paid_on,status').in('horse_id', ids).gte('paid_on', start).lte('paid_on', end)),
        stable && stable.is_admin ? soft(t.sb.from('stable_staff').select('id', { count: 'exact', head: true }).eq('stable_id', stable.id).eq('status', 'aprobado')) : null
      ]);
      events = r[0] || []; feed = r[1] || []; charges = r[2]; payments = r[3]; staff = r[4];
    }
    if (seq !== t.seq()) throw t.STALE;

    var monthEv = events.filter(function (e) { return e.event_date >= start; });
    // Lo que toca el mes siguiente: el registro más reciente de cada caballo y tipo con próxima fecha
    var latest = {};
    events.forEach(function (e) { var k = e.horse_id + '|' + e.type; if (!latest[k]) latest[k] = e; });
    var upcoming = Object.keys(latest).map(function (k) { return latest[k]; })
      .filter(function (e) { return e.next_date && e.next_date > end && e.next_date <= nextEnd; })
      .sort(function (a, b) { return a.next_date < b.next_date ? -1 : 1; });
    var overdue = Object.keys(latest).map(function (k) { return latest[k]; })
      // (es el registro más reciente, así que si ya se hizo, habría uno más nuevo)
      .filter(function (e) { return e.next_date && e.next_date >= start && e.next_date <= end && e.next_date < t.today(); });

    // Conteos por caballo
    var per = {};
    horses.forEach(function (h) { per[h.id] = { veterinaria: 0, herraje: 0, vacuna: 0, desparasitacion: 0, otros: 0, entrega: 0, agotado: 0, pagado: 0, cargos: 0 }; });
    monthEv.forEach(function (e) { var c = per[e.horse_id]; if (!c) return; if (c[e.type] !== undefined && e.type !== 'otros') c[e.type]++; else c.otros++; });
    feed.forEach(function (f) { var c = per[f.horse_id]; if (c) c[f.kind === 'agotado' ? 'agotado' : 'entrega']++; });
    var paidOk = 0, paidWait = 0, chargeSum = 0;
    (payments || []).forEach(function (p) { if (p.status === 'confirmado') { paidOk += Number(p.amount); if (per[p.horse_id]) per[p.horse_id].pagado += Number(p.amount); } else paidWait += Number(p.amount); });
    (charges || []).forEach(function (c) { chargeSum += Number(c.amount); if (per[c.horse_id]) per[c.horse_id].cargos += Number(c.amount); });
    var showMoney = !!(payments && (payments.length || (charges && charges.length)));

    function total(k) { return horses.reduce(function (s, h) { return s + per[h.id][k]; }, 0); }
    var TYPES = t.TYPES;

    // ---------- Pantalla ----------
    var scopeName = stable ? stable.name : 'Mis caballos';
    var html = '<div class="rp-tools no-print">' +
      '<h1>📊 Reportes</h1><p class="muted">Un resumen de cada mes para revisar, imprimir o mandar a los dueños.</p>' +
      '<form id="rpForm" class="card rp-pick"><div class="grid2">' +
      '<div class="field"><label>¿De qué?</label><select name="scope"><option value="mios">🐴 Mis caballos (todos los que veo)</option>' +
      stables.map(function (s) { return '<option value="' + s.id + '"' + (stable && stable.id === s.id ? ' selected' : '') + '>🏡 ' + esc(s.name) + (s.is_admin ? '' : ' (donde trabajo)') + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label>Mes</label><div class="rp-month"><a class="btn ghost small" href="#/reportes/' + scope + '/' + shiftMonth(ym, -1) + '" aria-label="Mes anterior">‹</a>' +
      '<input name="month" type="month" value="' + ym + '" max="' + thisMonth() + '" required>' +
      (ym < thisMonth() ? '<a class="btn ghost small" href="#/reportes/' + scope + '/' + shiftMonth(ym, 1) + '" aria-label="Mes siguiente">›</a>' : '<span class="btn ghost small" aria-hidden="true" style="visibility:hidden">›</span>') + '</div></div>' +
      '</div></form>' +
      '<div class="btn-row" style="margin:12px 0 4px"><button class="btn" id="rpPrint">🖨️ Imprimir o guardar PDF</button><button class="btn ghost" id="rpShare">💬 Mandar resumen por WhatsApp</button></div></div>';

    html += '<article class="rp-sheet card">' +
      '<header class="rp-head"><picture><source srcset="/brand/logo-dark.png?v=3" media="(prefers-color-scheme: dark)"><img src="/brand/logo.png?v=3" alt="TrotApp"></picture>' +
      '<div><h2>Reporte de ' + monthName(ym) + '</h2><div class="muted">' + (stable ? '🏡 ' : '🐴 ') + esc(scopeName) + ' · ' + horses.length + ' caballo' + (horses.length === 1 ? '' : 's') +
      (staff && staff.count ? ' · ' + staff.count + ' en el personal' : '') + '</div>' +
      '<div class="muted small">Hecho el ' + t.fmt(t.today()) + ' por ' + esc(t.myName()) + '</div></div></header>';

    if (!horses.length) {
      html += '<div class="empty small"><p>' + (stable ? 'Todavía no hay caballos en esta pensión.' : 'Aún no tienes caballos. Agrega uno para ver su reporte.') + '</p></div></article>';
    } else {
      html += '<div class="rp-stats">' +
        stat(monthEv.length, 'registros en la bitácora') +
        stat(total('veterinaria'), 'visitas del veterinario') +
        stat(total('herraje'), 'herrajes') +
        stat(total('vacuna') + total('desparasitacion'), 'vacunas y desparasitaciones') +
        (feed.length ? stat(total('entrega'), 'entregas de alimento') + stat(total('agotado'), 'avisos de “se acabó”') : '') +
        '</div>';

      if (showMoney) {
        html += '<h3>💳 Pensión: dinero del mes</h3><div class="rp-stats money">' +
          stat(mxn(chargeSum), 'por cobrar en el mes') +
          stat(mxn(paidOk), 'pagado y confirmado') +
          (paidWait ? stat(mxn(paidWait), 'pagos por confirmar') : '') +
          stat(mxn(Math.max(0, chargeSum - paidOk)), 'falta por pagar de este mes') + '</div>';
      }

      html += '<h3>🐴 Por caballo</h3><div class="rp-table-wrap"><table class="rp-table"><thead><tr><th>Caballo</th>' +
        COLS.map(function (c) { return '<th title="' + c[2] + '">' + c[2] + '</th>'; }).join('') +
        (feed.length ? '<th>Alimento</th>' : '') + (showMoney ? '<th>Pagado</th>' : '') + '</tr></thead><tbody>' +
        horses.map(function (h) {
          var c = per[h.id];
          return '<tr><td><a href="#/caballo/' + h.id + '">' + esc(h.name) + '</a>' + (stable && h.owner_name ? '<div class="muted small">' + esc(h.owner_name) + '</div>' : '') + '</td>' +
            COLS.map(function (k) { return '<td class="n' + (c[k[0]] ? '' : ' z') + '">' + c[k[0]] + '</td>'; }).join('') +
            (feed.length ? '<td class="n' + (c.entrega + c.agotado ? '' : ' z') + '">' + c.entrega + (c.agotado ? ' <span class="tag red">' + c.agotado + ' se acabó</span>' : '') + '</td>' : '') +
            (showMoney ? '<td class="n">' + (c.pagado ? mxn(c.pagado) : (c.cargos ? '<span class="tag amber">Pendiente</span>' : '—')) + '</td>' : '') + '</tr>';
        }).join('') + '</tbody></table></div>';

      html += '<h3>📝 Lo que pasó en el mes</h3>' + (monthEv.length ? '<ul class="rp-log">' + monthEv.slice().sort(function (a, b) { return a.event_date < b.event_date ? -1 : a.event_date > b.event_date ? 1 : 0; }).map(function (e) {
        var ty = TYPES[e.type] || TYPES.otro;
        return '<li><span class="rp-date">' + t.fmtShort(e.event_date) + '</span><span><b>' + esc((byId[e.horse_id] || {}).name || '') + '</b> · ' + ty.ic + ' ' + esc(ty.label) +
          (e.title ? ': ' + esc(e.title) : '') + (e.created_by_name ? ' <span class="muted small">(' + esc(e.created_by_name) + ')</span>' : '') + '</span></li>';
      }).join('') + '</ul>' : '<p class="muted small">No hubo registros en la bitácora este mes.</p>');

      if (overdue.length) html += '<h3>⚠️ Tocaba este mes y no está registrado</h3><ul class="rp-log">' + overdue.map(upRow).join('') + '</ul>';
      html += '<h3>📅 Lo que toca el próximo mes</h3>' + (upcoming.length ? '<ul class="rp-log">' + upcoming.map(upRow).join('') + '</ul>' : '<p class="muted small">Nada programado para los siguientes 31 días.</p>');
      html += '</article>';
    }
    function upRow(e) {
      var ty = TYPES[e.type] || TYPES.otro;
      return '<li><span class="rp-date">' + t.fmtShort(e.next_date) + '</span><span><b>' + esc((byId[e.horse_id] || {}).name || '') + '</b> · ' + ty.ic + ' ' + esc(ty.next) + '</span></li>';
    }
    function stat(v, label) { return '<div class="rp-stat"><b>' + v + '</b><span>' + label + '</span></div>'; }

    t.shell({ seq: seq, back: '#/', title: 'Reportes' }, html);

    var f = document.getElementById('rpForm');
    function apply() { if (f.month.value) t.go('/reportes/' + f.scope.value + '/' + f.month.value); }
    f.scope.onchange = apply;
    f.month.onchange = apply;
    f.onsubmit = function (ev) { ev.preventDefault(); apply(); };
    document.getElementById('rpPrint').onclick = function () { window.print(); };
    document.getElementById('rpShare').onclick = function () {
      var lines = ['*TrotApp · Reporte de ' + monthName(ym) + '*', (stable ? '🏡 ' : '🐴 ') + scopeName + ' (' + horses.length + ' caballos)', '',
        '• ' + monthEv.length + ' registros en la bitácora',
        '• ' + total('veterinaria') + ' visitas del veterinario, ' + total('herraje') + ' herrajes',
        '• ' + (total('vacuna') + total('desparasitacion')) + ' vacunas y desparasitaciones'];
      if (feed.length) lines.push('• ' + total('entrega') + ' entregas de alimento');
      if (showMoney) lines.push('• Pagado: ' + mxn(paidOk) + ' de ' + mxn(chargeSum));
      if (upcoming.length) { lines.push('', 'Próximo mes:'); upcoming.slice(0, 8).forEach(function (e) { lines.push('• ' + t.fmtShort(e.next_date) + ' ' + ((byId[e.horse_id] || {}).name || '') + ': ' + (TYPES[e.type] || TYPES.otro).next); }); }
      window.open('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')), '_blank');
    };
  }

  window.TrotReportes = {
    handles: function (parts) { return parts[0] === 'reportes'; },
    route: function (parts) { return viewReport(parts[1], parts[2]); }
  };
})();
