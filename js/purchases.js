/* ==========================================================================
   المشتريات: فواتير الشراء من الموردين (نقدي / آجل) + تحديث المخزون والتكلفة
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let state = { list: [], total: 0, paid: 0, remaining: 0 };

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>المشتريات</h2><span class="sub">فواتير الشراء من الموردين — نقدي أو آجل</span>' +
      '<div class="spacer"></div><button class="btn pri" id="p-new">+ فاتورة شراء</button></div>' +
      '<div class="kpis" id="p-kpis"></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>فواتير الشراء</h3>' +
      '<div class="spacer"></div><span class="sub" id="p-count"></span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>رقم</th><th>المورد</th><th>فاتورة المورد</th>' +
      '<th class="n">الإجمالي</th><th class="n">المدفوع</th><th class="n">المتبقي</th><th>التاريخ</th><th></th></tr></thead>' +
      '<tbody id="p-body"></tbody></table></div></div>';
    el.querySelector('#p-new').onclick = () => purchaseForm();
    load();
    S.onCatalog = () => { if (S.view === 'purchases') load(); };
  }

  async function load() {
    try {
      const r = await A.api('purchases', {});
      state = { list: r.purchases || [], total: r.total, paid: r.paid, remaining: r.remaining };
      paint();
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function paint() {
    const k = document.getElementById('p-kpis');
    if (k) {
      k.innerHTML =
        '<div class="kpi acc"><span>إجمالي المشتريات</span><div class="v">' + A.money(state.total || 0) + '</div></div>' +
        '<div class="kpi"><span>المدفوع</span><div class="v">' + A.money(state.paid || 0) + '</div></div>' +
        '<div class="kpi warn"><span>المتبقي (آجل)</span><div class="v">' + A.money(state.remaining || 0) + '</div></div>';
    }
    const cnt = document.getElementById('p-count');
    if (cnt) cnt.textContent = (state.list || []).length + ' فاتورة';
    const b = document.getElementById('p-body');
    if (!b) return;
    if (!(state.list || []).length) { b.innerHTML = '<tr><td colspan="8"><div class="empty">مفيش فواتير شراء في الفترة دي</div></td></tr>'; return; }
    b.innerHTML = state.list.map(p =>
      '<tr><td class="num">' + p.no + '</td><td>' + A.esc(p.supplier || '—') + '</td>' +
      '<td>' + A.esc(p.invoice_no || '—') + '</td>' +
      '<td class="n num">' + A.money(p.total) + '</td>' +
      '<td class="n num">' + A.money(p.paid) + '</td>' +
      '<td class="n num">' + (p.remaining > 0 ? '<b style="color:var(--red)">' + A.money(p.remaining) + '</b>' : '0.00') + '</td>' +
      '<td>' + A.esc((p.created_at || '').slice(0, 16)) +
      (p.due_date && p.remaining > 0 ? '<div style="font-size:11px;color:' + (String(p.due_date).slice(0,10) < new Date().toISOString().slice(0,10) ? 'var(--red)' : 'var(--ink3)') + '">استحقاق ' + A.esc(String(p.due_date).slice(0, 10)) + '</div>' : '') + '</td>' +
      '<td><button class="btn-icon" data-v="' + p.id + '" title="عرض">عرض</button></td></tr>').join('');
    b.querySelectorAll('[data-v]').forEach(x => x.onclick = () => viewPurchase(Number(x.dataset.v)));
  }

  async function viewPurchase(id) {
    try {
      const r = await A.api('purchase_get', { id: id });
      const p = r.purchase;
      A.modal({
        title: 'فاتورة شراء رقم ' + p.no, size: 'narrow',
        body: '<div class="tot"><span>المورد</span><b>' + A.esc(p.supplier || '—') + '</b></div>' +
          '<div class="tot"><span>فاتورة المورد</span><b>' + A.esc(p.invoice_no || '—') + '</b></div>' +
          '<div class="tot"><span>التاريخ</span><b>' + A.esc((p.created_at || '').slice(0, 16)) + '</b></div>' +
          '<div class="tw" style="margin-top:10px"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">كمية</th><th class="n">التكلفة</th><th>تاريخ الصلاحية</th><th class="n">الإجمالي</th></tr></thead><tbody>' +
          p.lines.map(l => '<tr><td>' + A.esc(l.name) + '</td><td class="n num">' + l.qty + '</td>' +
            '<td class="n num">' + A.money(l.cost) + '</td><td class="num">' + A.esc(l.expiry_date || '—') + '</td>' +
            '<td class="n num">' + A.money(l.total) + '</td></tr>').join('') +
          '</tbody></table></div>' +
          '<div class="tot big" style="margin-top:10px"><span>الإجمالي</span><b>' + A.money(p.total) + '</b></div>' +
          '<div class="tot"><span>المدفوع</span><b>' + A.money(p.paid) + '</b></div>' +
          '<div class="tot"><span>المتبقي</span><b>' + A.money(p.total - p.paid) + '</b></div>',
        footer: '<button class="btn pri" data-ok>تمام</button>' +
          '<button class="btn" data-ret style="background:var(--reds);color:var(--red)">مرتجع مشتريات</button>',
        onMount: (mm, close) => {
          mm.querySelector('[data-ok]').onclick = close;
          mm.querySelector('[data-ret]').onclick = () => { close(); returnForm(id); };
        }
      });
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  async function purchaseForm() {
    let sups = [], accounts = [];
    try {
      sups = (await A.api('suppliers', {})).suppliers;
      accounts = (await A.api('cash_accounts', {})).accounts;
    } catch (e) { A.toast(e.message, 'bad'); return; }
    if (!sups.length) { A.toast('أضف مورد الأول من صفحة الموردين', 'bad'); return; }
    const items = S.items.filter(i => i.kind !== 'service');
    let lines = [];

    A.modal({
      title: 'فاتورة شراء جديدة', size: 'wide',
      body: '<div class="grid g3">' +
        '<div class="fld"><label>المورد</label><select id="pu-sup">' + sups.map(s => '<option value="' + s.id + '">' + A.esc(s.name) + '</option>').join('') + '</select></div>' +
        '<div class="fld"><label>رقم فاتورة المورد</label><input type="text" id="pu-inv" placeholder="اختياري"></div>' +
        '<div class="fld"><label>المدفوع الآن (ج.م)</label><input type="text" inputmode="decimal" id="pu-paid" value="0"></div>' +
        '</div>' +
        '<div class="grid g3" style="margin-top:10px">' +
        '<div class="fld"><label>تاريخ الاستحقاق (لو آجل)</label><input type="date" id="pu-due"></div>' +
        '<div class="fld" style="grid-column:span 2"><label>ملاحظة</label><input type="text" id="pu-note" placeholder="اختياري"></div>' +
        '</div>' +
        '<div class="fld" style="margin-top:10px"><label>الخزينة (لو فيه مدفوع)</label><select id="pu-acc">' +
        accounts.map(a => '<option value="' + a.id + '">' + A.esc(a.name) + ' — ' + A.money(a.balance) + '</option>').join('') + '</select></div>' +
        '<div class="card" style="margin:12px 0 0"><div class="card-h"><h3>الأصناف</h3><div class="spacer"></div>' +
        '<select id="pu-item" style="max-width:260px;padding:7px 9px;border-radius:9px;border:1.5px solid var(--line)">' +
        items.map(i => '<option value="' + i.id + '">' + A.esc(i.name) + '</option>').join('') + '</select>' +
        '<button class="btn" id="pu-add" style="margin-inline-start:6px">إضافة</button></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n" style="width:110px">الكمية</th><th class="n" style="width:120px">التكلفة</th><th style="width:150px">تاريخ الصلاحية</th><th class="n">الإجمالي</th><th></th></tr></thead><tbody id="pu-lines"></tbody></table></div></div>' +
        '<div class="tot big" style="margin-top:10px"><span>إجمالي الفاتورة</span><b id="pu-total">0.00</b></div>',
      footer: '<button class="btn pri" data-ok>حفظ الفاتورة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const body = el.querySelector('#pu-lines');
        const paint = () => {
          body.innerHTML = lines.length ? lines.map((l, i) => {
            const u = (A.S.units || []).filter(x => Number(x.item_id) === Number(l.item_id));
            const uSel = u.length
              ? '<select data-u="' + i + '" style="padding:5px;border-radius:7px;border:1.5px solid var(--line);font-size:11.5px">' +
                '<option value="0"' + (!l.unit_id ? ' selected' : '') + '>الوحدة الأساسية</option>' +
                u.map(x => '<option value="' + x.id + '"' + (Number(l.unit_id) === Number(x.id) ? ' selected' : '') + '>' + A.esc(x.name) + ' (' + x.factor + ')</option>').join('') +
                '</select>'
              : '';
            return '<tr><td>' + A.esc(l.name) + (uSel ? '<div style="margin-top:4px">' + uSel + '</div>' : '') + '</td>' +
            '<td class="n"><input type="text" data-q="' + i + '" value="' + l.qty + '" style="width:80px;text-align:center;padding:5px"></td>' +
            '<td class="n"><input type="text" data-c="' + i + '" value="' + l.cost + '" style="width:90px;text-align:center;padding:5px"></td>' +
            '<td><input type="date" data-e="' + i + '" value="' + (l.expiry || '') + '" style="width:140px;padding:4px;border-radius:7px;border:1.5px solid var(--line);font-size:12px"></td>' +
            '<td class="n num">' + A.money(l.qty * l.cost) + '</td>' +
            '<td><button class="btn-icon" data-x="' + i + '">✕</button></td></tr>';
          }).join('')
            : '<tr><td colspan="6"><div class="empty">ضيف أصناف من فوق</div></td></tr>';
          el.querySelector('#pu-total').textContent = A.money(lines.reduce((s, l) => s + l.qty * l.cost, 0));
          body.querySelectorAll('[data-q]').forEach(inp => inp.onchange = () => { lines[+inp.dataset.q].qty = A.parseNum(inp.value); paint(); });
          body.querySelectorAll('[data-c]').forEach(inp => inp.onchange = () => { lines[+inp.dataset.c].cost = A.parseNum(inp.value); paint(); });
          body.querySelectorAll('[data-e]').forEach(inp => inp.onchange = () => { lines[+inp.dataset.e].expiry = inp.value; });
          body.querySelectorAll('[data-x]').forEach(bt => bt.onclick = () => { lines.splice(+bt.dataset.x, 1); paint(); });
          body.querySelectorAll('[data-u]').forEach(sel => sel.onchange = () => {
            const l = lines[+sel.dataset.u];
            l.unit_id = Number(sel.value) || 0;
            paint();
          });
        };
        el.querySelector('#pu-add').onclick = () => {
          const it = A.itemById(el.querySelector('#pu-item').value);
          if (!it) return;
          const ex = lines.find(l => l.item_id === it.id);
          if (ex) { ex.qty = Math.round((ex.qty + 1) * 1000) / 1000; }
          else { lines.push({ item_id: it.id, name: it.name, qty: 1, cost: it.cost || 0 }); }
          paint();
        };
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          if (!lines.length) { A.toast('ضيف أصناف للفاتورة', 'bad'); return; }
          try {
            const r = await A.api('purchase_save', {
              supplier_id: Number(el.querySelector('#pu-sup').value),
              invoice_no: el.querySelector('#pu-inv').value.trim(),
              paid: A.parseNum(el.querySelector('#pu-paid').value),
              due_date: (el.querySelector('#pu-due') || {}).value || '',
              note: (el.querySelector('#pu-note') || {}).value || '',
              account_id: Number(el.querySelector('#pu-acc').value) || 0,
              lines: lines.map(l => ({ item_id: l.item_id, qty: l.qty, cost: l.cost, unit_id: l.unit_id || 0, expiry: l.expiry || '' }))
            });
            close(); A.toast('تم حفظ فاتورة الشراء رقم ' + r.no, 'ok');
            await A.refreshCatalog(true);
            load();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
        paint();
      }
    });
  }

  async function returnForm(id) {
    let d;
    try { d = await A.api('purchase_get_full', { id: id }); }
    catch (e) { A.toast(e.message, 'bad'); return; }
    const lines = d.lines.filter(l => (l.qty - l.returned) > 0);
    if (!lines.length) { A.toast('كل كميات الفاتورة دي اترجعت', 'bad'); return; }
    A.modal({
      title: 'مرتجع مشتريات — فاتورة ' + d.purchase.no, size: 'wide',
      body: '<div class="tot"><span>المورد</span><b>' + A.esc(d.purchase.supplier || '—') + '</b></div>' +
        '<div class="hint" style="margin:10px 0">حدد الكمية المرتجعة لكل صنف — الرصيد بيتخصم من المخزون والمديونية بتتقلل تلقائي.</div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">المتبقي</th><th class="n" style="width:120px">المرتجع</th><th class="n">التكلفة</th></tr></thead><tbody>' +
        lines.map((l, i) => '<tr><td>' + A.esc(l.name) + '</td><td class="n num">' + (l.qty - l.returned) + '</td>' +
          '<td class="n"><input type="text" inputmode="decimal" data-q="' + i + '" value="0" style="width:90px;text-align:center;padding:5px"></td>' +
          '<td class="n num">' + A.money(l.cost) + '</td></tr>').join('') +
        '</tbody></table></div>' +
        '<div class="fld" style="margin-top:12px"><label>سبب المرتجع</label><input type="text" id="ret-why" placeholder="تالف / زيادة / صنف غلط"></div>',
      footer: '<button class="btn pri" data-ok>تسجيل المرتجع</button><button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-ok]').onclick = async () => {
          const out = [];
          m.querySelectorAll('[data-q]').forEach(inp => {
            const q = A.parseNum(inp.value);
            if (q > 0) out.push({ line_id: lines[+inp.dataset.q].id, qty: q });
          });
          if (!out.length) { A.toast('اكتب كمية مرتجعة', 'bad'); return; }
          try {
            const r = await A.api('purchase_return', { purchase_id: id, lines: out, reason: m.querySelector('#ret-why').value.trim() });
            close(); A.toast('تم تسجيل مرتجع بقيمة ' + A.money(r.total), 'ok');
            await A.refreshCatalog(true); load();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  A.views.purchases = render;
})();
