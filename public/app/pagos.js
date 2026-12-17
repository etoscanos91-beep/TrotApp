/* TrotApp · Módulo de PAGOS DE LA PENSIÓN (control de cobros; no se cobra dentro de la app)
 * Rutas: #/pagos/:hid (pagos de un caballo: el administrador de la pensión cobra, el dueño ve lo que debe)
 *        #/pension/:id/cobros (pestaña Cobros de la pensión, la arma pension.js con stableSection)
 * También pone un resumen en el Inicio del dueño (homeSection) y en la Ficha del caballo (horseSummary).
 * Datos: stable_fees, stable_charges, stable_payments (ver supabase/migrations/20261222000000_pagos_pension.sql)
 *
 * Cómo se calcula lo que se debe: cada mes se crea un cargo (la mensualidad). Los pagos confirmados
 * se van aplicando a los cargos más viejos primero. Lo que no alcanza a cubrirse es lo que se debe.
 */
(function () {
  'use strict';

  var BUCKET = 'payment-receipts';
  var METHODS = { efectivo: '💵 Efectivo', transferencia: '🏦 Transferencia', deposito: '🏧 Depósito', tarjeta: '💳 Tarjeta', otro: 'Otro' };
  var MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

  function T() { return window.Trot; }
  function esc(v) { return T().esc(v); }
  function $(id) { return document.getElementById(id); }
  function $all(sel) { return document.querySelectorAll(sel); }
  function mxn(n) { return money.format(Number(n) || 0); }
  function num(n) { return Math.round((Number(n) || 0) * 100) / 100; }

  // Crea las mensualidades que falten y los avisos de pago (si aún no se corre el SQL, no pasa nada)
  async function sync() { try { await T().sb.rpc('pension_sync'); } catch (e) { /* sin conexión: no es grave */ } }

  // Aplica los pagos confirmados a los cargos más viejos primero y dice cómo va cada cargo
  function settle(charges, payments) {
    var today = T().today();
    var paid = payments.filter(function (p) { return p.status === 'confirmado'; }).reduce(function (a, p) { return a + num(p.amount); }, 0);
    var left = paid, owed = 0, overdue = 0;
    var list = charges.slice().sort(function (a, b) { return a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : (a.created_at < b.created_at ? -1 : 1); });
    list.forEach(function (c) {
      var amt = num(c.amount);
      c.covered = Math.min(amt, Math.max(left, 0));
      left = num(left - c.covered);
      c.pending = num(amt - c.covered);
      c.days = T().diffDays(today, c.due_date);
      if (amt === 0) c.state = 'cero';
      else if (!c.pending) c.state = 'pagado';
      else if (c.days < 0) c.state = 'vencido';
      else if (c.days <= 7) c.state = 'proximo';
      else c.state = 'pendiente';
      if (c.pending && c.days <= 0) owed = num(owed + c.pending);
      if (c.pending && c.days < 0) overdue = num(overdue + c.pending);
    });
    var due = list.filter(function (c) { return c.days <= 0; }).reduce(function (a, c) { return a + num(c.amount); }, 0);
    var next = list.filter(function (c) { return c.pending && c.days > 0; })[0] || null;
    return { charges: list, owed: owed, overdue: overdue, credit: Math.max(0, num(paid - due)), next: next };
  }

  function stateTag(c) {
    if (c.state === 'cero') return '<span class="tag gray">No se cobra</span>';
    if (c.state === 'pagado') return '<span class="tag green">✓ Pagado</span>';
    var part = c.covered ? ' · faltan ' + mxn(c.pending) : '';
    if (c.state === 'vencido') return '<span class="tag red">Vencido' + part + '</span>';
    if (c.state === 'proximo') return '<span class="tag amber">' + (c.days === 0 ? 'Vence hoy' : 'Vence en ' + c.days + (c.days === 1 ? ' día' : ' días')) + part + '</span>';
    return '<span class="tag">Pendiente' + part + '</span>';
  }
  // Resumen en una línea (para listas)
  function statusLine(owed, nextDue, nextAmount, hasFee) {
    var t = T();
    if (owed > 0) return '<span class="tag red">Debe ' + mxn(owed) + '</span>';
    if (nextDue) {
      var d = t.diffDays(t.today(), nextDue);
      return '<span class="tag ' + (d <= 7 ? 'amber' : 'green') + '">' + (d <= 7 ? 'Próximo pago ' : 'Al corriente · siguiente ') + t.fmtShort(nextDue) + (nextAmount ? ' · ' + mxn(nextAmount) : '') + '</span>';
    }
    return hasFee ? '<span class="tag green">✓ Al corriente</span>' : '<span class="tag gray">Sin cuota</span>';
  }

  async function receiptUrls(paths) {
    var urls = {};
    if (!paths.length) return urls;
    var r = await T().sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
    (r.data || []).forEach(function (x) { if (x.signedUrl) urls[x.path] = x.signedUrl; });
    return urls;
  }
  // Sube el comprobante a payment-receipts/<pensión>/<caballo>/<archivo>. Fotos se achican; PDF se sube tal cual.
  async function uploadReceipt(sid, hid, file) {
    var t = T();
    var isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf && !/^image\//.test(file.type || '') && !/\.(hei[cf])$/i.test(file.name)) throw new Error('El comprobante tiene que ser una foto o un PDF.');
    var blob = file, type = isPdf ? 'application/pdf' : (file.type || 'image/heic'), ext = (file.name.split('.').pop() || 'jpg').toLowerCase().slice(0, 5);
    if (/^image\/(jpeg|png|webp)$/.test(type)) {
      try { blob = await t.resizeImage(file, 1600, 0.85); type = 'image/jpeg'; ext = 'jpg'; } catch (e) { blob = file; }
    }
    if (blob.size > 8 * 1048576) throw new Error('El comprobante pesa más de 8 MB. Prueba con una foto más ligera.');
    var rand = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
    var path = sid + '/' + hid + '/' + rand + '.' + ext;
    var up = await t.sb.storage.from(BUCKET).upload(path, blob, { contentType: type });
    if (up.error) throw up.error;
    return path;
  }

  function reminderText(info, st) {
    var t = T(), owner = info.owner_name ? ' ' + info.owner_name : '';
    var msg;
    if (st.owed > 0) {
      msg = 'Hola' + owner + ', te recuerdo que está pendiente el pago de la pensión de ' + info.name + ': ' + mxn(st.owed) + '.';
      var late = st.charges.filter(function (c) { return c.state === 'vencido'; });
      if (late.length) msg += ' (' + late.map(function (c) { return c.concept + ', venció el ' + t.fmt(c.due_date); }).join('; ') + ')';
    } else if (st.next) {
      msg = 'Hola' + owner + ', te recuerdo que el ' + t.fmt(st.next.due_date) + ' toca el pago de la pensión de ' + info.name + ': ' + mxn(st.next.pending) + ' (' + st.next.concept + ').';
    } else {
      msg = 'Hola' + owner + ', te comparto el estado de cuenta de la pensión de ' + info.name + ': estás al corriente. ¡Gracias!';
    }
    return msg + '\nPuedes ver tu historial de pagos en TrotApp. — ' + t.myName() + (info.stable_name ? ', ' + info.stable_name : '');
  }
  function reminderUrl(info, st) {
    var t = T(), msg = reminderText(info, st);
    return t.waNumber(info.owner_phone) ? t.waUrl(info.owner_phone, msg) : 'https://wa.me/?text=' + encodeURIComponent(msg);
  }

  // ---------- Pagos de un caballo ----------
  async function viewHorseBilling(hid, onlySid) {
    var t = T(), seq = t.seq();
    t.loading();
    await sync();
    var infos = await t.q(t.sb.rpc('horse_billing_info', { hid: hid }));
    if (onlySid) infos = infos.filter(function (i) { return i.stable_id === onlySid; }).concat(infos.filter(function (i) { return i.stable_id !== onlySid; }));
    var first = infos[0];
    var back = first && first.i_admin ? '#/pension/' + first.stable_id + '/cobros' : '#/caballo/' + hid;
    if (!first) {
      t.shell({ seq: seq, back: '#/caballo/' + hid, title: 'Pagos' }, '<div class="card empty"><div class="big">💳</div><p>Este caballo no tiene cobros de pensión. Cuando el administrador de su pensión le ponga una cuota, aquí verás cuánto y cuándo se paga.</p></div>');
      return;
    }
    await Promise.all([t.attachPhotos([first]), t.loadPlaces()]);
    var html = '<div class="hero-horse">' + t.avatar(first, true) + '<div style="min-width:0"><h1>' + esc(first.name) + '</h1><div class="muted small">' +
      (first.owner_name ? 'Dueño: ' + esc(first.owner_name) : '') + '</div><div class="badges"><span class="tag">💳 Pagos de pensión</span></div></div></div>';
    var binders = [];
    for (var i = 0; i < infos.length; i++) {
      var part = await stableBlock(infos[i], hid, infos.length > 1);
      html += part.html;
      binders.push(part.bind);
    }
    t.shell({ seq: seq, back: back, title: 'Pagos · ' + first.name }, html);
    binders.forEach(function (b) { b(); });
  }

  // Un bloque por pensión (casi siempre es una sola)
  async function stableBlock(info, hid, several) {
    var t = T(), sid = info.stable_id, admin = info.i_admin, P = 's' + sid.slice(0, 8);
    var data = await Promise.all([
      t.q(t.sb.from('stable_fees').select('*').eq('stable_id', sid).eq('horse_id', hid).maybeSingle()),
      t.q(t.sb.from('stable_charges').select('*').eq('stable_id', sid).eq('horse_id', hid).order('due_date', { ascending: false })),
      t.q(t.sb.from('stable_payments').select('*').eq('stable_id', sid).eq('horse_id', hid).order('paid_on', { ascending: false }).order('created_at', { ascending: false }))
    ]);
    var fee = data[0], charges = data[1], payments = data[2];
    var st = settle(charges, payments);
    var toConfirm = payments.filter(function (p) { return p.status === 'por_confirmar'; });
    var urls = await receiptUrls(payments.filter(function (p) { return p.receipt_path; }).map(function (p) { return p.receipt_path; }));
    var html = '<div class="section">';
    if (several || !info.in_stable) html += '<h2>' + t.placeIcon(t.placeById(sid)) + ' ' + esc(info.stable_name) + (info.in_stable ? '' : ' <span class="tag gray">Ya no vive ahí</span>') + '</h2>';

    // Resumen: cuánto debe y cuándo es el siguiente pago
    var big = st.owed > 0 ? '<div style="font-size:2rem;font-weight:800;color:var(--danger-text)">' + mxn(st.owed) + '</div><div class="muted small">' + (admin ? 'Por cobrar' : 'Lo que debes hoy') + (st.overdue ? ' · ' + mxn(st.overdue) + ' vencido' : '') + '</div>'
      : '<div style="font-size:1.6rem;font-weight:800;color:var(--ok-text)">✓ Al corriente</div>' + (st.credit ? '<div class="muted small">Saldo a favor: ' + mxn(st.credit) + '</div>' : '');
    html += '<div class="card" style="text-align:center">' + big +
      (st.next ? '<p style="margin:10px 0 0">Próximo pago: <b>' + mxn(st.next.pending) + '</b> el <b>' + t.fmt(st.next.due_date) + '</b></p>' : '') +
      (fee ? '<p class="muted small" style="margin:8px 0 0">Cuota: ' + mxn(fee.monthly_fee) + ' al mes · se paga el día ' + fee.due_day + (fee.active ? '' : ' · <b>cobro pausado</b>') + (!admin ? ' · ' + esc(info.stable_name) : '') + '</p>' : '') +
      (fee && fee.notes ? '<p class="muted small" style="margin:4px 0 0">' + esc(fee.notes) + '</p>' : '') +
      (toConfirm.length ? '<p style="margin:10px 0 0"><span class="tag amber">⏳ ' + toConfirm.length + (toConfirm.length === 1 ? ' pago por confirmar' : ' pagos por confirmar') + '</span></p>' : '') +
      (admin && (st.owed > 0 || st.next) ? '<div class="btn-row" style="justify-content:center;margin-top:12px"><a class="btn small" target="_blank" rel="noopener" href="' + esc(reminderUrl(info, st)) + '">💬 Recordar pago por WhatsApp</a></div>' +
        (info.owner_phone ? '' : '<p class="muted small" style="margin:6px 0 0">El dueño no tiene WhatsApp guardado: tendrás que elegir su chat.</p>') : '') +
      '</div>';

    // Pagos por confirmar (los avisó el dueño)
    if (toConfirm.length) {
      html += '<div class="section"><h2>⏳ Por confirmar</h2><p class="muted small">' + (admin ? 'El dueño avisó que ya pagó. Revisa el comprobante y confírmalo; hasta entonces no se descuenta.' : 'Avisaste que ya pagaste. En cuanto ' + esc(info.admin_name) + ' lo confirme, se descuenta de lo que debes.') + '</p>' +
        '<div class="list">' + toConfirm.map(function (p) { return paymentCard(p, urls, admin, true); }).join('') + '</div></div>';
    }

    // Formularios
    if (admin) {
      html += '<details class="card section"' + (charges.length || fee ? '' : ' open') + '><summary><b>⚙️ ' + (fee ? 'Cambiar cuota' : 'Poner cuota mensual') + '</b></summary>' +
        '<form id="' + P + 'fee" style="margin-top:12px"><div id="' + P + 'feeErr"></div>' +
        '<div class="grid2"><div class="field"><label>Cuota mensual ($)</label><input name="monthly_fee" type="number" min="1" step="0.01" inputmode="decimal" required value="' + (fee ? num(fee.monthly_fee) : '') + '" placeholder="Ej. 3500"></div>' +
        '<div class="field"><label>Día de pago</label><select name="due_day">' + Array.from({ length: 31 }, function (_, i) { var d = i + 1; return '<option value="' + d + '"' + ((fee ? fee.due_day : 1) === d ? ' selected' : '') + '>Día ' + d + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="field"><label>Primer mes que se cobra</label><input name="start_month" type="month" required value="' + (fee ? String(fee.start_month).slice(0, 7) : t.today().slice(0, 7)) + '"></div>' +
        '<div class="field"><label>Notas <span class="opt">opcional</span></label><input name="notes" maxlength="500" value="' + esc(fee && fee.notes || '') + '" placeholder="Ej. Incluye alimento y limpieza de caballeriza"></div>' +
        (fee ? '<label class="check-row" style="margin-bottom:12px"><input type="checkbox" name="active"' + (fee.active ? ' checked' : '') + '> Seguir cobrando cada mes</label>' : '') +
        '<p class="muted small">Cada mes se crea solo el cargo. Si el día no existe (31 en febrero) se cobra el último día del mes. Cambiar la cuota no cambia los meses que ya se crearon.</p>' +
        '<button class="btn block" type="submit">Guardar cuota</button></form></details>';
      if (fee || charges.length) {
        html += '<form id="' + P + 'pay" class="card section"><h2>💵 Registrar pago</h2><div id="' + P + 'payErr"></div>' +
          '<div class="grid2"><div class="field"><label>Monto ($)</label><input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required value="' + (st.owed > 0 ? st.owed : st.next ? st.next.pending : fee ? num(fee.monthly_fee) : '') + '"></div>' +
          '<div class="field"><label>Fecha</label><input type="date" name="paid_on" value="' + t.today() + '" required></div></div>' +
          methodField() +
          '<div class="field"><label>Comprobante <span class="opt">opcional · foto o PDF</span></label><input type="file" name="receipt" accept="image/*,application/pdf"></div>' +
          '<div class="field"><label>Notas <span class="opt">opcional</span></label><input name="notes" maxlength="500" placeholder="Ej. Pagó noviembre y diciembre"></div>' +
          '<button class="btn block" type="submit">Guardar pago</button></form>';
        html += '<details class="card section"><summary><b>➕ Agregar cargo extra</b></summary><form id="' + P + 'extra" style="margin-top:12px">' +
          '<p class="muted small">Para cobrar algo además de la mensualidad: herraje, medicinas, transporte…</p>' +
          '<div class="field"><label>Concepto</label><input name="concept" maxlength="120" required placeholder="Ej. Herraje de diciembre"></div>' +
          '<div class="grid2"><div class="field"><label>Monto ($)</label><input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required></div>' +
          '<div class="field"><label>Se paga el</label><input type="date" name="due_date" value="' + t.today() + '" required></div></div>' +
          '<button class="btn block ghost" type="submit">Agregar cargo</button></form></details>';
      }
    } else if (info.can_report) {
      html += '<details class="card section"' + (st.owed > 0 && !toConfirm.length ? ' open' : '') + '><summary><b>📤 Ya pagué: avisar a la pensión</b></summary>' +
        '<form id="' + P + 'report" style="margin-top:12px"><div id="' + P + 'repErr"></div>' +
        '<p class="muted small">Si pagaste por transferencia o en efectivo, avísale a ' + esc(info.admin_name) + ' con tu comprobante. El pago se descuenta cuando lo confirme.</p>' +
        '<div class="grid2"><div class="field"><label>Monto ($)</label><input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required value="' + (st.owed > 0 ? st.owed : st.next ? st.next.pending : '') + '"></div>' +
        '<div class="field"><label>Fecha</label><input type="date" name="paid_on" value="' + t.today() + '" required></div></div>' +
        methodField('transferencia') +
        '<div class="field"><label>Comprobante <span class="opt">foto o PDF</span></label><input type="file" name="receipt" accept="image/*,application/pdf"></div>' +
        '<div class="field"><label>Notas <span class="opt">opcional</span></label><input name="notes" maxlength="500" placeholder="Ej. Transferencia desde BBVA"></div>' +
        '<button class="btn block" type="submit">Avisar que ya pagué</button></form></details>';
    }

    // Cargos (mensualidades y extras)
    var shown = st.charges.slice().reverse();
    html += '<div class="section"><div class="section-head"><h2>🗓️ Mensualidades y cargos</h2><span class="muted small">' + shown.length + '</span></div>' +
      (shown.length ? '<div class="list">' + shown.map(function (c) {
        return '<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><div style="min-width:0"><strong>' + esc(c.concept) + '</strong>' +
          '<div class="muted small">' + (c.kind === 'extra' ? 'Cargo extra · ' : '') + 'Se paga el ' + t.fmt(c.due_date) + '</div><div style="margin-top:4px">' + stateTag(c) + '</div></div>' +
          '<b style="white-space:nowrap">' + mxn(c.amount) + '</b></div>' +
          (admin ? '<div class="btn-row" style="margin-top:8px"><button class="btn small ghost" data-amount="' + c.id + '" data-cur="' + num(c.amount) + '">Cambiar monto</button>' +
            (c.kind === 'extra' ? '<button class="btn small danger" data-del-charge="' + c.id + '">Borrar</button>' : '') + '</div>' : '') + '</div>';
      }).join('') + '</div>' : '<div class="card empty small">' + (fee ? 'El primer cargo aparecerá 7 días antes de la fecha de pago.' : admin ? 'Pon la cuota mensual para empezar a llevar los cobros.' : 'Todavía no hay cargos.') + '</div>') + '</div>';

    // Pagos confirmados
    var done = payments.filter(function (p) { return p.status === 'confirmado'; });
    html += '<div class="section"><div class="section-head"><h2>🧾 Pagos recibidos</h2><span class="muted small">' + done.length + '</span></div>' +
      (done.length ? '<div class="list">' + done.map(function (p) { return paymentCard(p, urls, admin, false); }).join('') + '</div>' : '<div class="card empty small">Aún no hay pagos registrados.</div>') + '</div>';
    html += '</div>';

    function bind() { bindBlock(info, hid, P, fee, charges, payments); }
    return { html: html, bind: bind };
  }

  function methodField(sel) {
    return '<div class="field"><label>Forma de pago</label><select name="method">' + Object.keys(METHODS).map(function (k) {
      return '<option value="' + k + '"' + ((sel || 'efectivo') === k ? ' selected' : '') + '>' + METHODS[k] + '</option>';
    }).join('') + '</select></div>';
  }

  function paymentCard(p, urls, admin, pending) {
    var t = T(), url = p.receipt_path && urls[p.receipt_path], pdf = /\.pdf$/i.test(p.receipt_path || '');
    var mine = p.created_by === t.uid();
    return '<div class="card doc">' +
      (url ? '<a class="doc-thumb" href="' + esc(url) + '" target="_blank" rel="noopener">' + (pdf ? '📄' : '<img src="' + esc(url) + '" alt="Comprobante">') + '</a>' : '<div class="doc-thumb">' + (pending ? '⏳' : '💵') + '</div>') +
      '<div class="info" style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:8px"><strong>' + mxn(p.amount) + '</strong><span class="muted small">' + t.fmt(p.paid_on) + '</span></div>' +
      '<div class="muted small">' + (METHODS[p.method] || p.method) + ' · ' + (pending ? 'Avisó ' : 'Registró ') + esc(mine ? 'tú' : (p.created_by_name || '')) + '</div>' +
      (p.notes ? '<div class="small">' + esc(p.notes) + '</div>' : '') +
      (url ? '' : (p.receipt_path ? '' : '<div class="muted small">Sin comprobante</div>')) +
      ((admin && pending) || admin || (pending && mine) ? '<div class="btn-row" style="margin-top:8px">' +
        (admin && pending ? '<button class="btn small" data-confirm="' + p.id + '">✓ Confirmar pago</button>' : '') +
        (admin || (pending && mine) ? '<button class="btn small danger" data-del-pay="' + p.id + '">' + (pending && !admin ? 'Cancelar aviso' : pending ? 'Rechazar' : 'Borrar') + '</button>' : '') + '</div>' : '') +
      '</div></div>';
  }

  function bindBlock(info, hid, P, fee, charges, payments) {
    var t = T(), sid = info.stable_id;
    function reload() { viewHorseBilling(hid, sid); }
    function fail(boxId, e) { var b = $(boxId); if (b) b.innerHTML = '<div class="error">' + esc(t.errMsg(e)) + '</div>'; else alert(t.errMsg(e)); }

    var ff = $(P + 'fee');
    if (ff) ff.onsubmit = async function (ev) {
      ev.preventDefault();
      var d = t.formData(ff);
      // Al cambiar solo se mandan los datos de la cuota: la pensión y el caballo no se pueden cambiar
      var row = { monthly_fee: Number(d.monthly_fee), due_day: Number(d.due_day), start_month: d.start_month + '-01', notes: t.nul(d.notes) };
      if (ff.active) row.active = ff.active.checked;
      try {
        if (fee) await t.q(t.sb.from('stable_fees').update(row).eq('stable_id', sid).eq('horse_id', hid));
        else await t.q(t.sb.from('stable_fees').insert(Object.assign({ stable_id: sid, horse_id: hid }, row)));
        t.toast('Cuota guardada ✓'); reload();
      } catch (e) { fail(P + 'feeErr', e); }
    };

    async function savePayment(form, errId, status) {
      var d = t.formData(form), file = form.receipt.files[0], btn = form.querySelector('button[type=submit]');
      btn.disabled = true; var label = btn.textContent; btn.textContent = 'Guardando…'; $(errId).innerHTML = '';
      var path = null;
      try {
        if (file) path = await uploadReceipt(sid, hid, file);
        await t.q(t.sb.from('stable_payments').insert({
          stable_id: sid, horse_id: hid, amount: Number(d.amount), paid_on: d.paid_on || t.today(), method: d.method,
          notes: t.nul(d.notes), receipt_path: path, status: status, created_by_name: t.myName()
        }));
        t.toast(status === 'confirmado' ? 'Pago guardado 💵' : 'Listo. La pensión ya puede ver tu aviso ✓');
        reload();
      } catch (e) {
        if (path) await t.sb.storage.from(BUCKET).remove([path]);
        fail(errId, e); btn.disabled = false; btn.textContent = label;
      }
    }
    var pf = $(P + 'pay');
    if (pf) pf.onsubmit = function (ev) { ev.preventDefault(); savePayment(pf, P + 'payErr', 'confirmado'); };
    var rf = $(P + 'report');
    if (rf) rf.onsubmit = function (ev) { ev.preventDefault(); savePayment(rf, P + 'repErr', 'por_confirmar'); };

    var xf = $(P + 'extra');
    if (xf) xf.onsubmit = async function (ev) {
      ev.preventDefault();
      var d = t.formData(xf);
      try {
        await t.q(t.sb.from('stable_charges').insert({ stable_id: sid, horse_id: hid, kind: 'extra', concept: d.concept, amount: Number(d.amount), due_date: d.due_date }));
        t.toast('Cargo agregado'); reload();
      } catch (e) { alert(t.errMsg(e)); }
    };

    var ids = {};
    charges.forEach(function (c) { ids[c.id] = 1; });
    payments.forEach(function (p) { ids[p.id] = 1; });
    $all('[data-amount]').forEach(function (b) {
      if (!ids[b.getAttribute('data-amount')]) return;
      b.onclick = async function () {
        var v = prompt('Nuevo monto de este cargo (pon 0 si este mes no se cobra):', b.getAttribute('data-cur'));
        if (v === null) return;
        var n = Number(String(v).replace(/[$,\s]/g, ''));
        if (!(n >= 0)) { alert('Escribe un número, por ejemplo 3500'); return; }
        try { await t.q(t.sb.from('stable_charges').update({ amount: n }).eq('id', b.getAttribute('data-amount'))); t.toast('Monto cambiado'); reload(); }
        catch (e) { alert(t.errMsg(e)); }
      };
    });
    $all('[data-del-charge]').forEach(function (b) {
      if (!ids[b.getAttribute('data-del-charge')]) return;
      b.onclick = async function () {
        if (!confirm('¿Borrar este cargo extra?')) return;
        try { await t.q(t.sb.from('stable_charges').delete().eq('id', b.getAttribute('data-del-charge'))); t.toast('Cargo borrado'); reload(); }
        catch (e) { alert(t.errMsg(e)); }
      };
    });
    $all('[data-confirm]').forEach(function (b) {
      if (!ids[b.getAttribute('data-confirm')]) return;
      b.onclick = async function () {
        try { await t.q(t.sb.from('stable_payments').update({ status: 'confirmado' }).eq('id', b.getAttribute('data-confirm'))); t.toast('Pago confirmado ✓'); reload(); }
        catch (e) { alert(t.errMsg(e)); }
      };
    });
    $all('[data-del-pay]').forEach(function (b) {
      var p = payments.filter(function (x) { return x.id === b.getAttribute('data-del-pay'); })[0];
      if (!p) return;
      b.onclick = async function () {
        var msg = p.status === 'por_confirmar' ? (info.i_admin ? '¿Rechazar este aviso de pago? Se borra y no se descuenta.' : '¿Cancelar tu aviso de pago?') : '¿Borrar este pago de ' + mxn(p.amount) + '? Volverá a contar como deuda.';
        if (!confirm(msg)) return;
        try {
          await t.q(t.sb.from('stable_payments').delete().eq('id', p.id));
          if (p.receipt_path) await t.sb.storage.from(BUCKET).remove([p.receipt_path]);
          t.toast('Listo'); reload();
        } catch (e) { alert(t.errMsg(e)); }
      };
    });
  }

  // ---------- Pestaña "Cobros" de la pensión (solo el administrador) ----------
  async function stableSection(sid) {
    var t = T();
    await sync();
    var rows;
    try { rows = await t.q(t.sb.rpc('stable_billing', { sid: sid })); }
    catch (e) {
      if (e === t.STALE) throw e;
      return { html: '<div class="card empty"><div class="big">🛠️</div><p>Falta activar los cobros en la base de datos (correr el SQL de pagos de la pensión).</p></div>' };
    }
    await t.attachPhotos(rows);
    var owed = rows.reduce(function (a, r) { return a + Math.max(0, num(r.owed)); }, 0);
    var late = rows.filter(function (r) { return num(r.owed) > 0 && r.oldest_unpaid && r.oldest_unpaid < t.today(); }).length;
    var conf = rows.reduce(function (a, r) { return a + (r.to_confirm || 0); }, 0);
    var html = '<div class="kv" style="margin-bottom:14px"><div><b>Por cobrar hoy</b><span style="font-size:1.3rem;color:' + (owed ? 'var(--danger-text)' : 'var(--ok-text)') + '">' + mxn(owed) + '</span></div>' +
      '<div><b>Atrasados</b><span style="font-size:1.3rem">' + late + (late === 1 ? ' caballo' : ' caballos') + '</span></div>' +
      (conf ? '<div class="full"><b>Avisos de pago por confirmar</b><span>⏳ ' + conf + '</span></div>' : '') + '</div>';
    html += '<p class="muted small">Toca un caballo para ponerle su cuota, registrar pagos o mandarle un recordatorio por WhatsApp al dueño. Aquí no se cobra con tarjeta: solo llevas el control de lo que te pagan.</p>';
    html += rows.length ? '<div class="list">' + rows.map(function (r) {
      var lateTxt = num(r.owed) > 0 && r.oldest_unpaid && r.oldest_unpaid < t.today() ? ' <span class="muted small">· vencido desde ' + t.fmtShort(r.oldest_unpaid) + '</span>' : '';
      return '<a class="card horse-row" href="#/pagos/' + r.horse_id + '/' + sid + '">' + t.avatar(r) + '<div class="info"><strong>' + esc(r.name) + '</strong>' +
        '<div class="sub">' + (r.owner_name ? esc(r.owner_name) + ' · ' : '') + (r.monthly_fee ? mxn(r.monthly_fee) + '/mes, día ' + r.due_day + (r.active ? '' : ' (pausado)') : 'Sin cuota') + (r.in_stable ? '' : ' · ya no vive aquí') + '</div>' +
        '<div class="badges" style="margin-top:4px">' + statusLine(num(r.owed), r.next_due, r.next_amount, !!r.monthly_fee) + lateTxt +
        (r.to_confirm ? '<span class="tag amber">⏳ ' + r.to_confirm + ' por confirmar</span>' : '') + '</div></div><span class="chev">›</span></a>';
    }).join('') + '</div>' : '<div class="card empty small">Todavía no hay caballos en tu pensión.</div>';
    return { html: html };
  }

  // ---------- Inicio del dueño: lo que debe en cada pensión ----------
  async function homeSection() {
    var t = T();
    try {
      await sync();
      var rows = await t.q(t.sb.rpc('my_pension_bills'));
      if (!rows.length) return '';
      return '<div class="section"><div class="section-head"><h2>💳 Pagos de pensión</h2></div><div class="list">' + rows.map(function (r) {
        return '<a class="card horse-row" href="#/pagos/' + r.horse_id + '/' + r.stable_id + '"><div class="avatar">💳</div><div class="info"><strong>' + esc(r.horse_name) + '</strong>' +
          '<div class="sub">' + esc(r.stable_name) + (r.monthly_fee ? ' · ' + mxn(r.monthly_fee) + '/mes' : '') + '</div>' +
          '<div class="badges" style="margin-top:4px">' + statusLine(num(r.owed), r.next_due, r.next_amount, !!r.monthly_fee) +
          (r.to_confirm ? '<span class="tag amber">⏳ Pago por confirmar</span>' : '') + '</div></div><span class="chev">›</span></a>';
      }).join('') + '</div></div>';
    } catch (e) {
      if (e === t.STALE) throw e;
      return ''; // si aún no se corre el SQL, el inicio se ve igual que antes
    }
  }

  // ---------- Ficha del caballo: resumen de pagos (solo si tiene cobros y puedo verlos) ----------
  async function horseSummary(hid) {
    var t = T();
    try {
      var infos = await t.q(t.sb.rpc('horse_billing_info', { hid: hid }));
      if (!infos.length) return '';
      var bills = infos[0].i_admin ? null : (await t.q(t.sb.rpc('my_pension_bills'))).filter(function (b) { return b.horse_id === hid; })[0];
      var line = '';
      if (bills) line = statusLine(num(bills.owed), bills.next_due, bills.next_amount, !!bills.monthly_fee);
      return '<a class="card horse-row section" href="#/pagos/' + hid + '"><div class="avatar">💳</div><div class="info"><strong>Pagos de pensión</strong>' +
        '<div class="sub">' + esc(infos[0].stable_name) + '</div>' + (line ? '<div class="badges" style="margin-top:4px">' + line + '</div>' : '') + '</div><span class="chev">›</span></a>';
    } catch (e) {
      if (e === t.STALE) throw e;
      return '';
    }
  }

  window.TrotPagos = {
    handles: function (parts) { return parts[0] === 'pagos' && !!parts[1]; },
    route: async function (parts) {
      if (!T().state.session) { sessionStorage.setItem('trotapp_back', '/' + parts.join('/')); T().go('/entrar'); return; }
      return viewHorseBilling(parts[1], parts[2] || null);
    },
    stableSection: stableSection,
    homeSection: homeSection,
    horseSummary: horseSummary
  };
})();
