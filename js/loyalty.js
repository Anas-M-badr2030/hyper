/* ==========================================================================
   الولاء: عملاء وأرقام موبايل ونقاط + عروض ومضاعفة النقاط
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let list = [], pointValue = 0.05;
  let tab = 'customers';
  let offers = [];

  const DAYS = [['6', 'السبت'], ['0', 'الأحد'], ['1', 'الاتنين'], ['2', 'التلات'], ['3', 'الأربع'], ['4', 'الخميس'], ['5', 'الجمعة']];

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>الولاء والعملاء</h2><span class="sub">نقاط العملاء وعروض المضاعفة</span>' +
      '<div class="spacer"></div><input type="text" id="l-q" placeholder="ابحث برقم أو اسم" style="padding:8px 11px;border-radius:9px;border:1.5px solid var(--line);width:200px"></div>' +
      '<div class="rep-tabs" id="l-tabs">' +
      '<button data-t="customers">العملاء والنقاط</button><button data-t="offers">العروض ومضاعفة النقاط</button>' +
      '<button data-t="rewards">استبدال النقاط بمنتجات</button>' +
      (A.isManager() ? '<button data-t="settings">إعدادات النقاط</button>' : '') + '</div>' +
      '<div id="l-body-host"></div>';
    el.querySelectorAll('#l-tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; paintTabs(); draw(); });
    let t = null;
    el.querySelector('#l-q').oninput = e => {
      clearTimeout(t);
      t = setTimeout(() => { if (tab === 'customers') load(e.target.value.trim()); }, 350);
    };
    paintTabs();
    draw();
  }

  function paintTabs() {
    const host = document.getElementById('l-tabs');
    if (host) host.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const q = document.getElementById('l-q');
    if (q) q.style.display = tab === 'customers' ? '' : 'none';
  }

  function draw() {
    const host = document.getElementById('l-body-host');
    if (!host) return;
    if (tab === 'customers') {
      host.innerHTML =
        '<div id="l-preq"></div>' +
        '<div class="kpis" id="l-kpis"></div>' +
        '<div class="card" style="margin-top:14px"><div class="card-h"><h3>العملاء</h3><div class="spacer"></div><span class="sub" id="l-count"></span></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>الموبايل</th><th>الاسم</th><th class="n">النقاط</th><th class="n">قيمتها</th>' +
        '<th class="n">زيارات</th><th class="n">إجمالي الشراء</th><th></th></tr></thead><tbody id="l-body"></tbody></table></div></div>' +
        '<div class="card" style="margin-top:14px"><div class="card-h"><h3>سجل الاستبدال</h3><div class="spacer"></div><span class="sub" id="l-rw-total"></span></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>التاريخ</th><th>المصدر</th><th>الكاشير</th><th>الفاتورة</th><th>العميل</th>' +
        '<th class="n">النقاط</th><th class="n">قيمتها</th></tr></thead><tbody id="l-redeems"></tbody></table></div>' +
        '<div class="hint" id="l-rw-note" style="padding:0 14px 10px"></div></div>';
      load('');
      loadRedeems();
      loadPassReq();
    } else if (tab === 'settings') {
      host.innerHTML =
        '<div class="grid g2" style="align-items:start">' +
        '<div class="card"><div class="card-h"><h3>إعدادات النقاط</h3><div class="spacer"></div><span class="sub">أنت اللي بتحدد قواعد الولاء</span></div>' +
        '<div class="card-b">' +
        '<div class="fld"><label>كل كام نقطة = 1 جنيه</label><input type="text" inputmode="decimal" id="ls-egp" style="font-size:20px;text-align:center"></div>' +
        '<div class="hint" style="margin-top:-6px">مثال: 20 معناها كل 20 نقطة = 1 ج.م · 1000 معناها كل 1000 نقطة = 1 ج.م</div>' +
        '<div class="fld" style="margin-top:12px"><label>نقاط مكتسبة لكل 1 جنيه مشتريات</label><input type="text" inputmode="decimal" id="ls-earn" style="font-size:20px;text-align:center"></div>' +
        '<div class="fld" style="margin-top:12px"><label>أقل عدد نقاط للاستبدال</label><input type="text" inputmode="decimal" id="ls-min" style="font-size:18px;text-align:center"></div>' +
        '<div class="fld" style="margin-top:12px"><label>أقصى نسبة من الفاتورة تغطيها النقاط (٪)</label><input type="text" inputmode="decimal" id="ls-max" style="font-size:18px;text-align:center"></div>' +
        '<label style="display:flex;align-items:center;gap:8px;margin-top:14px;font-size:13px"><input type="checkbox" id="ls-on" style="width:17px;height:17px"> برنامج الولاء شغّال</label>' +
        '<label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13px"><input type="checkbox" id="ls-svc" style="width:17px;height:17px"> خدمات المدفوعات بتكتسب نقاط</label>' +
        '<button class="btn pri" id="ls-save" style="width:100%;justify-content:center;margin-top:16px">حفظ الإعدادات</button>' +
        '</div></div>' +
        '<div class="card"><div class="card-h"><h3>النتيجة على الأرض</h3></div><div class="card-b" id="ls-preview"></div></div>' +
        '</div>';
      loadSettings();
    } else if (tab === 'rewards') {
      host.innerHTML =
        '<div class="page-head" style="margin-bottom:10px"><span class="sub">العميل يستبدل نقاطه بمنتج مجاناً من الكاشير</span>' +
        '<div class="spacer"></div><button class="btn pri" id="rw-new">+ مكافأة جديدة</button></div>' +
        '<div class="card"><div class="card-h"><h3>المنتجات المتاحة بالنقاط</h3><div class="spacer"></div><span class="sub" id="rw-count"></span></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>المنتج</th><th class="n">سعره</th><th class="n">النقاط المطلوبة</th><th>الحالة</th><th></th></tr></thead><tbody id="rw-body"></tbody></table></div></div>';
      document.getElementById('rw-new').onclick = () => rewardForm(null);
      loadRewards();
    } else {
      host.innerHTML =
        '<div class="page-head" style="margin-bottom:10px"><span class="sub">المضاعفة بتتحسب تلقائي على فواتير العملاء المسجلين في الفترة المحددة</span>' +
        '<div class="spacer"></div><button class="btn pri" id="o-new">+ عرض جديد</button></div>' +

        '<div class="card"><div class="card-h"><h3>العروض</h3><div class="spacer"></div><span class="sub" id="o-count"></span></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>العرض</th><th>النوع</th><th>النطاق</th><th class="n">القيمة</th>' +
        '<th class="n">الحد الأدنى</th><th>المدة</th><th>الحالة</th><th></th></tr></thead><tbody id="o-body"></tbody></table></div></div>';
      document.getElementById('o-new').onclick = () => offerForm(null);
      loadOffers();
    }
  }

  async function load(q) {
    try {
      const r = await A.api('customers', { q: q || '' });
      list = r.customers || [];
      pointValue = r.point_value || 0.05;
      paint();
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function paint() {
    const k = document.getElementById('l-kpis');
    if (k) {
      const totalPoints = list.reduce((s, c) => s + c.points, 0);
      k.innerHTML =
        '<div class="kpi acc"><span>عدد العملاء</span><div class="v">' + list.length + '</div></div>' +
        '<div class="kpi"><span>إجمالي النقاط</span><div class="v">' + totalPoints.toFixed(0) + '</div><div class="foot">قيمتها ' + A.money(totalPoints * pointValue) + ' ج.م</div></div>' +
        '<div class="kpi good"><span>إجمالي شراء العملاء</span><div class="v">' + A.money(list.reduce((s, c) => s + c.total_spent, 0)) + '</div></div>';
    }
    const cnt = document.getElementById('l-count');
    if (cnt) cnt.textContent = list.length + ' عميل';
    const b = document.getElementById('l-body');
    if (!b) return;
    if (!list.length) { b.innerHTML = '<tr><td colspan="7"><div class="empty">مفيش عملاء مسجلين لسه — أول فاتورة برقم موبايل بتسجّل العميل تلقائي</div></td></tr>'; return; }
    b.innerHTML = list.map(c =>
      '<tr><td class="num">' + A.esc(c.phone) + '</td><td>' + A.esc(c.name || '—') + '</td>' +
      '<td class="n num"><b>' + c.points + '</b></td><td class="n num">' + A.money(c.value) + '</td>' +
      '<td class="n num">' + c.visits + '</td><td class="n num">' + A.money(c.total_spent) + '</td>' +
      '<td style="white-space:nowrap"><button class="btn ghost" data-log="' + c.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line)">كشف النقاط</button>' +
      '<button class="btn ghost" data-pass="' + c.id + '" data-phone="' + A.esc(c.phone) + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line);margin-inline-start:5px">تفعيل حساب الأونلاين</button></td></tr>').join('');
    b.querySelectorAll('[data-log]').forEach(x => x.onclick = () => showLog(Number(x.dataset.log)));
    b.querySelectorAll('[data-pass]').forEach(x => x.onclick = () => setCustomerPass(Number(x.dataset.pass), x.dataset.phone));
  }

  // طلبات استرجاع كلمة السر: عنصر محتاج إجراء — الفرع بيعمل كلمة سر ويبعتها على واتساب
  async function loadPassReq() {
    const box = document.getElementById('l-preq');
    if (!box) return;
    let d;
    try { d = await A.api('pass_requests_list', {}); } catch (e) { return; }
    const p = d.pending || [];
    if (!p.length) { box.innerHTML = ''; return; }
    const rows = p.map(r =>
      '<tr><td class="num">' + A.esc(r.phone) + '</td><td>' + (r.name ? A.esc(r.name) : '—') + '</td>' +
      '<td class="num">' + r.points + '</td><td>' + agoText(r.created_at) + '</td>' +
      '<td style="white-space:nowrap"><button class="btn pri" data-reset="' + r.id + '" data-phone="' + A.esc(r.phone) + '" style="font-size:11.5px;padding:5px 10px">كلمة سر جديدة</button>' +
      '<button class="btn ghost" data-skip="' + r.id + '" style="font-size:11.5px;padding:5px 10px;border:1px solid var(--line);margin-inline-start:5px">تجاهل</button></td></tr>').join('');
    box.innerHTML = '<div class="card" style="margin-bottom:14px;border-color:var(--amb)"><div class="card-h"><h3>طلبات استرجاع كلمة سر (' + p.length + ')</h3>' +
      '<div class="spacer"></div><span class="sub">محتاجة إجراء من الفرع</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الموبايل</th><th>الاسم</th><th class="n">النقاط</th><th>وقت الطلب</th><th></th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<div class="hint" style="padding:0 14px 12px">اعمل كلمة سر جديدة، ابعت الرقم للعميل على واتساب من هنا، وهو يدخل بيها من التطبيق.</div></div>';
    box.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => resetPass(Number(b.dataset.reset), b.dataset.phone));
    box.querySelectorAll('[data-skip]').forEach(b => b.onclick = async () => {
      try { await A.api('pass_request_cancel', { id: Number(b.dataset.skip) }); A.toast('اتشال من القائمة'); loadPassReq(); }
      catch (e) { A.toast(e.message, 'bad'); }
    });
  }

  function agoText(iso) {
    const t = Date.parse(String(iso).replace(' ', 'T'));
    if (!t) return '—';
    const pl = (n, one, two, few, many) => {
      if (n === 1) return one;
      if (n === 2) return two;
      return (n >= 3 && n <= 10) ? n + ' ' + few : n + ' ' + many;
    };
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'دلوقتي';
    if (m < 60) return 'من ' + pl(m, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة');
    const h = Math.round(m / 60);
    if (h < 24) return 'من ' + pl(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    return 'من ' + pl(Math.round(h / 24), 'يوم', 'يومين', 'أيام', 'يوم');
  }

  function newCode() {
    const a = new Uint32Array(1);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return String(100000 + (a[0] % 900000));
  }

  function waLink(phone, pass) {
    const txt = 'هايبر ابن الوليد: كلمة سر حسابك في تطبيق الطلبات ' + pass + ' — تقدر تغيّرها بعد ما تدخل.';
    return 'https://wa.me/2' + String(phone).replace(/^0+/, '') + '?text=' + encodeURIComponent(txt);
  }

  function resetPass(id, phone) {
    const code = newCode();
    A.modal({
      title: 'كلمة سر جديدة — ' + phone, size: 'narrow',
      body: '<div class="fld"><label>كلمة السر</label><input type="text" id="rp-pass" value="' + code + '" style="font-size:20px;text-align:center;letter-spacing:2px"></div>' +
        '<div class="hint">رقم من ٦ أرقام. تقدر تغيّره لأي حاجة العميل يفتكرها. بعد الحفظ هيظهرلك زر الواتساب.</div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const inp = el.querySelector('#rp-pass');
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const pass = inp.value.trim();
          if (pass.length < 4) { A.toast('كلمة السر ٤ حروف أو أرقام على الأقل', 'bad'); return; }
          const btn = el.querySelector('[data-ok]');
          btn.disabled = true; btn.textContent = 'بنحفظ…';
          try {
            await A.api('pass_request_done', { id: id, pass: pass });
            close();
            loadPassReq();
            // بعد الحفظ بس: الرقم وزر الواتساب
            A.modal({
              title: 'كلمة السر جاهزة — ' + phone, size: 'narrow',
              body: '<div style="text-align:center;font-size:26px;font-weight:700;letter-spacing:3px;color:var(--g);padding:6px 0 12px">' + A.esc(pass) + '</div>' +
                '<div class="hint" style="text-align:center">ابعت الرقم للعميل على واتساب من الزر ده، وهو يدخل بيه من التطبيق.</div>',
              footer: '<a class="btn pri" target="_blank" rel="noopener" href="' + waLink(phone, pass) + '" style="text-decoration:none">إرسال على واتساب</a>' +
                '<button class="btn" data-x2>تمام</button>',
              onMount: (el2, close2) => { el2.querySelector('[data-x2]').onclick = close2; }
            });
          } catch (e) { A.toast(e.message, 'bad'); btn.disabled = false; btn.textContent = 'حفظ'; }
        };
      }
    });
  }

  // تفعيل حساب العميل في تطبيق الطلبات: كلمة سر مرة واحدة، وبعدها هو يشوف نقاطه بنفسه
  function setCustomerPass(id, phone) {
    A.modal({
      title: 'تفعيل حساب الأونلاين — ' + phone, size: 'narrow',
      body: '<div class="fld"><label>كلمة سر للعميل</label><input type="text" id="cp-pass" placeholder="٤ حروف أو أرقام على الأقل"></div>' +
        '<div class="hint">قولها للعميل وهو يسجّل دخوله في تطبيق الطلبات ويشوف نقاطه ويستخدمها. مش بنخزنها نص، بنخزن تشفيرها.</div>',
      footer: '<button class="btn pri" data-ok>تفعيل</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const pass = el.querySelector('#cp-pass').value.trim();
          if (pass.length < 4) { A.toast('كلمة السر ٤ حروف أو أرقام على الأقل', 'bad'); return; }
          try {
            await A.api('customer_set_pass', { id: id, pass: pass });
            close(); A.toast('اتفعّل حساب العميل', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  async function showLog(id) {
    try {
      const r = await A.api('customer_points_log', { id: id });
      A.modal({
        title: 'نقاط العميل — ' + r.customer.phone, size: 'narrow',
        body: '<div class="tot"><span>الرصيد الحالي</span><b>' + r.customer.points + ' نقطة</b></div>' +
          '<div class="tot"><span>عدد الزيارات</span><b>' + r.customer.visits + '</b></div>' +
          '<div class="tot"><span>إجمالي الشراء</span><b>' + A.money(r.customer.total_spent) + '</b></div>' +
          '<div class="tw" style="margin-top:10px"><table class="tbl"><thead><tr><th>التاريخ</th><th>الحركة</th><th class="n">النقاط</th></tr></thead><tbody>' +
          (r.log.length ? r.log.map(l => '<tr><td>' + A.esc((l.created_at || '').slice(0, 16)) + '</td>' +
            '<td>' + (l.kind === 'earn' ? 'نقاط مكتسبة' : 'استبدال') + '<div style="font-size:10.5px;color:var(--ink3)">' + A.esc(l.note || '') + '</div></td>' +
            '<td class="n num" style="color:' + (l.points > 0 ? 'var(--g2)' : 'var(--red)') + '">' + l.points + '</td></tr>').join('') : '<tr><td colspan="3"><div class="empty">مفيش حركة</div></td></tr>') +
          '</tbody></table></div>',
        footer: '<button class="btn pri" data-ok>تمام</button>',
        onMount: (el, close) => { el.querySelector('[data-ok]').onclick = close; }
      });
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  /* ------------------------------------------------------------- العروض */
  async function loadOffers() {
    try {
      const r = await A.api('loyalty_offers_list', {});
      offers = r.offers || [];
      paintOffers();
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function scopeText(o) {
    if (o.scope === 'item') return 'صنف: ' + (o.item_name || '—');
    if (o.scope === 'section') return 'قسم: ' + (o.section_name || '—');
    return 'كل الأصناف';
  }

  function daysText(o) {
    const d = String(o.days || '').split(',').filter(Boolean);
    const t = [];
    if (o.from_date) t.push('من ' + o.from_date);
    if (o.to_date) t.push('لـ ' + o.to_date);
    const parts = [];
    if (d.length) parts.push(d.map(x => (DAYS.find(y => y[0] === x) || [x, x])[1]).join('، '));
    if (t.length) parts.push(t.join(' '));
    return parts.length ? parts.join(' · ') : 'دايم';
  }

  function paintOffers() {
    const body = document.getElementById('o-body');
    const cnt = document.getElementById('o-count');
    if (cnt) cnt.textContent = offers.length + ' عرض';
    if (!body) return;
    if (!offers.length) {
      body.innerHTML = '<tr><td colspan="8"><div class="empty">مفيش عروض — اعمل عرض مضاعفة نقاط على قسم أو صنف</div></td></tr>';
      return;
    }
    body.innerHTML = offers.map(o => {
      const isMult = o.kind === 'multiplier';
      return '<tr><td style="font-weight:500">' + A.esc(o.name) + '</td>' +
        '<td>' + (isMult ? 'مضاعفة نقاط' : 'نقاط إضافية') + '</td>' +
        '<td style="font-size:12px">' + A.esc(scopeText(o)) + '</td>' +
        '<td class="n num"><b>' + (isMult ? '×' + o.value : '+' + o.value) + '</b></td>' +
        '<td class="n num">' + (Number(o.min_total) > 0 ? A.money(o.min_total) : '—') + '</td>' +
        '<td style="font-size:11.5px;color:var(--ink2)">' + A.esc(daysText(o)) + '</td>' +
        '<td>' + (Number(o.active) === 1 ? '<span class="badge ok">شغّال</span>' : '<span class="badge bad">موقوف</span>') + '</td>' +
        '<td style="white-space:nowrap"><button class="btn ghost" data-ed="' + o.id + '" style="font-size:11.5px;padding:3px 8px">تعديل</button>' +
        '<button class="btn ghost" data-tg="' + o.id + '" style="font-size:11.5px;padding:3px 8px">' + (Number(o.active) === 1 ? 'إيقاف' : 'تشغيل') + '</button>' +
        '<button class="btn ghost" data-dl="' + o.id + '" style="font-size:11.5px;padding:3px 8px;color:var(--red)">حذف</button></td></tr>';
    }).join('');
    body.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => offerForm(offers.find(x => Number(x.id) === Number(b.dataset.ed))));
    body.querySelectorAll('[data-tg]').forEach(b => b.onclick = async () => {
      try { await A.api('loyalty_offer_toggle', { id: Number(b.dataset.tg) }); loadOffers(); } catch (e) { A.toast(e.message, 'bad'); }
    });
    body.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => {
      A.confirmBox('حذف عرض', 'العرض هيتحذف نهائي. تأكد؟', 'احذف', async () => {
        try { await A.api('loyalty_offer_delete', { id: Number(b.dataset.dl) }); A.toast('اتحذف', 'ok'); loadOffers(); } catch (e) { A.toast(e.message, 'bad'); }
      });
    });
  }

  function offerForm(o) {
    const isEdit = !!o;
    const days = String((o && o.days) || '').split(',').filter(Boolean);
    A.modal({
      title: isEdit ? 'تعديل عرض — ' + o.name : 'عرض نقاط جديد', size: 'wide',
      body: '<div class="grid g2">' +
        '<div class="fld"><label>اسم العرض</label><input type="text" id="of-name" value="' + A.esc((o && o.name) || '') + '" placeholder="مثال: مضاعفة نقاط الزيوت"></div>' +
        '<div class="fld"><label>النوع</label><select id="of-kind">' +
        '<option value="multiplier"' + (o && o.kind === 'multiplier' ? ' selected' : '') + '>مضاعفة النقاط (×)</option>' +
        '<option value="bonus"' + (o && o.kind === 'bonus' ? ' selected' : '') + '>نقاط إضافية (+)</option></select></div>' +
        '</div>' +
        '<div class="grid g3" style="margin-top:10px">' +
        '<div class="fld"><label>القيمة (مضاعف أو عدد نقاط)</label><input type="text" inputmode="decimal" id="of-val" value="' + ((o && o.value) || '2') + '"></div>' +
        '<div class="fld"><label>النطاق</label><select id="of-scope">' +
        '<option value="all"' + (o && o.scope === 'all' ? ' selected' : '') + '>كل الأصناف</option>' +
        '<option value="section"' + (o && o.scope === 'section' ? ' selected' : '') + '>قسم معين</option>' +
        '<option value="item"' + (o && o.scope === 'item' ? ' selected' : '') + '>صنف معين</option></select></div>' +
        '<div class="fld"><label>الحد الأدنى للفاتورة (اختياري)</label><input type="text" inputmode="decimal" id="of-min" value="' + ((o && Number(o.min_total)) || '') + '" placeholder="0"></div>' +
        '</div>' +
        '<div class="fld" style="margin-top:10px" id="of-target-wrap"><label>اختار القسم / الصنف</label><select id="of-target"></select></div>' +
        '<div class="grid g2" style="margin-top:10px">' +
        '<div class="fld"><label>من تاريخ (اختياري)</label><input type="date" id="of-from" value="' + A.esc((o && o.from_date) || '') + '"></div>' +
        '<div class="fld"><label>إلى تاريخ (اختياري)</label><input type="date" id="of-to" value="' + A.esc((o && o.to_date) || '') + '"></div>' +
        '</div>' +
        '<div class="fld" style="margin-top:10px"><label>أيام الأسبوع (سيبها فاضية = كل الأيام)</label>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
        DAYS.map(d => '<label style="display:flex;align-items:center;gap:5px;font-size:12.5px;background:var(--line2);padding:5px 9px;border-radius:8px">' +
          '<input type="checkbox" class="of-day" value="' + d[0] + '"' + (days.includes(d[0]) ? ' checked' : '') + '> ' + d[1] + '</label>').join('') +
        '</div></div>' +
        '<div class="hint">النقاط بتتحسب تلقائي على فواتير العملاء المسجلين (اللي بيتكتب رقمهم في الكاشير).</div>',
      footer: '<button class="btn pri" data-ok>' + (isEdit ? 'حفظ التعديل' : 'إضافة العرض') + '</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const scopeSel = el.querySelector('#of-scope');
        const tgt = el.querySelector('#of-target');
        const wrap = el.querySelector('#of-target-wrap');
        const fillTargets = () => {
          const sc = scopeSel.value;
          wrap.style.display = sc === 'all' ? 'none' : '';
          if (sc === 'section') {
            tgt.innerHTML = S.sections.map(s => '<option value="' + s.id + '"' + (o && Number(o.target_id) === Number(s.id) ? ' selected' : '') + '>' + A.esc(s.name) + '</option>').join('');
          } else if (sc === 'item') {
            tgt.innerHTML = S.items.filter(i => i.kind !== 'service').map(i => '<option value="' + i.id + '"' + (o && Number(o.target_id) === Number(i.id) ? ' selected' : '') + '>' + A.esc(i.name) + '</option>').join('');
          }
        };
        scopeSel.onchange = fillTargets;
        fillTargets();
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const payload = {
            id: isEdit ? o.id : 0,
            name: el.querySelector('#of-name').value.trim(),
            kind: el.querySelector('#of-kind').value,
            scope: scopeSel.value,
            target_id: scopeSel.value === 'all' ? 0 : Number(tgt.value),
            value: A.parseNum(el.querySelector('#of-val').value),
            min_total: A.parseNum(el.querySelector('#of-min').value) || 0,
            from_date: el.querySelector('#of-from').value,
            to_date: el.querySelector('#of-to').value,
            days: Array.from(el.querySelectorAll('.of-day:checked')).map(i => i.value).join(',')
          };
          try {
            await A.api('loyalty_offer_save', payload);
            close();
            A.toast(isEdit ? 'اتحفظ التعديل' : 'اتضاف العرض', 'ok');
            loadOffers();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  /* --------------------------------------------------- استبدال النقاط بمنتجات */
  async function loadRewards() {
    const body = document.getElementById('rw-body');
    if (!body) return;
    try {
      const r = await A.api('rewards_list', {});
      const list = r.rewards || [];
      const c = document.getElementById('rw-count');
      if (c) c.textContent = list.length + ' مكافأة';
      if (!list.length) {
        body.innerHTML = '<tr><td colspan="5"><div class="empty">مفيش مكافآت لسه — ضيف منتج وحدد نقاطه</div></td></tr>';
        return;
      }
      body.innerHTML = list.map(x => '<tr><td style="font-weight:500">' + A.esc(x.item_name || '—') + '</td>' +
        '<td class="n num">' + A.money(x.item_price || 0) + '</td>' +
        '<td class="n num"><b>' + x.points + '</b></td>' +
        '<td>' + (Number(x.active) === 1 ? '<span class="badge ok">متاحة</span>' : '<span class="badge bad">موقوفة</span>') + '</td>' +
        '<td style="white-space:nowrap"><button class="btn ghost" data-re="' + x.id + '" style="font-size:11.5px;padding:3px 8px">تعديل</button>' +
        '<button class="btn ghost" data-rd="' + x.id + '" style="font-size:11.5px;padding:3px 8px;color:var(--red)">حذف</button></td></tr>').join('');
      body.querySelectorAll('[data-re]').forEach(b => b.onclick = () => rewardForm(list.find(y => Number(y.id) === Number(b.dataset.re))));
      body.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => {
        A.confirmBox('حذف مكافأة', 'المنتج هيخرج من قائمة الاستبدال. تأكد؟', 'احذف', async () => {
          try { await A.api('reward_delete', { id: Number(b.dataset.rd) }); loadRewards(); } catch (e) { A.toast(e.message, 'bad'); }
        });
      });
    } catch (e) {
      body.innerHTML = '<tr><td colspan="5"><div class="empty">' + A.esc(e.message) + '</div></td></tr>';
    }
  }

  function rewardForm(rw) {
    const isEdit = !!rw;
    const items = (A.S.items || []).filter(i => i.kind !== 'service');
    A.modal({
      title: isEdit ? 'تعديل مكافأة' : 'مكافأة جديدة', size: 'narrow',
      body: '<div class="fld"><label>المنتج</label><select id="rw-item">' +
        items.map(i => '<option value="' + i.id + '"' + (rw && Number(rw.item_id) === Number(i.id) ? ' selected' : '') + '>' + A.esc(i.name) + '</option>').join('') +
        '</select></div>' +
        '<div class="fld" style="margin-top:10px"><label>النقاط المطلوبة</label>' +
        '<input type="text" inputmode="decimal" id="rw-pts" value="' + (rw ? rw.points : 100) + '"></div>' +
        '<div class="hint">العميل بيستبدل النقاط من الكاشير، والمنتج بيتخصم من المخزون بسعر صفر.</div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            await A.api('reward_save', {
              id: isEdit ? rw.id : 0,
              item_id: Number(el.querySelector('#rw-item').value),
              points: A.parseNum(el.querySelector('#rw-pts').value)
            });
            close(); A.toast('اتحفظت', 'ok'); loadRewards();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  /* ------------------------------------------------- إعدادات النقاط */
  function setVal(id, v) { const el = document.getElementById(id); if (el) el.value = v; }

  async function loadSettings() {
    try {
      const s = await A.api('loyalty_settings', {});
      setVal('ls-egp', s.egp_points || 0);
      setVal('ls-earn', s.points_per_egp || 0);
      setVal('ls-min', s.min_redeem || 0);
      setVal('ls-max', s.max_pct || 100);
      const on = document.getElementById('ls-on'); if (on) on.checked = !!s.enabled;
      const svc = document.getElementById('ls-svc'); if (svc) svc.checked = !!s.on_services;
      ['ls-egp', 'ls-earn', 'ls-min', 'ls-max'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.oninput = previewSettings;
      });
      previewSettings();
      const btn = document.getElementById('ls-save');
      if (btn) btn.onclick = async () => {
        const payload = {
          egp_points: A.parseNum((document.getElementById('ls-egp') || {}).value),
          earn_rate: A.parseNum((document.getElementById('ls-earn') || {}).value),
          min_redeem: A.parseNum((document.getElementById('ls-min') || {}).value),
          max_pct: A.parseNum((document.getElementById('ls-max') || {}).value),
          enabled: !!(document.getElementById('ls-on') || {}).checked,
          on_services: !!(document.getElementById('ls-svc') || {}).checked
        };
        if (!(payload.egp_points > 0)) { A.toast('اكتب عدد النقاط اللي بتساوي 1 جنيه', 'bad'); return; }
        try {
          await A.api('loyalty_settings_save', payload);
          const st = A.S.settings || {};
          st.point_value = 1 / payload.egp_points;
          st.points_per_egp = payload.earn_rate;
          A.S.settings = st;
          pointValue = st.point_value;
          A.toast('تم حفظ إعدادات النقاط', 'ok');
          previewSettings();
        } catch (e) { A.toast(e.message, 'bad'); }
      };
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function previewSettings() {
    const box = document.getElementById('ls-preview');
    if (!box) return;
    const egp = A.parseNum((document.getElementById('ls-egp') || {}).value);
    const earn = A.parseNum((document.getElementById('ls-earn') || {}).value);
    const min = A.parseNum((document.getElementById('ls-min') || {}).value);
    const max = A.parseNum((document.getElementById('ls-max') || {}).value);
    const pv = egp > 0 ? 1 / egp : 0;
    const rows = [];
    rows.push(['كل ' + (egp || 0) + ' نقطة = 1 ج.م', pv > 0 ? 'قيمة النقطة ' + (Math.round(pv * 10000) / 10000) + ' ج.م' : '—']);
    rows.push(['كسب النقاط', earn > 0 ? (earn + ' نقطة لكل 1 ج.م · يعني كل ' + (Math.round((1 / earn) * 100) / 100) + ' ج.م = 1 نقطة') : 'مقفول — مفيش نقاط بتتكسب']);
    rows.push(['أقل استبدال', (min || 0) + ' نقطة' + (pv > 0 && min > 0 ? ' = ' + A.money(min * pv) + ' ج.م' : '')]);
    rows.push(['أقصى نسبة من الفاتورة', (max || 100) + '٪']);
    box.innerHTML = rows.map(r => '<div class="tot"><span>' + r[0] + '</span><b style="font-size:13px">' + r[1] + '</b></div>').join('') +
      '<div class="hint" style="margin-top:10px">النقاط بتتحسب على فاتورة العميل المسجل برقم موبايل، وبتتخصم من إجمالي الفاتورة وقت البيع.</div>';
  }

  /* ------------------------------------------------- سجل الاستبدال */
  async function loadRedeems() {
    const body = document.getElementById('l-redeems');
    if (!body) return;
    try {
      const r = await A.api('loyalty_redeem_log', {});
      const rows = r.rows || [];
      const tot = document.getElementById('l-rw-total');
      if (tot) tot.textContent = rows.length ? (r.total_points + ' نقطة = ' + A.money(r.total_value) + ' ج.م') : '';
      body.innerHTML = rows.length ? rows.map(x =>
        '<tr><td class="num">' + A.esc((x.at || '').slice(0, 16)) + '</td>' +
        '<td>' + (x.source === 'online' ? '<span class="badge" style="font-size:10.5px">طلب أونلاين</span>' : 'الفرع') + '</td>' +
        '<td>' + A.esc(x.user || '—') + '</td>' +
        '<td class="num">' + (x.invoice_no ? '#' + x.invoice_no : '—') + '</td>' +
        '<td class="num">' + A.esc(x.phone) + (x.customer ? '<div style="font-size:10.5px;color:var(--ink3)">' + A.esc(x.customer) + '</div>' : '') + '</td>' +
        '<td class="n num" style="font-weight:600">' + x.points + '</td><td class="n num">' + A.money(x.value) + (x.estimated ? '<span style="color:var(--ink3)">*</span>' : '') + '</td></tr>').join('')
        : '<tr><td colspan="7"><div class="empty">مفيش استبدال نقاط لسه</div></td></tr>';
      const anyEst = rows.some(x => x.estimated);
      const foot = document.getElementById('l-rw-note');
      if (foot) foot.textContent = anyEst ? '* حركات قديمة قبل ما النظام يسجل قيمة الاستبدال — قيمتها محسوبة بسعر النقطة الحالي' : '';
    } catch (e) { /* تجاهل */ }
  }

  A.views.loyalty = render;
})();
