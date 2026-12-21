/* ==========================================================================
   طلبات الأونلاين: الطلبات الجاية من تطبيق العملاء + متابعة الحالة
   ========================================================================== */
(function () {
  const A = App, S = A.S;

  const ST = {
    new:      { ar: 'جديد',       cls: 'info', next: 'accepted', nextAr: 'قبول الطلب' },
    accepted: { ar: 'مقبول',      cls: 'warn', next: 'ready',    nextAr: 'الطلب جاهز' },
    ready:    { ar: 'جاهز',       cls: 'ok',   next: 'done',     nextAr: 'تم التسليم' },
    done:     { ar: 'تم التسليم', cls: 'ok',   next: null,       nextAr: '' },
    canceled: { ar: 'مرفوض',      cls: 'bad',  next: null,       nextAr: '' }
  };
  const FILTERS = [['', 'كل الطلبات'], ['new', 'جديد'], ['accepted', 'مقبول'], ['ready', 'جاهز'], ['done', 'تم التسليم'], ['canceled', 'مرفوض']];
  let filter = '';
  let timer = 0;

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>طلبات الأونلاين</h2>' +
      '<span class="sub">طلبات العملاء من تطبيق الطلبات — بتوصل هنا لحظة ما العميل يبعتها</span>' +
      '<div class="spacer"></div><button class="btn" id="o-refresh">تحديث</button></div>' +
      '<div class="rep-tabs" id="o-tabs" style="margin-bottom:12px"></div>' +
      '<div class="card" style="padding:0;overflow:hidden"><div class="tw" style="border:0"><table class="tbl" id="o-tbl">' +
      '<thead><tr><th>رقم</th><th>العميل</th><th>الوقت</th><th>النوع</th><th class="n">أصناف</th><th class="n">الإجمالي</th><th>الحالة</th><th></th></tr></thead>' +
      '<tbody id="o-rows"><tr><td colspan="8" style="text-align:center;color:var(--ink2);padding:22px">جاري التحميل…</td></tr></tbody>' +
      '</table></div></div>';
    el.querySelector('#o-refresh').onclick = () => load(el);
    paintTabs(el);
    load(el);
    clearInterval(timer);
    timer = setInterval(() => { if (S.view === 'orders') load(el, true); }, 12000);
  }

  function paintTabs(el) {
    const host = el.querySelector('#o-tabs');
    host.innerHTML = FILTERS.map(f =>
      '<button data-f="' + f[0] + '"' + (filter === f[0] ? ' class="on"' : '') + '>' + f[1] + '</button>').join('');
    host.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; paintTabs(el); load(el); });
  }

  async function load(el, quiet) {
    let d;
    try { d = await A.api('orders_list', { status: filter, limit: 80 }); }
    catch (e) { if (!quiet) A.toast(e.message, 'bad'); return; }
    const body = el.querySelector('#o-rows');
    if (!body) return;
    const list = d.orders || [];
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--ink2);padding:26px">' +
        (filter ? 'مفيش طلبات بالحالة دي' : 'مفيش طلبات لسه — أول ما يجيلك طلب هيظهر هنا') + '</td></tr>';
      return;
    }
    body.innerHTML = list.map(o => {
      const st = ST[o.status] || ST.new;
      return '<tr data-o="' + o.id + '" style="cursor:pointer">' +
        '<td><b class="num">#' + o.no + '</b></td>' +
        '<td><div>' + A.esc(o.customer) + '</div><div style="color:var(--ink2);font-size:11.5px" class="num">' + A.esc(o.phone) + '</div></td>' +
        '<td class="num" style="color:var(--ink2);font-size:12px">' + A.fmtDT(o.created_at) + '</td>' +
        '<td>' + (o.otype === 'pickup' ? 'استلام' : 'توصيل') + '</td>' +
        '<td class="n num">' + o.lines + '</td>' +
        '<td class="n num"><b>' + A.money(o.total) + '</b></td>' +
        '<td><span class="badge ' + st.cls + '">' + st.ar + '</span></td>' +
        '<td><button class="btn" data-open="' + o.id + '" style="font-size:12px;padding:5px 11px">تفاصيل</button></td></tr>';
    }).join('');
    body.querySelectorAll('[data-o]').forEach(tr => tr.onclick = e => {
      if (e.target.closest('[data-open]')) return;
      openOrder(Number(tr.dataset.o), el);
    });
    body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openOrder(Number(b.dataset.open), el));
  }

  async function openOrder(id, el) {
    let d;
    try { d = await A.api('orders_list', { status: 'all', limit: 200 }); }
    catch (e) { A.toast(e.message, 'bad'); return; }
    const o = (d.orders || []).find(x => x.id === id);
    if (!o) { A.toast('الطلب مش موجود', 'bad'); return; }
    const st = ST[o.status] || ST.new;
    const lines = (o.items || []).map(i =>
      '<tr><td>' + A.esc(i.name) + '</td><td class="n num">' + A.qtyText(i.weighed ? {} : null, i.qty) + '</td>' +
      '<td class="n num">' + A.money(i.price) + '</td><td class="n num">' + A.money(i.total) + '</td></tr>').join('');
    const body =
      '<div class="grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">' +
      row('رقم الطلب', '#' + o.no) + row('الحالة', '<span class="badge ' + st.cls + '">' + st.ar + '</span>') +
      row('العميل', A.esc(o.customer)) + row('الموبايل', A.esc(o.phone)) +
      row('الوقت', A.fmtDT(o.created_at)) + row('النوع', o.otype === 'pickup' ? 'استلام من الفرع' : 'توصيل للبيت') +
      (o.otype === 'pickup' ? '' : row('العنوان', A.esc(o.address || '—'), true)) +
      (o.note ? row('ملاحظات العميل', A.esc(o.note), true) : '') +
      (o.reason ? row('سبب الرفض', A.esc(o.reason), true) : '') +
      '</div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></thead><tbody>' + lines + '</tbody></table></div>' +
      '<div class="totrow" style="margin-top:10px"><span>التوصيل</span><b class="num">' + A.money(o.fee) + ' ج.م</b></div>' +
      (Number(o.points_discount) > 0 ? '<div class="totrow"><span>خصم نقاط الولاء (' + o.points_used + ' نقطة)</span><b class="num" style="color:var(--red)">-' + A.money(o.points_discount) + ' ج.م</b></div>' : '') +
      '<div class="totrow big"><span>إجمالي الطلب</span><b class="num">' + A.money(o.total) + ' ج.م</b></div>' +
      '<div class="hint">الطلب بيتسجل في الأونلاين بس — مش بيتحول لفاتورة ولا بيخصم من المخزون. الكاشير بيحاسبه على الكاشير عادي.</div>';
    let footer = '';
    if (st.next) footer += '<button class="btn pri" id="o-next">' + st.nextAr + '</button>';
    if (o.status !== 'done' && o.status !== 'canceled') footer += '<button class="btn" id="o-inv">تسليم وتحويل لفاتورة</button>';
    if (o.status !== 'done' && o.status !== 'canceled') footer += '<button class="btn danger" id="o-rej">رفض الطلب</button>';
    footer += '<button class="btn" data-x2>إغلاق</button>';
    const m = A.modal({ title: 'طلب #' + o.no, body: body, footer: footer, size: 'wide' });
    m.el.querySelectorAll('[data-x2]').forEach(b => b.onclick = () => m.close());
    const nx = m.el.querySelector('#o-next');
    if (nx) nx.onclick = async () => {
      nx.disabled = true;
      try { await A.api('order_status', { id: o.id, status: st.next }); A.toast('اتحدّثت حالة الطلب', 'ok'); m.close(); load(el); }
      catch (e) { A.toast(e.message, 'bad'); nx.disabled = false; }
    };
    const inv = m.el.querySelector('#o-inv');
    if (inv) inv.onclick = async () => {
      inv.disabled = true;
      try {
        const r = await A.api('order_confirm', { id: o.id, device: A.deviceName() });
        A.toast('اتحول لفاتورة رقم ' + r.invoice.no +
          (Number(r.points_discount) > 0 ? ' — خصم نقاط ' + A.money(r.points_discount) + ' ج.م' : ''), 'ok');
        if (r.points_dropped) {
          A.toast('الطلب اتأكد من غير نقاط: ' + r.points_dropped, 'bad');
        }
        m.close();
        if (A.receiptModal) A.receiptModal(r.invoice);
        load(el);
      } catch (e) { A.toast(e.message, 'bad'); inv.disabled = false; }
    };
    const rj = m.el.querySelector('#o-rej');
    if (rj) rj.onclick = () => {
      m.close();
      const r = A.modal({
        title: 'سبب رفض الطلب #' + o.no,
        body: '<div class="fld"><label>السبب (بيظهر للعميل)</label><input type="text" id="rj-why" placeholder="مثال: الصنف خلص"></div>',
        footer: '<button class="btn danger" id="rj-ok">تأكيد الرفض</button><button class="btn" data-x3>إلغاء</button>'
      });
      r.el.querySelectorAll('[data-x3]').forEach(b => b.onclick = () => r.close());
      r.el.querySelector('#rj-ok').onclick = async () => {
        const why = r.el.querySelector('#rj-why').value.trim();
        if (!why) { A.toast('اكتب سبب الرفض'); return; }
        try { await A.api('order_status', { id: o.id, status: 'canceled', reason: why }); A.toast('الطلب اترفض', 'ok'); r.close(); load(el); }
        catch (e) { A.toast(e.message, 'bad'); }
      };
    };
  }

  function row(label, val, wide) {
    return '<div class="fld"' + (wide ? ' style="grid-column:1/-1"' : '') + '><label>' + label + '</label><div style="font-size:13.5px">' + val + '</div></div>';
  }

  /* ------------------------------------------------------- تنبيه طلب جديد */
  let lastNew = 0;
  function beep() {
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      const ctx = new C();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.value = 0.08;
      o.connect(g); g.connect(ctx.destination);
      o.start();
      setTimeout(() => { o.frequency.value = 1180; }, 160);
      setTimeout(() => { o.stop(); ctx.close(); }, 420);
    } catch (e) { }
  }
  async function watchNew() {
    if (!S.token) return;
    try {
      const d = await A.api('orders_new_count', {});
      const n = Number(d.count || 0);
      if (lastNew && n > lastNew) {
        beep();
        A.toast('طلب أونلاين جديد وصل — افتح «طلبات الأونلاين»', 'ok');
        paintBadge(n);
      }
      if (!lastNew || n !== lastNew) paintBadge(n);
      lastNew = n;
    } catch (e) { }
  }
  function paintBadge(n) {
    const b = document.querySelector('[data-orders-badge]');
    if (!b) return;
    if (n > 0) { b.hidden = false; b.textContent = n > 99 ? '99+' : String(n); } else { b.hidden = true; }
  }

  A.views.orders = render;
  A.ordersWatch = watchNew;
})();
