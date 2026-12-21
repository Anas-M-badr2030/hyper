/* ==========================================================================
   سجل المراجعة الموحد: كل حركة في النظام (بيع، مشتريات، مخزون، خزينة، موظفين، ولاء، إدارة)
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  const F = { from: '', to: '', kind: '', user: 0, q: '' };
  let rows = [];
  let summary = [];

  const KINDS = [
    ['invoice', 'فواتير'], ['supplier', 'موردون'], ['stock', 'مخزون'], ['expense', 'مصروفات'],
    ['cash', 'خزينة'], ['staff', 'موظفين'], ['loyalty', 'ولاء'], ['login', 'دخول'],
    ['accounting', 'محاسبة'], ['admin', 'إدارة']
  ];
  const ENTITY = { settings: 'إعدادات النظام', user: 'مستخدم', system: 'النظام', period: 'فترة محاسبية' };
  const SUB = {
    sale: 'فاتورة بيع', return: 'مرتجع', purchase: 'فاتورة شراء', payment: 'سداد',
    receive: 'استلام', adjust: 'تسوية', damage: 'تالف', transfer: 'تحويل', stocktake: 'جرد',
    production: 'تصنيع', opening: 'رصيد افتتاحي', in: 'إيداع', out: 'صرف',
    advance: 'سلفة', salary: 'راتب', bonus: 'مكافأة', earn: 'إضافة نقاط', redeem: 'استبدال نقاط',
    login: 'تسجيل دخول', closed: 'إقفال فترة', open: 'فتح فترة',
    purchase_return: 'مرتجع مشتريات', return_invoice: 'مرتجع بيع', shift_close: 'إقفال وردية'
  };

  function iso(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

  function render(el) {
    if (!F.from) {
      const d = new Date();
      F.to = iso(d);
      F.from = iso(new Date(d.getTime() - 6 * 86400000));
    }
    el.innerHTML =
      '<div class="page-head"><h2>سجل المراجعة</h2><span class="sub">كل حركة في النظام في مكان واحد — مين عمل إيه وامتى وبكام</span>' +
      '<div class="spacer"></div><button class="btn ghost" id="a-csv">تصدير Excel</button>' +
      '<button class="btn pri" id="a-load">تحديث</button></div>' +
      '<div class="card" style="margin-bottom:12px"><div class="card-b">' +
      '<div class="grid g4">' +
      '<div class="fld"><label>من تاريخ</label><input type="date" id="a-from" value="' + F.from + '"></div>' +
      '<div class="fld"><label>إلى تاريخ</label><input type="date" id="a-to" value="' + F.to + '"></div>' +
      '<div class="fld"><label>المستخدم</label><select id="a-user"><option value="0">كل المستخدمين</option></select></div>' +
      '<div class="fld"><label>بحث</label><input type="text" id="a-q" placeholder="صنف / مورد / ملاحظة" value="' + A.esc(F.q) + '"></div>' +
      '</div>' +
      '<div class="rep-tabs" id="a-kinds" style="margin-top:10px"></div>' +
      '</div></div>' +
      '<div class="kpis" id="a-kpis" style="grid-template-columns:repeat(4,1fr)"></div>' +
      '<div class="card"><div class="card-h"><h3>الحركات</h3><div class="spacer"></div><span class="sub" id="a-count"></span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الوقت</th><th>المستخدم</th><th>النوع</th><th>الحركة</th>' +
      '<th>الطرف</th><th>تفاصيل</th><th class="n">المبلغ / الكمية</th></tr></thead><tbody id="a-body"></tbody></table></div></div>';

    el.querySelector('#a-load').onclick = () => { readFilters(); load(); };
    el.querySelector('#a-from').onchange = () => { readFilters(); load(); };
    el.querySelector('#a-to').onchange = () => { readFilters(); load(); };
    el.querySelector('#a-user').onchange = () => { readFilters(); load(); };
    el.querySelector('#a-csv').onclick = exportCsv;
    let t = null;
    el.querySelector('#a-q').oninput = e => {
      F.q = e.target.value;
      clearTimeout(t);
      t = setTimeout(load, 400);
    };
    paintKinds();
    loadUsers();
    load();
  }

  function readFilters() {
    const g = id => { const e = document.getElementById(id); return e ? e.value : ''; };
    F.from = g('a-from'); F.to = g('a-to');
    F.user = Number(g('a-user') || 0);
    const q = document.getElementById('a-q');
    if (q) F.q = q.value;
  }

  function paintKinds() {
    const host = document.getElementById('a-kinds');
    if (!host) return;
    host.innerHTML = '<button data-k=""' + (F.kind === '' ? ' class="on"' : '') + '>الكل</button>' +
      KINDS.map(k => '<button data-k="' + k[0] + '"' + (F.kind === k[0] ? ' class="on"' : '') + '>' + k[1] + '</button>').join('');
    host.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { F.kind = b.dataset.k; paintKinds(); load(); });
  }

  async function loadUsers() {
    try {
      const r = await A.api('audit_users', {});
      const sel = document.getElementById('a-user');
      if (!sel) return;
      sel.innerHTML = '<option value="0">كل المستخدمين</option>' +
        (r.users || []).map(u => '<option value="' + u.id + '">' + A.esc(u.name) + '</option>').join('');
      sel.value = String(F.user || 0);
    } catch (e) { /* المستخدم مش مدير */ }
  }

  async function load() {
    const body = document.getElementById('a-body');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="7"><div class="empty">جاري التحميل…</div></td></tr>';
    try {
      const r = await A.api('audit_feed', {
        from: F.from, to: F.to, kinds: F.kind ? [F.kind] : [], user_id: F.user, q: F.q, limit: 300
      });
      rows = r.rows || [];
      summary = r.summary || [];
      paintKpis();
      const cnt = document.getElementById('a-count');
      if (cnt) cnt.textContent = rows.length + ' حركة';
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="7"><div class="empty">مفيش حركات في الفترة دي</div></td></tr>';
        return;
      }
      body.innerHTML = rows.map(x => {
        const amt = Number(x.amount || 0);
        const qty = Number(x.qty || 0);
        const val = amt !== 0 ? A.money(amt) : (qty !== 0 ? (Math.round(qty * 1000) / 1000) : '—');
        const col = amt < 0 ? 'var(--red)' : (amt > 0 ? 'var(--ink)' : (qty < 0 ? 'var(--red)' : 'var(--ink)'));
        const kindLabel = (KINDS.find(k => k[0] === x.kind) || [x.kind, x.kind])[1];
        const subLabel = SUB[x.sub] || x.sub || '';
        return '<tr><td class="num" style="font-size:12px;white-space:nowrap">' + A.esc((x.ts || '').slice(0, 16)) + '</td>' +
          '<td style="font-size:12.5px">' + (x.user_name ? A.esc(x.user_name) : '<span style="color:var(--ink3)">—</span>') + '</td>' +
          '<td><span class="badge" style="background:var(--line2);color:var(--ink2)">' + A.esc(kindLabel) + '</span></td>' +
          '<td style="font-size:12.5px">' + A.esc(subLabel) + (x.ref_no ? ' <span style="color:var(--ink3)">#' + A.esc(String(x.ref_no)) + '</span>' : '') + '</td>' +
          '<td style="font-size:12.5px">' + A.esc(x.kind === 'admin' ? (ENTITY[x.who] || x.who || '—') : (x.who || '—')) + '</td>' +
          '<td style="font-size:12px;color:var(--ink2)">' + A.esc(x.note || '') + '</td>' +
          '<td class="n num" style="color:' + col + ';font-weight:600">' + val + '</td></tr>';
      }).join('');
    } catch (e) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty">' + A.esc(e.message) + '</div></td></tr>';
    }
  }

  function paintKpis() {
    const host = document.getElementById('a-kpis');
    if (!host) return;
    const sum = k => summary.filter(x => x.kind === k).reduce((s, x) => s + Number(x.amount || 0), 0);
    const cnt = k => summary.filter(x => x.kind === k).reduce((s, x) => s + Number(x.n || 0), 0);
    const total = summary.reduce((s, x) => s + Number(x.n || 0), 0);
    host.innerHTML =
      kpi('إجمالي الحركات', String(total), 'بالفلاتر المختارة') +
      kpi('مبيعات ومرتجعات', A.money(sum('invoice')) + ' <small>ج.م</small>', cnt('invoice') + ' فاتورة') +
      kpi('مشتريات وسداد', A.money(Math.abs(sum('supplier'))) + ' <small>ج.م</small>', cnt('supplier') + ' حركة موردين') +
      kpi('مصروفات', A.money(Math.abs(sum('expense'))) + ' <small>ج.م</small>', cnt('expense') + ' مصروف');
  }

  function kpi(lbl, val, foot) {
    return '<div class="kpi"><div class="lbl">' + lbl + '</div><div class="v">' + val + '</div><div class="foot">' + foot + '</div></div>';
  }

  function exportCsv() {
    if (!rows.length) { A.toast('مفيش حركات تتصدّر', 'bad'); return; }
    const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    let out = 'الوقت,المستخدم,النوع,الحركة,الطرف,تفاصيل,المبلغ,الكمية\n';
    rows.forEach(x => {
      out += [x.ts, x.user_name, (KINDS.find(k => k[0] === x.kind) || [x.kind, x.kind])[1],
        SUB[x.sub] || x.sub, x.who, x.note, x.amount, x.qty].map(cell).join(',') + '\n';
    });
    const blob = new Blob(['\ufeff' + out], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'audit-log-' + F.from + '_' + F.to + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    A.toast('اتصدّر السجل', 'ok');
  }

  A.views.audit = render;
})();
