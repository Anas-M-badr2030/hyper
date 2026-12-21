/* ==========================================================================
   الأدراج وفرق الخزينة: درج كل كاشير، الزيادة/العجز، وأرصدة الخزائن
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let range = 30;

  function iso(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

  function bounds(days) {
    const d = new Date();
    const f = new Date(d.getTime() - (days - 1) * 86400000);
    return [iso(f) + ' 00:00:00', iso(d) + ' 23:59:59'];
  }

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>الأدراج وفرق الخزينة</h2><span class="sub">درج كل كاشير على حدة · الزيادة والعجز · أرصدة الخزائن</span>' +
      '<div class="spacer"></div><div class="rep-range" id="t-range">' +
      '<button data-r="7">آخر ٧ أيام</button><button data-r="30">آخر ٣٠ يوم</button><button data-r="90">آخر ٣ شهور</button>' +
      '</div></div>' +
      '<div class="card" id="t-close-card" style="margin-bottom:14px"><div class="card-h"><h3>تقفيل الوردية — كل درج لوحده</h3><div class="spacer"></div>' +
      '<span class="sub">خدمات المدفوعات بتتقفل الأول على خزنة المكنة، وبعدها درج كل كاشير على فواتيره</span></div>' +
      '<div class="card-b" id="t-close"></div></div>' +
      '<div id="t-body"><div class="card"><div class="card-b">جاري التحميل…</div></div></div>';
    el.querySelectorAll('#t-range [data-r]').forEach(b => b.onclick = () => {
      range = Number(b.dataset.r);
      paintRange();
      load();
    });
    paintRange();
    load();
    paintBoard();
  }

  /* ------------------------- تقفيل الوردية: درج لكل كاشير + درج خدمات المدفوعات */
  async function paintBoard() {
    const host = document.getElementById('t-close');
    if (!host) return;
    let d;
    try { d = await A.api('shift_close_board', {}); }
    catch (e) { host.innerHTML = '<div class="empty" style="padding:14px">' + A.esc(e.message) + '</div>'; return; }
    if (!(d.drawers || []).length) {
      host.innerHTML = '<div class="empty" style="padding:16px">مفيش ورديات مفتوحة دلوقتي — الدرج بيتقفل بعد ما الكاشير يفتح ورديته</div>';
      return;
    }
    const rows = d.drawers.map(x =>
      '<tr data-shift="' + x.id + '"><td><b>' + A.esc(x.user) + '</b><div style="font-size:10.5px;color:var(--ink3)">' + A.esc(x.device || '—') + ' · فتح ' + A.esc((x.opened_at || '').slice(11, 16)) + '</div></td>' +
      '<td class="n num">' + A.money(x.opening) + '</td>' +
      '<td class="n num">' + A.money(x.expected) + '<div style="font-size:10.5px;color:var(--ink3)">' + x.invoices + ' فاتورة · مبيعات ' + A.money(x.sales) + '</div></td>' +
      '<td class="n"><input type="text" inputmode="decimal" class="t-count" data-d="' + x.id + '" value="' + Number(x.expected).toFixed(2) + '" style="width:110px;text-align:center;padding:6px;border:1.5px solid var(--line);border-radius:8px"></td>' +
      '<td class="n num t-diff" data-diff="' + x.id + '">0.00</td></tr>').join('');
    const mrows = (d.machines || []).map(m =>
      '<tr data-mach="' + m.id + '"><td><b>' + A.esc(m.name) + '</b><div style="font-size:10.5px;color:var(--ink3)">' + m.count + ' فاتورة · محصّل ' + A.money(m.collected) + '</div></td>' +
      '<td class="n num">' + A.money(m.balance) + '</td>' +
      '<td class="n"><input type="text" inputmode="decimal" class="t-mcount" data-m="' + m.id + '" value="' + Number(m.balance).toFixed(2) + '" style="width:110px;text-align:center;padding:6px;border:1.5px solid var(--line);border-radius:8px"></td>' +
      '<td class="n num t-mdiff" data-mdiff="' + m.id + '">0.00</td>' +
      '<td class="n"><input type="text" class="t-mnote" data-mn="' + m.id + '" placeholder="سبب الفرق" style="width:150px;padding:6px;border:1.5px solid var(--line);border-radius:8px"></td></tr>').join('');
    host.innerHTML =
      '<div style="display:flex;gap:10px;flex-wrap:wrap;padding:12px 14px 6px">' +
      '<div class="kpi acc" style="flex:1;min-width:190px"><div class="lbl">إجمالي الوردية</div>' +
      '<div class="v" id="t-sum-total">0.00 <small>ج.م</small></div>' +
      '<div class="foot">درج الكاشيرية + درج خدمات المدفوعات</div></div>' +
      '<div class="kpi good" style="flex:1;min-width:190px"><div class="lbl">منها خدمات مدفوعات</div>' +
      '<div class="v" id="t-sum-svc">0.00 <small>ج.م</small></div>' +
      '<div class="foot" id="t-sum-svc-foot">رصيد خزائن المكن</div></div>' +
      '<div class="kpi" style="flex:1;min-width:190px"><div class="lbl">منها كاشيرية الهايبر</div>' +
      '<div class="v" id="t-sum-cash">0.00 <small>ج.م</small></div>' +
      '<div class="foot" id="t-sum-cash-foot">أدراج الكاشيرية</div></div>' +
      '</div>' +
      '<div style="padding:10px 14px 4px;font-size:12px;font-weight:700;color:var(--ink2)">١. درج خدمات المدفوعات — بيتقفل على رصيد المكنة</div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>خدمة الدفع</th><th class="n">رصيد المكنة</th><th class="n">المعدود فعلياً</th><th class="n">الفرق</th><th>ملاحظة</th></tr></thead><tbody>' +
      (mrows || '<tr><td colspan="5"><div class="empty">مفيش خدمات مدفوعات</div></td></tr>') + '</tbody></table></div>' +
      '<div style="padding:14px 14px 4px;font-size:12px;font-weight:700;color:var(--ink2)">٢. درج كل كاشير — بيتقفل على فواتيره هو</div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الدرج</th><th class="n">افتتاحي</th><th class="n">المتوقع</th><th class="n">المعدود فعلياً</th><th class="n">الفرق</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' +
      '<div style="padding:12px 14px"><button class="btn pri" id="t-close-all">تقفيل الوردية وكل الأدراج</button>' +
      '<span class="sub" id="t-close-msg" style="margin-inline-start:10px"></span></div>';

    const upd = () => {
      let svcCounted = 0, svcExpected = 0, cashCounted = 0, cashExpected = 0;
      (d.machines || []).forEach(m => {
        const inp = host.querySelector('[data-m="' + m.id + '"]');
        svcCounted += inp ? A.parseNum(inp.value) : Number(m.balance);
        svcExpected += Number(m.balance);
      });
      d.drawers.forEach(x => {
        const inp = host.querySelector('[data-d="' + x.id + '"]');
        cashCounted += inp ? A.parseNum(inp.value) : Number(x.expected);
        cashExpected += Number(x.expected);
      });
      const setTxt = (id, v) => { const e = host.querySelector('#' + id); if (e) e.innerHTML = A.money(v) + ' <small>ج.م</small>'; };
      setTxt('t-sum-svc', svcCounted);
      setTxt('t-sum-cash', cashCounted);
      setTxt('t-sum-total', Math.round((svcCounted + cashCounted) * 100) / 100);
      const f1 = host.querySelector('#t-sum-svc-foot');
      if (f1) f1.textContent = 'رصيد خزائن المكن ' + A.money(svcExpected);
      const f2 = host.querySelector('#t-sum-cash-foot');
      if (f2) f2.textContent = 'المتوقع في الأدراج ' + A.money(cashExpected);
      d.drawers.forEach(x => {
        const inp = host.querySelector('[data-d="' + x.id + '"]');
        const cell = host.querySelector('[data-diff="' + x.id + '"]');
        if (!inp || !cell) return;
        const v = A.parseNum(inp.value);
        const df = Math.round((v - Number(x.expected)) * 100) / 100;
        cell.textContent = A.money(df);
        cell.style.color = Math.abs(df) < 0.01 ? 'var(--g2)' : 'var(--red)';
        cell.style.fontWeight = '700';
      });
      (d.machines || []).forEach(m => {
        const inp = host.querySelector('[data-m="' + m.id + '"]');
        const cell = host.querySelector('[data-mdiff="' + m.id + '"]');
        if (!inp || !cell) return;
        const v = A.parseNum(inp.value);
        const df = Math.round((v - Number(m.balance)) * 100) / 100;
        cell.textContent = A.money(df);
        cell.style.color = Math.abs(df) < 0.01 ? 'var(--g2)' : 'var(--red)';
        cell.style.fontWeight = '700';
      });
    };
    host.querySelectorAll('.t-count,.t-mcount').forEach(i => i.oninput = upd);
    upd();

    host.querySelector('#t-close-all').onclick = () => {
      const drawers = d.drawers.map(x => ({ shift_id: x.id, counted: A.parseNum(host.querySelector('[data-d="' + x.id + '"]').value) }));
      const machines = (d.machines || []).map(m => ({
        machine_id: m.id,
        counted: A.parseNum(host.querySelector('[data-m="' + m.id + '"]').value),
        note: (host.querySelector('[data-mn="' + m.id + '"]') || {}).value || ''
      }));
      A.confirmBox('تقفيل الوردية', 'هيتقفل ' + drawers.length + ' درج و' + machines.length + ' خزنة خدمات مدفوعات، وكل واحد بفرقه لوحده.', 'تقفيل', async () => {
        try {
          const r = await A.api('shift_close_all', { drawers: drawers, machines: machines });
          A.toast('اتقفلت الوردية', 'ok');
          paintBoard();
          load();
          const msg = document.getElementById('t-close-msg');
          if (msg) msg.textContent = 'اتقفل ' + (r.drawers || []).length + ' درج و' + (r.machines || []).length + ' خزنة';
        } catch (e) { A.toast(e.message, 'bad'); }
      });
    };
  }

  function paintRange() {
    document.querySelectorAll('#t-range [data-r]').forEach(b => b.classList.toggle('on', Number(b.dataset.r) === range));
  }

  async function load() {
    const host = document.getElementById('t-body');
    if (!host) return;
    const [from, to] = bounds(range);
    try {
      const d = await A.api('tills_report', { from: from, to: to });
      const k = d.kpi;
      const sign = v => (v > 0 ? '+' : '') + A.money(v);
      host.innerHTML =
        '<div class="kpis" style="grid-template-columns:repeat(4,1fr)">' +
        kpi('ورديات الفترة', String(k.shifts), k.closed + ' مقفولة') +
        kpi('إجمالي الزيادة', A.money(k.over) + ' <small>ج.م</small>', 'فلوس أكتر من المتوقع') +
        kpi('إجمالي العجز', A.money(Math.abs(k.short)) + ' <small>ج.م</small>', 'فلوس أقل من المتوقع') +
        kpi('الصافي', sign(k.net) + ' <small>ج.م</small>', k.net < 0 ? 'عجز صافي في الأدراج' : 'زيادة صافية') +
        '</div>' +

        '<div class="grid g2" style="margin-top:14px;align-items:start">' +
        '<div class="card"><div class="card-h"><h3>الفرق حسب الكاشير</h3></div><div class="tw"><table class="tbl"><thead><tr>' +
        '<th>الموظف</th><th class="n">ورديات</th><th class="n">مبيعات</th><th class="n">زيادة</th><th class="n">عجز</th><th class="n">الصافي</th>' +
        '</tr></thead><tbody>' +
        (d.by_user.length ? d.by_user.map(x => '<tr><td>' + A.esc(x.user) + '</td><td class="n num">' + x.shifts + '</td>' +
          '<td class="n num">' + A.money(x.sales) + '</td>' +
          '<td class="n num" style="color:var(--g2)">' + A.money(x.over) + '</td>' +
          '<td class="n num" style="color:var(--red)">' + A.money(x.short) + '</td>' +
          '<td class="n num" style="font-weight:600;color:' + (x.net < 0 ? 'var(--red)' : (x.net > 0 ? 'var(--g2)' : 'var(--ink3)')) + '">' + sign(x.net) + '</td></tr>').join('')
          : '<tr><td colspan="6"><div class="empty">مفيش ورديات مقفولة في الفترة</div></td></tr>') +
        '</tbody></table></div></div>' +

        '<div class="card"><div class="card-h"><h3>أرصدة الخزائن</h3></div><div class="tw"><table class="tbl"><thead><tr>' +
        '<th>الخزينة</th><th class="n">افتتاحي</th><th class="n">وارد</th><th class="n">صادر</th><th class="n">الرصيد</th>' +
        '</tr></thead><tbody>' +
        (d.accounts.length ? d.accounts.map(x => '<tr><td>' + A.esc(x.name) + '</td>' +
          '<td class="n num">' + A.money(x.opening) + '</td>' +
          '<td class="n num" style="color:var(--g2)">' + A.money(x.in) + '</td>' +
          '<td class="n num" style="color:var(--red)">' + A.money(x.out) + '</td>' +
          '<td class="n num" style="font-weight:600">' + A.money(x.balance) + '</td></tr>').join('')
          : '<tr><td colspan="5"><div class="empty">مفيش خزائن</div></td></tr>') +
        '</tbody></table></div></div>' +
        '</div>' +

        '<div class="card" style="margin-top:14px"><div class="card-h"><h3>تفصيل الورديات (درج كل كاشير)</h3>' +
        '<div class="spacer"></div><span class="sub">' + d.shifts.length + ' وردية</span></div>' +
        '<div class="tw" style="max-height:60vh;overflow:auto"><table class="tbl"><thead><tr>' +
        '<th>الموظف</th><th>الجهاز</th><th>فتح</th><th>قفل</th><th class="n">نقدية البداية</th>' +
        '<th class="n">المتوقع</th><th class="n">المعدود</th><th class="n">الفرق</th><th>الحالة</th></tr></thead><tbody>' +
        (d.shifts.length ? d.shifts.map(x => {
          const st = x.status === 'closed' ? '<span class="badge ok">مقفولة</span>' : '<span class="badge warn">مفتوحة</span>';
          const dc = x.diff < 0 ? 'var(--red)' : (x.diff > 0 ? 'var(--g2)' : 'var(--ink3)');
          return '<tr><td>' + A.esc(x.user) + (x.note ? '<div style="font-size:10.5px;color:var(--amb)">ملاحظة: ' + A.esc(x.note) + '</div>' : '') + '</td><td style="font-size:12px">' + A.esc(x.device || '—') + '</td>' +
            '<td style="font-size:12px">' + A.esc((x.opened_at || '').slice(0, 16)) + '</td>' +
            '<td style="font-size:12px">' + (x.closed_at ? A.esc(String(x.closed_at).slice(0, 16)) : '—') + '</td>' +
            '<td class="n num">' + A.money(x.opening) + '</td>' +
            '<td class="n num">' + A.money(x.expected) + '</td>' +
            '<td class="n num">' + A.money(x.counted) + '</td>' +
            '<td class="n num" style="color:' + dc + ';font-weight:600">' + (x.status === 'closed' ? sign(x.diff) : '—') + '</td>' +
            '<td>' + st + '</td></tr>';
        }).join('') : '<tr><td colspan="9"><div class="empty">مفيش ورديات</div></td></tr>') +
        '</tbody></table></div></div>';
    } catch (e) {
      host.innerHTML = '<div class="card"><div class="card-b" style="color:var(--red)">' + A.esc(e.message) + '</div></div>';
    }
  }

  function kpi(lbl, val, foot) {
    return '<div class="kpi"><div class="lbl">' + lbl + '</div><div class="v">' + val + '</div><div class="foot">' + foot + '</div></div>';
  }

  A.views.tills = render;
})();
