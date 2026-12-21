/* ==========================================================================
   المخزون: أرصدة المخازن، الاستلام، التسوية، التحويل بين المخازن، الحركات
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  const F = { q: '', mode: 'all', wh: 0 };

  function render(el) {
    if (!F.wh) F.wh = A.cashierWh();
    el.innerHTML =
      '<div class="page-head"><h2>المخزون</h2><span class="sub">أرصدة كل مخزن على حدة · تحويل بين المخازن</span>' +
      '<div class="spacer"></div>' +
      (A.isManager() ? '<button class="btn pri" id="s-transfer">⇄ تحويل بين المخازن</button>' : '') +
      '</div>' +
      '<div id="s-wo"></div>' +
      '<div id="s-branches"></div>' +
      '<div class="rep-tabs" id="s-whs"></div>' +
      '<div class="kpis" id="s-kpis" style="grid-template-columns:repeat(4,1fr)"></div>' +
      '<div class="card" style="margin-bottom:12px"><div class="card-b" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">' +
      '<div class="fld" style="flex:1;min-width:220px"><label>بحث</label><input type="text" id="s-q" placeholder="اسم الصنف أو الباركود"></div>' +
      '<div class="fld" style="width:190px"><label>العرض</label><select id="s-mode">' +
      '<option value="all">كل الأصناف</option><option value="has">اللي عنده رصيد</option><option value="low">تحت حد الطلب</option><option value="out">خلصان</option>' +
      '</select></div></div></div>' +
      '<div class="grid g2" style="align-items:start">' +
      '<div class="tw"><table class="tbl tbl-stock"><thead><tr><th>الصنف</th><th>القسم</th><th class="n">رصيد المخزن</th><th class="n">المخزن التاني</th><th class="n">حد الطلب</th><th>الحالة</th><th></th></tr></thead><tbody id="s-body"></tbody></table></div>' +
      '<div class="card"><div class="card-h"><h3>آخر حركات المخزن</h3><div class="spacer"></div><button class="btn ghost" id="s-refresh" style="font-size:12px">تحديث</button></div>' +
      '<div id="s-moves" style="max-height:520px;overflow:auto"></div></div>' +
      '</div>';

    el.querySelector('#s-q').oninput = e => { F.q = e.target.value; paint(); };
    el.querySelector('#s-mode').onchange = e => { F.mode = e.target.value; paint(); };
    el.querySelector('#s-refresh').onclick = loadMoves;
    const tb = el.querySelector('#s-transfer');
    if (tb) tb.onclick = () => transferForm(null);
    paintWhs();
    paint();
    loadMoves();
    loadWriteoffs();
    paintBranches();
    S.onCatalog = () => { if (S.view === 'stock') { paintWhs(); paint(); } };
  }

  // أرصدة الفروع جنب بعض — لصاحب النشاط بس
  function paintBranches() {
    const host = document.getElementById('s-branches');
    if (!host) return;
    if (!S.user || S.user.role !== 'owner') { host.innerHTML = ''; return; }
    const whs = A.warehouses().filter(w => (w.branch || '') !== '');
    const branches = [];
    whs.forEach(w => { if (branches.indexOf(w.branch) < 0) branches.push(w.branch); });
    if (branches.length < 2) { host.innerHTML = ''; return; }
    const qtyOf = (it, br) => {
      const ids = whs.filter(w => w.branch === br).map(w => String(w.id));
      let t = 0;
      ids.forEach(id => { t += Number((it.qty_all || {})[id] || 0); });
      return t;
    };
    const items = (S.items || []).filter(i => i.kind !== 'service')
      .map(i => ({ i: i, cells: branches.map(b => qtyOf(i, b)) }))
      .filter(x => x.cells.some(v => v > 0))
      .slice(0, 300);
    host.innerHTML = '<div class="card" style="margin-bottom:12px"><div class="card-h"><h3>أرصدة الفروع جنب بعض</h3>' +
      '<div class="spacer"></div><span class="sub">' + branches.length + ' فرع</span></div>' +
      '<div class="tw" style="max-height:300px;overflow:auto"><table class="tbl"><thead><tr><th>الصنف</th>' +
      branches.map(b => '<th class="n">' + A.esc(b) + '</th>').join('') + '<th class="n">الإجمالي</th></tr></thead><tbody>' +
      (items.length ? items.map(x => '<tr><td>' + A.esc(x.i.name) + '</td>' +
        x.cells.map(v => '<td class="n num" style="color:' + (v > 0 ? 'var(--ink)' : 'var(--ink3)') + '">' + A.qtyText(x.i, v) + '</td>').join('') +
        '<td class="n num"><b>' + A.qtyText(x.i, x.cells.reduce((a, b) => a + b, 0)) + '</b></td></tr>').join('')
        : '<tr><td colspan="' + (branches.length + 2) + '"><div class="empty">مفيش أرصدة مسجلة على الفروع</div></td></tr>') +
      '</tbody></table></div></div>';
  }

  function paintWhs() {
    const host = document.getElementById('s-whs');
    if (!host) return;
    const list = A.warehouses();
    host.innerHTML = list.map(w => '<button data-wh="' + w.id + '"' + (Number(F.wh) === Number(w.id) ? ' class="on"' : '') + '>' +
      A.esc(w.name) + '</button>').join('');
    host.querySelectorAll('[data-wh]').forEach(b => b.onclick = () => {
      F.wh = Number(b.dataset.wh); paintWhs(); paint(); loadMoves();
    });
  }

  function otherWh() {
    const list = A.warehouses();
    const o = list.find(w => Number(w.id) !== Number(F.wh));
    return o ? o.id : A.cashierWh();
  }

  function kpis() {
    const host = document.getElementById('s-kpis');
    if (!host) return;
    const items = S.items.filter(i => i.kind !== 'service');
    const val = items.reduce((s, i) => s + (i.cost || 0) * A.whQty(i, F.wh), 0);
    const low = items.filter(i => i.kind !== 'service' && A.whQty(i, F.wh) <= i.min_qty).length;
    const out = items.filter(i => A.whQty(i, F.wh) <= 0).length;
    const units = items.reduce((s, i) => s + A.whQty(i, F.wh), 0);
    host.innerHTML =
      kpi('قيمة مخزون ' + A.esc(A.whName(F.wh)), A.money(val) + ' <small>ج.م</small>', 'إجمالي ' + items.length + ' صنف') +
      kpi('أصناف تحت حد الطلب', String(low), 'منها ' + out + ' خلصان') +
      kpi('إجمالي الكميات', (Math.round(units * 100) / 100).toLocaleString('en-US'), 'قطعة / كيلو') +
      kpi('آخر تحديث', A.esc((S.lastSync || new Date()).toTimeString().slice(0, 5)), 'مزامنة تلقائية كل ٢٥ ثانية');
  }

  function kpi(lbl, val, foot) {
    return '<div class="kpi"><div class="lbl">' + lbl + '</div><div class="v">' + val + '</div><div class="foot">' + foot + '</div></div>';
  }

  function paint() {
    kpis();
    const body = document.getElementById('s-body');
    if (!body) return;
    const q = F.q.trim().toLowerCase();
    let list = S.items.filter(i => i.kind !== 'service');
    if (q) list = list.filter(i => (i.name || '').toLowerCase().includes(q) || (i.barcode || '').includes(q));
    if (F.mode === 'has') list = list.filter(i => A.whQty(i, F.wh) > 0);
    if (F.mode === 'low') list = list.filter(i => i.kind !== 'service' && A.whQty(i, F.wh) <= i.min_qty);
    if (F.mode === 'out') list = list.filter(i => A.whQty(i, F.wh) <= 0);
    list.sort((a, b) => (A.whQty(a, F.wh) - a.min_qty) - (A.whQty(b, F.wh) - b.min_qty));
    if (!list.length) { body.innerHTML = '<tr><td colspan="7"><div class="empty">مفيش نتائج</div></td></tr>'; return; }
    body.innerHTML = list.slice(0, 120).map(i => {
      const q2 = A.whQty(i, F.wh);
      const st = q2 <= 0 ? '<span class="badge bad">خلصان</span>' : (q2 <= i.min_qty ? '<span class="badge warn">تحت الحد</span>' : '<span class="badge ok">متوفر</span>');
      const other = A.whQty(i, otherWh());
      return '<tr><td style="font-weight:500">' + A.esc(i.name) + '</td>' +
        '<td style="color:var(--ink2);font-size:12.5px">' + A.esc(A.sectionName(i.section_id)) + '</td>' +
        '<td class="n" style="font-weight:600">' + A.qtyText(i, q2) + '</td>' +
        '<td class="n" style="color:var(--ink2)">' + A.qtyText(i, other) + '</td>' +
        '<td class="n" style="color:var(--ink3)">' + A.qtyText(i, i.min_qty) + '</td>' +
        '<td>' + st + '</td>' +
        '<td style="white-space:nowrap">' +
        '<button class="btn ghost" data-rcv="' + i.id + '" style="font-size:11.5px;padding:3px 8px">استلام</button>' +
        (A.isManager() ? '<button class="btn ghost" data-adj="' + i.id + '" style="font-size:11.5px;padding:3px 8px">تسوية</button>' +
          '<button class="btn ghost" data-dmg="' + i.id + '" style="font-size:11.5px;padding:3px 8px;color:var(--red)">تالف</button>' +
          (i.batch_count > 0 ? '<button class="btn ghost" data-bt="' + i.id + '" style="font-size:11.5px;padding:3px 8px">الدفعات (' + i.batch_count + ')</button>' : '') +
          '<button class="btn ghost" data-tr="' + i.id + '" style="font-size:11.5px;padding:3px 8px">تحويل</button>' : '') +
        '</td></tr>';
    }).join('');
    body.querySelectorAll('[data-rcv]').forEach(b => b.onclick = () => receiveForm(A.itemById(b.dataset.rcv)));
    body.querySelectorAll('[data-adj]').forEach(b => b.onclick = () => adjustForm(A.itemById(b.dataset.adj)));
    body.querySelectorAll('[data-dmg]').forEach(b => b.onclick = () => damageForm(A.itemById(b.dataset.dmg)));
    body.querySelectorAll('[data-tr]').forEach(b => b.onclick = () => transferForm(A.itemById(b.dataset.tr)));
    body.querySelectorAll('[data-bt]').forEach(b => b.onclick = () => batchesForm(A.itemById(b.dataset.bt)));
  }

  async function loadMoves() {
    const host = document.getElementById('s-moves');
    if (!host) return;
    try {
      const r = await A.api('moves', { limit: 60, warehouse_id: F.wh });
      const kindAr = { sale: 'بيع', return: 'مرتجع', receive: 'استلام', adjust: 'تسوية', opening: 'رصيد افتتاحي', transfer: 'تحويل', production: 'تصنيع', stocktake: 'جرد', damage: 'تالف' };
      if (!r.moves.length) { host.innerHTML = '<div class="empty">مفيش حركات في المخزن ده</div>'; return; }
      host.innerHTML = r.moves.map(m => {
        const pos = m.qty > 0;
        return '<div style="display:flex;gap:8px;padding:9px 14px;border-bottom:1px solid var(--line2);font-size:12.5px">' +
          '<div style="flex:1"><div style="font-weight:500">' + A.esc(m.item || '—') + '</div>' +
          '<div style="color:var(--ink3);font-size:11px">' + A.esc(kindAr[m.kind] || m.kind) + ' · ' + A.esc((m.created_at || '').slice(5, 16)) + (m.user_name ? ' · ' + A.esc(m.user_name) : '') + '</div></div>' +
          '<div class="num" style="font-weight:600;color:' + (pos ? 'var(--g2)' : 'var(--red)') + '">' + (pos ? '+' : '') + (Math.round(m.qty * 1000) / 1000) + '</div>' +
          '</div>';
      }).join('');
    } catch (e) {
      host.innerHTML = '<div class="empty">' + A.esc(e.message) + '</div>';
    }
  }

  function whSelect(id, val) {
    return '<select id="' + id + '">' + A.warehouses().map(w =>
      '<option value="' + w.id + '"' + (Number(val) === Number(w.id) ? ' selected' : '') + '>' + A.esc(w.name) + (w.branch ? ' — ' + A.esc(w.branch) : '') + '</option>').join('') + '</select>';
  }

  function receiveForm(item) {
    if (!item) return;
    A.modal({
      title: 'استلام بضاعة — ' + item.name, size: 'narrow',
      body: '<div class="tot"><span>الرصيد في ' + A.esc(A.whName(F.wh)) + '</span><b>' + A.qtyText(item, A.whQty(item, F.wh)) + '</b></div>' +
        '<div class="fld" style="margin-top:12px"><label>الاستلام في مخزن</label>' + whSelect('r-wh', F.wh) + '</div>' +
        '<div class="fld" style="margin-top:10px"><label>الكمية الواردة (' + (item.weighed ? 'كجم' : item.unit) + ')</label>' +
        '<input type="text" inputmode="decimal" id="r-qty" value="" placeholder="0" style="font-size:18px;text-align:center"></div>' +
        '<div class="fld" style="margin-top:10px"><label>سعر التكلفة الجديد (اختياري)</label>' +
        '<input type="text" inputmode="decimal" id="r-cost" value="' + (item.cost || '') + '"></div>' +
        '<div class="fld" style="margin-top:10px"><label>ملاحظة</label><input type="text" id="r-note" placeholder="مورد / رقم فاتورة"></div>',
      footer: '<button class="btn pri" data-ok>تسجيل الاستلام</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('#r-qty').focus();
        el.querySelector('[data-ok]').onclick = async () => {
          const q = A.parseNum(el.querySelector('#r-qty').value);
          if (q <= 0) { A.toast('اكتب كمية صحيحة', 'bad'); return; }
          try {
            await A.api('stock_receive', {
              item_id: item.id, qty: q, cost: A.parseNum(el.querySelector('#r-cost').value),
              note: el.querySelector('#r-note').value, warehouse_id: Number(el.querySelector('#r-wh').value)
            });
            close(); await A.refreshCatalog(true); paint(); loadMoves(); A.toast('تم تسجيل الاستلام', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function adjustForm(item) {
    if (!item) return;
    A.modal({
      title: 'تسوية جرد — ' + item.name, size: 'narrow',
      body: '<div class="tot"><span>الرصيد في ' + A.esc(A.whName(F.wh)) + '</span><b>' + A.qtyText(item, A.whQty(item, F.wh)) + '</b></div>' +
        '<div class="fld" style="margin-top:12px"><label>المخزن</label>' + whSelect('a-wh', F.wh) + '</div>' +
        '<div class="fld" style="margin-top:10px"><label>الرصيد الفعلي بعد الجرد</label>' +
        '<input type="text" inputmode="decimal" id="a-qty" value="' + A.whQty(item, F.wh) + '" style="font-size:18px;text-align:center"></div>' +
        '<div class="fld" style="margin-top:10px"><label>السبب</label><select id="a-why">' +
        '<option>جرد دوري</option><option>تالف</option><option>عجز</option><option>زيادة</option><option>تصحيح خطأ</option></select></div>' +
        '<div class="hint">الفرق بيتسجل حركة مخزون باسمك في سجل المراجعة.</div>',
      footer: '<button class="btn pri" data-ok>حفظ التسوية</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            const r = await A.api('stock_adjust', {
              item_id: item.id, qty: A.parseNum(el.querySelector('#a-qty').value),
              reason: el.querySelector('#a-why').value, warehouse_id: Number(el.querySelector('#a-wh').value)
            });
            close(); await A.refreshCatalog(true); paint(); loadMoves();
            A.toast('تمت التسوية — الفرق ' + r.diff, 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  // دفعات الصنف: الرصيد الباقي من كل تشغيلة وتاريخ صلاحيتها وتكلفتها
  async function batchesForm(item) {
    if (!item) return;
    let rows = [];
    try {
      const r = await A.api('batches_list', { item_id: item.id, warehouse_id: F.wh });
      rows = r.batches || [];
    } catch (e) { A.toast(e.message, 'bad'); return; }
    const body = rows.length ? '<div class="tw" style="max-height:44vh;overflow:auto"><table class="tbl"><thead><tr>' +
      '<th>تاريخ الصلاحية</th><th class="n">فاضل</th><th class="n">الباقي</th><th class="n">تكلفة الوحدة</th><th class="n">القيمة</th><th>تشغيلة</th><th></th>' +
      '</tr></thead><tbody>' + rows.map(b =>
        '<tr><td class="num" style="color:' + (b.expired ? 'var(--red)' : 'var(--ink)') + ';font-weight:600">' + A.esc(b.expiry_date || '—') + '</td>' +
        '<td class="n num" style="color:' + (b.expired ? 'var(--red)' : (b.days_left != null && b.days_left <= 7 ? 'var(--amb)' : 'var(--ink2)')) + '">' +
        (b.expired ? 'منتهية' : (b.days_left != null ? b.days_left : '—')) + '</td>' +
        '<td class="n num"><b>' + b.qty_left + '</b> ' + A.esc(b.unit || '') + '</td>' +
        '<td class="n num">' + A.money(b.cost) + '</td><td class="n num">' + A.money(b.value) + '</td>' +
        '<td style="font-size:12px;color:var(--ink2)">' + A.esc(b.production_no ? 'تصنيع رقم ' + b.production_no : '—') + '</td>' +
        '<td>' + (b.expired ? '<button class="btn ghost" data-wb="' + b.id + '" style="font-size:11px;padding:2px 7px;color:var(--red)">تالف</button>' : '') + '</td></tr>').join('') +
      '</tbody></table></div>'
      : '<div class="empty">الصنف ده مفيش له دفعات مسجلة</div>';
    A.modal({
      title: 'دفعات — ' + item.name, size: 'wide',
      body: '<div class="hint" style="margin-bottom:8px">البيع بيخرج من الدفعة الأقرب لانتهاء الصلاحية الأول.</div>' + body,
      footer: '<button class="btn" data-no>إغلاق</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelectorAll('[data-wb]').forEach(b => b.onclick = () => {
          const bt = rows.find(x => Number(x.id) === Number(b.dataset.wb));
          close();
          damageForm(item, bt);
        });
      }
    });
  }

  // طلبات التالف: الكاشير بيطلب، والمدير يوافق (المخزون يتخصم) أو يرفض (الدفعة ترجع بتعليم)
  async function loadWriteoffs() {
    const host = document.getElementById('s-wo');
    if (!host || !A.isManager()) return;
    let d = { requests: [], pending: 0 };
    try { d = await A.api('writeoff_list', { status: 'all' }); } catch (e) { host.innerHTML = ''; return; }
    const rows = d.requests || [];
    if (!rows.length) { host.innerHTML = ''; return; }
    const st = r => r.status === 'pending'
      ? '<span class="badge warn">مستني موافقة</span>'
      : (r.status === 'approved' ? '<span class="badge good">معتمد</span>' : '<span class="badge bad">مرفوض</span>');
    host.innerHTML = '<div class="card" style="margin-bottom:12px"><div class="card-h"><h3>طلبات تالف — موافقة المدير</h3><div class="spacer"></div>' +
      '<span class="sub">' + (d.pending || 0) + ' مستني قرار</span></div>' +
      '<div class="tw" style="max-height:320px;overflow:auto"><table class="tbl"><thead><tr>' +
      '<th>الصنف</th><th>الصلاحية</th><th class="n">الكمية</th><th class="n">القيمة</th><th>الخسارة على</th><th>الطلب</th><th>الحالة</th><th></th>' +
      '</tr></thead><tbody>' + rows.map(r =>
        '<tr><td><b>' + A.esc(r.item) + '</b><div style="font-size:11px;color:var(--ink3)">' + A.esc(r.section || '') + '</div></td>' +
        '<td class="num">' + A.esc(r.expiry || '—') + '</td>' +
        '<td class="n num">' + r.qty + '</td><td class="n num">' + A.money(r.value) + '</td>' +
        '<td style="font-size:12px">' + A.esc(r.origin) + '</td>' +
        '<td style="font-size:11.5px;color:var(--ink2)">' + A.esc(r.requested_name) + '<div style="color:var(--ink3)">' + A.esc(String(r.requested_at).slice(0, 16)) + '</div></td>' +
        '<td>' + st(r) + (r.decision_note ? '<div style="font-size:11px;color:var(--ink3)">' + A.esc(r.decision_note) + '</div>' : '') + '</td>' +
        '<td>' + (r.status === 'pending'
          ? '<button class="btn pri" data-wok="' + r.id + '" style="font-size:11px;padding:3px 8px">اعتماد</button>' +
            '<button class="btn ghost" data-wno="' + r.id + '" style="font-size:11px;padding:3px 8px;color:var(--red)">رفض</button>'
          : '') + '</td></tr>').join('') +
      '</tbody></table></div>' +
      ((d.pieces || []).length ? '<div class="card-h" style="border-top:1px solid var(--line2)"><h3>قطع مرتجعة معروضة للبيع</h3><div class="spacer"></div><span class="sub">' + d.pieces.length + '</span></div>' +
        '<div class="tw" style="max-height:180px;overflow:auto"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">سعر القطعة</th><th>ملاحظة المدير</th><th>المدير</th></tr></thead><tbody>' +
        d.pieces.map(x => '<tr><td>' + A.esc(x.item) + '</td><td class="n num">' + x.qty + '</td><td class="n num">' + A.money(x.price) + '</td>' +
          '<td>' + A.esc(x.note || '—') + '</td><td style="font-size:11.5px;color:var(--ink2)">' + A.esc(x.manager_name) + '</td></tr>').join('') +
        '</tbody></table></div>' : '') +
      '</div>';
    host.querySelectorAll('[data-wok]').forEach(b => b.onclick = async () => {
      try {
        const r = await A.api('writeoff_decide', { id: Number(b.dataset.wok), action: 'approve' });
        A.toast('اتعتمد التالف ' + r.qty + ' — خسارة ' + A.money(r.value) + ' ج.م', 'ok');
        await A.refreshCatalog(true); paint(); loadMoves(); loadWriteoffs();
      } catch (e) { A.toast(e.message, 'bad'); }
    });
    host.querySelectorAll('[data-wno]').forEach(b => b.onclick = () => {
      const row = rows.find(x => Number(x.id) === Number(b.dataset.wno)) || {};
      A.modal({
        title: 'رفض طلب تالف — ' + (row.item || ''), size: 'narrow',
        body: '<div class="fld"><label>سعر القطعة بعد الخصم (ج.م)</label>' +
          '<input type="text" inputmode="decimal" id="wr-price" value="" placeholder="مثال: 30" style="font-size:20px;text-align:center"></div>' +
          '<div class="fld" style="margin-top:10px"><label>ملاحظة المدير</label>' +
          '<input type="text" id="wr-why" placeholder="مثال: شرخ، قابل للبيع" style="font-size:15px"></div>' +
          '<div class="hint">القطعة دي بس هي اللي هتتباع بالسعر ده، ومش هيتغير سعر الصنف ولا باقي الدفعة. لو صلاحيتها عدّت مش هترجع للبيع.</div>',
        footer: '<button class="btn pri" data-ok style="background:var(--red)">رفض وإرجاع القطعة</button><button class="btn" data-no>إلغاء</button>',
        onMount: (m, close) => {
          m.querySelector('[data-no]').onclick = close;
          m.querySelector('[data-ok]').onclick = async () => {
            try {
              const r = await A.api('writeoff_decide', { id: Number(b.dataset.wno), action: 'reject',
                note: m.querySelector('#wr-why').value, discount_price: A.parseNum(m.querySelector('#wr-price').value) });
              close(); await A.refreshCatalog(true); paint(); loadWriteoffs();
              A.toast(r.returned ? 'رجعت القطعة للبيع بسعر ' + A.money(r.price) : 'الصلاحية عدّت — القطعة مش هترجع للبيع', r.returned ? 'ok' : 'bad');
            } catch (e) { A.toast(e.message, 'bad'); }
          };
        }
      });
    });
  }

  function damageForm(item, batch) {
    if (!item) return;
    // الجهة اللي بتتحمّل الخسارة = قسم الصنف. لو القسم تحت التصنيع يبقى الخسارة على المصنع.
    const sec = S.sections.find(x => x.id === Number(item.section_id)) || null;
    const root = sec ? (S.sections.find(x => x.id === Number(sec.parent_id)) || sec) : null;
    const isMfg = !!(root && String(root.name || '').indexOf('التصنيع') >= 0);
    const chargeTo = root ? (isMfg ? 'التصنيع' + (sec && sec !== root ? ' ← ' + sec.name : '') : root.name) : 'بدون قسم';
    A.modal({
      title: 'تسجيل تالف — ' + item.name, size: 'narrow',
      body: '<div class="tot"><span>الرصيد الحالي</span><b>' + A.qtyText(item, A.whQty(item, F.wh)) + '</b></div>' +
        '<div class="fld" style="margin-top:12px"><label>الكمية التالفة</label>' +
        '<input type="text" inputmode="decimal" id="d-qty" value="' + (batch ? batch.qty_left : '') + '" placeholder="0" style="font-size:18px;text-align:center"></div>' +
        (batch ? '<div class="tot" style="margin-top:6px"><span>الدفعة</span><b style="color:' + (batch.expired ? 'var(--red)' : 'var(--ink)') + '">' +
          A.esc(batch.expiry_date || 'بدون تاريخ') + ' · باقي ' + batch.qty_left + '</b></div>' : '') +
        '<div class="fld" style="margin-top:10px"><label>السبب</label><select id="d-why">' +
        '<option' + (batch && batch.expired ? '' : ' selected') + '>تالف</option>' +
        '<option' + (batch && batch.expired ? ' selected' : '') + '>منتهي الصلاحية</option>' +
        '<option>كسر</option><option>تسريب</option><option>سوء تخزين</option></select></div>' +
        '<div class="tot" style="margin-top:10px"><span>الخسارة بتتحمّلها</span><b>' + A.esc(chargeTo) + '</b></div>' +
        '<div class="tot" style="margin-top:6px"><span>قيمة التالف (بالتكلفة)</span><b id="d-val">0 ج.م</b></div>' +
        (isMfg ? '<div class="hint" style="color:var(--red)">صنف مصنّع — الخسارة بتتخصم من أرباح قسم التصنيع ومش بتتحمّل على أي مورد.</div>'
               : '<div class="hint">الخسارة بتتحمّل على قسم الصنف ومش بتتحمّل على أي مورد.</div>') +
        '<div class="hint">الكمية بتتخصم من المخزن وبتتسجل حركة باسمك وتاريخها في تقرير التالف.</div>',
      footer: '<button class="btn pri" data-ok style="background:var(--red)">تسجيل التالف</button><button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        const qEl = m.querySelector('#d-qty'), vEl = m.querySelector('#d-val');
        const paintVal = () => {
          const q = A.parseNum(qEl.value);
          vEl.textContent = A.money(q > 0 ? q * Number(item.cost || 0) : 0) + ' ج.م';
        };
        qEl.addEventListener('input', paintVal);
        paintVal();
        qEl.focus();
        m.querySelector('[data-ok]').onclick = async () => {
          const q = A.parseNum(m.querySelector('#d-qty').value);
          if (q <= 0) { A.toast('اكتب كمية صحيحة', 'bad'); return; }
          try {
            await A.api('stock_damage', { item_id: item.id, qty: q, reason: m.querySelector('#d-why').value, warehouse_id: F.wh,
              batch_id: batch ? batch.id : 0 });
            close(); await A.refreshCatalog(true); paint(); loadMoves(); A.toast('تم تسجيل التالف', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function transferForm(item) {
    const items = S.items.filter(i => i.kind !== 'service');
    const from = F.wh, to = otherWh();
    A.modal({
      title: 'تحويل بين المخازن', size: 'narrow',
      body: '<div class="fld"><label>الصنف</label><select id="t-item">' +
        items.map(i => '<option value="' + i.id + '"' + (item && item.id === i.id ? ' selected' : '') + '>' + A.esc(i.name) + '</option>').join('') +
        '</select></div>' +
        '<div class="grid g2" style="margin-top:10px">' +
        '<div class="fld"><label>من مخزن</label>' + whSelect('t-from', from) + '</div>' +
        '<div class="fld"><label>إلى مخزن</label>' + whSelect('t-to', to) + '</div></div>' +
        '<div class="fld" style="margin-top:10px"><label>الكمية</label>' +
        '<input type="text" inputmode="decimal" id="t-qty" value="1" style="font-size:18px;text-align:center"></div>' +
        '<div class="hint" id="t-avail"></div>',
      footer: '<button class="btn pri" data-ok>تنفيذ التحويل</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const sel = el.querySelector('#t-item');
        const showAvail = () => {
          const it = A.itemById(sel.value);
          const f = Number(el.querySelector('#t-from').value);
          el.querySelector('#t-avail').textContent = it ? 'المتاح في ' + A.whName(f) + ': ' + A.qtyText(it, A.whQty(it, f)) : '';
        };
        sel.onchange = showAvail;
        el.querySelector('#t-from').onchange = showAvail;
        showAvail();
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const f = Number(el.querySelector('#t-from').value);
          const t = Number(el.querySelector('#t-to').value);
          if (f === t) { A.toast('اختار مخزنين مختلفين', 'bad'); return; }
          try {
            await A.api('stock_transfer', {
              item_id: Number(sel.value), from_wh: f, to_wh: t, qty: A.parseNum(el.querySelector('#t-qty').value)
            });
            close(); await A.refreshCatalog(true); paint(); loadMoves(); A.toast('تم التحويل', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  A.views.stock = render;
})();
