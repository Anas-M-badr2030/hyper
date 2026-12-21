/* ==========================================================================
   الموردون: الأرصدة، كشف الحساب، والسداد
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let list = [];

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>الموردون</h2><span class="sub">أرصدة الموردين وكشوف الحساب</span>' +
      '<div class="spacer"></div><button class="btn pri" id="s-new">+ مورد جديد</button></div>' +
      '<div class="kpis" id="s-kpis"></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>قائمة الموردين</h3><div class="spacer"></div><span class="sub" id="s-count"></span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>المورد</th><th>التليفون</th><th class="n">مشتريات</th>' +
      '<th class="n">الرصيد المستحق</th><th>آخر فاتورة</th><th></th></tr></thead><tbody id="s-body"></tbody></table></div></div>';
    el.querySelector('#s-new').onclick = () => supForm(null);
    load();
    S.onCatalog = () => { if (S.view === 'suppliers') load(); };
  }

  async function load() {
    try { list = (await A.api('suppliers', {})).suppliers; paint(); }
    catch (e) { A.toast(e.message, 'bad'); }
  }

  function paint() {
    const dues = list.reduce((s, x) => s + Math.max(0, x.balance), 0);
    const k = document.getElementById('s-kpis');
    if (k) k.innerHTML =
      '<div class="kpi"><span>عدد الموردين</span><div class="v">' + list.length + '</div></div>' +
      '<div class="kpi warn"><span>إجمالي المستحق للموردين</span><div class="v">' + A.money(dues) + '</div></div>' +
      '<div class="kpi acc"><span>إجمالي المشتريات</span><div class="v">' + A.money(list.reduce((s, x) => s + x.purchases, 0)) + '</div></div>';
    const cnt = document.getElementById('s-count');
    if (cnt) cnt.textContent = list.length + ' مورد';
    const b = document.getElementById('s-body');
    if (!b) return;
    if (!list.length) { b.innerHTML = '<tr><td colspan="6"><div class="empty">مفيش موردين — اضغط «مورد جديد»</div></td></tr>'; return; }
    b.innerHTML = list.map(s =>
      '<tr><td><b>' + A.esc(s.name) + '</b></td><td>' + A.esc(s.phone || '—') + '</td>' +
      '<td class="n num">' + A.money(s.purchases) + '</td>' +
      '<td class="n num">' + (s.balance > 0 ? '<b style="color:var(--red)">' + A.money(s.balance) + '</b>' : A.money(s.balance)) + '</td>' +
      '<td>' + A.esc(s.last_purchase ? String(s.last_purchase).slice(0, 10) : '—') + '</td>' +
      '<td style="white-space:nowrap"><button class="btn ghost" data-pay="' + s.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line)">سداد</button> ' +
      '<button class="btn ghost" data-st="' + s.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line)">كشف</button> ' +
      '<button class="btn ghost" data-inst="' + s.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line)">أقساط</button> ' +
      '<button class="btn-icon" data-ed="' + s.id + '">تعديل</button></td></tr>').join('');
    b.querySelectorAll('[data-pay]').forEach(x => x.onclick = () => payForm(list.find(s => String(s.id) === x.dataset.pay)));
    b.querySelectorAll('[data-st]').forEach(x => x.onclick = () => statement(Number(x.dataset.st)));
    b.querySelectorAll('[data-inst]').forEach(x => x.onclick = () => instPanel(list.find(s => String(s.id) === x.dataset.inst)));
    b.querySelectorAll('[data-ed]').forEach(x => x.onclick = () => supForm(list.find(s => String(s.id) === x.dataset.ed)));
  }

  function supForm(s) {
    const isNew = !s;
    A.modal({
      title: isNew ? 'مورد جديد' : 'تعديل مورد', size: 'narrow',
      body: '<div class="fld"><label>اسم المورد <span class="req">*</span></label><input type="text" id="su-name" value="' + A.esc(s ? s.name : '') + '"></div>' +
        '<div class="grid g2" style="margin-top:10px">' +
        '<div class="fld"><label>التليفون</label><input type="text" id="su-phone" value="' + A.esc(s ? (s.phone || '') : '') + '"></div>' +
        '<div class="fld"><label>رصيد افتتاحي</label><input type="text" inputmode="decimal" id="su-open" value="' + (s ? s.opening_balance : 0) + '"></div>' +
        '</div>' +
        '<div class="fld" style="margin-top:10px"><label>العنوان</label><input type="text" id="su-addr" value="' + A.esc(s ? (s.address || '') : '') + '"></div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const name = el.querySelector('#su-name').value.trim();
          if (!name) { A.toast('اكتب اسم المورد', 'bad'); return; }
          try {
            await A.api('supplier_save', {
              id: isNew ? 0 : s.id, name: name,
              phone: el.querySelector('#su-phone').value.trim(),
              address: el.querySelector('#su-addr').value.trim(),
              opening_balance: A.parseNum(el.querySelector('#su-open').value)
            });
            close(); load(); A.toast('تم الحفظ', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
        el.querySelector('#su-name').focus();
      }
    });
  }

  async function payForm(s) {
    let accounts = [];
    try { accounts = (await A.api('cash_accounts', {})).accounts; } catch (e) { }
    A.modal({
      title: 'سداد للمورد — ' + s.name, size: 'narrow',
      body: '<div class="tot"><span>الرصيد المستحق</span><b>' + A.money(s.balance) + '</b></div>' +
        '<div class="fld" style="margin-top:10px"><label>المبلغ المدفوع</label>' +
        '<input type="text" inputmode="decimal" id="sp-amount" value="' + (s.balance > 0 ? s.balance.toFixed(2) : '') + '" style="font-size:20px;text-align:center"></div>' +
        '<div class="fld" style="margin-top:10px"><label>من خزينة</label><select id="sp-acc">' +
        accounts.map(a => '<option value="' + a.id + '">' + A.esc(a.name) + ' — ' + A.money(a.balance) + '</option>').join('') + '</select></div>' +
        '<div class="fld" style="margin-top:10px"><label>ملاحظة</label><input type="text" id="sp-note" placeholder="سداد نقدي"></div>',
      footer: '<button class="btn pri" data-ok>تسجيل السداد</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            await A.api('supplier_pay', {
              supplier_id: s.id, amount: A.parseNum(el.querySelector('#sp-amount').value),
              account_id: Number(el.querySelector('#sp-acc').value) || 0,
              note: el.querySelector('#sp-note').value.trim()
            });
            close(); load(); A.toast('تم تسجيل السداد', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  async function statement(id) {
    try {
      const r = await A.api('supplier_statement', { id: id });
      const rows = r.ledger.map(l =>
        '<tr><td>' + A.esc((l.created_at || '').slice(0, 16)) + '</td>' +
        '<td>' + (l.kind === 'purchase' ? 'فاتورة شراء' : (l.kind === 'payment' ? 'سداد' : (l.kind === 'return' ? '<span style="color:var(--red)">مرتجع مشتريات</span>' : l.kind))) +
        (l.note ? '<div style="font-size:10.5px;color:var(--ink3)">' + A.esc(l.note) + '</div>' : '') + '</td>' +
        '<td class="n num">' + A.money(l.amount) + '</td></tr>').join('');
      A.modal({
        title: 'كشف حساب — ' + r.supplier.name, size: 'narrow',
        body: '<div class="tot"><span>رصيد افتتاحي</span><b>' + A.money(r.supplier.opening_balance) + '</b></div>' +
          '<div class="tw" style="margin-top:10px"><table class="tbl"><thead><tr><th>التاريخ</th><th>الحركة</th><th class="n">المبلغ</th></tr></thead>' +
          '<tbody>' + (rows || '<tr><td colspan="3"><div class="empty">مفيش حركات</div></td></tr>') + '</tbody></table></div>' +
          '<div class="tot big" style="margin-top:10px"><span>الرصيد المستحق</span><b>' + A.money(r.balance) + '</b></div>' +
          ((r.writeoffs || []).length ? '<div class="card-h" style="margin-top:14px"><h3>تالف مسجل على المورد</h3><div class="spacer"></div>' +
            '<span class="sub">مراجعة ومرتجع — مش بيتخصم من رصيده تلقائي</span></div>' +
            '<div class="tw" style="max-height:200px;overflow:auto"><table class="tbl"><thead><tr><th>الصنف</th><th>الصلاحية</th><th class="n">الكمية</th><th class="n">القيمة</th><th>الحالة</th><th>الطلب</th></tr></thead><tbody>' +
            r.writeoffs.map(w => '<tr><td>' + A.esc(w.item) + '</td><td class="num">' + A.esc(w.expiry || '—') + '</td>' +
              '<td class="n num">' + w.qty + '</td><td class="n num">' + A.money(w.value) + '</td>' +
              '<td>' + (w.status === 'approved' ? '<span class="badge good">معتمد — تالف</span>' : (w.status === 'rejected' ? '<span class="badge bad">مرفوض</span>' : '<span class="badge warn">مستني موافقة</span>')) +
              (w.decision_note ? '<div style="font-size:10.5px;color:var(--ink3)">' + A.esc(w.decision_note) + '</div>' : '') + '</td>' +
              '<td style="font-size:11px;color:var(--ink2)">' + A.esc(w.requested_name) + '<div style="color:var(--ink3)">' + A.esc(String(w.requested_at).slice(0, 16)) + '</div></td></tr>').join('') +
            '</tbody></table></div>' : ''),
        footer: '<button class="btn pri" data-ok>تمام</button>',
        onMount: (el, close) => { el.querySelector('[data-ok]').onclick = close; }
      });
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  /* ------------------------------------------------- خطة الأقساط */
  async function instPanel(sup) {
    let d;
    try { d = await A.api('instalments_list', { supplier_id: sup.id }); }
    catch (e) { A.toast(e.message, 'bad'); return; }
    const today = new Date().toISOString().slice(0, 10);
    const rows = (d.instalments || []).map(x => {
      const done = x.remaining <= 0.005;
      const late = !done && x.overdue;
      return '<tr>' +
        '<td><b>قسط ' + x.seq + '</b>' + (x.purchase_no ? '<div style="font-size:10.5px;color:var(--ink3)">فاتورة ' + x.purchase_no + '</div>' : '') + '</td>' +
        '<td style="' + (late ? 'color:var(--red);font-weight:600' : '') + '">' + A.esc(x.due_date) + '</td>' +
        '<td class="n num">' + A.money(x.amount) + '</td>' +
        '<td class="n num">' + A.money(x.paid) + '</td>' +
        '<td class="n num"><b' + (late ? ' style="color:var(--red)"' : '') + '>' + A.money(x.remaining) + '</b></td>' +
        '<td style="white-space:nowrap">' + (done ? '<span class="badge ok">متسدد</span>' : (late ? '<span class="badge bad">متأخر ' + Math.abs(x.days_left) + ' يوم</span>' : (x.days_left === 0 ? '<span class="badge warn">مستحق النهاردة</span>' : '<span class="badge warn">باقي ' + x.days_left + ' يوم</span>'))) + '</td>' +
        '<td style="white-space:nowrap">' +
        (done ? '' : '<button class="btn ghost" data-ip="' + x.id + '" style="font-size:11px;padding:3px 8px">سداد</button> ') +
        (x.paid > 0.005 ? '' : '<button class="btn-icon" data-id="' + x.id + '" title="حذف">✕</button>') +
        '</td></tr>';
    }).join('');

    A.modal({
      title: 'أقساط — ' + sup.name,
      body:
        '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">' +
        '<div class="kpi" style="flex:1;min-width:150px"><span>إجمالي الأقساط</span><div class="v">' + A.money(d.total) + '</div></div>' +
        '<div class="kpi good" style="flex:1;min-width:150px"><span>المدفوع</span><div class="v">' + A.money(d.paid) + '</div></div>' +
        '<div class="kpi ' + (d.overdue_count ? 'bad' : 'warn') + '" style="flex:1;min-width:150px"><span>الباقي</span><div class="v">' + A.money(d.remaining) + '</div>' +
        '<div class="foot">متأخر ' + d.overdue_count + ' قسط · ' + A.money(d.overdue_amount) + ' ج.م</div></div></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>القسط</th><th>الاستحقاق</th><th class="n">المبلغ</th><th class="n">مدفوع</th><th class="n">الباقي</th><th>الحالة</th><th></th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="7"><div class="empty">مفيش أقساط مجدولة — اعمل خطة من تحت</div></td></tr>') + '</tbody></table></div>' +
        '<div class="card" style="margin-top:12px;padding:12px 14px">' +
        '<div class="hint" style="margin-bottom:8px">خطة أقساط جديدة على رصيد المورد (' + A.money(Math.max(0, sup.balance)) + ')</div>' +
        '<div class="grid g3">' +
        '<div class="fld"><label>عدد الأقساط</label><input type="text" inputmode="numeric" id="in-count" value="3"></div>' +
        '<div class="fld"><label>أول استحقاق</label><input type="date" id="in-first" value="' + today + '"></div>' +
        '<div class="fld"><label>كل كام يوم</label><input type="text" inputmode="numeric" id="in-every" value="30"></div>' +
        '</div>' +
        '<div class="fld" style="margin-top:8px"><label>ملاحظة (اختياري)</label><input type="text" id="in-note" placeholder="اتفاق سداد مع المورد"></div>' +
        '<div style="margin-top:10px"><button class="btn pri" id="in-make">جدولة الأقساط</button></div></div>',
      footer: '<button class="btn" data-no>إغلاق</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelectorAll('[data-ip]').forEach(b => b.onclick = () => { close(); payInstalment(Number(b.dataset.ip), () => instPanel(sup)); });
        el.querySelectorAll('[data-id]').forEach(b => b.onclick = async () => {
          try { await A.api('instalment_delete', { id: Number(b.dataset.id) }); close(); instPanel(sup); }
          catch (e) { A.toast(e.message, 'bad'); }
        });
        el.querySelector('#in-make').onclick = async () => {
          try {
            const r = await A.api('instalment_plan', {
              supplier_id: sup.id, purchase_id: 0,
              count: A.parseNum(el.querySelector('#in-count').value) || 3,
              first_date: el.querySelector('#in-first').value,
              every_days: A.parseNum(el.querySelector('#in-every').value) || 30,
              note: el.querySelector('#in-note').value.trim()
            });
            close(); A.toast('اتجدولت ' + r.count + ' أقساط', 'ok'); instPanel(sup); load();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  async function payInstalment(id, after) {
    let accounts = [];
    try { accounts = (await A.api('cash_accounts', {})).accounts; } catch (e) { }
    A.modal({
      title: 'سداد قسط', size: 'narrow',
      body: '<div class="fld"><label>المبلغ</label><input type="text" inputmode="decimal" id="ip-amount" style="font-size:20px;text-align:center" placeholder="اتركه فاضي لسداد القسط كامل"></div>' +
        '<div class="fld" style="margin-top:10px"><label>من خزينة</label><select id="ip-acc">' +
        accounts.map(a => '<option value="' + a.id + '">' + A.esc(a.name) + ' — ' + A.money(a.balance) + '</option>').join('') + '</select></div>' +
        '<div class="hint" style="margin-top:8px">السداد بيتخصم من الخزينة وبيتسجل في كشف حساب المورد.</div>',
      footer: '<button class="btn pri" data-ok>تسجيل السداد</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            const amt = A.parseNum(el.querySelector('#ip-amount').value);
            await A.api('instalment_pay', { id: id, amount: amt > 0 ? amt : 0, account_id: Number(el.querySelector('#ip-acc').value) || 0 });
            close(); A.toast('اتسجل السداد', 'ok'); if (after) after(); load();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  A.views.suppliers = render;
})();
