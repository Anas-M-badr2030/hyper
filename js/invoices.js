/* ==========================================================================
   الفواتير والمرتجعات
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  const F = { day: new Date().toISOString().slice(0, 10), q: '', kind: 'all' };

  function ymd(d) { return d; }

  function renderList(el, mode) {
    const isReturns = mode === 'returns';
    el.innerHTML =
      '<div class="page-head"><h2>' + (isReturns ? 'المرتجعات' : 'الفواتير') + '</h2>' +
      '<span class="sub">' + (isReturns ? 'مرتجعات واستبدال على فواتير البيع' : 'فواتير البيع والمرتجعات المسجلة') + '</span></div>' +
      '<div class="card" style="margin-bottom:12px"><div class="card-b" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">' +
      '<div class="fld" style="width:170px"><label>التاريخ</label><input type="date" id="v-day" value="' + F.day + '"></div>' +
      '<div class="fld" style="flex:1;min-width:200px"><label>بحث</label><input type="text" id="v-q" placeholder="رقم الفاتورة أو رقم موبايل العميل"></div>' +
      '<div class="fld" style="width:160px"><label>النوع</label><select id="v-kind">' +
      '<option value="all">الكل</option><option value="sale">بيع</option><option value="return">مرتجع</option></select></div>' +
      '<div class="spacer" style="flex:1"></div>' +
      '<div style="text-align:end"><div style="font-size:11.5px;color:var(--ink2)">صافي اليوم</div>' +
      '<div id="v-net" style="font-size:19px;font-weight:600;color:var(--g)">—</div></div>' +
      '</div></div>' +
      '<div class="tw"><table class="tbl"><thead><tr>' +
      '<th>رقم</th><th>الوقت</th><th>الكاشير</th><th class="n">أصناف</th><th class="n">الإجمالي</th><th>الدفع</th><th>النوع</th><th></th>' +
      '</tr></thead><tbody id="v-body"><tr><td colspan="8"><div class="empty">جاري التحميل…</div></td></tr></tbody></table></div>';

    if (isReturns) el.querySelector('#v-kind').value = 'all';
    el.querySelector('#v-day').onchange = e => { F.day = e.target.value; load(el, isReturns); };
    el.querySelector('#v-q').oninput = e => { F.q = e.target.value; };
    el.querySelector('#v-q').onkeydown = e => { if (e.key === 'Enter') load(el, isReturns); };
    el.querySelector('#v-kind').onchange = e => { F.kind = e.target.value; load(el, isReturns); };
    load(el, isReturns);
  }

  async function load(el, isReturns) {
    const body = document.getElementById('v-body');
    if (!body) return;
    try {
      const r = await A.api('invoices', {
        from: F.day + ' 00:00:00', to: F.day + ' 23:59:59', q: F.q, limit: 120
      });
      let rows = r.invoices;
      if (F.kind !== 'all') rows = rows.filter(x => x.kind === F.kind);
      if (isReturns) rows = rows.filter(x => x.kind === 'return');
      const net = document.getElementById('v-net');
      if (net) net.textContent = A.money(r.net_total) + ' ج.م';
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="8"><div class="empty">مفيش فواتير في اليوم ده</div></td></tr>';
        return;
      }
      body.innerHTML = rows.map(v => {
        const pays = [];
        if (v.pay_cash > 0) pays.push('كاش');
        if (v.pay_visa > 0) pays.push('فيزا');
        if (v.pay_fawry > 0) pays.push('فوري');
        if (v.pay_makseb > 0) pays.push('مكسب');
        return '<tr data-id="' + v.id + '" style="cursor:pointer">' +
          '<td style="font-weight:600">' + v.no + '</td>' +
          '<td style="color:var(--ink2)">' + A.esc((v.created_at || '').slice(11, 16)) + '</td>' +
          '<td>' + A.esc(v.cashier || '—') + '</td>' +
          '<td class="n">' + v.lines_count + '</td>' +
          '<td class="n" style="font-weight:600">' + A.money(v.total) + '</td>' +
          '<td style="font-size:12px;color:var(--ink2)">' + pays.join(' · ') + '</td>' +
          '<td>' + (v.kind === 'return' ? '<span class="badge bad">مرتجع</span>' : '<span class="badge ok">بيع</span>') + '</td>' +
          '<td><button class="btn ghost" style="font-size:12px;padding:3px 8px">عرض</button></td></tr>';
      }).join('');
      body.querySelectorAll('[data-id]').forEach(tr => tr.onclick = () => showInvoice(Number(tr.dataset.id)));
    } catch (e) {
      body.innerHTML = '<tr><td colspan="8"><div class="empty">' + A.esc(e.message) + '</div></td></tr>';
    }
  }

  async function showInvoice(id) {
    let inv;
    try { inv = (await A.api('invoice', { id: id })).invoice; }
    catch (e) { A.toast(e.message, 'bad'); return; }

    const canReturn = inv.kind === 'sale' && inv.lines.some(l => l.qty - l.returned > 0.0005);
    const lines = inv.lines.map(l =>
      '<tr><td>' + A.esc(l.name) + (l.returned > 0 ? '<div style="font-size:11px;color:var(--amb)">مرتجع ' + A.qtyText(A.itemById(l.item_id) || {}, l.returned) + '</div>' : '') + '</td>' +
      '<td class="n">' + A.qtyText(A.itemById(l.item_id) || {}, l.qty) + '</td>' +
      '<td class="n">' + A.money(l.price) + '</td>' +
      '<td class="n" style="font-weight:600">' + A.money(l.total) + '</td></tr>').join('');

    A.modal({
      title: 'فاتورة رقم ' + inv.no + (inv.kind === 'return' ? ' (مرتجع)' : ''),
      body:
        '<div class="grid g4" style="margin-bottom:12px">' +
        info('التاريخ', (inv.created_at || '').slice(0, 16)) +
        info('الكاشير', inv.cashier || '—') +
        info('الجهاز', inv.device || '—') +
        info('العميل', inv.customer_phone || '—') +
        '</div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead><tbody>' + lines + '</tbody></table></div>' +
        '<div style="margin-top:12px;max-width:280px;margin-inline-start:auto">' +
        '<div class="tot"><span>الإجمالي</span><b>' + A.money(inv.subtotal) + '</b></div>' +
        (inv.discount > 0 ? '<div class="tot"><span>خصم</span><b>-' + A.money(inv.discount) + '</b></div>' : '') +
        (Number(inv.points_used || 0) > 0 ? '<div class="tot"><span>نقاط ولاء مستخدمة (' + inv.points_used + ' نقطة)</span><b>-' +
          A.money(Math.round(Number(inv.points_used) * Number((S.settings || {}).point_value || 0.05) * 100) / 100) + '</b></div>' : '') +
        '<div class="tot big"><span>الصافي</span><b>' + A.money(inv.total) + '</b></div>' +
        '</div>',
      footer: '<button class="btn" data-print>طباعة</button>' +
        (canReturn ? '<button class="btn danger" data-ret>مرتجع / استبدال</button>' : '') +
        '<div class="spacer"></div><button class="btn" data-no>إغلاق</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-print]').onclick = () => {
          const m = A.modal({ title: 'إيصال', size: 'narrow', body: A.receiptHTML(inv), footer: '<button class="btn pri" data-p>طباعة</button><button class="btn" data-c>إغلاق</button>' });
          m.el.querySelector('[data-p]').onclick = () => window.print();
          m.el.querySelector('[data-c]').onclick = m.close;
        };
        const rb = el.querySelector('[data-ret]');
        if (rb) rb.onclick = () => { close(); returnForm(inv); };
      }
    });
  }

  function info(l, v) {
    return '<div><div style="font-size:11px;color:var(--ink2)">' + l + '</div><div style="font-size:13px;font-weight:500">' + A.esc(v) + '</div></div>';
  }

  function returnForm(inv) {
    const avail = inv.lines.filter(l => l.qty - l.returned > 0.0005);
    A.modal({
      title: 'مرتجع على فاتورة ' + inv.no, size: 'wide',
      body: '<div class="hint" style="margin-bottom:10px">حدد الكميات المرتجعة. لو العميل بيستبدل، سجّل المرتجع الأول وبعدها اعمل فاتورة جديدة من الكاشير.</div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">المباع</th><th class="n">المتاح للإرجاع</th><th class="n">السعر</th><th style="width:130px">الكمية المرتجعة</th></tr></thead><tbody>' +
        avail.map(l => '<tr><td>' + A.esc(l.name) + '</td>' +
          '<td class="n">' + A.qtyText(A.itemById(l.item_id) || {}, l.qty) + '</td>' +
          '<td class="n">' + A.qtyText(A.itemById(l.item_id) || {}, l.qty - l.returned) + '</td>' +
          '<td class="n">' + A.money(l.price) + '</td>' +
          '<td class="n"><input type="text" inputmode="decimal" data-l="' + l.id + '" data-max="' + (l.qty - l.returned) + '" data-price="' + (l.total / l.qty) + '" value="" placeholder="0" style="text-align:center;padding:6px"></td></tr>').join('') +
        '</tbody></table></div>' +
        '<div class="fld" style="margin-top:12px"><label>سبب الإرجاع</label><select id="r-why"><option>العميل غيّر رأيه</option><option>صنف تالف</option><option>خطأ في الفاتورة</option><option>استبدال</option></select></div>' +
        '<div class="tot big"><span>قيمة المرتجع</span><b id="r-total">0.00</b></div>',
      footer: '<button class="btn pri" data-ok>تسجيل المرتجع</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const total = () => {
          let t = 0;
          el.querySelectorAll('[data-l]').forEach(i => {
            const q = A.parseNum(i.value);
            const max = A.parseNum(i.dataset.max);
            if (q > max) { i.value = max; }
            t += Math.min(q, max) * A.parseNum(i.dataset.price);
          });
          el.querySelector('#r-total').textContent = A.money(t);
          return t;
        };
        el.querySelectorAll('[data-l]').forEach(i => i.oninput = total);
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const lines = [];
          el.querySelectorAll('[data-l]').forEach(i => {
            const q = A.parseNum(i.value);
            if (q > 0) lines.push({ line_id: Number(i.dataset.l), qty: Math.min(q, A.parseNum(i.dataset.max)) });
          });
          if (!lines.length) { A.toast('حدد كمية مرتجعة', 'bad'); return; }
          try {
            const r = await A.api('return_invoice', { invoice_id: inv.id, lines: lines, reason: el.querySelector('#r-why').value });
            close();
            A.toast('تم تسجيل مرتجع بقيمة ' + A.money(r.amount), 'ok');
            A.refreshCatalog(true);
            const v = document.getElementById('view');
            if (v) A.views[S.view](v);
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  A.views.invoices = el => renderList(el, 'invoices');
  A.views.returns = el => renderList(el, 'returns');
})();
