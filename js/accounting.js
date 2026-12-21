/* ==========================================================================
   المحاسبة: ميزان المراجعة، دفتر الأستاذ، تقفيل الفترة، والتصدير
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let tab = 'trial', period = '', rows = [], accCode = '';

  function curMonth() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function render(el) {
    if (!period) period = curMonth();
    el.innerHTML =
      '<div class="page-head"><h2>المحاسبة</h2><span class="sub">ميزان مراجعة ودفتر أستاذ وتقفيل فترات — جاهز للمحاسب</span>' +
      '<div class="spacer"></div>' +
      '<div class="fld" style="width:160px;margin:0"><label>الفترة</label><input type="month" id="a-period" value="' + period + '"></div>' +
      '</div>' +
      '<div class="rep-tabs" id="a-tabs">' +
      '<button data-t="trial">ميزان المراجعة</button>' +
      '<button data-t="ledger">دفتر الأستاذ</button>' +
      '<button data-t="periods">تقفيل الفترة</button>' +
      '</div>' +
      '<div id="a-body"></div>';
    el.querySelector('#a-period').onchange = e => { period = e.target.value || curMonth(); load(); };
    el.querySelectorAll('#a-tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; paintTabs(); load(); });
    paintTabs();
    load();
  }

  function paintTabs() {
    document.querySelectorAll('#a-tabs [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
  }

  async function load() {
    const body = document.getElementById('a-body');
    if (!body) return;
    body.innerHTML = '<div class="card"><div class="card-b">جاري التحميل…</div></div>';
    try {
      if (tab === 'trial') { await trial(body); }
      else if (tab === 'ledger') { await ledger(body); }
      else { await periods(body); }
    } catch (e) {
      body.innerHTML = '<div class="card"><div class="card-b" style="color:var(--red)">' + A.esc(e.message) + '</div></div>';
    }
  }

  /* ------------------------------------------------------- ميزان المراجعة */
  async function trial(body) {
    const d = await A.api('acc_trial', { period: period });
    rows = d.rows || [];
    const typeAr = { asset: 'أصول', liability: 'التزامات', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصروفات' };
    body.innerHTML =
      (d.closed ? '<div class="notice" style="background:var(--gs);color:var(--g)">الفترة ' + period + ' مقفولة محاسبيًا — الأرقام نهائية ومش بتتقبل قيود جديدة.</div>' : '') +
      '<div class="kpis">' +
      '<div class="kpi acc"><span>إجمالي المدين</span><div class="v">' + A.money(d.total_debit) + ' <small>ج.م</small></div></div>' +
      '<div class="kpi acc"><span>إجمالي الدائن</span><div class="v">' + A.money(d.total_credit) + ' <small>ج.م</small></div></div>' +
      '<div class="kpi ' + (d.balanced ? 'good' : 'bad') + '"><span>الميزان</span><div class="v">' + (d.balanced ? 'متوازن ✓' : 'غير متوازن') + '</div><div class="foot">' + rows.length + ' حساب فيه حركة</div></div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;margin:14px 0;flex-wrap:wrap">' +
      '<button class="btn" id="a-rebuild" style="width:auto;padding:10px 16px;font-size:13px">إعادة بناء القيود</button>' +
      '<button class="btn" id="a-csv" style="width:auto;padding:10px 16px;font-size:13px">تصدير Excel (CSV)</button>' +
      '<button class="btn" id="a-print" style="width:auto;padding:10px 16px;font-size:13px">طباعة / PDF</button>' +
      '</div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الكود</th><th>الحساب</th><th>النوع</th><th class="n">مدين</th><th class="n">دائن</th><th class="n">الرصيد</th><th>الطبيعة</th></tr></thead><tbody>' +
      (rows.length ? rows.map(r => '<tr><td class="num">' + r.code + '</td><td style="font-weight:500">' + A.esc(r.name) + '</td>' +
        '<td style="font-size:12px;color:var(--ink2)">' + (typeAr[r.type] || '') + '</td>' +
        '<td class="n num">' + A.money(r.debit) + '</td><td class="n num">' + A.money(r.credit) + '</td>' +
        '<td class="n num" style="font-weight:600">' + A.money(r.balance) + '</td>' +
        '<td>' + (r.side === 'debit' ? '<span class="badge info">مدين</span>' : '<span class="badge ok">دائن</span>') + '</td></tr>').join('')
        : '<tr><td colspan="7"><div class="empty">مفيش حركة في الفترة دي</div></td></tr>') +
      '</tbody><tfoot><tr style="background:var(--head-bg);font-weight:600"><td colspan="3">الإجمالي</td>' +
      '<td class="n num">' + A.money(d.total_debit) + '</td><td class="n num">' + A.money(d.total_credit) + '</td><td colspan="2"></td></tr></tfoot></table></div>' +
      '<div class="hint" style="margin-top:10px">القيود بتتبني تلقائي من الفواتير والمشتريات والمصروفات والسداد وحركات الخزينة. الفرق في الأرصدة الافتتاحية بيتحط على حساب «أرصدة افتتاحية / حقوق ملكية» عشان الميزان يفضل متوازن.</div>';

    const rb = body.querySelector('#a-rebuild');
    if (rb) rb.onclick = async () => {
      try {
        await A.api('acc_trial', { period: period, rebuild: 1 });
        A.toast('تم إعادة بناء القيود', 'ok');
        load();
      } catch (e) { A.toast(e.message, 'bad'); }
    };
    body.querySelector('#a-csv').onclick = () => exportCsv('trial');
    body.querySelector('#a-print').onclick = () => printView();
  }

  /* --------------------------------------------------------- دفتر الأستاذ */
  async function ledger(body) {
    if (!accCode) {
      const acc = await A.api('acc_ledger', { period: period, code: '' });
      const list = acc.accounts || [];
      body.innerHTML =
        '<div class="card"><div class="card-h"><h3>اختار حساب من دليل الحسابات</h3></div><div class="card-b" style="display:flex;gap:8px;flex-wrap:wrap">' +
        list.map(a => '<button class="btn ghost" data-code="' + a.code + '" style="width:auto;padding:9px 14px;font-size:13px">' + a.code + ' — ' + A.esc(a.name) + '</button>').join('') +
        '</div></div>';
      body.querySelectorAll('[data-code]').forEach(b => b.onclick = () => { accCode = b.dataset.code; load(); });
      return;
    }
    const d = await A.api('acc_ledger', { period: period, code: accCode });
    const ent = d.entries || [];
    body.innerHTML =
      '<div class="card"><div class="card-h"><h3>' + d.code + ' — ' + A.esc(d.name) + '</h3><div class="spacer"></div>' +
      '<button class="btn ghost" id="a-back" style="font-size:12px">حساب تاني</button>' +
      '<button class="btn ghost" id="a-csv2" style="font-size:12px">تصدير Excel</button>' +
      '<button class="btn ghost" id="a-print2" style="font-size:12px">طباعة / PDF</button></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>التاريخ</th><th>البيان</th><th class="n">مدين</th><th class="n">دائن</th><th class="n">الرصيد</th></tr></thead><tbody>' +
      (ent.length ? ent.map(r => '<tr><td style="font-size:12px;color:var(--ink2)">' + A.esc(r.pdate) + '</td>' +
        '<td>' + A.esc(r.note) + '</td><td class="n num">' + (r.debit > 0 ? A.money(r.debit) : '—') + '</td>' +
        '<td class="n num">' + (r.credit > 0 ? A.money(r.credit) : '—') + '</td>' +
        '<td class="n num" style="font-weight:600">' + A.money(r.balance) + '</td></tr>').join('')
        : '<tr><td colspan="5"><div class="empty">مفيش حركة على الحساب في الفترة دي</div></td></tr>') +
      '</tbody><tfoot><tr style="background:var(--head-bg);font-weight:600"><td colspan="4">رصيد آخر الفترة</td>' +
      '<td class="n num">' + A.money(d.closing) + '</td></tr></tfoot></table></div></div>';
    body.querySelector('#a-back').onclick = () => { accCode = ''; load(); };
    body.querySelector('#a-csv2').onclick = () => exportCsv('ledger');
    body.querySelector('#a-print2').onclick = () => printView();
  }

  /* -------------------------------------------------------- تقفيل الفترة */
  async function periods(body) {
    const d = await A.api('acc_periods', {});
    const list = d.periods || [];
    body.innerHTML =
      '<div class="card"><div class="card-h"><h3>فترات السنة</h3><div class="spacer"></div>' +
      '<span class="sub">الفترة المقفولة بتقفل القيود نهائيًا</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الفترة</th><th class="n">فواتير</th><th>الحالة</th><th>وقت التقفيل</th><th></th></tr></thead><tbody>' +
      (list.length ? list.map(p => '<tr><td class="num" style="font-weight:500">' + p.period + '</td>' +
        '<td class="n num">' + p.invoices + '</td>' +
        '<td>' + (p.status === 'closed' ? '<span class="badge bad">مقفولة</span>' : '<span class="badge ok">مفتوحة</span>') + '</td>' +
        '<td style="font-size:12px;color:var(--ink2)">' + (p.closed_at ? A.esc(String(p.closed_at).slice(0, 16)) : '—') + '</td>' +
        '<td style="white-space:nowrap">' +
        (p.status === 'closed'
          ? ((S.user && S.user.role === 'owner') ? '<button class="btn ghost" data-open="' + p.period + '" style="font-size:11.5px;padding:4px 9px">فتح الفترة</button>' : '<span class="hint">الفتح لصاحب النشاط</span>')
          : '<button class="btn ghost" data-close="' + p.period + '" style="font-size:11.5px;padding:4px 9px">تقفيل الفترة</button>') +
        '</td></tr>').join('')
        : '<tr><td colspan="5"><div class="empty">مفيش فترات فيها حركة</div></td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>الدفتر اليومي (كل القيود)</h3><div class="spacer"></div>' +
      '<button class="btn ghost" id="a-csv3" style="font-size:12px">تصدير Excel</button>' +
      '<button class="btn ghost" id="a-print3" style="font-size:12px">طباعة / PDF</button></div>' +
      '<div id="a-journal"><div class="empty">جاري التحميل…</div></div></div>';

    body.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closePeriod(b.dataset.close));
    body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => reopenPeriod(b.dataset.open));
    body.querySelector('#a-csv3').onclick = () => exportCsv('journal');
    body.querySelector('#a-print3').onclick = () => printView();

    try {
      const j = await A.api('acc_journal_all', { period: period });
      const ent = (j.entries || []).slice(0, 400);
      const host = document.getElementById('a-journal');
      if (host) {
        host.innerHTML = '<div class="tw" style="max-height:52vh;overflow:auto"><table class="tbl"><thead><tr><th>التاريخ</th><th>الحساب</th><th>البيان</th><th class="n">مدين</th><th class="n">دائن</th></tr></thead><tbody>' +
          (ent.length ? ent.map(r => '<tr><td style="font-size:12px;color:var(--ink2)">' + A.esc(r.pdate) + '</td>' +
            '<td class="num">' + A.esc(r.code) + '</td><td style="font-size:12.5px">' + A.esc(r.note) + '</td>' +
            '<td class="n num">' + (r.debit > 0 ? A.money(r.debit) : '—') + '</td>' +
            '<td class="n num">' + (r.credit > 0 ? A.money(r.credit) : '—') + '</td></tr>').join('')
            : '<tr><td colspan="5"><div class="empty">مفيش قيود في الفترة</div></td></tr>') +
          '</tbody></table></div><div class="hint" style="padding:10px 14px">بيتم عرض أول ٤٠٠ قيد — التصدير بيطلع كل القيود.</div>';
      }
    } catch (e) { /* صامت */ }
  }

  function closePeriod(per) {
    A.modal({
      title: 'تقفيل فترة ' + per, size: 'narrow',
      body: '<div class="notice">بعد التقفيل مفيش فواتير ولا مصروفات ولا مشتريات تتسجل في ' + per + '، والقيود بتتثبت. الفتح تاني لصاحب النشاط بس.</div>' +
        '<div class="hint">اتأكد إن كل فواتير الشهر اتسجلت قبل التقفيل.</div>',
      footer: '<button class="btn pri" data-ok>قفل الفترة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-ok]').onclick = async () => {
          try {
            const r = await A.api('acc_close', { period: per });
            close(); A.toast('تم تقفيل ' + r.period + ' — مدين ' + A.money(r.total_debit) + ' = دائن ' + A.money(r.total_credit), 'ok');
            load();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function reopenPeriod(per) {
    A.modal({
      title: 'فتح فترة مقفولة — ' + per, size: 'narrow',
      body: '<div class="notice" style="background:var(--reds);color:var(--red)">فتح الفترة بيسمح بقيود جديدة فيها. اعمله بس لو في تصحيح مطلوب من المحاسب.</div>' +
        '<div class="fld"><label>اكتب كلمة «فتح» للتأكيد</label><input type="text" id="r-open" autocomplete="off"></div>',
      footer: '<button class="btn" data-ok style="background:var(--red)">فتح الفترة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-ok]').onclick = async () => {
          const w = m.querySelector('#r-open').value.trim();
          if (w !== 'فتح') { A.toast('اكتب كلمة «فتح» بالظبط', 'bad'); return; }
          try {
            await A.api('acc_reopen', { period: per, confirm: w });
            close(); A.toast('الفترة اتفتحت', 'ok'); load();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  /* ------------------------------------------------------------- التصدير */
  function download(name, text) {
    const blob = new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  const csvCell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';

  async function exportCsv(kind) {
    try {
      if (kind === 'trial') {
        const d = await A.api('acc_trial', { period: period });
        const lines = [['ميزان المراجعة — ' + period], [],
          ['الكود', 'الحساب', 'النوع', 'مدين', 'دائن', 'الرصيد', 'الطبيعة']];
        (d.rows || []).forEach(r => lines.push([r.code, r.name, r.type, r.debit, r.credit, r.balance, r.side === 'debit' ? 'مدين' : 'دائن']));
        lines.push([], ['', 'الإجمالي', '', d.total_debit, d.total_credit, '', d.balanced ? 'متوازن' : 'غير متوازن']);
        download('trial-balance-' + period + '.csv', lines.map(l => l.map(csvCell).join(',')).join('\n'));
      } else if (kind === 'ledger') {
        const d = await A.api('acc_ledger', { period: period, code: accCode });
        const lines = [['دفتر أستاذ — ' + d.code + ' ' + d.name + ' — ' + period], [],
          ['التاريخ', 'البيان', 'مدين', 'دائن', 'الرصيد']];
        (d.entries || []).forEach(r => lines.push([r.pdate, r.note, r.debit, r.credit, r.balance]));
        lines.push([], ['', 'رصيد آخر الفترة', '', '', d.closing]);
        download('ledger-' + d.code + '-' + period + '.csv', lines.map(l => l.map(csvCell).join(',')).join('\n'));
      } else {
        const d = await A.api('acc_journal_all', { period: period });
        const acc = d.accounts || {};
        const lines = [['الدفتر اليومي — ' + period], [],
          ['التاريخ', 'الكود', 'الحساب', 'البيان', 'مدين', 'دائن', 'نوع المستند', 'رقم المستند']];
        (d.entries || []).forEach(r => lines.push([r.pdate, r.code, (acc[r.code] || [r.code])[0], r.note,
          r.debit, r.credit, r.ref_type, r.ref_id || '']));
        download('journal-' + period + '.csv', lines.map(l => l.map(csvCell).join(',')).join('\n'));
      }
      A.toast('تم تنزيل ملف Excel (CSV)', 'ok');
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function printView() {
    const body = document.getElementById('a-body');
    if (!body) return;
    const w = window.open('', '_blank');
    if (!w) { A.toast('المتصفح منع فتح نافذة الطباعة', 'bad'); return; }
    w.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
      '<title>هايبر ابن الوليد — ' + A.esc(period) + '</title><style>' +
      'body{font-family:system-ui,Tahoma,sans-serif;padding:18px;color:var(--ink)}' +
      'h1{font-size:18px;margin:0 0 4px}h2{font-size:13px;color:var(--ink2);font-weight:400;margin:0 0 14px}' +
      'table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #d8e0da;padding:6px 8px;text-align:right}' +
      'th{background:#f2f5f3}.num{font-variant-numeric:tabular-nums}.kpi{display:none}' +
      'button,.btn,.hint,.rep-tabs,.page-head .spacer{display:none!important}' +
      '</style></head><body><h1>هايبر ابن الوليد — ' + A.esc(S.store.branch || '') + '</h1>' +
      '<h2>' + A.esc(tab === 'trial' ? 'ميزان المراجعة' : (tab === 'ledger' ? 'دفتر الأستاذ' : 'الدفق اليومي للقيود')) + ' — ' + A.esc(period) + '</h2>' +
      body.innerHTML + '</body></html>');
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 400);
  }

  A.views.accounting = render;
})();
