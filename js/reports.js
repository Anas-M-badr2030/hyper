/* ==========================================================================
   التقارير: نظرة عامة / المبيعات / المخزون / الأرباح / الكاشيرية
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  const C = () => A.charts;
  let tab = 'overview';
  let range = 'month';
  const F = { branch: '' };
  function rApi(action, data) { return A.api(action, Object.assign({ branch: F.branch }, data || {})); }

  /* ------------------------------- ترتيب أعمدة الجداول: ضغطة تصاعدي وتانية تنازلي */
  function plain(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
      .replace(/[\u00A0\u200E\u200F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function cellText(td) { return td ? plain(td.textContent) : ''; }
  // رقم؟ بنشيل الفواصل والوحدات والنسبة — أي حاجة تانية (كود، تاريخ) بترجع null وبتترتب كنص
  function numOf(t) {
    if (!t || !/\d/.test(t)) return null;
    const s = t.replace(/[٪%]/g, '').replace(/ج\.م\.?|كجم|كيلو|جم|قطعة|قطعه/g, '')
      .replace(/[\s,\u066C]/g, '').replace(/\u2212/g, '-');
    if (!/^[+\-]?\d+(\.\d+)?$/.test(s)) return null;
    const n = parseFloat(s);
    return isNaN(n) ? null : n;
  }
  // تاريخ؟ dd/mm/yyyy أو yyyy-mm-dd، ومعاها الوقت لو موجود
  function dateOf(t) {
    let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[^\d]*(\d{1,2}):(\d{2}))?/);
    if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
    m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[^\d]*(\d{1,2}):(\d{2}))?/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
    return null;
  }
  function keyOf(td) {
    const t = cellText(td);
    if (!t || /^[—–-]+$/.test(t)) return { empty: true, n: '' };
    const d = dateOf(t);
    if (d !== null) return { n: d, num: true };
    const x = numOf(t);
    if (x !== null) return { n: x, num: true };
    return { n: t, num: false };
  }
  function paintArrow(table, idx, dir) {
    [...table.querySelectorAll('thead th')].forEach(th => {
      const ar = th.querySelector('.srt-ar');
      const on = th.cellIndex === idx && dir;
      th.classList.toggle('on', !!on);
      if (on) th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
      if (ar) ar.textContent = on ? (dir === 1 ? '▲' : '▼') : '▲';
    });
  }
  function sortRows(table, th) {
    const tb = table.tBodies[0];
    if (!tb) return;
    const idx = th.cellIndex;
    const st = table._srt || (table._srt = { idx: -1, dir: 0 });
    st.dir = (st.idx === idx && st.dir === 1) ? -1 : 1;
    st.idx = idx;
    const dir = st.dir;
    const movable = [], fixed = [];
    [...tb.rows].forEach((tr, i) => {
      const spanned = [...tr.cells].some(td => td.hasAttribute('colspan'));
      if (spanned || !tr.cells.length) fixed.push({ tr: tr, i: i });
      else movable.push({ tr: tr, i: i, k: keyOf(tr.cells[idx]) });
    });
    if (!movable.length) return;
    movable.sort((a, b) => {
      const ka = a.k, kb = b.k;
      // الخلايا الفاضية بتروح الآخر في الاتجاهين
      if (ka.empty || kb.empty) return (ka.empty ? 1 : 0) - (kb.empty ? 1 : 0) || (a.i - b.i);
      let r;
      if (ka.num && kb.num) r = ka.n - kb.n;
      else if (ka.num !== kb.num) r = ka.num ? -1 : 1;
      else r = String(ka.n).localeCompare(String(kb.n), 'ar', { numeric: true, sensitivity: 'base' });
      return r * dir || (a.i - b.i);
    });
    const frag = document.createDocumentFragment();
    movable.forEach(x => frag.appendChild(x.tr));
    fixed.forEach(x => frag.appendChild(x.tr));
    tb.appendChild(frag);
    paintArrow(table, idx, dir);
  }
  function makeSortable(table) {
    if (!table.tHead || !table.tBodies[0] || table._srtOn) return;
    table._srtOn = true;
    [...table.querySelectorAll('thead th')].forEach(th => {
      th.classList.add('srt');
      th.tabIndex = 0;
      const ar = document.createElement('span');
      ar.className = 'srt-ar';
      ar.setAttribute('aria-hidden', 'true');
      ar.textContent = '▲';
      th.appendChild(ar);
      th.addEventListener('click', () => sortRows(table, th));
      th.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sortRows(table, th); }
      });
    });
  }
  function sortTables(root) {
    if (!root) return;
    [...root.querySelectorAll('table.tbl')].forEach(makeSortable);
  }

  function bounds(key) {
    const d = new Date();
    const iso = x => new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    if (key === 'today') { return [iso(d) + ' 00:00:00', iso(d) + ' 23:59:59']; }
    if (key === 'week') {
      const f = new Date(d.getTime() - 6 * 86400000);
      return [iso(f) + ' 00:00:00', iso(d) + ' 23:59:59'];
    }
    const f = new Date(d.getFullYear(), d.getMonth(), 1);
    return [iso(f) + ' 00:00:00', iso(d) + ' 23:59:59'];
  }

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>التقارير</h2><span class="sub" id="r-sub"></span>' +
      '<div class="spacer"></div>' +
      '<button class="btn" id="r-csv" style="padding:7px 12px;font-size:12.5px">تصدير Excel</button>' +
      '<select id="r-branch" style="padding:7px 11px;border-radius:9px;border:1.5px solid var(--line);font-size:12.5px;margin-inline-end:8px"></select>' +
      '<div class="rep-range" id="r-range">' +
      '<button data-r="today">اليوم</button><button data-r="week">آخر ٧ أيام</button><button data-r="month">الشهر</button>' +
      '</div></div>' +
      '<div class="rep-tabs" id="r-tabs">' +
      '<button data-t="overview">نظرة عامة</button><button data-t="sales">المبيعات</button>' +
      '<button data-t="purchases">المشتريات</button><button data-t="stock">المخزون</button><button data-t="profit">الأرباح</button><button data-t="factory">المصنع</button><button data-t="cashiers">الكاشيرية</button><button data-t="payroll">الرواتب</button><button data-t="itemsx">الأصناف</button><button data-t="loyalty">الولاء</button><button data-t="expiry">الصلاحية والتالف</button><button data-t="shortage">العجز والزيادة</button><button data-t="discounts">الخصومات والمرتجعات</button><button data-t="sprices">مقارنة أسعار الموردين</button><button data-t="paysvc">خدمات المدفوعات</button><button data-t="cashdiff">فروق الكاش</button>' +
      '</div>' +
      '<div id="r-body"></div>';
    el.querySelectorAll('#r-tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; paintTabs(); load(); });
    el.querySelectorAll('#r-range [data-r]').forEach(b => b.onclick = () => { range = b.dataset.r; paintTabs(); load(); });
    paintTabs();
    loadBranches();
    load();
    const csvBtn = el.querySelector('#r-csv');
    if (csvBtn) csvBtn.onclick = () => exportTables();
  }

  async function loadBranches() {
    const sel = document.getElementById('r-branch');
    if (!sel) return;
    try {
      const r = await A.api('branches', {});
      if (!r.is_owner) { sel.style.display = 'none'; return; }
      sel.innerHTML = '<option value="">كل الفروع</option>' +
        (r.branches || []).map(b => '<option value="' + A.esc(b) + '">' + A.esc(b) + '</option>').join('');
      sel.value = F.branch;
      sel.onchange = () => { F.branch = sel.value; load(); };
    } catch (e) { sel.style.display = 'none'; }
  }

  // تصدير Excel حقيقي: كل جدول في الشاشة بيطلع ورقة في ملف .xlsx بعناوينه وأرقامه
  async function exportTables() {
    const body = document.getElementById('r-body');
    if (!body) return;
    const sheets = [];
    const used = {};
    const cleanName = (n) => {
      let nm = String(n || 'ورقة').replace(/[\\/*?:\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28) || 'ورقة';
      if (used[nm]) { used[nm]++; nm = nm + ' ' + used[nm]; } else { used[nm] = 1; }
      return nm;
    };
    const tables = [...body.querySelectorAll('table')];
    tables.forEach((t, i) => {
      const card = t.closest('.card');
      const head = card && card.querySelector('.card-h h3');
      const name = cleanName(head ? head.textContent : ('جدول ' + (i + 1)));
      const headers = [...t.querySelectorAll('thead th')].map(th => {
        const c = th.cloneNode(true);
        const a = c.querySelector('.srt-ar');
        if (a) a.remove();
        return c.textContent.replace(/\s+/g, ' ').trim();
      });
      const rows = [];
      [...t.querySelectorAll('tbody tr')].forEach(tr => {
        const tds = [...tr.children];
        if (!tds.length || tds.some(td => td.hasAttribute('colspan'))) return;
        rows.push(tds.map(td => td.innerText.trim().replace(/\n/g, ' ')));
      });
      if (!headers.length && !rows.length) return;
      const sheet = { name: name, headers: headers, rows: rows };
      // صف الإجماليات: بنجمّع الأرقام في الأعمدة الرقمية
      if (rows.length > 1) {
        const total = headers.map((h, ci) => {
          if (ci === 0) return 'الإجمالي';
          // أعمدة النسب مش بنجمعها — مجموع النسب ملهوش معنى
          if (/هامش|%|٪/.test(String(h))) return '';
          if (rows.some(r => String(r[ci] || '').includes('%'))) return '';
          const nums = rows.map(r => String(r[ci] || '').replace(/[^0-9.\-]/g, '')).filter(x => x !== '' && x !== '-' && !isNaN(Number(x)));
          if (!nums.length || nums.length < rows.length - 1) return '';
          const sum = nums.reduce((a, b) => a + Number(b), 0);
          return String(Math.round(sum * 100) / 100);
        });
        if (total.some((v, ci) => ci > 0 && v !== '')) sheet.total = total;
      }
      sheets.push(sheet);
    });
    // ملخص المؤشرات فوق الجداول
    const kpis = [...body.querySelectorAll('.kpi')].map(k => {
      const t = (k.querySelector('span') || {}).innerText || '';
      const v = (k.querySelector('.v') || {}).innerText || '';
      const f = (k.querySelector('.foot') || {}).innerText || '';
      return [t.trim(), v.trim(), f.trim()];
    }).filter(r => r[0]);
    if (kpis.length) {
      sheets.unshift({ name: 'الملخص', headers: ['البند', 'القيمة', 'ملاحظة'], rows: kpis });
    }
    if (!sheets.length) { A.toast('مفيش جدول في التقرير ده', 'bad'); return; }
    const [from, to] = bounds(range);
    const tabName = (document.querySelector('#r-tabs [data-t].on, #r-tabs [data-t][aria-selected="true"]') || {}).innerText || tab;
    try {
      const r = await A.api('export_xlsx', {
        title: 'تقرير ' + tabName.trim() + ' — ' + from.slice(0, 10) + ' إلى ' + to.slice(0, 10),
        sheets: sheets
      });
      const bin = atob(r.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: r.mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = r.name || 'report.xlsx';
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      A.toast('تم تنزيل ملف Excel — ' + (r.sheets || sheets.length) + ' ورقة', 'ok');
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  async function load() {
    const body = document.getElementById('r-body');
    if (!body) return;
    body.innerHTML = '<div class="card"><div class="card-b">جاري التحميل…</div></div>';
    const [from, to] = bounds(range);
    const sub = document.getElementById('r-sub');
    if (sub) sub.textContent = from.slice(0, 10) + ' ← ' + to.slice(0, 10);
    try {
      if (tab === 'overview') { await overview(body, from, to); }
      else if (tab === 'sales') { await sales(body, from, to); }
      else if (tab === 'purchases') { await purchases(body, from, to); }
      else if (tab === 'stock') { await stock(body); }
      else if (tab === 'profit') { await profit(body, from, to); }
      else if (tab === 'factory') { await factoryTab(body, from, to); }
      else if (tab === 'payroll') { await payroll(body, from, to); }
      else if (tab === 'itemsx') { await itemsExtra(body, from, to); }
      else if (tab === 'loyalty') { await loyaltyReport(body, from, to); }
      else if (tab === 'expiry') { await expiryTab(body); }
      else if (tab === 'shortage') { await shortageTab(body, from, to); }
      else if (tab === 'paysvc') { await payServicesTab(body, from, to); }
      else if (tab === 'cashdiff') { await cashDiffTab(body, from, to); }
      else if (tab === 'discounts') { await discountsTab(body, from, to); }
      else if (tab === 'sprices') { await spricesTab(body); }
      else { await cashiers(body, from, to); }
      sortTables(body);
    } catch (e) {
      body.innerHTML = '<div class="card"><div class="card-b" style="color:var(--red)">' + A.esc(e.message) + '</div></div>';
    }
  }

  function paintTabs() {
    document.querySelectorAll('#r-tabs [data-t]').forEach(b => {
      b.classList.toggle('on', b.dataset.t === tab);
      if (b.dataset.t === tab && b.scrollIntoView) { try { b.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { } }
    });
    document.querySelectorAll('#r-range [data-r]').forEach(b => b.classList.toggle('on', b.dataset.r === range));
    const sub = document.getElementById('r-sub');
    if (sub && !sub.textContent) {
      const [f, t] = bounds(range);
      sub.textContent = f.slice(0, 10) + ' ← ' + t.slice(0, 10);
    }
  }

  async function overview(body, from, to) {
    const d = await rApi('report_overview', { from: from, to: to });
    const k = d.kpi;
    const series = d.by_day.map(x => ({ label: x.d, value: x.net }));
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>صافي المبيعات</span><div class="v">' + A.money(k.net) + ' <small>ج.م</small></div><div class="foot">' + k.invoices + ' فاتورة · مرتجع ' + A.money(k.returns) + '</div></div>' +
      '<div class="kpi good"><span>ربح المبيعات</span><div class="v">' + A.money(k.profit) + ' <small>ج.م</small></div><div class="foot">بعد خصم تكلفة المباع</div></div>' +
      '<div class="kpi ' + (k.profit_after_expenses >= 0 ? 'good' : 'bad') + '"><span>الربح بعد المصروفات</span><div class="v">' + A.money(k.profit_after_expenses) + ' <small>ج.م</small></div><div class="foot">مصروفات ' + A.money(k.expenses) + '</div></div>' +
      '<div class="kpi"><span>متوسط الفاتورة</span><div class="v">' + A.money(k.avg_basket) + ' <small>ج.م</small></div><div class="foot">خصومات ' + A.money(k.discounts) + '</div></div>' +
      '<div class="kpi"><span>النقدية في الخزائن</span><div class="v">' + A.money(k.cash) + ' <small>ج.م</small></div><div class="foot">مستحق للموردين ' + A.money(k.supplier_dues) + '</div></div>' +
      '</div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card"><div class="card-h"><h3>المبيعات اليومية</h3><div class="spacer"></div><span class="sub">صافي بعد المرتجعات</span></div>' +
      '<div class="card-b">' + C().line(series) + caption(series) + '</div></div>' +
      '<div class="card"><div class="card-h"><h3>المبيعات حسب القسم</h3></div><div class="card-b">' +
      C().bars(d.by_section.map(x => ({ label: x.name, value: x.total }))) + '</div></div>' +
      '</div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card"><div class="card-h"><h3>طرق الدفع</h3></div><div class="card-b">' +
      C().donut(d.by_payment.map(x => ({ label: x.name, value: x.amount }))) + '</div></div>' +
      '<div class="card"><div class="card-h"><h3>الأكثر مبيعاً</h3></div><div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">القيمة</th></tr></thead><tbody>' +
      (d.top_items.length ? d.top_items.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n num">' + x.qty + '</td><td class="n num">' + A.money(x.total) + '</td></tr>').join('') : '<tr><td colspan="3"><div class="empty">مفيش مبيعات</div></td></tr>') +
      '</tbody></table></div></div>' +
      '</div>' +
      ((d.by_branch || []).length > 1 ? '<div class="card" style="margin-top:14px"><div class="card-h"><h3>مقارنة الفروع</h3></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>الفرع</th><th class="n">فواتير</th><th class="n">صافي المبيعات</th></tr></thead><tbody>' +
        d.by_branch.map(b => '<tr><td>' + A.esc(b.name) + '</td><td class="n num">' + b.invoices + '</td>' +
          '<td class="n num">' + A.money(b.net) + '</td></tr>').join('') +
        '</tbody></table></div></div>' : '') +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>نواقص المخزون</h3><div class="spacer"></div><a href="#stock" style="font-size:12px;color:var(--g2);text-decoration:none">صفحة المخزون ←</a></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">المتاح</th><th class="n">حد الطلب</th></tr></thead><tbody>' +
      (d.low_stock.length ? d.low_stock.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n num" style="color:var(--red)">' + x.qty + '</td><td class="n num">' + x.min + '</td></tr>').join('') : '<tr><td colspan="3"><div class="empty">كل الأصناف فوق حد الطلب</div></td></tr>') +
      '</tbody></table></div></div>';
  }

  // سطر أرقام مقروء تحت الرسم (نص HTML مش نص جوه الرسم) — الإجمالي وأعلى يوم
  function caption(series) {
    if (!series || !series.length) { return ''; }
    const total = series.reduce((s, x) => s + Number(x.value || 0), 0);
    let best = series[0];
    series.forEach(x => { if (Number(x.value) > Number(best.value)) best = x; });
    return '<div class="chart-cap"><span>إجمالي الفترة <b>' + A.money(total) + ' ج.م</b></span>' +
      '<span>أعلى يوم <b>' + A.esc(best.label) + '</b> بـ <b>' + A.money(best.value) + ' ج.م</b></span></div>';
  }

  async function sales(body, from, to) {
    const d = await rApi('report_overview', { from: from, to: to });
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>إجمالي المبيعات</span><div class="v">' + A.money(d.kpi.sales) + '</div></div>' +
      '<div class="kpi"><span>المرتجعات</span><div class="v">' + A.money(d.kpi.returns) + '</div></div>' +
      '<div class="kpi good"><span>الصافي</span><div class="v">' + A.money(d.kpi.net) + '</div></div>' +
      '<div class="kpi"><span>عدد الفواتير</span><div class="v">' + d.kpi.invoices + '</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>حركة المبيعات</h3></div><div class="card-b">' +
      C().line(d.by_day.map(x => ({ label: x.d, value: x.net }))) + '</div></div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card"><div class="card-h"><h3>الأقسام</h3></div><div class="card-b">' + C().bars(d.by_section.map(x => ({ label: x.name, value: x.total }))) + '</div></div>' +
      '<div class="card"><div class="card-h"><h3>طرق الدفع</h3></div><div class="card-b">' + C().donut(d.by_payment.map(x => ({ label: x.name, value: x.amount }))) + '</div></div>' +
      '</div>';
  }

  let staleDays = 60;

  async function stock(body) {
    const d = await rApi('report_stock', { stale_days: staleDays });
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>قيمة المخزون بالتكلفة</span><div class="v">' + A.money(d.value_cost) + '</div><div class="foot">' + d.items_count + ' صنف · ' + d.qty + ' وحدة</div></div>' +
      '<div class="kpi good"><span>قيمة المخزون بسعر البيع</span><div class="v">' + A.money(d.value_retail) + '</div><div class="foot">الربح المتوقع ' + A.money(d.value_retail - d.value_cost) + '</div></div>' +
      '<div class="kpi bad"><span>أصناف تحت حد الطلب</span><div class="v">' + d.low.length + '</div></div>' +
      '<div class="kpi"><span>أصناف واقفة (' + d.stale_days + ' يوم)</span><div class="v">' + d.dead.length + '</div><div class="foot">قيمة ' + A.money(d.dead.reduce((s, x) => s + x.value, 0)) + '</div></div>' +
      '</div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card"><div class="card-h"><h3>قيمة المخزون حسب القسم</h3></div><div class="card-b">' +
      C().bars(d.by_section.map(x => ({ label: x.name, value: x.cost }))) + '</div></div>' +
      '<div class="card"><div class="card-h"><h3>أصناف واقفة (مبيعات صفر ٦٠ يوم)</h3></div><div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">الرصيد</th><th class="n">القيمة</th></tr></thead><tbody>' +
      (d.dead.length ? d.dead.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n num">' + x.qty + '</td><td class="n num">' + A.money(x.value) + '</td></tr>').join('') : '<tr><td colspan="3"><div class="empty">مفيش أصناف واقفة</div></td></tr>') +
      '</tbody></table></div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>فلتر الأصناف الراكدة</h3><div class="spacer"></div>' +
      '<select id="r-stale" style="padding:6px 10px;border-radius:8px;border:1.5px solid var(--line);font-size:12.5px">' +
      [30, 60, 90, 120, 180].map(n => '<option value="' + n + '"' + (Number(d.stale_days) === n ? ' selected' : '') + '>مبيعات صفر آخر ' + n + ' يوم</option>').join('') +
      '</select></div><div class="card-b"><span class="hint">اختار المدة واعرف الأصناف اللي ليها رصيد ومش بتتباع.</span></div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>نواقص تحت حد الطلب</h3></div><div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">المتاح</th><th class="n">حد الطلب</th></tr></thead><tbody>' +
      (d.low.length ? d.low.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n num" style="color:var(--red)">' + x.qty + '</td><td class="n num">' + x.min + '</td></tr>').join('') : '<tr><td colspan="3"><div class="empty">تمام</div></td></tr>') +
      '</tbody></table></div></div>';
    const sel = document.getElementById('r-stale');
    if (sel) sel.onchange = () => { staleDays = Number(sel.value); load(); };
  }

  /* ------------------------------- حسابات خدمات المدفوعات */
  async function payServicesTab(body, from, to) {
    let d;
    try { d = await rApi('report_pay_services', { from: from, to: to }); }
    catch (e) { body.innerHTML = '<div class="card" style="padding:16px">' + A.esc(e.message) + '</div>'; return; }
    const k = d.kpi || {};
    const list = d.machines || [];
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi"><span>عدد الفواتير المحصّلة</span><div class="v">' + (k.count || 0) + '</div><div class="foot">خدمات مدفوعات — مش مبيعات</div></div>' +
      '<div class="kpi good"><span>إجمالي المحصّل من العملاء</span><div class="v">' + A.money(k.collected) + ' <small>ج.م</small></div></div>' +
      '<div class="kpi"><span>دخل حسابات المكن</span><div class="v">' + A.money(k['in']) + ' <small>ج.م</small></div><div class="foot">تحميل رصيد + تحصيل</div></div>' +
      '<div class="kpi acc"><span>خرج من حسابات المكن</span><div class="v">' + A.money(k.out) + ' <small>ج.م</small></div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>المحصّل من كل خدمة دفع</h3></div><div class="card-b">' +
      (list.length ? C().bars(list.map(x => ({ label: x.name, value: x.collected || 0 }))) : '<div class="empty">مفيش تحصيل في الفترة</div>') + '</div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>حساب كل خدمة دفع في الفترة</h3><div class="spacer"></div>' +
      '<span class="sub">' + A.esc((from || '').slice(0, 10)) + ' → ' + A.esc((to || '').slice(0, 10)) + '</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الخدمة</th><th class="n">فواتير</th><th class="n">محصّل</th>' +
      '<th class="n">دخل الحساب</th><th class="n">خرج من الحساب</th>' +
      '<th class="n">تقفيلات</th><th class="n">فرق التقفيل</th><th class="n">الرصيد الحالي</th></tr></thead><tbody>' +
      (list.length ? list.map(x =>
        '<tr><td><b>' + A.esc(x.name) + '</b></td><td class="n num">' + x.count + '</td>' +
        '<td class="n num">' + A.money(x.collected) + '</td>' +
        '<td class="n num" style="color:var(--g2)">' + A.money(x['in']) + '</td>' +
        '<td class="n num" style="color:var(--red)">' + A.money(x.out) + '</td>' +
        '<td class="n num">' + x.closings + '</td>' +
        '<td class="n num" style="color:' + (Math.abs(x.closing_diff) < 0.01 ? 'var(--g2)' : 'var(--red)') + '">' + A.money(x.closing_diff) + '</td>' +
        '<td class="n num"><b>' + A.money(x.balance) + '</b></td></tr>').join('')
        : '<tr><td colspan="8"><div class="empty">مفيش خدمات مدفوعات</div></td></tr>') +
      '</tbody><tfoot><tr><td><b>الإجمالي</b></td><td class="n num"><b>' + (k.count || 0) + '</b></td>' +
      '<td class="n num"><b>' + A.money(k.collected) + '</b></td>' +
      '<td class="n num"><b>' + A.money(k['in']) + '</b></td>' +
      '<td class="n num"><b>' + A.money(k.out) + '</b></td><td></td><td class="n num"><b>' + A.money(k.closing_diff) + '</b></td><td></td></tr></tfoot>' +
      '</table></div><div class="hint" style="padding:6px 14px 12px">كل مبلغ هنا بيتحرّك في حساب الخدمة بس — مفيش أي جزء منه داخل في المبيعات أو الأرباح.</div></div>' +
      '<div class="card" style="margin-top:12px"><div class="card-h"><h3>تقفيلات المكن في الفترة</h3></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الوقت</th><th>الخدمة</th><th>المستخدم</th><th class="n">افتتاحي</th>' +
      '<th class="n">دخل</th><th class="n">خرج</th><th class="n">متوقع</th><th class="n">معدود</th><th class="n">الفرق</th><th>ملاحظة</th></tr></thead><tbody>' +
      ((d.closings || []).length ? d.closings.map(c =>
        '<tr><td>' + A.esc((c.at || '').slice(0, 16)) + '</td><td>' + A.esc(c.machine) + '</td><td>' + A.esc(c.user) + '</td>' +
        '<td class="n num">' + A.money(c.opening) + '</td><td class="n num">' + A.money(c['in']) + '</td>' +
        '<td class="n num">' + A.money(c.out) + '</td><td class="n num">' + A.money(c.expected) + '</td>' +
        '<td class="n num">' + A.money(c.counted) + '</td>' +
        '<td class="n num" style="color:' + (Math.abs(c.diff) < 0.01 ? 'var(--g2)' : 'var(--red)') + '">' + A.money(c.diff) + '</td>' +
        '<td>' + A.esc(c.note || '—') + '</td></tr>').join('')
        : '<tr><td colspan="10"><div class="empty">مفيش تقفيلات مكن في الفترة</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="card" style="margin-top:12px"><div class="card-h"><h3>آخر الفواتير المحصّلة</h3></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الوقت</th><th>الخدمة</th><th>البيان</th><th class="n">المبلغ</th>' +
      '<th>الكاشير</th></tr></thead><tbody>' +
      ((d.payments || []).length ? d.payments.map(x =>
        '<tr><td>' + A.esc((x.at || '').slice(0, 16)) + '</td><td>' + A.esc(x.machine) + '</td><td>' + A.esc(x.name) + '</td>' +
        '<td class="n num">' + A.money(x.collected) + '</td><td>' + A.esc(x.user) + '</td></tr>').join('')
        : '<tr><td colspan="5"><div class="empty">مفيش تحصيل في الفترة</div></td></tr>') +
      '</tbody></table></div></div>';
  }

  /* ------------------------------- فروق الكاش: الدرج مقابل المكن */
  async function cashDiffTab(body, from, to) {
    let d;
    try { d = await rApi('report_cash_diffs', { from: from, to: to }); }
    catch (e) { body.innerHTML = '<div class="card" style="padding:16px">' + A.esc(e.message) + '</div>'; return; }
    const k = d.kpi || {};
    const drawers = d.drawers || [], machines = d.machines || [];
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi"><span>فرق أدراج الكاشيرية</span><div class="v" style="color:' + (Math.abs(k.drawer_net) < 0.01 ? 'var(--g2)' : 'var(--red)') + '">' + A.money(k.drawer_net) + '</div>' +
      '<div class="foot">زيادة ' + A.money(k.drawer_over) + ' · عجز ' + A.money(k.drawer_short) + '</div></div>' +
      '<div class="kpi"><span>فرق خزائن خدمات المدفوعات</span><div class="v" style="color:' + (Math.abs(k.machine_net) < 0.01 ? 'var(--g2)' : 'var(--red)') + '">' + A.money(k.machine_net) + '</div>' +
      '<div class="foot">زيادة ' + A.money(k.machine_over) + ' · عجز ' + A.money(k.machine_short) + '</div></div>' +
      '<div class="kpi acc"><span>صافي الفرق</span><div class="v">' + A.money(k.total_net) + '</div><div class="foot">الدرج + المكن</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>الزيادة والعجز في الأدراج</h3></div><div class="card-b">' +
      C().donut([{ label: 'زيادة', value: Math.abs(k.drawer_over || 0) }, { label: 'عجز', value: Math.abs(k.drawer_short || 0) }]) + '</div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>منتج البيع — أدراج الكاشيرية</h3><div class="spacer"></div>' +
      '<span class="sub">الفرق هنا سببه مبيعات المنتجات والكاش</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>التقفيل</th><th>الكاشير</th><th>الجهاز</th><th class="n">افتتاحي</th>' +
      '<th class="n">متوقع</th><th class="n">معدود</th><th class="n">الفرق</th><th class="n">مبيعات</th></tr></thead><tbody>' +
      (drawers.length ? drawers.map(x =>
        '<tr><td>' + A.esc((x.at || '').slice(0, 16)) + '</td><td>' + A.esc(x.user) + '</td><td>' + A.esc(x.device || '—') + '</td>' +
        '<td class="n num">' + A.money(x.opening) + '</td><td class="n num">' + A.money(x.expected) + '</td>' +
        '<td class="n num">' + A.money(x.counted) + '</td>' +
        '<td class="n num" style="color:' + (Math.abs(x.diff) < 0.01 ? 'var(--g2)' : 'var(--red)') + '"><b>' + A.money(x.diff) + '</b></td>' +
        '<td class="n num">' + A.money(x.sales) + '</td></tr>').join('')
        : '<tr><td colspan="8"><div class="empty">مفيش أدراج مقفولة في الفترة</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="card" style="margin-top:12px"><div class="card-h"><h3>خدمات المدفوعات — خزائن المكن</h3><div class="spacer"></div>' +
      '<span class="sub">الفرق هنا سببه تحصيل الخدمات، منفصل عن الدرج</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>التقفيل</th><th>الخدمة</th><th>المستخدم</th><th class="n">افتتاحي</th>' +
      '<th class="n">دخل</th><th class="n">خرج</th><th class="n">متوقع</th><th class="n">معدود</th><th class="n">الفرق</th><th>ملاحظة</th></tr></thead><tbody>' +
      (machines.length ? machines.map(x =>
        '<tr><td>' + A.esc((x.at || '').slice(0, 16)) + '</td><td>' + A.esc(x.machine) + '</td><td>' + A.esc(x.user) + '</td>' +
        '<td class="n num">' + A.money(x.opening) + '</td><td class="n num">' + A.money(x['in']) + '</td>' +
        '<td class="n num">' + A.money(x.out) + '</td><td class="n num">' + A.money(x.expected) + '</td>' +
        '<td class="n num">' + A.money(x.counted) + '</td>' +
        '<td class="n num" style="color:' + (Math.abs(x.diff) < 0.01 ? 'var(--g2)' : 'var(--red)') + '"><b>' + A.money(x.diff) + '</b></td>' +
        '<td>' + A.esc(x.note || '—') + '</td></tr>').join('')
        : '<tr><td colspan="10"><div class="empty">مفيش تقفيلات مكن في الفترة</div></td></tr>') +
      '</tbody></table></div><div class="hint" style="padding:6px 14px 12px">الدرج والمكن حسابين منفصلين: لو الدرج فيه عجز والمكن مطابق، السبب في الكاش بتاع المبيعات — والعكس.</div></div>';
  }

  async function shortageTab(body, from, to) {
    const d = await rApi('report_shortage', { from: from, to: to });
    const k = d.kpi;
    const badge = st => {
      const map = { 'خلصان': 'bad', 'عجز': 'bad', 'راكد': 'warn', 'زيادة': 'warn' };
      return '<span class="badge ' + (map[st] || 'ok') + '">' + A.esc(st) + '</span>';
    };
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi bad"><span>أصناف ناقصة</span><div class="v">' + k.short + '</div><div class="foot">تكلفة التزويد المقترح ' + A.money(k.short_value) + ' ج.م</div></div>' +
      '<div class="kpi warn"><span>أصناف زيادة / راكدة</span><div class="v">' + k.over + '</div><div class="foot">قيمة ' + A.money(k.over_value) + ' ج.م</div></div>' +
      '<div class="kpi"><span>مدة التحليل</span><div class="v">' + d.days + ' <small>يوم</small></div><div class="foot">متوسط البيع اليومي على الفترة</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>توزيع الأصناف على الحالة</h3></div><div class="card-b">' +
      (function () {
        const cnt = {};
        (d.rows || []).forEach(x => { cnt[x.status] = (cnt[x.status] || 0) + 1; });
        const ser = Object.keys(cnt).map(k2 => ({ label: k2, value: cnt[k2] }));
        return ser.length ? C().bars(ser, { fmt: v => A.money0(v) + ' صنف' }) : '<div class="empty">مفيش أصناف</div>';
      })() + '</div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>تفاصيل العجز والزيادة</h3><div class="spacer"></div><span class="sub">' + d.rows.length + ' صنف</span></div>' +
      '<div class="tw" style="max-height:64vh;overflow:auto"><table class="tbl"><thead><tr><th>الصنف</th><th>الحالة</th>' +
      '<th class="n">الرصيد</th><th class="n">حد الطلب</th><th class="n">مبيعات الفترة</th><th class="n">متوسط يومي</th>' +
      '<th class="n">يكفي كام يوم</th><th class="n">مطلوب تزويد</th></tr></thead><tbody>' +
      (d.rows.length ? d.rows.map(x => '<tr><td>' + A.esc(x.name) + '</td><td>' + badge(x.status) + '</td>' +
        '<td class="n num">' + x.qty + '</td><td class="n num">' + x.min + '</td>' +
        '<td class="n num">' + x.sold + '</td><td class="n num">' + x.per_day + '</td>' +
        '<td class="n num">' + (x.cover === null ? '—' : x.cover) + '</td>' +
        '<td class="n num" style="color:' + (x.need > 0 ? 'var(--red)' : 'var(--ink3)') + '">' + (x.need > 0 ? x.need : '—') + '</td></tr>').join('')
        : '<tr><td colspan="8"><div class="empty">كل الأصناف في المستوى الطبيعي</div></td></tr>') +
      '</tbody></table></div></div>';
  }

  let spItem = 0;

  async function spricesTab(body) {
    const list = await rApi('report_supplier_prices', {});
    const items = list.items || [];
    if (!items.length) {
      body.innerHTML = '<div class="card"><div class="card-b"><div class="empty">مفيش فواتير شراء مسجلة لسه</div></div></div>';
      return;
    }
    if (!spItem) spItem = items[0].id;
    const d = await rApi('report_supplier_prices', { item_id: spItem });
    const rows = d.prices || [];
    const best = rows.length ? rows[0].cost : 0;
    const worst = rows.length ? rows[rows.length - 1].cost : 0;
    body.innerHTML =
      '<div class="card" style="margin-bottom:12px"><div class="card-b" style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">' +
      '<div class="fld" style="flex:1;min-width:260px"><label>الصنف</label><select id="sp-item">' +
      items.map(i => '<option value="' + i.id + '"' + (Number(spItem) === Number(i.id) ? ' selected' : '') + '>' + A.esc(i.name) + '</option>').join('') +
      '</select></div>' +
      '<div class="hint" style="flex:1;min-width:220px">بنقارن آخر سعر شراء من كل مورد لنفس الصنف — الأرخص أخضر والأغلى أحمر.</div>' +
      '</div></div>' +
      '<div class="kpis" style="grid-template-columns:repeat(3,1fr)">' +
      '<div class="kpi good"><span>أرخص سعر</span><div class="v">' + A.money(best) + ' <small>ج.م</small></div><div class="foot">' + (rows[0] ? A.esc(rows[0].supplier) : '—') + '</div></div>' +
      '<div class="kpi bad"><span>أغلى سعر</span><div class="v">' + A.money(worst) + ' <small>ج.م</small></div><div class="foot">' + (rows.length ? A.esc(rows[rows.length - 1].supplier) : '—') + '</div></div>' +
      '<div class="kpi"><span>الفرق الممكن توفيره</span><div class="v">' + A.money(worst - best) + ' <small>ج.م</small></div><div class="foot">لكل وحدة لو اشتريت من الأرخص</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>سعر الصنف عند كل مورد</h3></div><div class="card-b">' +
      (rows.length ? C().bars(rows.map(x => ({ label: x.supplier, value: x.cost || 0 }))) : '<div class="empty">مفيش أسعار</div>') + '</div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>أسعار الموردين لنفس الصنف</h3><div class="spacer"></div><span class="sub">' + rows.length + ' مورد</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>المورد</th><th class="n">آخر سعر شراء</th><th class="n">الكمية</th>' +
      '<th>تاريخ آخر شراء</th><th>فاتورة</th><th class="n">الفرق عن الأرخص</th></tr></thead><tbody>' +
      (rows.length ? rows.map(r => '<tr><td>' + A.esc(r.supplier) + '</td>' +
        '<td class="n num" style="font-weight:600;color:' + (r.cost === best ? 'var(--g2)' : (r.cost === worst ? 'var(--red)' : 'var(--ink)')) + '">' + A.money(r.cost) + '</td>' +
        '<td class="n num">' + r.qty + '</td><td style="font-size:12px">' + A.esc(r.date) + '</td>' +
        '<td class="num">' + r.no + '</td>' +
        '<td class="n num">' + (r.cost === best ? '—' : '+' + A.money(r.cost - best)) + '</td></tr>').join('')
        : '<tr><td colspan="6"><div class="empty">مفيش مشتريات للصنف ده</div></td></tr>') +
      '</tbody></table></div></div>';
    const sel = document.getElementById('sp-item');
    if (sel) sel.onchange = () => { spItem = Number(sel.value); load(); };
  }

  async function discountsTab(body, from, to) {
    const d = await rApi('report_discounts', { from: from, to: to });
    const k = d.kpi;
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>إجمالي المبيعات</span><div class="v">' + A.money(k.sales) + '</div><div class="foot">نسبة الخصم ' + k.discount_pct + '٪</div></div>' +
      '<div class="kpi"><span>خصومات الفواتير</span><div class="v">' + A.money(k.invoice_discount) + '</div><div class="foot">' + k.invoice_discount_count + ' فاتورة</div></div>' +
      '<div class="kpi"><span>خصومات السطور</span><div class="v">' + A.money(k.line_discount) + '</div><div class="foot">خصم على أصناف داخل الفاتورة</div></div>' +
      '<div class="kpi"><span>نقاط مستبدلة</span><div class="v">' + k.points_used + '</div><div class="foot">قيمتها ' + A.money(k.points_value) + ' ج.م</div></div>' +
      '<div class="kpi bad"><span>مرتجعات البيع</span><div class="v">' + A.money(k.returns_total) + '</div><div class="foot">' + k.returns_count + ' مرتجع</div></div>' +
      '<div class="kpi"><span>مرتجعات المشتريات</span><div class="v">' + A.money(k.purchase_returns) + '</div><div class="foot">' + k.purchase_returns_count + ' مرتجع للموردين</div></div>' +
      '</div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card" style="margin-bottom:14px"><div class="card-h"><h3>الخصم لكل مستخدم</h3></div><div class="card-b">' +
      ((d.by_user || []).length ? C().bars(d.by_user.map(x => ({ label: x.name, value: x.discount || 0 }))) : '<div class="empty">مفيش خصومات في الفترة</div>') + '</div></div>' +
      '<div class="card"><div class="card-h"><h3>الخصومات حسب المستخدم</h3></div><div class="tw"><table class="tbl"><thead><tr>' +
      '<th>المستخدم</th><th class="n">فواتير</th><th class="n">إجمالي البيع</th><th class="n">إجمالي الخصم</th></tr></thead><tbody>' +
      (d.by_user.length ? d.by_user.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n num">' + x.invoices + '</td>' +
        '<td class="n num">' + A.money(x.total) + '</td><td class="n num" style="color:var(--red)">' + A.money(x.discount) + '</td></tr>').join('')
        : '<tr><td colspan="4"><div class="empty">مفيش بيانات</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="card"><div class="card-h"><h3>أكتر أصناف بترجع</h3></div><div class="tw"><table class="tbl"><thead><tr>' +
      '<th>الصنف</th><th class="n">كمية</th><th class="n">قيمة</th></tr></thead><tbody>' +
      (d.top_returned.length ? d.top_returned.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n num">' + x.qty + '</td>' +
        '<td class="n num">' + A.money(x.total) + '</td></tr>').join('') : '<tr><td colspan="3"><div class="empty">مفيش مرتجعات</div></td></tr>') +
      '</tbody></table></div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>آخر المرتجعات</h3><div class="spacer"></div><span class="sub">' + d.returns.length + ' مرتجع</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>المستخدم</th><th class="n">القيمة</th><th>السبب</th></tr></thead><tbody>' +
      (d.returns.length ? d.returns.map(x => '<tr><td class="num">' + x.no + '</td><td style="font-size:12px">' + A.esc((x.at || '').slice(0, 16)) + '</td>' +
        '<td>' + A.esc(x.user) + '</td><td class="n num">' + A.money(x.total) + '</td><td style="font-size:12px;color:var(--ink2)">' + A.esc(x.note || '') + '</td></tr>').join('')
        : '<tr><td colspan="5"><div class="empty">مفيش مرتجعات في الفترة</div></td></tr>') +
      '</tbody></table></div></div>';
  }

  async function profit(body, from, to) {
    const [d, pl] = await Promise.all([
      rApi('report_items', { from: from, to: to }),
      rApi('report_profit', { from: from, to: to })
    ]);
    const k = pl.kpi || {};
    const expRows = pl.expenses || [];
    const items = d.items || [];
    const totProfit = items.reduce((s, x) => s + x.profit, 0);
    const totSales = items.reduce((s, x) => s + x.total, 0);
    const best = items.slice().sort((a, b) => b.profit - a.profit).slice(0, 8);
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>المبيعات (بعد المرتجع)</span><div class="v">' + A.money(k.net_sales || 0) + ' <small>ج.م</small></div><div class="foot">مبيعات ' + A.money(k.sales || 0) + ' · مرتجع ' + A.money(k.returns || 0) + '</div></div>' +
      '<div class="kpi"><span>تكلفة المباع</span><div class="v">' + A.money(k.cost || 0) + ' <small>ج.م</small></div><div class="foot">خصومات ' + A.money(k.discounts || 0) + '</div></div>' +
      '<div class="kpi good"><span>ربح المبيعات</span><div class="v">' + A.money(k.gross || 0) + ' <small>ج.م</small></div><div class="foot">هامش ' + (k.margin || 0) + '٪</div></div>' +
      '<div class="kpi"><span>المصروفات</span><div class="v">' + A.money(k.expenses || 0) + ' <small>ج.م</small></div><div class="foot">' + expRows.length + ' بند</div></div>' +
      '<div class="kpi ' + ((k.net || 0) >= 0 ? 'good' : 'bad') + '"><span>' + ((k.net || 0) >= 0 ? 'صافي الربح' : 'صافي الخسارة') + '</span><div class="v">' + A.money(k.net || 0) + ' <small>ج.م</small></div><div class="foot">بعد كل المصروفات</div></div>' +
      '</div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card"><div class="card-h"><h3>تفصيل المصروفات</h3></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>البند</th><th class="n">عدد</th><th class="n">المبلغ</th></tr></thead><tbody>' +
      (expRows.length ? expRows.map(x => '<tr><td>' + A.esc(x.category) + '</td><td class="n num">' + x.count + '</td><td class="n num">' + A.money(x.amount) + '</td></tr>').join('')
        : '<tr><td colspan="3"><div class="empty">مفيش مصروفات في الفترة</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="card"><div class="card-h"><h3>قائمة الأرباح</h3></div><div class="card-b">' +
      '<div class="totrow"><span>المبيعات</span><b class="num">' + A.money(k.sales || 0) + '</b></div>' +
      '<div class="totrow"><span>يُخصم: المرتجعات</span><b class="num">- ' + A.money(k.returns || 0) + '</b></div>' +
      '<div class="totrow"><span>يُخصم: تكلفة المباع</span><b class="num">- ' + A.money(k.cost || 0) + '</b></div>' +
      '<div class="totrow big"><span>ربح المبيعات</span><b class="num">' + A.money(k.gross || 0) + '</b></div>' +
      '<div class="totrow"><span>يُخصم: المصروفات</span><b class="num">- ' + A.money(k.expenses || 0) + '</b></div>' +
      '<div class="totrow big"><span>' + ((k.net || 0) >= 0 ? 'صافي الربح' : 'صافي الخسارة') + '</span><b class="num" style="color:' + ((k.net || 0) >= 0 ? 'var(--g2)' : 'var(--red)') + '">' + A.money(k.net || 0) + '</b></div>' +
      '<div class="hint">الحساب على الفترة المختارة، والتكلفة بسعر التكلفة المسجل على الصنف وقت البيع.</div>' +
      '</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>أعلى الأصناف ربحاً</h3></div><div class="card-b">' +
      C().bars(best.map(x => ({ label: x.name, value: x.profit }))) + '</div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>تفصيل الأصناف</h3><div class="spacer"></div><span class="sub">' + items.length + ' صنف</span></div>' +
      '<div class="tw" style="max-height:56vh;overflow:auto"><table class="tbl"><thead><tr><th>الصنف</th><th>القسم</th><th class="n">الكمية</th><th class="n">المبيعات</th><th class="n">التكلفة</th><th class="n">الربح</th><th class="n">الهامش</th></tr></thead><tbody>' +
      (items.length ? items.map(x => '<tr><td>' + A.esc(x.name) + '</td><td>' + A.esc(x.section) + '</td>' +
        '<td class="n num">' + x.qty + '</td><td class="n num">' + A.money(x.total) + '</td>' +
        '<td class="n num">' + A.money(x.cost) + '</td><td class="n num" style="color:var(--g2)">' + A.money(x.profit) + '</td>' +
        '<td class="n num">' + x.margin + '٪</td></tr>').join('') : '<tr><td colspan="7"><div class="empty">مفيش مبيعات</div></td></tr>') +
      '</tbody></table></div></div>';
  }

  // بلوك المصنع: أرباحه وخسائره (التالف) منفصلة عن ربح الهايبر، وصنف صنف
  async function factoryTab(body, from, to) {
    const d = await rApi('report_factory', { from: from, to: to });
    const t = d.totals || {}, pr = d.products || [], bt = d.batches || {};
    const money = x => A.money(x || 0);
    const rows = pr.map(x =>
      '<tr><td><b>' + A.esc(x.name) + '</b></td><td class="n num">' + x.qty + '</td>' +
      '<td class="n num">' + money(x.revenue) + '</td><td class="n num">' + money(x.cost) + '</td>' +
      '<td class="n num">' + money(x.gross) + '</td>' +
      '<td class="n num" style="color:' + (x.damage > 0 ? 'var(--red)' : 'var(--ink3)') + '">' + money(x.damage) + '</td>' +
      '<td class="n num" style="font-weight:700;color:' + (x.net < 0 ? 'var(--red)' : 'var(--g2)') + '">' + money(x.net) + '</td>' +
      '<td class="n num">' + (x.net_margin || 0) + '٪</td></tr>').join('');
    body.innerHTML =
      '<div class="card"><div class="card-h"><h3>المصنع — حسابه لوحده</h3><div class="spacer"></div>' +
      '<span class="sub">أرباح المصنع وخسائره منفصلة عن ربح الهايبر</span></div>' +
      '<div class="card-b"><div class="kpis" style="margin:0">' +
      '<div class="kpi"><span>مبيعات المصنع</span><div class="v">' + money(t.revenue) + '</div><div class="foot">' + (t.qty || 0) + ' وحدة</div></div>' +
      '<div class="kpi"><span>تكلفة المبيعات</span><div class="v">' + money(t.cost) + '</div><div class="foot">مواد خام مصروفة</div></div>' +
      '<div class="kpi good"><span>ربح المصنع قبل التالف</span><div class="v">' + money(t.gross) + '</div><div class="foot">هامش ' + (t.margin || 0) + '٪</div></div>' +
      '<div class="kpi bad"><span>خسائر التالف</span><div class="v">' + money(t.damage) + '</div><div class="foot">منتجات مصنّعة اتشطبت</div></div>' +
      '<div class="kpi ' + ((t.net || 0) < 0 ? 'bad' : 'acc') + '"><span>صافي ربح المصنع</span><div class="v">' + money(t.net) + '</div><div class="foot">بعد خصم التالف</div></div>' +
      '</div></div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>صافي ربح أصناف المصنع</h3><div class="spacer"></div><span class="sub">بعد خصم التالف</span></div><div class="card-b">' +
      (pr.length ? C().bars(pr.slice().sort((a, b) => (b.net || 0) - (a.net || 0)).slice(0, 10).map(x => ({ label: x.name, value: x.net || 0 }))) : '<div class="empty">مفيش حركة على أصناف المصنع في الفترة دي</div>') + '</div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>أصناف المصنع — مكسب وخسارة</h3><div class="spacer"></div>' +
      '<span class="sub">' + (pr.length) + ' صنف · ' + (d.losers || 0) + ' خاسر</span></div>' +
      '<div class="tw" style="max-height:38vh;overflow:auto"><table class="tbl"><thead><tr>' +
      '<th>الصنف</th><th class="n">بيع (وحدة)</th><th class="n">المبيعات</th><th class="n">التكلفة</th><th class="n">ربح البيع</th><th class="n">تالف</th><th class="n">الصافي</th><th class="n">هامش صافي</th>' +
      '</tr></thead><tbody>' + (rows || '<tr><td colspan="8"><div class="empty">مفيش حركة على أصناف المصنع في الفترة دي</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="kpis" style="margin-top:12px;padding-bottom:16px">' +
      '<div class="kpi"><span>دفعات في المخزن</span><div class="v">' + (bt.count || 0) + '</div><div class="foot">قيمتها ' + money(bt.value) + ' ج.م</div></div>' +
      '<div class="kpi bad"><span>دفعات منتهية لسه في المخزن</span><div class="v">' + (bt.expired || 0) + '</div><div class="foot">قيمتها ' + money(bt.expired_value) + ' ج.م — تتشطب تالف</div></div>' +
      '</div>';
  }

  async function expiryTab(body) {
    const d = await rApi('expiry_report', { days: 30 });
    const ex = d.expired || [], so = d.expiring || [], dm = d.damaged || [];
    const val = a => a.reduce((s, x) => s + (x.value || 0), 0);
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi bad"><span>منتهي الصلاحية</span><div class="v">' + ex.length + '</div><div class="foot">قيمته ' + A.money(val(ex)) + ' ج.م</div></div>' +
      '<div class="kpi warn"><span>قرب ينتهي (٣٠ يوم)</span><div class="v">' + so.length + '</div><div class="foot">قيمته ' + A.money(val(so)) + ' ج.م</div></div>' +
      '<div class="kpi"><span>حركات تالف مسجلة</span><div class="v">' + dm.length + '</div><div class="foot">آخر ١٠٠ حركة</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>أعلى قيمة معرّضة للتلف</h3><div class="spacer"></div><span class="sub">منتهي + قرب ينتهي</span></div><div class="card-b">' +
      C().bars(ex.concat(so).slice().sort((a, b) => (b.value || 0) - (a.value || 0)).slice(0, 8).map(x => ({ label: x.name, value: x.value || 0 }))) + '</div></div>' +
      '<div class="tw" style="margin-top:14px"><table class="tbl"><thead><tr><th>الصنف</th><th>تاريخ الصلاحية</th><th class="n">فاضل أيام</th><th class="n">الرصيد</th><th class="n">القيمة</th><th>الدفعة</th></tr></thead><tbody>' +
      (ex.length || so.length ? ex.concat(so).map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="num">' + A.esc(x.expiry) + '</td>' +
        '<td class="n num" style="color:' + (x.days_left < 0 ? 'var(--red)' : 'var(--amb)') + ';font-weight:600">' + x.days_left + '</td>' +
        '<td class="n num">' + x.qty + '</td><td class="n num">' + A.money(x.value) + '</td>' +
        '<td style="font-size:12px;color:var(--ink2)">' + (x.production_no ? 'تصنيع رقم ' + A.esc(x.production_no) : '—') + '</td></tr>').join('')
        : '<tr><td colspan="6"><div class="empty">مفيش أصناف مسجل عليها صلاحية — سجّل تاريخ الصلاحية من شاشة الأصناف</div></td></tr>') +
      '</tbody></table></div>' +
      '<div class="tw" style="margin-top:14px"><table class="tbl"><thead><tr><th>الصنف</th><th>القسم</th><th>الخسارة على</th><th class="n">الكمية</th><th class="n">الخسارة</th><th>السبب</th><th>بواسطة</th><th>التاريخ</th></tr></thead><tbody>' +
      (dm.length ? dm.map(x => '<tr><td>' + A.esc(x.item) + '</td><td>' + A.esc(x.section || '—') + '</td>' +
        '<td style="font-size:12px">' + A.esc(x.party || 'التصنيع') + '</td><td class="n num" style="color:var(--red)">' + x.qty + '</td>' +
        '<td class="n num" style="color:var(--red);font-weight:600">' + A.money(x.value || 0) + '</td>' +
        '<td>' + A.esc(x.note) + '</td><td>' + A.esc(x.user) + '</td><td style="font-size:12px;color:var(--ink2)">' + A.esc(A.dt ? A.dt(x.at) : String(x.at).slice(0, 16)) + '</td></tr>').join('')
        : '<tr><td colspan="8"><div class="empty">مفيش تالف مسجل</div></td></tr>') +
      '</tbody></table></div>';
  }

  async function itemsExtra(body, from, to) {
    const d = await rApi('report_items_extra', { from: from, to: to });
    let ri = { sections: [], items: [] };
    try { ri = await rApi('report_items', { from: from, to: to }); } catch (e) { }
    const tbl = (title, rows, cols, sub) =>
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>' + title + '</h3><div class="spacer"></div><span class="sub">' + sub + '</span></div>' +
      '<div class="tw" style="max-height:48vh;overflow:auto"><table class="tbl"><thead><tr>' + cols.map(c => '<th class="' + (c[1] ? 'n' : '') + '">' + c[0] + '</th>').join('') + '</tr></thead><tbody>' +
      (rows.length ? rows.map(r => '<tr>' + cols.map(c => '<td class="' + (c[1] ? 'n num' : '') + '">' + A.esc(c[2] ? c[2](r) : r[c[3]]) + '</td>').join('') + '</tr>').join('')
        : '<tr><td colspan="' + cols.length + '"><div class="empty">مفيش بيانات</div></td></tr>') +
      '</tbody></table></div></div>';
    const nameCol = ['الصنف', false, null, 'name'];
    const secRows = (ri.sections || []).map(x =>
      '<tr><td><b>' + A.esc(x.name) + '</b></td><td class="n num">' + x.items + '</td>' +
      '<td class="n num">' + A.money(x.total) + '</td><td class="n num">' + A.money(x.cost) + '</td>' +
      '<td class="n num"><b>' + A.money(x.profit) + '</b></td>' +
      '<td class="n num" style="color:' + ((x.damage || 0) > 0 ? 'var(--red)' : 'var(--ink2)') + '">' + A.money(x.damage || 0) + '</td>' +
      '<td class="n num"><b>' + A.money(x.net_profit != null ? x.net_profit : x.profit) + '</b></td>' +
      '<td class="n num">' + (x.net_margin != null ? x.net_margin : (x.margin || 0)) + '%</td></tr>').join('');
    body.innerHTML =
      '<div class="card"><div class="card-h"><h3>ربح كل قسم على حدة</h3><div class="spacer"></div>' +
      '<span class="sub">بيع · تكلفة · ربح · تالف محمّل على القسم · صافي</span></div>' +
      '<div class="tw" style="max-height:40vh;overflow:auto"><table class="tbl"><thead><tr>' +
      '<th>القسم</th><th class="n">أصناف</th><th class="n">المبيعات</th><th class="n">التكلفة</th><th class="n">الربح</th><th class="n">تالف</th><th class="n">صافي الربح</th><th class="n">هامش</th>' +
      '</tr></thead><tbody>' + (secRows || '<tr><td colspan="8"><div class="empty">مفيش مبيعات في الفترة دي</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>صافي ربح الأقسام</h3><div class="spacer"></div><span class="sub">بعد تحميل التالف على كل قسم</span></div><div class="card-b">' +
      C().bars((ri.sections || []).map(x => ({ label: x.name, value: (x.net_profit != null ? x.net_profit : x.profit) || 0 }))) + '</div></div>' +
      '<div class="kpis" style="margin-top:14px">' +
      '<div class="kpi acc"><span>أصناف راكدة (مباعتش خالص)</span><div class="v">' + (d.stagnant || []).length + '</div><div class="foot">قيمتها بالمخزون ' + A.money(d.stagnant_value || 0) + ' ج.م</div></div>' +
      '<div class="kpi"><span>أقل الأصناف مبيعًا</span><div class="v">' + (d.lowest || []).length + '</div><div class="foot">في الفترة المختارة</div></div>' +
      '<div class="kpi good"><span>أعلى الأصناف مبيعًا</span><div class="v">' + (d.top || []).length + '</div><div class="foot">بالقيمة</div></div>' +
      '</div>' +
      tbl('أصناف راكدة — مش بتتباع', d.stagnant || [], [nameCol, ['الرصيد', true, null, 'stock'], ['قيمة المخزون', true, null, 'value']], 'الأولوية للتصفية') +
      tbl('أقل الأصناف مبيعًا', d.lowest || [], [nameCol, ['الكمية', true, null, 'qty'], ['المبيعات', true, null, 'total'], ['الرصيد', true, null, 'stock']], 'كمية وقيمة') +
      tbl('أعلى الأصناف مبيعًا', d.top || [], [nameCol, ['الكمية', true, null, 'qty'], ['المبيعات', true, null, 'total']], 'بالقيمة');
  }

  async function loyaltyReport(body, from, to) {
    const d = await rApi('report_loyalty', { from: from, to: to });
    const k = d.kpi || {};
    const rows = d.top || [];
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>عدد العملاء</span><div class="v">' + (k.customers || 0) + '</div><div class="foot">مشتركين برقم الموبايل</div></div>' +
      '<div class="kpi good"><span>نقاط مكتسبة</span><div class="v">' + A.money(k.earned || 0) + '</div><div class="foot">في الفترة</div></div>' +
      '<div class="kpi"><span>نقاط مستخدمة</span><div class="v">' + A.money(k.used || 0) + '</div><div class="foot">قيمتها ' + A.money(k.redeem_value || (k.used || 0) * (k.point_value || 0)) + ' ج.م</div></div>' +
      '<div class="kpi"><span>الرصيد المتبقي</span><div class="v">' + A.money(k.balance || 0) + '</div><div class="foot">تساوي ' + A.money(k.balance_value || 0) + ' ج.م</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>حركة النقاط في الفترة</h3></div><div class="card-b">' +
      C().bars([{ label: 'نقاط مكتسبة', value: k.earned || 0 }, { label: 'نقاط مستخدمة', value: k.used || 0 }, { label: 'الرصيد المتبقي', value: k.balance || 0 }], { fmt: v => A.money0(v) + ' نقطة' }) + '</div></div>' +
      '<div class="tw" style="margin-top:14px"><table class="tbl"><thead><tr><th>العميل</th><th>الموبايل</th><th class="n">النقاط</th><th class="n">الزيارات</th><th class="n">إجمالي الشراء</th></tr></thead><tbody>' +
      (rows.length ? rows.map(r => '<tr><td>' + A.esc(r.name || '—') + '</td><td class="num">' + A.esc(r.phone) + '</td>' +
        '<td class="n num" style="font-weight:600">' + A.money(r.points) + '</td><td class="n num">' + r.visits + '</td>' +
        '<td class="n num">' + A.money(r.spent) + '</td></tr>').join('')
        : '<tr><td colspan="5"><div class="empty">مفيش عملاء مسجلين</div></td></tr>') +
      '</tbody></table></div>' +
      '<div class="tw" style="margin-top:14px"><table class="tbl"><thead><tr><th>التاريخ</th><th>المصدر</th><th>الكاشير</th><th>الفاتورة</th><th>العميل</th><th class="n">النقاط</th><th class="n">قيمتها</th></tr></thead><tbody>' +
      ((d.redemptions || []).length ? d.redemptions.map(r => '<tr><td class="num">' + A.esc((r.at || '').slice(0, 16)) + '</td>' +
        '<td>' + (r.source === 'online' ? 'طلب أونلاين' : 'الفرع') + '</td>' +
        '<td>' + A.esc(r.user || '—') + '</td><td class="num">' + (r.invoice_no ? '#' + r.invoice_no : '—') + '</td>' +
        '<td class="num">' + A.esc(r.phone || '') + (r.customer ? '<div style="font-size:10.5px;color:var(--ink3)">' + A.esc(r.customer) + '</div>' : '') + '</td>' +
        '<td class="n num" style="font-weight:600">' + r.points + '</td><td class="n num">' + A.money(r.value) + (r.estimated ? '<span style="color:var(--ink3)">*</span>' : '') + '</td></tr>').join('')
        : '<tr><td colspan="7"><div class="empty">مفيش استبدال نقاط في الفترة</div></td></tr>') +
      '</tbody></table></div>';
  }

  async function payroll(body, from, to) {
    const d = await rApi('report_payroll', { from: from, to: to });
    const t = d.totals || {};
    const rows = d.rows || [];
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>إجمالي المرتبات</span><div class="v">' + A.money(t.salary || 0) + ' <small>ج.م</small></div><div class="foot">' + (t.count || 0) + ' موظف</div></div>' +
      '<div class="kpi"><span>السلف</span><div class="v">' + A.money(t.advances || 0) + '</div></div>' +
      '<div class="kpi"><span>الخصومات</span><div class="v">' + A.money(t.deductions || 0) + '</div><div class="foot">مكافآت ' + A.money(t.bonus || 0) + '</div></div>' +
      '<div class="kpi good"><span>صافي المستحق</span><div class="v">' + A.money(t.net || 0) + ' <small>ج.م</small></div><div class="foot">بعد السلف والخصومات</div></div>' +
      '<div class="kpi"><span>المسدد فعلاً</span><div class="v">' + A.money(t.paid || 0) + ' <small>ج.م</small></div><div class="foot">مسجل كمصروف في الخزينة</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>أعلى مستحقات الموظفين</h3><div class="spacer"></div><span class="sub">صافي المستحق لكل موظف</span></div><div class="card-b">' +
      C().bars(rows.slice().sort((a, b) => (b.net || 0) - (a.net || 0)).slice(0, 8).map(x => ({ label: x.name, value: x.net || 0 }))) + '</div></div>' +
      '<div class="tw" style="margin-top:14px"><table class="tbl"><thead><tr><th>الموظف</th><th>الوظيفة</th><th>الفرع</th><th class="n">المرتب</th><th class="n">السلف</th><th class="n">الخصومات</th><th class="n">المكافآت</th><th class="n">المسدد</th><th class="n">الصافي</th></tr></thead><tbody>' +
      (rows.length ? rows.map(x => '<tr><td>' + A.esc(x.name) + '</td><td style="font-size:12.5px;color:var(--ink2)">' + A.esc(x.job || '—') + '</td>' +
        '<td style="font-size:12.5px;color:var(--ink2)">' + A.esc(x.branch || '—') + '</td>' +
        '<td class="n num">' + A.money(x.salary) + '</td><td class="n num">' + A.money(x.advances) + '</td>' +
        '<td class="n num">' + A.money(x.deductions) + '</td><td class="n num">' + A.money(x.bonus) + '</td>' +
        '<td class="n num">' + A.money(x.paid || 0) + '</td>' +
        '<td class="n num" style="font-weight:600;color:var(--g2)">' + A.money(x.net) + '</td></tr>').join('')
        : '<tr><td colspan="9"><div class="empty">مفيش موظفين مسجلين</div></td></tr>') +
      '</tbody></table></div>';
  }

  async function purchases(body, from, to) {
    const d = await rApi('report_purchases', { from: from, to: to });
    const k = d.kpi;
    const list = d.purchases || [];
    const sup = d.suppliers || [];
    const series = (d.by_day || []).map(x => ({ label: x.d, value: x.net }));
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>إجمالي المشتريات</span><div class="v">' + A.money(k.purchases) + ' <small>ج.م</small></div><div class="foot">' + k.count + ' فاتورة توريد</div></div>' +
      '<div class="kpi good"><span>المدفوع للموردين</span><div class="v">' + A.money(k.paid) + ' <small>ج.م</small></div><div class="foot">خلال الفترة</div></div>' +
      '<div class="kpi bad"><span>الآجل (فواتير الفترة)</span><div class="v">' + A.money(k.due) + ' <small>ج.م</small></div><div class="foot">لسه ما اتدفعش</div></div>' +
      '<div class="kpi"><span>مستحق للموردين</span><div class="v">' + A.money(k.total_due) + ' <small>ج.م</small></div><div class="foot">' + k.suppliers + ' مورد</div></div>' +
      '</div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card"><div class="card-h"><h3>المشتريات اليومية</h3></div><div class="card-b">' +
      (series.length ? C().line(series) : '<div class="empty">مفيش مشتريات في الفترة</div>') + '</div></div>' +
      '<div class="card"><div class="card-h"><h3>أكبر أرصدة موردين</h3></div><div class="card-b">' +
      (sup.length ? C().bars(sup.slice(0, 6).map(x => ({ label: x.name, value: x.balance }))) : '<div class="empty">مفيش موردين</div>') + '</div></div>' +
      '</div>' +
      '<div class="tw" style="margin-top:14px"><table class="tbl"><thead><tr><th>فاتورة</th><th>المورد</th><th>التاريخ</th><th class="n">الإجمالي</th><th class="n">المدفوع</th><th class="n">الباقي</th></tr></thead><tbody>' +
      (list.length ? list.map(x => '<tr><td class="num">' + x.no + (x.invoice_no ? ' <span style="color:var(--ink3);font-size:11px">' + A.esc(x.invoice_no) + '</span>' : '') + '</td>' +
        '<td>' + A.esc(x.supplier || '—') + '</td><td style="font-size:12px;color:var(--ink2)">' + A.esc((x.pdate || '').slice(0, 10)) + '</td>' +
        '<td class="n num">' + A.money(x.total) + '</td><td class="n num" style="color:var(--g2)">' + A.money(x.paid) + '</td>' +
        '<td class="n num"' + (x.due > 0 ? ' style="color:var(--red);font-weight:600"' : '') + '>' + A.money(x.due) + '</td></tr>').join('')
        : '<tr><td colspan="6"><div class="empty">مفيش فواتير مشتريات في الفترة</div></td></tr>') +
      '</tbody></table></div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card"><div class="card-h"><h3>موردين ليهم فلوس</h3><div class="spacer"></div><span class="sub">' + (d.owed || []).length + ' مورد</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>المورد</th><th>التليفون</th><th class="n">الرصيد</th></tr></thead><tbody>' +
      ((d.owed || []).length ? d.owed.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="num" style="font-size:12px">' + A.esc(x.phone || '—') + '</td>' +
        '<td class="n num" style="color:var(--red);font-weight:600">' + A.money(x.balance) + '</td></tr>').join('')
        : '<tr><td colspan="3"><div class="empty">مفيش مستحقات</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="card"><div class="card-h"><h3>موردين متسددين</h3><div class="spacer"></div><span class="sub">' + (d.settled || []).length + ' مورد</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>المورد</th><th class="n">مشتريات الفترة</th><th class="n">الرصيد</th></tr></thead><tbody>' +
      ((d.settled || []).length ? d.settled.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n num">' + A.money(x.purchases) + '</td>' +
        '<td class="n num" style="color:var(--g2)">' + A.money(x.balance) + '</td></tr>').join('')
        : '<tr><td colspan="3"><div class="empty">مفيش موردين متسددين</div></td></tr>') +
      '</tbody></table></div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>أصناف محتاجة طلب</h3><div class="spacer"></div><span class="sub">تحت حد الطلب · ' + (d.reorder || []).length + ' صنف</span></div>' +
      '<div class="tw" style="max-height:50vh;overflow:auto"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">الرصيد</th><th class="n">حد الطلب</th><th class="n">المقترح طلبه</th><th class="n">تكلفة مقدرة</th></tr></thead><tbody>' +
      ((d.reorder || []).length ? d.reorder.map(x => '<tr><td>' + A.esc(x.name) + '</td>' +
        '<td class="n num" style="color:var(--red)">' + x.qty + '</td><td class="n num">' + x.min_qty + '</td>' +
        '<td class="n num" style="font-weight:600">' + x.suggest + '</td><td class="n num">' + A.money(x.cost) + '</td></tr>').join('')
        : '<tr><td colspan="5"><div class="empty">كل الأصناف فوق حد الطلب</div></td></tr>') +
      '</tbody></table></div></div>';
  }

  async function cashiers(body, from, to) {
    const d = await rApi('report_cashiers', { from: from, to: to });
    const list = d.cashiers || [];
    const shifts = d.shifts || [];
    const netDiff = d.net_diff || 0;
    const shortN = shifts.filter(x => x.diff < -0.009).length;
    const overN = shifts.filter(x => x.diff > 0.009).length;
    const diffCell = v => '<td class="n num" style="' + (v < -0.009 ? 'color:var(--red);font-weight:600' : (v > 0.009 ? 'color:var(--g2);font-weight:600' : 'color:var(--ink3)')) + '">' +
      (v > 0.009 ? '+' : '') + A.money(v) + '</td>';
    body.innerHTML =
      '<div class="kpis">' +
      '<div class="kpi acc"><span>إجمالي المبيعات</span><div class="v">' + A.money(list.reduce((s, x) => s + x.total, 0)) + ' <small>ج.م</small></div><div class="foot">' + list.reduce((s, x) => s + x.count, 0) + ' فاتورة</div></div>' +
      '<div class="kpi ' + (netDiff < -0.009 ? 'bad' : 'good') + '"><span>صافي فرق التقفيل</span><div class="v">' + (netDiff > 0.009 ? '+' : '') + A.money(netDiff) + ' <small>ج.م</small></div><div class="foot">' + shifts.length + ' وردية مقفولة</div></div>' +
      '<div class="kpi bad"><span>ورديات فيها عجز</span><div class="v">' + shortN + '</div><div class="foot">ورديات فيها زيادة ' + overN + '</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>أداء الكاشيرية</h3></div><div class="card-b">' +
      C().bars(list.map(x => ({ label: x.name, value: x.total }))) + '</div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الكاشير</th><th class="n">عدد الفواتير</th><th class="n">المبيعات</th><th class="n">متوسط الفاتورة</th><th class="n">ورديات</th><th class="n">فرق التقفيل</th></tr></thead><tbody>' +
      (list.length ? list.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n num">' + x.count + '</td>' +
        '<td class="n num">' + A.money(x.total) + '</td><td class="n num">' + A.money(x.count ? x.total / x.count : 0) + '</td>' +
        '<td class="n num">' + (x.shifts || 0) + '</td>' + diffCell(x.diff || 0) + '</tr>').join('') : '<tr><td colspan="6"><div class="empty">مفيش مبيعات</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>تقفيل الورديات</h3><div class="spacer"></div><span class="sub">العجز بالسالب والزيادة بالموجب</span></div>' +
      '<div class="tw" style="max-height:48vh;overflow:auto"><table class="tbl"><thead><tr><th>الكاشير</th><th>الجهاز</th><th>وقت التقفيل</th><th class="n">المفروض</th><th class="n">المعدود</th><th class="n">الفرق</th><th class="n">فواتير</th><th class="n">مبيعات</th></tr></thead><tbody>' +
      (shifts.length ? shifts.map(x => '<tr><td>' + A.esc(x.user) + '</td><td style="font-size:12px;color:var(--ink2)">' + A.esc(x.device || '—') + '</td>' +
        '<td style="font-size:12px;color:var(--ink2)">' + A.esc((x.closed_at || '').slice(5, 16)) + '</td>' +
        '<td class="n num">' + A.money(x.expected) + '</td><td class="n num">' + A.money(x.counted) + '</td>' +
        diffCell(x.diff) + '<td class="n num">' + x.invoices + '</td><td class="n num">' + A.money(x.sales) + '</td></tr>').join('')
        : '<tr><td colspan="8"><div class="empty">مفيش ورديات مقفولة في الفترة</div></td></tr>') +
      '</tbody></table></div></div>';
  }

  A.views.reports = render;
})();
