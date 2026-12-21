/* ==========================================================================
   الرئيسية: مؤشرات اليوم + النواقص + الأكثر مبيعاً
   ========================================================================== */
(function () {
  const A = App, S = A.S;

  function render(el) {
    el.innerHTML = '<div class="page-head"><h2>الرئيسية</h2><span class="sub" id="h-day"></span>' +
      '<div class="spacer"></div>' +
      '<button class="btn" id="h-pos"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.2l2.4 11.2h11.3l2.1-8.2H6"/></svg> فتح الكاشير</button></div>' +
      '<div id="h-alert"></div>' +
      '<div class="kpis" id="h-kpis"><div class="kpi"><div class="lbl">جاري التحميل…</div><div class="v">—</div></div></div>' +
      '<div class="kpis" id="h-kpis2" style="margin-top:12px"></div>' +
      '<div class="grid home-grid" style="align-items:start;margin-top:12px">' +
      '<div class="card"><div class="card-h"><h3>مبيعات الأقسام اليوم</h3></div><div id="h-secs"></div></div>' +
      '<div class="card"><div class="card-h"><h3>مبيعات الكاشيرية اليوم</h3></div><div id="h-cash"></div></div>' +
      '</div>' +
      '<div class="grid home-grid" style="align-items:start;margin-top:12px">' +
      '<div class="card"><div class="card-h"><h3>الأكثر مبيعاً اليوم</h3></div><div id="h-top"></div></div>' +
      '<div class="card"><div class="card-h"><h3>نواقص المخزون</h3><div class="spacer"></div><a href="#stock" style="font-size:12px;color:var(--g2);text-decoration:none">الكل ←</a></div><div id="h-low"></div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:12px"><div class="card-h"><h3>أصناف راكدة (من غير بيع ٦٠ يوم)</h3><div class="spacer"></div>' +
      '<a href="#stock" style="font-size:12px;color:var(--g2);text-decoration:none">المخزون ←</a></div><div id="h-stale"></div></div>' +
      '<div class="card" id="h-dues-card" style="margin-top:12px" hidden><div class="card-h"><h3>مستحقات الموردين</h3><div class="spacer"></div>' +
      '<a href="#suppliers" style="font-size:12px;color:var(--g2);text-decoration:none">الموردون ←</a></div><div id="h-dues"></div></div>' +
      '<div class="card" style="margin-top:12px"><div class="card-h"><h3>آخر الفواتير</h3><div class="spacer"></div><a href="#invoices" style="font-size:12px;color:var(--g2);text-decoration:none">كل الفواتير ←</a></div><div id="h-recent"></div></div>';

    el.querySelector('#h-pos').onclick = () => A.go('pos');
    load();
    S.onCatalog = () => { if (S.view === 'home') load(); };
  }

  async function load() {
    let d;
    try { d = await A.api('stats', {}); }
    catch (e) { A.toast(e.message, 'bad'); return; }
    const dayEl = document.getElementById('h-day');
    if (dayEl) dayEl.textContent = d.day + ' · ' + S.store.branch;

    const al = document.getElementById('h-alert');
    if (al) {
      const n = Number(d.pass_req || 0);
      al.innerHTML = n ? '<a href="#loyalty" style="display:flex;gap:10px;align-items:center;background:var(--ambs);border:1px solid var(--amb);' +
        'color:var(--amb);border-radius:12px;padding:11px 14px;margin-bottom:12px;text-decoration:none;font-size:13px">' +
        '<b>' + n + '</b> عميل طلب استرجاع كلمة سر — محتاج إجراء منك' +
        '<span style="margin-inline-start:auto;font-weight:700">افتح الولاء والعملاء ←</span></a>' : '';
    }

    const kpis = document.getElementById('h-kpis');
    if (kpis) {
      const avg = d.sales.count ? d.sales.total / d.sales.count : 0;
      kpis.innerHTML =
        '<div class="kpi acc"><div class="lbl"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17l6-6 4 4 7-7"/><path d="M14 8h6v6"/></svg> مبيعات اليوم</div>' +
        '<div class="v">' + A.money(d.sales.total) + ' <small>ج.م</small></div>' +
        '<div class="foot">' + d.sales.count + ' فاتورة · خصومات ' + A.money(d.sales.discount) + '</div></div>' +
        '<div class="kpi"><div class="lbl"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg> متوسط الفاتورة</div>' +
        '<div class="v">' + A.money(avg) + ' <small>ج.م</small></div><div class="foot">' + (d.returns.count ? d.returns.count + ' مرتجع بقيمة ' + A.money(d.returns.total) : 'مفيش مرتجعات') + '</div></div>' +
        '<div class="kpi"><div class="lbl"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2v20M17 6.5c0-2-2.2-3-5-3s-5 1-5 3 2.2 3 5 3 5 1 5 3-2.2 3-5 3-5-1-5-3"/></svg> صافي الربح</div>' +
        '<div class="v">' + A.money(d.profit) + ' <small>ج.م</small></div><div class="foot">بعد تكلفة الأصناف المباعة</div></div>' +
        '<div class="kpi"><div class="lbl"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8.5h18"/><path d="M5 8.5V20h14V8.5"/><path d="M3 4.5h18v4H3z"/></svg> أصناف تحت حد الطلب</div>' +
        '<div class="v">' + d.low.length + '</div><div class="foot">محتاجة إعادة طلب من المورد</div></div>';
    }

    // الخزنة · الأجل · حركة المخزون · المصروفات
    const k2 = document.getElementById('h-kpis2');
    if (k2) {
      const t = d.treasury || { total: 0, machines: 0 };
      const sd = d.supplier_dues || { total: 0, count: 0 };
      const sm = d.stock_move || { in_count: 0, in_qty: 0, out_count: 0, out_qty: 0 };
      const ex = d.expenses || { total: 0, count: 0, top: [] };
      k2.innerHTML =
        '<div class="kpi good"><div class="lbl">رصيد الخزينة</div>' +
        '<div class="v">' + A.money(t.total) + ' <small>ج.م</small></div>' +
        '<div class="foot">+ خزائن خدمات المدفوعات ' + A.money(t.machines) + '</div></div>' +
        '<div class="kpi ' + (sd.total > 0 ? 'warn' : '') + '"><div class="lbl">إجمالي الأجل للموردين</div>' +
        '<div class="v">' + A.money(sd.total) + ' <small>ج.م</small></div>' +
        '<div class="foot">' + sd.count + ' مورد عليه رصيد</div></div>' +
        '<div class="kpi"><div class="lbl">حركة المخزون اليوم</div>' +
        '<div class="v">' + (sm.in_count + sm.out_count) + ' <small>حركة</small></div>' +
        '<div class="foot">داخل ' + sm.in_qty + ' · خارج ' + sm.out_qty + '</div></div>' +
        '<div class="kpi ' + (ex.total > 0 ? 'bad' : '') + '"><div class="lbl">مصروفات اليوم</div>' +
        '<div class="v">' + A.money(ex.total) + ' <small>ج.م</small></div>' +
        '<div class="foot">' + (ex.count ? ex.count + ' مصروف' : 'مفيش مصروفات النهاردة') + '</div></div>';
    }
    const secs = document.getElementById('h-secs');
    if (secs) {
      secs.innerHTML = (d.by_section || []).length
        ? '<table class="tbl"><thead><tr><th>القسم</th><th class="n">كمية</th><th class="n">القيمة</th></tr></thead><tbody>' +
        d.by_section.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n">' + x.qty + '</td><td class="n" style="font-weight:600">' + A.money(x.total) + '</td></tr>').join('') +
        '</tbody></table>'
        : '<div class="empty">مفيش مبيعات النهاردة</div>';
    }
    const cash = document.getElementById('h-cash');
    if (cash) {
      cash.innerHTML = (d.by_cashier || []).length
        ? '<table class="tbl"><thead><tr><th>الكاشير</th><th class="n">فواتير</th><th class="n">القيمة</th></tr></thead><tbody>' +
        d.by_cashier.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n">' + x.count + '</td><td class="n" style="font-weight:600">' + A.money(x.total) + '</td></tr>').join('') +
        '</tbody></table>'
        : '<div class="empty">مفيش فواتير النهاردة</div>';
    }
    const stale = document.getElementById('h-stale');
    if (stale) {
      stale.innerHTML = (d.stale || []).length
        ? '<table class="tbl"><thead><tr><th>الصنف</th><th class="n">الرصيد</th><th class="n">القيمة</th></tr></thead><tbody>' +
        d.stale.map(x => '<tr><td>' + A.esc(x.name) + '</td><td class="n">' + x.qty + '</td><td class="n">' + A.money(x.value) + '</td></tr>').join('') +
        '</tbody></table>'
        : '<div class="empty">مفيش أصناف راكدة</div>';
    }

    const top = document.getElementById('h-top');
    if (top) {
      top.innerHTML = d.top.length
        ? '<table class="tbl"><thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">القيمة</th></tr></thead><tbody>' +
        d.top.map(t => '<tr><td>' + A.esc(t.name) + '</td><td class="n">' + (Math.round(t.qty * 1000) / 1000) + '</td><td class="n" style="font-weight:600">' + A.money(t.total) + '</td></tr>').join('') +
        '</tbody></table>'
        : '<div class="empty">مفيش مبيعات النهاردة</div>';
    }

    const low = document.getElementById('h-low');
    if (low) {
      low.innerHTML = d.low.length
        ? d.low.slice(0, 8).map(i =>
          '<div style="display:flex;gap:8px;padding:8px 14px;border-bottom:1px solid var(--line2);font-size:12.5px;align-items:center">' +
          '<div style="flex:1">' + A.esc(i.name) + '</div>' +
          '<span class="badge ' + (i.qty <= 0 ? 'bad' : 'warn') + '">' + (i.qty <= 0 ? 'خلصان' : A.qtyText(i, i.qty)) + '</span></div>').join('')
        : '<div class="empty">كل الأصناف فوق حد الطلب</div>';
    }

    loadDues();

    const rec = document.getElementById('h-recent');
    if (rec) {
      rec.innerHTML = d.recent.length
        ? '<table class="tbl"><thead><tr><th>رقم</th><th>الوقت</th><th>الكاشير</th><th class="n">الإجمالي</th><th></th></tr></thead><tbody>' +
        d.recent.map(v => '<tr><td style="font-weight:600">' + v.no + '</td><td style="color:var(--ink2)">' + A.esc((v.created_at || '').slice(11, 16)) + '</td>' +
          '<td>' + A.esc(v.cashier || '—') + '</td><td class="n" style="font-weight:600">' + A.money(v.total) + '</td>' +
          '<td>' + (v.kind === 'return' ? '<span class="badge bad">مرتجع</span>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="empty">مفيش فواتير النهاردة</div>';
    }
  }

  async function loadDues() {
    const card = document.getElementById('h-dues-card');
    const box = document.getElementById('h-dues');
    if (!card || !box || !(S.user && (S.user.role === 'owner' || S.user.role === 'manager'))) { return; }
    let d;
    try { d = await A.api('dues_summary', {}); } catch (e) { return; }
    const late = Number(d.overdue_count || 0), soon = Number(d.soon_count || 0);
    if (!late && !soon) { card.hidden = true; return; }
    card.hidden = false;
    box.innerHTML =
      '<div style="display:flex;gap:10px;flex-wrap:wrap;padding:4px 14px 10px">' +
      '<div class="kpi ' + (late ? 'bad' : 'warn') + '" style="flex:1;min-width:190px"><span>متأخر عن الاستحقاق</span>' +
      '<div class="v">' + late + '</div><div class="foot">' + A.money(d.overdue_amount) + ' ج.م</div></div>' +
      '<div class="kpi warn" style="flex:1;min-width:190px"><span>مستحق خلال أسبوع</span>' +
      '<div class="v">' + soon + '</div><div class="foot">' + A.money(d.soon_amount) + ' ج.م</div></div>' +
      '</div>' +
      '<table class="tbl"><thead><tr><th>المستحق</th><th>المورد</th><th>الاستحقاق</th><th class="n">المبلغ</th></tr></thead><tbody>' +
      (d.items || []).map(function (x) {
        return '<tr><td>' + A.esc(x.label) + '</td><td>' + A.esc(x.supplier) + '</td>' +
          '<td style="' + (x.kind === 'overdue' ? 'color:var(--red);font-weight:600' : '') + '">' + A.esc(x.due_date) + '</td>' +
          '<td class="n num">' + A.money(x.amount) + '</td></tr>';
      }).join('') +
      '</tbody></table>';
  }

  A.views.home = render;
})();
