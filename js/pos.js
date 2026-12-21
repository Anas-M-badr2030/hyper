/* ==========================================================================
   شاشة الكاشير: الباركود، الميزان، السلة، الدفع، الطباعة
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  const emptyPay = () => ({ methods: {} });
  const P = { q: '', sec: 0, pay: emptyPay(), touched: false, discount: 0, phone: '', note: '', redeem: 0, cust: null, sel: -1 };
  let lastSale = null;
  function clearLast() { if (lastSale) { lastSale = null; paintLast(); } }
  function paySum(pay) {
    let t = 0;
    Object.keys((pay && pay.methods) || {}).forEach(k => { t += pay.methods[k] || 0; });
    return Math.round(t * 100) / 100;
  }

  /* ------------------------------------------------------ باركود الميزان */
  function parseScale(code) {
    const st = S.settings || {};
    const prefix = String(st.scale_prefix || '2');
    const cl = parseInt(st.scale_code_len, 10) || 5;
    const wl = parseInt(st.scale_weight_len, 10) || 5;
    const dec = parseInt(st.scale_decimals, 10);
    const d = isNaN(dec) ? 3 : dec;
    if (!code.startsWith(prefix)) return null;
    if (code.length < prefix.length + cl + wl) return null;
    const itemCode = code.substr(prefix.length, cl);
    const wstr = code.substr(prefix.length + cl, wl);
    if (!/^\d+$/.test(wstr)) return null;
    const num = parseInt(wstr, 10) / Math.pow(10, d);
    return { itemCode: itemCode, weight: num, mode: String(st.scale_mode || 'weight') };
  }

  // الأصفار الزيادة في أول الكود مش بتفرق: باركود الميزان بيطلع 014448 والصنف كوده 14448
  function normCode(v) {
    const s = String(v == null ? '' : v).trim();
    return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
  }
  function sameCode(a, b) {
    const x = normCode(a), y = normCode(b);
    return x !== '' && y !== '' && x === y;
  }

  // تقسيمات باركود الميزان: الإعداد المضبوط الأول، وبعده تقسيم EAN الطبيعي
  // (الميزان بيطبع كود أطول من الإعداد اللي في النظام — فبنجرّب التقسيم اللي بيلاقي صنف)
  function scaleSplits(code) {
    const st = S.settings || {};
    const prefix = String(st.scale_prefix || '2');
    const cl0 = parseInt(st.scale_code_len, 10) || 5;
    const wl = parseInt(st.scale_weight_len, 10) || 5;
    const dec = parseInt(st.scale_decimals, 10);
    const d = isNaN(dec) ? 3 : dec;
    if (!code.startsWith(prefix)) return [];
    // الإعداد المضبوط، وبعده تقسيم EAN الطبيعي: بعد البادئة والوزن يفضل رقم تحقق واحد
    // (أو ولا رقم لو الميزان مابيطبعوش)
    const lens = [cl0];
    const alt = code.length - prefix.length - wl - 1;
    if (alt > 0 && alt !== cl0) lens.push(alt);
    if (alt + 1 > 0 && alt + 1 !== cl0) lens.push(alt + 1);
    const out = [];
    lens.forEach(cl => {
      if (cl <= 0 || out.some(o => o.cl === cl)) return;
      if (code.length < prefix.length + cl + wl) return;
      const wstr = code.substr(prefix.length + cl, wl);
      if (!/^\d+$/.test(wstr)) return;
      out.push({
        cl: cl, itemCode: code.substr(prefix.length, cl),
        weight: parseInt(wstr, 10) / Math.pow(10, d), mode: String(st.scale_mode || 'weight')
      });
    });
    return out;
  }

  function findItem(query) {
    const q = query.trim();
    if (!q) return null;
    let it = S.items.find(i => i.barcode === q) || S.items.find(i => i.code === q);
    if (it) return it;
    const sc = parseScale(q);
    if (sc) {
      // كل الاحتمالات: code / barcode / id — بمقارنة رقمية تتجاهل الأصفار الزيادة
      const cands = [sc].concat(scaleSplits(q).filter(c => c.itemCode !== sc.itemCode));
      for (const cand of cands) {
        it = S.items.find(i => sameCode(i.code, cand.itemCode)) ||
          S.items.find(i => sameCode(i.barcode, cand.itemCode)) ||
          S.items.find(i => !i.code && !i.barcode && sameCode(i.id, cand.itemCode));
        if (it) {
          let w = cand.weight;
          if (cand.mode === 'price' && it.price > 0) w = cand.weight / it.price;
          return { item: it, weight: w, fromScale: true };
        }
      }
    }
    const exact = S.items.find(i => i.name === q);
    if (exact) return exact;
    return null;
  }

  /* ---------------------------------------------------------------- السلة */
  function cartGross() {
    return Math.round(S.cart.reduce((s, l) => s + l.qty * l.price, 0) * 100) / 100;
  }
  function cartLineDisc() {
    return Math.round(S.cart.reduce((s, l) => s + (l.discount || 0), 0) * 100) / 100;
  }
  // خدمات المدفوعات بتتحصّل على حساب المكنة، مش على فاتورة البيع
  function cartSvcTotal() {
    return Math.round(S.cart.reduce((s, l) => s + (l.service ? l.qty * l.price : 0), 0) * 100) / 100;
  }
  function cartSvcLines() {
    return S.cart.filter(l => l.service);
  }
  function findPiece(code) {
    const c = String(code || '').trim().toLowerCase();
    if (!c) return null;
    for (const it of (S.items || [])) {
      const pcs = it.pieces || [];
      const pc = pcs.find(x => String(x.barcode || '').toLowerCase() === c);
      if (pc) return { item: it, piece: pc };
    }
    return null;
  }

  function addPiece(item, pc) {
    if (!item || !pc) return;
    clearLast();
    S.cart.push({
      item_id: item.id, name: item.name + ' (مرتجع من التالف)', unit: item.unit, weighed: false,
      qty: 1, price: pc.price, discount: 0, piece_id: pc.id, piece_note: pc.note || ''
    });
    A.toast('قطعة مرتجعة — ' + A.money(pc.price) + ' ج.م' + (pc.note ? ' · ' + pc.note : ''), 'ok');
    paintCart(); paintItems();
  }

  function canDamageDiscount() {
    const u = (S.user || {});
    if (u.role === 'owner') return true;
    return (u.perms || []).indexOf('damage_discount') >= 0;
  }

  // استبدال النقاط صلاحية منفصلة — افتراضياً مقفولة للكاشير
  function canRedeem() {
    const u = (S.user || {});
    if (u.role === 'owner') return true;
    return (u.perms || []).indexOf('loyalty_redeem') >= 0;
  }

  function canDiscount() {
    const st = A.S.settings || {};
    return A.isManager() || String(st.cashier_can_discount) === '1';
  }
  function cartTotal() {
    return S.cart.reduce((s, l) => s + l.qty * l.price - (l.discount || 0), 0);
  }
  function cartQty() { return S.cart.reduce((s, l) => s + l.qty, 0); }

  function addLine(item, qty, priceOverride, unitObj) {
    if (!item) return;
    clearLast();
    // صنف بدفعات: مينفعش نبيع أكتر من رصيد الدفعات الصالحة
    if (batchItem(item)) {
      const avail = Number(item.batch_valid_qty || 0);
      const inCart = S.cart.filter(l => l.item_id === item.id).reduce((t, l) => t + Number(l.qty || 0), 0);
      if (inCart + Number(qty || 0) > avail + 0.0005) {
        A.toast('المتاح من الدفعات الصالحة ' + A.qtyText(item, avail), 'bad');
        return;
      }
    }
    const price = priceOverride != null ? priceOverride : item.price;
    const unitId = unitObj ? Number(unitObj.id) : 0;
    const line = S.cart.find(l => l.item_id === item.id && l.price === price && Number(l.unitId || 0) === unitId);
    if (line) { line.qty = Math.round((line.qty + qty) * 1000) / 1000; }
    else {
      S.cart.push({
        item_id: item.id, name: item.name, unit: unitObj ? unitObj.name : item.unit, weighed: !!item.weighed,
        qty: qty, price: price, discount: 0, unitId: unitId, unitName: unitObj ? unitObj.name : ''
      });
    }
    paintCart();
    paintItems();
  }

  function addService(item, amount) {
    clearLast();
    const price = amount != null ? Math.round(amount * 100) / 100 : item.price;
    S.cart.push({
      item_id: item.id, name: item.name, unit: 'خدمة', weighed: false,
      service: true, machine: item.machine, qty: 1, price: price, discount: 0
    });
    paintCart(); paintItems();
  }

  function lineDiscDialog(line, cb) {
    const gross = Math.round(line.qty * line.price * 100) / 100;
    A.modal({
      title: 'خصم على الصنف — ' + line.name, size: 'narrow',
      body: '<div class="tot"><span>قيمة الصنف</span><b>' + A.money(gross) + '</b></div>' +
        '<div class="fld" style="margin-top:10px"><label>قيمة الخصم (ج.م)</label>' +
        '<input type="text" inputmode="decimal" id="ldisc" value="' + (line.discount ? line.discount.toFixed(2) : '') + '" placeholder="0.00" style="font-size:20px;text-align:center"></div>' +
        '<div style="display:flex;gap:6px;margin-top:8px">' +
        [5, 10, 15, 20].map(p => '<button class="btn" data-p="' + p + '" style="flex:1;justify-content:center">' + p + '٪</button>').join('') +
        '</div>',
      footer: '<button class="btn pri" data-ok>تطبيق</button><button class="btn" data-zero>بدون خصم</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const inp = el.querySelector('#ldisc');
        inp.focus();
        el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
          inp.value = (gross * Number(b.dataset.p) / 100).toFixed(2);
        });
        el.querySelector('[data-zero]').onclick = () => { close(); cb(0); };
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = () => {
          const v = A.parseNum(inp.value);
          if (v < 0) { A.toast('الخصم مينفعش يكون سالب', 'bad'); return; }
          if (v > gross) { A.toast('الخصم أكبر من قيمة الصنف', 'bad'); return; }
          close(); cb(Math.round(v * 100) / 100);
        };
        inp.onkeydown = e => { if (e.key === 'Enter') el.querySelector('[data-ok]').click(); };
      }
    });
  }

  function amountDialog(item, cb) {
    const machineName = item.machine === 'makseb' ? 'مكسب' : (item.machine === 'fawry' ? 'فوري' : '');
    A.modal({
      title: 'تحصيل فاتورة — ' + item.name, size: 'narrow',
      body: '<div class="fld"><label>المبلغ اللي هتحصّله من العميل</label>' +
        '<input type="text" id="amt" inputmode="decimal" value="" placeholder="0.00" style="font-size:24px;text-align:center;padding:14px"></div>' +
        '<div style="display:flex;gap:6px;margin-top:10px">' +
        [50, 100, 200, 500].map(v => '<button class="btn" data-v="' + v + '" style="flex:1;justify-content:center">' + v + '</button>').join('') +
        '</div>' +
        '<div class="hint" id="svc-split">' +
        (machineName ? 'المبلغ بيتحصّل على خزنة ' + machineName + ' — مش مبيعات ولا أرباح.' : 'المبلغ بيتحصّل على خزنة خدمة الدفع — مش مبيعات ولا أرباح.') +
        '</div>',
      footer: '<button class="btn pri" data-ok>إضافة للفاتورة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const inp = el.querySelector('#amt');
        inp.focus();
        const updSplit = () => {
          const box = el.querySelector('#svc-split');
          if (!box) return;
          const v = A.parseNum(inp.value);
          if (!(v > 0)) { return; }
          box.innerHTML = (machineName ? 'المبلغ بيتحصّل على خزنة ' + machineName + ' — مش مبيعات ولا أرباح.' : 'المبلغ بيتحصّل على خزنة خدمة الدفع — مش مبيعات ولا أرباح.') +
            '<br><b>المبلغ المحصّل ' + A.money(v) + '</b> — يتسجل في خزنة الخدمة زي ما هو';
        };
        inp.oninput = updSplit;
        el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { inp.value = b.dataset.v; inp.focus(); updSplit(); });
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = () => {
          const v = A.parseNum(inp.value);
          if (v <= 0) { A.toast('اكتب قيمة الفاتورة', 'bad'); return; }
          close(); cb(v);
        };
        inp.onkeydown = e => { if (e.key === 'Enter') el.querySelector('[data-ok]').click(); };
      }
    });
  }

  function itemUnits(itemId) {
    return (A.S.units || []).filter(u => Number(u.item_id) === Number(itemId));
  }

  function unitDialog(item, cb) {
    const units = itemUnits(item.id);
    const opts = [{ id: 0, name: item.unit || 'قطعة', factor: 1, price: item.price }].concat(units);
    A.modal({
      title: 'وحدة البيع — ' + item.name, size: 'narrow',
      body: '<div class="fld"><label>الوحدة</label><select id="u-sel">' +
        opts.map((o, i) => '<option value="' + i + '">' + A.esc(o.name) + (o.factor > 1 ? ' (' + o.factor + ' ' + (item.unit || 'قطعة') + ')' : '') +
          ' — ' + A.money(o.price) + '</option>').join('') +
        '</select></div>' +
        '<div class="fld" style="margin-top:10px"><label>الكمية</label>' +
        '<input type="text" inputmode="decimal" id="u-qty" value="1" style="font-size:20px;text-align:center"></div>' +
        '<div class="tot big" style="margin-top:12px"><span>الإجمالي</span><b id="u-tot">—</b></div>',
      footer: '<button class="btn pri" data-ok>أضف للفاتورة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const sel = el.querySelector('#u-sel');
        const qty = el.querySelector('#u-qty');
        const upd = () => {
          const o = opts[Number(sel.value)] || opts[0];
          el.querySelector('#u-tot').textContent = A.money((A.parseNum(qty.value) || 0) * o.price);
        };
        sel.onchange = upd; qty.oninput = upd; upd();
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = () => {
          const o = opts[Number(sel.value)] || opts[0];
          const q = A.parseNum(qty.value) || 0;
          if (q <= 0) { A.toast('اكتب كمية صحيحة', 'bad'); return; }
          close();
          cb(o, q);
        };
      }
    });
  }

  function redeemDialog() {
    const cust = P.cust;
    if (!cust) { A.toast('اكتب رقم العميل الأول', 'bad'); return; }
    if (!canRedeem()) { A.toast('استبدال النقاط محتاج صلاحية من صاحب النشاط', 'bad'); return; }
    A.api('rewards_list', {}).then(r => {
      const list = (r.rewards || []).filter(x => Number(x.active) === 1);
      if (!list.length) { A.toast('مفيش مكافآت متاحة دلوقتي', 'bad'); return; }
      A.modal({
        title: 'استبدال نقاط — ' + cust.phone, size: 'narrow',
        body: '<div class="tot"><span>نقاط العميل المتاحة</span><b>' + Math.floor(cust.points) + '</b></div>' +
          '<div class="fld" style="margin-top:12px"><label>المنتج</label><select id="rd-sel">' +
          list.map((x, i) => '<option value="' + i + '">' + A.esc(x.item_name) + ' — ' + x.points + ' نقطة</option>').join('') +
          '</select></div><div class="hint" id="rd-hint"></div>',
        footer: '<button class="btn pri" data-ok>استبدال</button><button class="btn" data-no>إلغاء</button>',
        onMount: (el, close) => {
          const sel = el.querySelector('#rd-sel');
          const upd = () => {
            const x = list[Number(sel.value)];
            el.querySelector('#rd-hint').textContent = x ? ('باقي بعد الاستبدال: ' + Math.max(0, Math.floor(cust.points - x.points)) + ' نقطة') : '';
          };
          sel.onchange = upd; upd();
          el.querySelector('[data-no]').onclick = close;
          el.querySelector('[data-ok]').onclick = () => {
            const x = list[Number(sel.value)];
            if (!x) return;
            if (cust.points < x.points) { A.toast('نقاط العميل مش كافية', 'bad'); return; }
            const it = A.itemById(x.item_id);
            if (!it) { A.toast('المنتج مش موجود', 'bad'); return; }
            S.cart.push({ item_id: it.id, name: it.name + ' (مكافأة)', unit: it.unit, weighed: false,
              qty: 1, price: 0, discount: 0, rewardId: x.id });
            cust.points = cust.points - x.points;
            close(); paintCart(); A.toast('اتضاف المنتج كاستبدال نقاط', 'ok');
          };
        }
      });
    }).catch(e => A.toast(e.message, 'bad'));
  }

  function expDate(it) {
    // تاريخ الدفعة اللي هتتباع فعلاً (الأقرب انتهاءً)، ولو مفيش دفعات تاريخ الصنف
    if (!it) return '';
    const b = it.batch_expiry ? String(it.batch_expiry).slice(0, 10) : '';
    if (b) return b;
    return it.expiry_date ? String(it.expiry_date).slice(0, 10) : '';
  }

  // صنف ليه دفعات: المنتهي مش بيتحسب، والتاريخ هو تاريخ الدفعة الصالحة
  function batchItem(it) { return !!(it && it.kind !== 'service' && Number(it.batch_count || 0) > 0); }
  function unavailable(it) { return batchItem(it) && Number(it.batch_valid_qty || 0) <= 0; }
  // الصنف الخالص (رصيده صفر أو أقل) مبيظهرش في شبكة الكاشير — بيفضل في البحث والباركود والمخزون
  function isOut(it) {
    if (!it || it.kind === 'service') return false;
    const q = batchItem(it) ? Number(it.batch_valid_qty || 0) : Number(it.qty || 0);
    return q <= 0;
  }

  function expState(it) {
    if (batchItem(it)) {
      const e = expDate(it);
      if (!e) return null;
      const t0 = todayIso();
      const d0 = new Date(t0); d0.setDate(d0.getDate() + 7);
      const soon0 = d0.getFullYear() + '-' + String(d0.getMonth() + 1).padStart(2, '0') + '-' + String(d0.getDate()).padStart(2, '0');
      return e <= soon0 ? 'soon' : 'ok';
    }
    const e = expDate(it);
    if (!e) return null;
    const today = new Date();
    const t = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    if (e < t) return 'expired';
    const d = new Date(t); d.setDate(d.getDate() + 7);
    const soon = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return e <= soon ? 'soon' : 'ok';
  }

  function todayIso() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // طلب شطب دفعة منتهية: بيتسجل مستني موافقة المدير، والمخزون بيتخصم عند الموافقة بس
  async function writeOffExpired(item) {
    try {
      const r = await A.api('writeoff_request', { item_id: item.id });
      await A.refreshCatalog(true);
      paintItems();
      if (r.qty > 0) {
        A.toast('اتسجل طلب تالف ' + r.qty + ' (' + A.money(r.value) + ' ج.م) — مستني موافقة المدير', 'ok');
      } else {
        A.toast('مفيش دفعات منتهية محتاجة طلب على الصنف ده', 'ok');
      }
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function addItem(item, qty) {
    if (item && unavailable(item)) {
      A.toast('غير متاح — مفيش دفعة صالحة. اضغط «سجّلها تالف» على الصنف', 'bad');
      return;
    }
    clearLast();
    const ex = (item && item.kind !== 'service' && !batchItem(item)) ? expState(item) : null;
    if (ex === 'expired') {
      A.confirmBox('الصلاحية انتهت', 'الصلاحية انتهت في <b>' + A.esc(expDate(item)) + '</b> — تحب تكمّل البيع؟', 'كمّل', () => addItem(item, qty));
      return;
    }
    if (item && item.kind === 'service') {
      if (item.ask_amount) { amountDialog(item, v => addService(item, v)); }
      else { addService(item, null); }
      return;
    }
    if (!item) return;
    if (item.weighed && qty == null) { weightDialog(item, w => addLine(item, w)); return; }
    const units = itemUnits(item.id);
    if (units.length && qty == null) {
      unitDialog(item, (u, q) => {
        if (!u.id) { addLine(item, q); return; }
        addLine(item, q, u.price, u);
      });
      return;
    }
    addLine(item, qty == null ? 1 : qty);
  }

  /* ------------------------------------------------------------ نافذة الوزن */
  function weightDialog(item, cb) {
    const w = A.modal({
      title: 'وزن: ' + item.name, size: 'narrow',
      body: '<div class="fld"><label>الوزن بالجرام</label>' +
        '<input type="text" id="grams" inputmode="numeric" value="250" style="font-size:24px;text-align:center;padding:14px"></div>' +
        '<div style="display:flex;gap:6px;margin-top:10px">' +
        [100, 250, 500, 1000].map(g => '<button class="btn" data-g="' + g + '" style="flex:1;justify-content:center">' + g + ' جم</button>').join('') +
        '</div>' +
        '<div class="tot big" style="margin-top:14px"><span>القيمة</span><b id="wval">' + A.money(item.price * 0.25) + '</b></div>' +
        '<div class="hint">سعر الكيلو ' + A.money(item.price) + ' ج.م</div>',
      footer: '<button class="btn pri" data-ok>إضافة للفاتورة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const inp = el.querySelector('#grams');
        const upd = () => {
          el.querySelector('#wval').textContent = A.money(item.price * (A.parseNum(inp.value) / 1000));
        };
        inp.oninput = upd;
        inp.focus(); inp.select();
        el.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { inp.value = b.dataset.g; upd(); inp.focus(); });
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = () => {
          const g = A.parseNum(inp.value);
          if (g <= 0) { A.toast('اكتب وزن صحيح', 'bad'); return; }
          close(); cb(Math.round(g) / 1000);
        };
        inp.onkeydown = e => { if (e.key === 'Enter') el.querySelector('[data-ok]').click(); };
      }
    });
  }

  /* ------------------------------------------------------------- رسم الشاشة */
  function render(el) {
    lastSale = null;
    el.innerHTML =
      '<div class="pos">' +
      '<div class="pos-col">' +
      '<button class="pos-br" id="btn-branch" type="button" title="تغيير الفرع">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V9.5L12 4l8 5.5V20"/><path d="M9 20v-5h6v5"/><path d="M3 20h18"/></svg>' +
      '<span class="lbl">الفروع</span><b id="br-name">—</b>' +
      '<span class="chg">تغيير</span></button>' +
      '<div class="scanbar">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3"/><path d="M3.5 12h17"/></svg>' +
      '<input id="scan" autocomplete="off" placeholder="امسح الباركود أو اكتب اسم الصنف… (F2)" />' +
      '<button class="btn" id="btn-cam" type="button" title="مسح الباركود بكاميرا الموبايل"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3.2"/></svg></button>' +
      '<button class="btn" id="btn-find" type="button">بحث</button>' +
      '</div>' +
      '<div class="secs" id="secs"></div>' +
      '<div class="items" id="items"></div>' +
      '</div>' +
      '<div class="cart">' +
      '<div class="cart-h"><b>الفاتورة</b><span class="cnt" id="cnt">0</span><div class="spacer"></div>' +
      '<button class="btn-icon" id="btn-clear" title="تفريغ الفاتورة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' +
      '</div>' +
      '<div class="lastbar" id="lastbar" hidden></div>' +
      '<div class="offbar" id="offbar" hidden></div>' +
      '<div class="cart-lines" id="lines"></div>' +
      '<div class="cart-foot" id="foot"></div>' +
      '</div>' +
      '</div>';

    el.querySelector('#scan').oninput = e => { P.q = e.target.value; paintItems(); };
    el.querySelector('#btn-branch').onclick = branchPicker;
    setTimeout(askBranchIfNeeded, 400);
    el.querySelector('#scan').onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); submitScan(); }
    };
    el.querySelector('#btn-find').onclick = submitScan;
    const cam = el.querySelector('#btn-cam');
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { cam.hidden = true; }
    cam.onclick = cameraScan;
    el.querySelector('#btn-clear').onclick = () => {
      if (!S.cart.length) return;
      A.confirmBox('تفريغ الفاتورة', 'هتحذف كل الأصناف من الفاتورة الحالية؟', 'تفريغ', () => {
        S.cart = []; P.pay = emptyPay(); P.touched = false; P.discount = 0;
        paintCart(); paintItems();
      });
    };
    paintBranch(); paintLast(); paintSecs(); paintItems(); paintCart();
    A.renderPending();
    setTimeout(() => { const s = el.querySelector('#scan'); if (s) s.focus(); }, 30);
  }

  function cameraScan() {
    if (!window.isSecureContext) {
      A.toast('الكاميرا شغالة على HTTPS بس — استخدم قارئ الباركود أو اكتب الرقم', 'bad');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      A.toast('الجهاز ده ميدعمش الكاميرا', 'bad');
      return;
    }
    const canDetect = 'BarcodeDetector' in window;
    let stream = null, timer = null, stopped = false, detector = null;
    const stopCam = () => {
      stopped = true;
      if (timer) { clearInterval(timer); timer = null; }
      if (stream) { stream.getTracks().forEach(t => { try { t.stop(); } catch (e) { } }); stream = null; }
    };
    A.modal({
      title: 'مسح الباركود بالكاميرا', size: 'narrow',
      body: '<div class="cam-wrap"><video id="cam-v" playsinline muted autoplay></video>' +
        '<div class="cam-frame"></div></div>' +
        '<div class="hint" id="cam-hint">' + (canDetect ? 'قرّب الباركود جوه الإطار…' : 'المتصفح ده مش بيدعم قراءة الباركود من الكاميرا — استخدم قارئ الباركود أو اكتب الرقم في الخانة.') + '</div>',
      footer: '<button class="btn" data-no>إغلاق</button>',
      onClose: stopCam,
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        const video = el.querySelector('#cam-v');
        navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
          .then(st => {
            stream = st;
            video.srcObject = st;
            video.play().catch(() => { });
            if (!canDetect) return;
            try { detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'] }); }
            catch (e) { try { detector = new BarcodeDetector(); } catch (e2) { detector = null; } }
            if (!detector) return;
            timer = setInterval(async () => {
              if (stopped || !detector) return;
              try {
                const codes = await detector.detect(video);
                if (codes && codes.length) {
                  const raw = String(codes[0].rawValue || '').trim();
                  if (!raw) return;
                  stopCam();
                  close();
                  const inp = document.getElementById('scan');
                  if (inp) { inp.value = raw; }
                  submitScan();
                }
              } catch (e) { }
            }, 350);
          })
          .catch(err => {
            const h = el.querySelector('#cam-hint');
            if (h) h.textContent = 'تعذّر فتح الكاميرا: ' + (err && err.message ? err.message : '') + ' — لازم تسمح للمتصفح باستخدام الكاميرا.';
          });
      }
    });
  }

  function submitScan() {
    const inp = document.getElementById('scan');
    if (!inp) return;
    const val = inp.value.trim();
    if (!val) return;
    // باركود القطعة المرتجعة من التالف: القطعة نفسها هي اللي بتحمل السعر والملاحظة
    const pieceHit = findPiece(val);
    if (pieceHit) {
      addPiece(pieceHit.item, pieceHit.piece);
      inp.value = ''; P.q = ''; paintItems(); inp.focus();
      return;
    }
    const found = findItem(val);
    if (found && found.item) {
      addItem(found.item, found.fromScale ? found.weight : (found.item.weighed ? null : 1));
      inp.value = ''; P.q = ''; paintItems(); inp.focus();
      return;
    }
    if (found) {
      addItem(found);
      inp.value = ''; P.q = ''; paintItems(); inp.focus();
      return;
    }
    // بحث بالاسم — لو نتيجة واحدة نضيفها
    const matches = filterItems();
    if (matches.length === 1) {
      addItem(matches[0], matches[0].weighed ? null : 1);
      inp.value = ''; P.q = ''; paintItems(); inp.focus();
    } else if (!matches.length) {
      // باركود أو اسم مش مسجل: رسالة + تفريغ الخانة عشان يقدر يسكان اللي بعده على طول
      A.toast('مفيش صنف بالباركود أو الاسم ده — الخانة اتفضّت، اسكان الصنف اللي بعده', 'bad');
      inp.value = ''; P.q = ''; paintItems(); inp.focus();
    } else {
      // أكتر من نتيجة: بيفضل النص عشان يختار من القايمة
      inp.focus();
    }
  }

  // الفروع: موجودة فوق شاشة الكاشير طول الوقت، والكاشير يغيّر فرعه وقت ما يحتاج
  function branchName() { return (S.user && S.user.branch) || 'اختار فرعك'; }
  function branchLocked() { return Number((S.user && S.user.branch_locked) || 0) === 1; }
  function paintBranch() {
    const el = document.getElementById('br-name');
    if (el) el.textContent = branchName();
    const btn = document.getElementById('btn-branch');
    if (!btn) return;
    const locked = branchLocked();
    const chg = btn.querySelector('.chg');
    if (chg) chg.hidden = locked;
    btn.classList.toggle('fixed', locked);
    btn.title = locked ? 'الفرع محدد لك من صاحب النشاط' : 'تغيير الفرع';
  }

  function branchPicker() {
    if (branchLocked()) {
      A.toast('فرعك محدد لك من صاحب النشاط، ومش من حقك تغيّره من الكاشير', 'bad');
      return;
    }
    if (S.shift) {
      A.toast('مش هينفع تغيّر الفرع والوردية مفتوحة. اقفل الوردية الأول، وبعدها افتح وردية جديدة على الفرع الصح', 'bad');
      return;
    }
    if (S.cart && S.cart.length) {
      A.toast('الفاتورة مفتوحة — اقفل الفاتورة أو الغها الأول، وبعدها غيّر الفرع', 'bad');
      return;
    }
    const list = (S.branches || []).filter(Boolean);
    if (!list.length) { A.toast('مفيش فروع متاحة', 'bad'); return; }
    const cur = (S.user && S.user.branch) || '';
    A.modal({
      title: 'الفروع', size: 'narrow',
      body: '<div class="hint" style="margin-bottom:10px">اختار الفرع اللي انت واقف فيه. الفرع بيتحفظ على حسابك، ويفضل هو الافتراضي بعد تسجيل الخروج أو إعادة تشغيل الجهاز.</div>' +
        '<div style="display:grid;gap:8px">' +
        list.map(b =>
          '<button class="btn' + (b === cur ? ' pri' : '') + '" data-br="' + A.esc(b) + '" style="justify-content:space-between;font-size:15px;padding:12px">' +
          '<span>' + A.esc(b) + '</span>' +
          (b === cur ? '<span style="font-size:11px;opacity:.85">الفرع الحالي</span>' : '') + '</button>').join('') +
        '</div>',
      footer: '<button class="btn" data-no>إغلاق</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelectorAll('[data-br]').forEach(btn => btn.onclick = async () => {
          const b = btn.dataset.br;
          if (b === cur) { close(); return; }
          if (S.cart && S.cart.length) {
            A.toast('الفاتورة مفتوحة — اقفل الفاتورة أو الغها الأول، وبعدها غيّر الفرع', 'bad');
            return;
          }
          try {
            const r = await A.api('branch_pick', { branch: b });
            S.user.branch = r.branch;
            close();
            paintBranch();
            await A.refreshCatalog(true);
            paintItems(); paintCart();
            A.toast('الفرع بقى ' + r.branch, 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        });
      }
    });
  }

  // الكاشير اللي حسابه مش مربوط بفرع: يختار فرعه أول مرة، والاختيار بيتحفظ على حسابه
  function askBranchIfNeeded() {
    const u = S.user || {};
    if (u.branch) return;
    const list = (S.branches || []).filter(Boolean);
    if (!list.length) return;
    A.modal({
      title: 'اختار الفرع اللي انت واقف فيه', size: 'narrow',
      body: '<div class="hint" style="margin-bottom:10px">الفرع بيتحفظ على حسابك، ومش هنسألك تاني. البيع هيتسجل على الفرع ده.</div>' +
        '<div style="display:grid;gap:8px">' +
        list.map(b => '<button class="btn" data-br="' + A.esc(b) + '" style="justify-content:center;font-size:15px;padding:12px">' + A.esc(b) + '</button>').join('') +
        '</div>',
      footer: '',
      onMount: (m, close) => {
        m.querySelectorAll('[data-br]').forEach(btn => btn.onclick = async () => {
          try {
            const r = await A.api('branch_pick', { branch: btn.dataset.br });
            S.user.branch = r.branch;
            close();
            paintBranch();
            await A.refreshCatalog(true);
            paintItems();
            A.toast('تم — فرعك بقى ' + r.branch, 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        });
      }
    });
  }

  function paintSecs() {
    const host = document.getElementById('secs');
    if (!host) return;
    const secs = A.mainSections().filter(s => A.sectionItems(s.id).some(i => i.show_cashier !== false));
    const dot = s2 => s2.color ? '<i class="scdot" style="background:' + A.esc(s2.color) + '"></i>' : '';
    host.innerHTML = '<button data-s="0" class="' + (P.sec === 0 ? 'on' : '') + '">كل الأقسام</button>' +
      secs.map(s => '<button data-s="' + s.id + '" class="' + (P.sec === s.id ? 'on' : '') + '">' + dot(s) + A.esc(s.name) + '</button>').join('');
    host.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
      P.sec = Number(b.dataset.s); paintSecs(); paintItems();
    });
  }

  function filterItems() {
    const q = P.q.trim().toLowerCase();
    let list = (P.sec ? A.sectionItems(P.sec) : S.items).filter(i => i.show_cashier !== false);
    if (q) {
      list = list.filter(i =>
        (i.name || '').toLowerCase().includes(q) ||
        (i.barcode || '') === q || (i.code || '') === q ||
        (i.name || '').toLowerCase().split(' ').some(w => w.startsWith(q)));
    } else {
      list = list.filter(i => !isOut(i));
    }
    return list;
  }

  function paintItems() {
    const host = document.getElementById('items');
    if (!host) return;
    const list = filterItems().slice(0, 240);
    if (!list.length) {
      host.innerHTML = '<div class="empty" style="grid-column:1/-1">' + (P.q.trim() ? 'مفيش أصناف مطابقة' : 'مفيش أصناف متاحة في القسم ده') + '</div>';
      return;
    }
    host.innerHTML = list.map(i => {
      if (i.kind === 'service') {
        const m = A.machineName(i.machine);
        const priceTxt = i.ask_amount
          ? '<span style="font-size:12.5px;font-weight:500;color:var(--ink2)">بقيمة الفاتورة</span>'
          : (A.money(i.price) + '<small>ج.م</small>');
        const mc = A.itemColor(i);
        return '<button class="item' + (mc ? ' has-sc' : '') + '" data-id="' + i.id + '"' + (mc ? ' style="--sc:' + A.esc(mc) + '"' : '') + '>' +
          '<span class="nm">' + A.esc(i.name) + '</span>' +
          '<span class="mt"><span class="svc-badge">' + A.esc(m) + '</span>' +
          '<span class="st">خدمة</span></span>' +
          '<span class="pr">' + priceTxt + '</span></button>';
      }
      // صنف بدفعات: المتاح للبيع هو رصيد الدفعات الصالحة بس (المنتهي مش بيتحسب)
      const isBt = batchItem(i);
      const q = isBt ? Number(i.batch_valid_qty || 0) : i.qty;
      const dead = isBt && q <= 0;
      const cls = dead ? 'out' : (q <= 0 ? 'out' : (q <= (i.min_qty || 0) ? 'low' : ''));
      const stTxt = dead ? 'غير متاح' : (q <= 0 ? 'خلصان' : A.qtyText(i, q));
      const sc = A.itemColor(i);
      let thumbSrc = i.image || '';
      if (!thumbSrc) {
        const secs = (S.sections || []);
        let sec = secs.filter(x => Number(x.id) === Number(i.section_id))[0];
        let guard = 0;
        while (sec && !sec.image && sec.parent_id && guard++ < 4) {
          sec = secs.filter(x => Number(x.id) === Number(sec.parent_id))[0];
        }
        thumbSrc = (sec && sec.image) ? sec.image : '';
      }
      const thumb = thumbSrc ? '<img class="th" src="' + A.esc(thumbSrc) + '" alt="" loading="lazy">' : '';
      const ex = dead ? null : expState(i);
      // تاريخ صلاحية الدفعة بيظهر للكاشير على الكارت نفسه (مش لما يقرب ينتهي بس)
      const expTxt = (isBt && !dead) ? expDate(i) : '';
      const exBadge = i.wo_flag
        ? '<span class="badge" style="font-size:9.5px;background:var(--amb);color:#fff">مرتجع من التالف</span>'
        : (dead
          ? '<span class="badge bad" style="font-size:9.5px">غير متاح</span>'
          : (ex === 'soon' ? '<span class="badge warn" style="font-size:9.5px">قرب ينتهي</span>' : ''));
      const pieces = i.pieces || [];
      const pieceChip = pieces.length
        ? '<span class="wo piece" data-piece="' + pieces[0].id + '" data-pitem="' + i.id + '">قطعة بخصم ' + A.money(pieces[0].price) + '</span>'
        : '';
      const pend = Number(i.wo_pending || 0);
      const woBtn = (isBt && pend > 0)
        ? '<span class="wo wait">مستني موافقة</span>'
        : ((isBt && Number(i.batch_expired_qty || 0) > 0)
          ? '<span class="wo" data-wo="' + i.id + '">سجّلها تالف</span>' : '');
      const tag = (woBtn || pieceChip) ? 'div' : 'button';
      return '<' + tag + ' class="item ' + cls + (sc ? ' has-sc' : '') + (dead ? ' dead' : '') + '" data-id="' + i.id + '"' +
        (sc ? ' style="--sc:' + A.esc(sc) + '"' : '') + '>' +
        '<span class="hr">' + thumb + '<span class="nm">' + A.esc(i.name) + '</span></span>' +
        '<span class="mt">' + (i.weighed ? '<span class="kg">كيلو</span>'
          : ((exBadge || expTxt) ? '<span style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">' + (exBadge || '') +
            (expTxt ? '<span style="font-size:9.5px;color:var(--ink3);white-space:nowrap">صلاحية ' + A.esc(expTxt) + '</span>' : '') + '</span>'
            : '<span></span>')) +
        '<span class="st">' + A.esc(stTxt) + '</span></span>' +
        '<span class="pr">' + A.money(pieces.length ? pieces[0].price : i.price) + '<small>ج.م</small></span>' + pieceChip + woBtn +
        '</' + tag + '>';
    }).join('');
    host.querySelectorAll('[data-piece]').forEach(b => b.onclick = (ev) => {
      ev.stopPropagation();
      const it = A.itemById(b.dataset.pitem);
      const pc = ((it && it.pieces) || []).find(x => Number(x.id) === Number(b.dataset.piece));
      if (!it || !pc) return;
      addPiece(it, pc);
    });
    host.querySelectorAll('[data-wo]').forEach(b => b.onclick = (ev) => {
      ev.stopPropagation();
      const it = A.itemById(b.dataset.wo);
      if (it) writeOffExpired(it);
    });
    host.querySelectorAll('[data-id]').forEach(b => b.onclick = () => {
      const it = A.itemById(b.dataset.id);
      if (it) addItem(it, it.weighed ? null : 1);
    });
  }

  /* ------------------------------------------------------------ رسم السلة */
  function paintCart() {
    const host = document.getElementById('lines');
    const foot = document.getElementById('foot');
    if (!host || !foot) return;
    const cnt = document.getElementById('cnt');
    if (cnt) cnt.textContent = S.cart.length;

    if (!S.cart.length) {
      host.innerHTML = '<div class="cart-empty">الفاتورة فاضية<br><span style="font-size:11.5px">امسح باركود أو اختار صنف</span></div>';
    } else {
      host.innerHTML = S.cart.map((l, idx) => {
        const item = A.itemById(l.item_id) || { weighed: l.weighed, unit: l.unit };
        const sel = P.sel === idx;
        const qtyCell = l.service
          ? '<span class="c-svc">' + A.esc(A.machineName(l.machine)) + '</span>'
          : l.weighed
          ? '<button class="c-w" data-w="' + idx + '" type="button">' + A.qtyText(item, l.qty) + '</button>'
          : '<span class="c-q"><button data-d="' + idx + '" type="button">−</button><b>' + A.qtyText(item, l.qty) + '</b><button data-p="' + idx + '" type="button">+</button></span>';
        const extra = !sel ? '' :
          '<div class="c-extra">' +
            (l.piece_note ? '<span class="c-note">' + A.esc(l.piece_note) + '</span>' : '') +
            (l.service ? '<button class="btn ghost c-act" data-svc="' + idx + '" type="button">تعديل المبلغ</button>' : '') +
            (l.discount > 0 ? '<span class="dsc-chip">خصم ' + A.money(l.discount) + '</span>' : '') +
            (canDiscount() ? '<button class="btn ghost c-act" data-disc="' + idx + '" type="button">خصم</button>' : '') +
            (!l.service && !l.piece_id && batchItem(A.itemById(l.item_id))
              ? '<button class="btn ghost c-act c-dmg" data-flag="' + idx + '" type="button">تالف</button>' : '') +
          '</div>';
        return '<div class="cl' + (sel ? ' sel' : '') + '" data-i="' + idx + '">' +
          '<div class="c-main">' +
            '<span class="c-nm">' + A.esc(l.name) + '</span>' +
            qtyCell +
            '<span class="c-p">' + A.money(l.price) + '</span>' +
            '<span class="c-t">' + A.money(l.qty * l.price - (l.discount || 0)) + '</span>' +
            '<button class="btn-icon c-x" data-x="' + idx + '" type="button" title="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
          '</div>' + extra +
        '</div>';
      }).join('');
      if (P.sel >= S.cart.length) P.sel = S.cart.length - 1;
      host.querySelectorAll('.cl').forEach(row => {
        row.onclick = ev => {
          if (ev.target.closest('button,input')) return;
          P.sel = +row.dataset.i; paintCart();
        };
      });
      host.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
        const l = S.cart[+b.dataset.p]; l.qty = Math.round((l.qty + 1) * 1000) / 1000; paintCart();
      });
      host.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
        const i = +b.dataset.d, l = S.cart[i];
        l.qty = Math.round((l.qty - 1) * 1000) / 1000;
        if (l.qty <= 0.0001) S.cart.splice(i, 1);
        paintCart(); paintItems();
      });
      host.querySelectorAll('[data-x]').forEach(b => b.onclick = () => {
        S.cart.splice(+b.dataset.x, 1); paintCart(); paintItems();
      });
      // الكاشير بيبلّغ عن قطعة تالفة — بتروح للمدير ومش بيتحدد لها سعر من الكاشير
      host.querySelectorAll('[data-flag]').forEach(b => b.onclick = async () => {
        const i = +b.dataset.flag, l = S.cart[i];
        if (canDamageDiscount()) {
          const it = A.itemById(l.item_id) || { price: l.price, name: l.name };
          A.modal({
            title: 'خصم قطعة تالفة — ' + it.name, size: 'narrow',
            body: '<div class="fld"><label>سعر القطعة بعد الخصم (ج.م)</label>' +
              '<input type="text" inputmode="decimal" id="ds-price" value="" placeholder="0" style="font-size:20px;text-align:center"></div>' +
              '<div class="fld" style="margin-top:10px"><label>الملاحظة (بتظهر للعميل والكاشير)</label>' +
              '<input type="text" id="ds-note" placeholder="مثال: شرخ بسيط، قابلة للبيع" style="font-size:15px"></div>' +
              '<div class="hint">السعر ده على القطعة دي بس، ومش بيغير سعر الصنف ولا باقي الدفعة. عندك صلاحية «خصم التالف».</div>',
            footer: '<button class="btn pri" data-ok>خصم وإضافة القطعة</button><button class="btn" data-no>إلغاء</button>',
            onMount: (m, close) => {
              m.querySelector('[data-no]').onclick = close;
              m.querySelector('[data-ok]').onclick = async () => {
                try {
                  const r = await A.api('damage_self', { item_id: l.item_id, price: A.parseNum(m.querySelector('#ds-price').value), note: m.querySelector('#ds-note').value });
                  close();
                  l.qty = Math.round((l.qty - 1) * 1000) / 1000;
                  if (l.qty <= 0.0001) S.cart.splice(i, 1);
                  await A.refreshCatalog(true);
                  const fresh = A.itemById(l.item_id);
                  const pc = ((fresh && fresh.pieces) || []).find(x => x.barcode === r.barcode) || { price: r.price, note: m.querySelector('#ds-note') ? m.querySelector('#ds-note').value : '' };
                  addPiece(fresh || it, pc);
                } catch (e) { A.toast(e.message, 'bad'); }
              };
            }
          });
          return;
        }
        try {
          const r = await A.api('writeoff_request', { item_id: l.item_id, qty: 1 });
          if (r.qty > 0) {
            l.qty = Math.round((l.qty - 1) * 1000) / 1000;
            if (l.qty <= 0.0001) S.cart.splice(i, 1);
            A.toast('القطعة اتحجزت للمدير — مستنية موافقة', 'ok');
            await A.refreshCatalog(true);
            paintCart(); paintItems();
          } else {
            A.toast('مفيش دفعة متاحة للحجز على الصنف ده', 'bad');
          }
        } catch (e) { A.toast(e.message, 'bad'); }
      });
      host.querySelectorAll('[data-svc]').forEach(b => b.onclick = () => {
        const i = +b.dataset.svc, l = S.cart[i];
        const item = A.itemById(l.item_id) || { name: l.name, machine: l.machine, ask_amount: true };
        amountDialog(item, v => { l.price = Math.round(v * 100) / 100; paintCart(); });
      });
      host.querySelectorAll('[data-disc]').forEach(b => b.onclick = () => {
        const i = +b.dataset.disc, l = S.cart[i];
        lineDiscDialog(l, v => { l.discount = v; paintCart(); });
      });
      host.querySelectorAll('[data-w]').forEach(b => b.onclick = () => {
        const i = +b.dataset.w, l = S.cart[i];
        const item = A.itemById(l.item_id) || { name: l.name, price: l.price, weighed: true };
        weightDialog(item, w => { l.qty = w; paintCart(); });
      });
    }

    const sub = cartTotal();
    const gross = cartGross();
    const lineDisc = cartLineDisc();
    const svcTotal = cartSvcTotal();
    const st0 = A.S.settings || {};
    const pointValue = Number(st0.point_value || 0.05);
    const pointsValue = Math.round(P.redeem * pointValue * 100) / 100;
    const total = Math.max(0, sub - P.discount - pointsValue);
    if (!P.touched) {
      P.pay.methods = {};
      const cc = A.cashMethod().code;
      P.pay.methods[cc] = Math.round(total * 100) / 100;
    }
    const paid = paySum(P.pay);
    const change = Math.max(0, paid - total);
    const rest = Math.max(0, total - paid);

    foot.innerHTML =
      '<div class="custline">' +
      '<input type="text" id="phone" inputmode="tel" placeholder="رقم موبايل العميل (اختياري)" value="' + A.esc(P.phone) + '">' +
      '</div>' +
      '<div id="loyal-box">' + loyalBox() + '</div>' +
      '<div class="money-ladder">' +
      '<div class="ml"><span>الإجمالي قبل الخصم</span><b>' + A.money(gross) + '</b></div>' +
      (lineDisc > 0 ? '<div class="ml"><span>خصم الأصناف</span><b class="neg">-' + A.money(lineDisc) + '</b></div>' : '') +
      (canDiscount()
        ? '<div class="disc-line"><label>خصم الفاتورة</label><input type="text" inputmode="decimal" id="disc" value="' + (P.discount ? P.discount.toFixed(2) : '') + '" placeholder="0.00">' +
        (P.discount > 0 ? '<button class="btn ghost" id="disc-x" style="padding:4px 8px;font-size:11.5px">إلغاء</button>' : '') + '</div>'
        : (P.discount > 0 ? '<div class="ml"><span>خصم الفاتورة</span><b class="neg">-' + A.money(P.discount) + '</b></div>' : '')) +
      (pointsValue > 0 ? '<div class="ml"><span>خصم نقاط الولاء (' + P.redeem + ' نقطة)</span><b class="neg">-' + A.money(pointsValue) + '</b></div>' : '') +
      '</div>' +
      (svcTotal > 0 ? '<div class="ml"><span>منها خدمات مدفوعات (على حساب المكنة)</span><b>' + A.money(svcTotal) + '</b></div>' : '') +
      '<div class="tot big"><span>الصافي المطلوب</span><b>' + A.money(total) + '</b></div>' +
      (svcTotal > 0 ? '<div class="hint" style="margin:-2px 0 6px">مبلغ خدمات المدفوعات جزء من حساب العميل، بس بيتحصّل ويتقفل على المكنة — مش مبيعات ولا أرباح.</div>' : '') +
      '<div class="tot"><span>المدفوع</span><b id="paid-now">' + A.money(paid) + '</b></div>' +
      '<div class="pays">' +
      A.payMethods().map(m => payField(m.code, m.name)).join('') +
      '</div>' +
      '<div data-sum>' + sumBox(rest, change) + '</div>' +
      '<button class="btn pri lg" id="btn-pay" style="width:100%;justify-content:center;margin-top:9px"' + (S.cart.length ? '' : ' disabled') + '>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m4 12 5 5L20 6"/></svg> إتمام البيع · F9</button>';

    const phoneEl = foot.querySelector('#phone');
    phoneEl.oninput = e => {
      P.phone = e.target.value;
      if (P.redeem) { P.redeem = 0; }
      clearTimeout(P._pt);
      const v = P.phone.trim();
      if (v.length < 6) { P.cust = null; const box = foot.querySelector('#loyal-box'); if (box) box.innerHTML = ''; return; }
      P._pt = setTimeout(() => lookupCustomer(v), 450);
    };
    const discEl = foot.querySelector('#disc');
    if (discEl) {
      discEl.onchange = e => { P.discount = A.parseNum(e.target.value); P.touched = false; paintCart(); };
      discEl.onkeydown = e => { if (e.key === 'Enter') { P.discount = A.parseNum(e.target.value); P.touched = false; paintCart(); } };
    }
    const dx = foot.querySelector('#disc-x');
    if (dx) dx.onclick = () => { P.discount = 0; paintCart(); };
    foot.querySelectorAll('[data-pay]').forEach(inp => {
      inp.oninput = () => {
        P.touched = true;
        const key = inp.dataset.pay;
        P.pay.methods = P.pay.methods || {};
        P.pay.methods[key] = A.parseNum(inp.value);
        const paid2 = paySum(P.pay);
        const ch = Math.max(0, paid2 - total);
        const rs = Math.max(0, total - paid2);
        // تحديث الأرقام بدون إعادة رسم الحقل نفسه (حفاظاً على المؤشر)
        const box = foot.querySelector('[data-sum]');
        if (box) { box.innerHTML = sumBox(rs, ch); }
        const pn = foot.querySelector('#paid-now');
        if (pn) { pn.textContent = A.money(paid2); }
      };
      inp.onfocus = () => { if (!P.touched) { inp.value = ''; } inp.select && inp.select(); };
    });
    foot.querySelector('#btn-pay').onclick = completeSale;
  }

  function loyalBox() {
    if (!P.cust) return '';
    const st = A.S.settings || {};
    const pv = Number(st.point_value || 0.05);
    const val = Math.round(P.cust.points * pv * 100) / 100;
    if (P.redeem > 0) {
      return '<div class="loyal on"><span>العميل: <b>' + A.esc(P.cust.phone) + '</b> — مستخدم ' + P.redeem + ' نقطة</span>' +
        '<button type="button" id="loyal-cancel">إلغاء النقاط</button></div>';
    }
    if (P.cust.points <= 0) {
      return '<div class="loyal"><span>العميل مسجل — مفيش نقاط لسه</span></div>';
    }
    if (!canRedeem()) {
      return '<div class="loyal"><span>عندك <b>' + P.cust.points + '</b> نقطة تساوي <b>' + A.money(val) + ' ج.م</b> — استبدال النقاط محتاج صلاحية من صاحب النشاط</span></div>';
    }
    const maxPct = Number(st.loyalty_max_pct || 100);
    return '<div class="loyal"><span>عندك <b>' + P.cust.points + '</b> نقطة تساوي <b>' + A.money(val) + ' ج.م</b> — تحب تستخدمها؟</span>' +
      (maxPct > 0 && maxPct < 100 ? '<span class="sub" style="font-size:11px;color:var(--ink3)">النقاط تغطي لحد ' + maxPct + '٪ من الفاتورة</span>' : '') +
      '<button type="button" id="loyal-use">استخدم النقاط</button>' +
      '<button type="button" id="loyal-gift">استبدال بمنتج</button></div>';
  }

  async function lookupCustomer(phone) {
    try {
      const r = await A.api('customer_lookup', { phone: phone });
      if (!r.customer) { P.cust = null; }
      else { P.cust = { phone: r.customer.phone, points: r.points, value: r.value, name: r.customer.name }; }
      const box = document.getElementById('loyal-box');
      if (box) {
        box.innerHTML = loyalBox();
        const use = box.querySelector('#loyal-use');
        if (use) use.onclick = () => { P.redeem = P.cust.points; paintCart(); };
        const cancel = box.querySelector('#loyal-cancel');
        if (cancel) cancel.onclick = () => { P.redeem = 0; paintCart(); };
        const gift = box.querySelector('#loyal-gift');
        if (gift) gift.onclick = () => redeemDialog();
      }
    } catch (e) { /* تجاهل */ }
  }

  function sumBox(rest, change) {
    let h = '';
    if (change > 0.009) {
      h += '<div class="change-big"><span>الباقي للعميل</span><b>' + A.money(change) + '<small>ج.م</small></b></div>';
    }
    if (rest > 0.009) {
      h += '<div class="tot" style="color:var(--amb)"><span>المتبقي على العميل</span><b style="color:var(--amb)">' + A.money(rest) + '</b></div>';
    }
    return h;
  }

  function payVal(k) {
    return (P.pay.methods || {})[k] || 0;
  }
  function payField(k, label) {
    const v = payVal(k) ? payVal(k).toFixed(2) : '';
    return '<label class="pay' + (payVal(k) > 0 ? ' on' : '') + '"><span>' + label + '</span>' +
      '<input type="text" inputmode="decimal" data-pay="' + k + '" value="' + v + '" placeholder="0"></label>';
  }

  /* -------------------------------------------------------------- إتمام البيع */
  async function completeSale() {
    if (!S.cart.length) return;
    const sub = cartTotal();
    const gross = cartGross();
    const lineDisc = cartLineDisc();
    const st0 = A.S.settings || {};
    const pointValue = Number(st0.point_value || 0.05);
    const pointsValue = Math.round(P.redeem * pointValue * 100) / 100;
    const total = Math.max(0, sub - P.discount - pointsValue);
    const paid = paySum(P.pay);
    if (paid + 0.009 < total) { A.toast('المبلغ المدفوع أقل من المطلوب', 'bad'); return; }
    const btn = document.getElementById('btn-pay');
    if (btn) btn.disabled = true;

    const uuid = 'sale-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
    const payload = {
      uuid: uuid,
      lines: S.cart.map(l => ({ item_id: l.item_id, qty: l.qty, price: l.price, client_price: l.piece_id ? 0 : l.price, discount: l.discount || 0, unit_id: l.unitId || 0, reward_id: l.rewardId || 0, piece_id: l.piece_id || 0 })),
      discount: P.discount,
      payments: Object.assign({}, P.pay.methods || {}),
      points_used: P.redeem || 0,
      phone: P.phone,
      device: A.deviceName()
    };

    try {
      const r = await A.api('sale', payload);
      if (r && r.held) {
        if (btn) btn.disabled = false;
        A.toast('الفاتورة اتحجزت للمراجعة: ' + (r.reason || 'سعر متغير'), 'bad');
        return;
      }
      if (r && r.dropped && r.dropped.length) {
        A.toast('اتشال من الفاتورة (مفيش دفعة صالحة): ' + r.dropped.map(x => x.name).join('، '), 'bad');
      }
      afterSale(r.invoice, r.services);
    } catch (e) {
      if (e.status === 409 && e.data && e.data.shortages) {
        const names = e.data.shortages.map(s => s.name + ' (المتاح ' + A.qtyText(A.itemById(s.item_id) || {}, s.available) + ')').join('، ');
        if (btn) btn.disabled = false;
        A.confirmBox('الرصيد غير كافي', 'الأصناف دي رصيدها أقل من المطلوب:<br><b>' + A.esc(names) + '</b><br><br>تحب تكمّل البيع؟ الرصيد هيبقى سالب.',
          'كمّل البيع', async () => {
            try { const r2 = await A.api('sale', Object.assign({}, payload, { force: true })); afterSale(r2.invoice, r2.services); }
            catch (e2) { A.toast(e2.message, 'bad'); }
          });
        return;
      }
      if (e.status === 0) {
        // أوفلاين: تُحفظ على الجهاز وتُزامن لما الاتصال يرجع
        payload.offline_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
        payload.total = total;
        A.queueAdd(payload);
        S.cart = [];
        P.pay = emptyPay(); P.touched = false; P.discount = 0; P.phone = '';
        paintCart(); paintItems(); A.renderPending();
        A.toast('مفيش اتصال — الفاتورة اتحفظت على الجهاز وهتترحّل تلقائي', 'bad');
        return;
      }
      A.toast(e.message, 'bad');
      if (btn) btn.disabled = false;
    }
  }

  function svcReceiptHTML(svcs, total) {
    const st = S.settings || {};
    const rows = (svcs || []).map(x =>
      '<tr><td>' + A.esc(x.name) + '<div style="font-size:10px;color:var(--ink2)">' + A.esc(x.machine_name) + '</div></td>' +
      '<td class="r">' + A.money(x.collected) + '</td></tr>').join('');
    return '<div class="receipt"><div class="rc"><h4>' + A.esc(st.store_name || S.store.name) + '</h4>' +
      '<div style="font-size:11px">' + A.esc(st.branch || S.store.branch) + '</div></div>' +
      '<div class="sep"></div>' +
      '<div style="font-size:11.5px">إيصال خدمات مدفوعات · ' + A.fmtDT(new Date().toISOString().slice(0, 19).replace('T', ' ')) + '</div>' +
      '<div class="sep"></div><table>' + rows + '</table><div class="sep"></div>' +
      '<table><tr><td class="big">إجمالي التحصيل</td><td class="r big">' + A.money(total) + '</td></tr></table>' +
      '<div class="sep"></div><div class="rc" style="font-size:11px">بيتحصّل على حساب خدمة الدفع — مش مبيعات ولا أرباح.</div></div>';
  }

  function afterSale(inv, svcs) {
    if (!inv) {
      const tot = (svcs || []).reduce((a, x) => a + Number(x.collected || 0), 0);
      S.cart = [];
      P.pay = emptyPay(); P.touched = false; P.discount = 0; P.phone = ''; P.redeem = 0; P.cust = null;
      paintCart(); paintItems(); A.refreshCatalog(true);
      A.modal({
        title: 'تحصيل خدمات مدفوعات', size: 'narrow', body: svcReceiptHTML(svcs, tot),
        footer: '<button class="btn pri" data-print>طباعة</button><button class="btn" data-no>إغلاق</button>',
        onMount: (el, close) => {
          el.querySelector('[data-print]').onclick = () => window.print();
          el.querySelector('[data-no]').onclick = close;
        }
      });
      const s2 = document.getElementById('scan');
      if (s2) s2.focus();
      return;
    }
    S.cart = [];
    P.pay = emptyPay(); P.touched = false; P.discount = 0; P.phone = ''; P.redeem = 0; P.cust = null;
    paintCart(); paintItems();
    A.refreshCatalog(true);
    // بيفضل على شاشة الكاشير: الإيصال في شريط جانبى، والماسح جاهز للعميل اللي بعده
    lastSale = inv;
    paintLast();
    receiptModal(inv, autoPrintOn());
    const s = document.getElementById('scan');
    if (s) s.focus();
  }

  /* ------------------------------------------ شريط آخر فاتورة على الكاشير */
  function paintLast() {
    const bar = document.getElementById('lastbar');
    if (!bar) return;
    if (!lastSale) { bar.hidden = true; bar.innerHTML = ''; return; }
    const inv = lastSale;
    bar.hidden = false;
    bar.innerHTML =
      '<div class="lb-t"><b>تم البيع</b>' +
      '<span>فاتورة <b>' + A.esc(String(inv.no || '')) + '</b> · ' + A.money(inv.total) + '</span></div>' +
      '<div class="lb-b">' +
      '<button class="btn" type="button" data-view>الإيصال</button>' +
      '<button class="btn pri" type="button" data-print>طباعة</button>' +
      '<button class="btn-icon" type="button" data-x title="إخفاء"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
      '</div>';
    bar.querySelector('[data-view]').onclick = () => receiptModal(inv);
    bar.querySelector('[data-print]').onclick = () => receiptModal(inv, true);
    bar.querySelector('[data-x]').onclick = () => {
      lastSale = null; paintLast();
      const s = document.getElementById('scan'); if (s) s.focus();
    };
  }

  /* ---------------------------------------------------------------- الإيصال */
  function receiptHTML(inv) {
    const st = S.settings || {};
    const E = A.esc, M = A.money;
    const pays = inv.payments || {};
    const svcTotal = Math.round(Number(inv.service_total || 0) * 100) / 100;
    const rcGross = Math.round((inv.lines || []).reduce((a, l) => a + l.qty * l.price, 0) * 100) / 100;
    const rcLineDisc = Math.round((inv.lines || []).reduce((a, l) => a + (l.discount || 0), 0) * 100) / 100;
    const rcPaid = Math.round((Object.keys(pays).reduce((a, k) => a + (pays[k] || 0), 0) + svcTotal) * 100) / 100;
    const rcGrand = Math.round((Number(inv.total || 0) + svcTotal) * 100) / 100;

    const rows = (inv.lines || []).map(l =>
      '<div class="rc-irow">' +
        '<span class="rc-nm">' + E(l.name) + '</span>' +
        '<span class="rc-q">' + (Math.round((Number(l.qty) || 0) * 1000) / 1000) + '</span>' +
        '<span class="rc-p">' + M(l.price) + '</span>' +
        '<span class="rc-t">' + M(l.total) + '</span>' +
      '</div>').join('');

    const trow = (k, v, cls) => '<div class="rc-trow' + (cls ? ' ' + cls : '') + '">' +
      '<span class="rc-lbl">' + k + '</span><span class="rc-val">' + v + '</span></div>';
    const payRows = Object.keys(pays).filter(k => pays[k] > 0)
      .map(k => trow(E(A.payMethodName(k)), M(pays[k]))).join('');

    return '<div class="receipt" id="receipt-print">' +
      '<div class="rc-head"><h4>' + E(st.store_name || S.store.name) + '</h4>' +
        '<div class="rc-sub">' + E((inv && inv.branch) || st.branch || S.store.branch) + '</div>' +
        (st.phone ? '<div class="rc-sub">' + E(st.phone) + '</div>' : '') +
      '</div>' +
      '<div class="rc-title">فاتورة مبيعات</div>' +
      '<div class="rc-line"><span>رقم الفاتورة</span><b>' + E(inv.no) + '</b></div>' +
      '<div class="rc-line"><span>الوقت</span><b>' + A.fmtDT(inv.created_at) + '</b></div>' +
      '<div class="rc-line"><span>الكاشير</span><b>' + E(inv.cashier || '') + '</b></div>' +
      (inv.customer_phone ? '<div class="rc-line"><span>العميل</span><b>' + E(inv.customer_phone) + '</b></div>' : '') +
      '<div class="rc-items">' +
        '<div class="rc-ihead"><span class="rc-nm">الصنف</span><span class="rc-q">كمية</span>' +
        '<span class="rc-p">سعر</span><span class="rc-t">إجمالي</span></div>' + rows +
      '</div>' +
      '<div class="rc-tot">' +
        trow('الإجمالي', M(rcGross)) +
        (rcLineDisc > 0 ? trow('خصم الأصناف', '-' + M(rcLineDisc)) : '') +
        (inv.discount > 0 ? trow('خصم الفاتورة', '-' + M(inv.discount)) : '') +
        (Number(inv.points_used || 0) > 0
          ? trow('خصم نقاط الولاء', '-' + M(Math.round(Number(inv.points_used) * Number(st.point_value || 0.05) * 100) / 100))
          : '') +
        (svcTotal > 0 ? trow('خدمات مدفوعات', M(svcTotal)) : '') +
        trow('الصافي', M(rcGrand), 'grand') +
        trow('المدفوع', M(rcPaid)) +
        (inv.change_due > 0 ? trow('الباقي', M(inv.change_due)) : '') +
      '</div>' +
      (payRows ? '<div class="rc-tot">' + payRows + '</div>' : '') +
      '<div class="rc-foot">' + E(st.receipt_footer || 'شكراً لتعاملكم معانا') + '</div>' +
    '</div>';
  }

  // الطباعة التلقائية بعد البيع — شغالة إلا لو اتقفلت من الإعدادات
  function autoPrintOn() {
    const st = S.settings || {};
    return String(st.auto_print == null ? '1' : st.auto_print) !== '0';
  }

  // إعادة طباعة آخر فاتورة على نفس الطابعة من غير ما تفتح نافذة تفضل مفتوحة
  function reprintLast() {
    if (!lastSale) {
      A.toast('مفيش فاتورة لسه — اطبع بعد أول بيع', 'bad');
      return;
    }
    receiptModal(lastSale, true);
  }

  function receiptModal(inv, autoPrint) {
    const m = A.modal({
      title: 'فاتورة رقم ' + inv.no, size: 'narrow',
      body: receiptHTML(inv),
      footer: '<button class="btn pri" data-print><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 17h12v4H6z"/></svg> طباعة</button>' +
        '<button class="btn" data-no>إغلاق</button>',
      onMount: (el, close) => {
        el.querySelector('[data-print]').onclick = () => window.print();
        el.querySelector('[data-no]').onclick = close;
      },
      onClose: () => { const sc = document.getElementById('scan'); if (sc) sc.focus(); }
    });
    if (autoPrint) {
      // بعد الطباعة الإيصال بيتقفل وبيرجع التركيز على الماسح
      const done = () => { try { m.close(); } catch (e) { } const s = document.getElementById('scan'); if (s) s.focus(); };
      window.addEventListener('afterprint', done, { once: true });
      setTimeout(() => { window.print(); }, 80);
    }
  }

  /* ------------------------------------------------------------- اختصارات */
  function priceDialog(l, cb) {
    A.modal({
      title: 'تعديل السعر — ' + l.name, size: 'narrow',
      body: '<div class="fld"><label>السعر الجديد للوحدة (ج.م)</label>' +
        '<input type="text" inputmode="decimal" id="pr" value="' + (Number(l.price) || 0) + '" style="font-size:24px;text-align:center;padding:14px"></div>' +
        '<div class="hint">السعر ده على السطر ده بس — مش بيغيّر سعر الصنف في المخزن.</div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const inp = el.querySelector('#pr');
        inp.focus(); inp.select();
        el.querySelector('[data-no]').onclick = close;
        const ok = () => {
          const v = A.parseNum(inp.value);
          if (!(v >= 0)) { A.toast('اكتب سعر صحيح', 'bad'); return; }
          close(); cb(v);
        };
        el.querySelector('[data-ok]').onclick = ok;
        inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
      }
    });
  }
  function selLine() {
    if (!S.cart.length) return null;
    if (P.sel < 0 || P.sel >= S.cart.length) P.sel = S.cart.length - 1;
    return S.cart[P.sel];
  }
  function moveSel(d) {
    if (!S.cart.length) return;
    if (P.sel < 0) P.sel = S.cart.length - 1;
    P.sel = Math.min(S.cart.length - 1, Math.max(0, P.sel + d));
    paintCart();
    const row = document.querySelector('#lines .cl.sel');
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  }
  function bumpQty(d) {
    const l = selLine(); if (!l) return;
    if (l.service) { A.toast('السطر ده خدمة مدفوعات — عدّل المبلغ بـ F4', 'bad'); return; }
    const step = l.weighed ? 0.05 : 1;
    l.qty = Math.round((l.qty + d * step) * 1000) / 1000;
    if (l.qty <= 0.0001) { S.cart.splice(P.sel, 1); if (P.sel >= S.cart.length) P.sel = S.cart.length - 1; }
    paintCart(); paintItems();
  }
  function dropSel() {
    if (P.sel < 0 || P.sel >= S.cart.length) return;
    S.cart.splice(P.sel, 1);
    if (P.sel >= S.cart.length) P.sel = S.cart.length - 1;
    paintCart(); paintItems();
  }
  function editSelPrice() {
    const l = selLine(); if (!l) return;
    if (!canDiscount()) { A.toast('تعديل السعر محتاج صلاحية — كلّم المدير', 'bad'); return; }
    priceDialog(l, v => { l.price = Math.round(v * 100) / 100; paintCart(); });
  }

  document.addEventListener('keydown', e => {
    if (S.view !== 'pos') return;
    // لو فيه نافذة مفتوحة (دفع/خصم/تعديل) مفاتيح الشاشة متشتغلش — النافذة هي اللي تتصرف
    if (document.querySelector('#modal-host .mask')) return;
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    // مفاتيح الوظائف شغالة دايماً
    if (e.key === 'F9') { e.preventDefault(); completeSale(); return; }
    if (e.key === 'F2' || e.key === 'F3') { e.preventDefault(); const s = document.getElementById('scan'); if (s) { s.focus(); s.select(); } return; }
    if (e.key === 'F8') { e.preventDefault(); reprintLast(); return; }
    if (e.key === 'F4') { e.preventDefault(); editSelPrice(); return; }
    if (e.key === 'Escape') {
      const s = document.getElementById('scan');
      if (s && s.value) { s.value = ''; P.q = ''; paintItems(); }
      else { P.sel = -1; paintCart(); }
      return;
    }
    if (typing) return;
    // التنقل والتعديل بالكيبورد
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-1); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); bumpQty(1); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); bumpQty(-1); return; }
    if (e.key === 'Delete') { e.preventDefault(); dropSel(); return; }
  });

  S.onCatalog = function () {
    if (S.view !== 'pos') return;
    paintBranch();
    paintItems();
    paintCart();
  };

  A.views.pos = render;
  A.receiptHTML = receiptHTML;
  A.receiptModal = receiptModal;
  A.parseScale = parseScale;
})();
