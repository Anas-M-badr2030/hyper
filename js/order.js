/* ==========================================================================
   تطبيق طلبات العملاء — هايبر ابن الوليد
   ========================================================================== */
(function () {
  'use strict';

  const CUST_KEY = 'hyper_order_cust';
  const LAST_KEY = 'hyper_order_last';
  const THEME_KEY = 'hyper_order_theme';

  const S = {
    data: null,
    home: null,
    mode: 'home',
    cart: {},          // { itemId: qty }
    sec: 0,
    q: '',
    sheet: null,
    lastOrder: safeParse(localStorage.getItem(LAST_KEY)) || null,
    tracking: 0
  };

  /* ---------------------------------------------------------------- أدوات */
  function safeParse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function arDigits(s) { return String(s).replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)); }
  function num(v) {
    const n = parseFloat(arDigits(String(v == null ? '' : v)).replace(/[^\d.\-]/g, ''));
    return isNaN(n) ? 0 : n;
  }
  const money = n => (Math.round((num(n) + Number.EPSILON) * 100) / 100)
    .toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function qtyText(item, q) {
    q = num(q);
    if (item && item.weighed) {
      const g = Math.round(q * 1000);
      return g >= 1000 ? (g / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' كجم' : g + ' جم';
    }
    return (Math.round(q * 1000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
  }
  function toast(msg, type) {
    const host = document.getElementById('toast-host');
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = '.25s'; }, 2400);
    setTimeout(() => el.remove(), 2800);
  }
  async function api(action, payload) {
    const res = await fetch('api.php?action=' + encodeURIComponent(action), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ action: action }, payload || {}))
    });
    const txt = await res.text();
    let j = null;
    try { j = JSON.parse(txt); } catch (e) { }
    if (!j) throw new Error('حصلت مشكلة في الاتصال، جرّب تاني');
    if (j.ok === false) throw new Error(j.error || j.message || 'حصل خطأ');
    return j.data || j;
  }

  /* --------------------------------------------------------------- الثيم */
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(THEME_KEY, t);
  }
  applyTheme(localStorage.getItem(THEME_KEY) || 'light');

  /* ------------------------------------------------------------- الكتالوج */
  const ICON = {
    dairy: '<path d="M8 3h8l1 4v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V7z"/><path d="M8 7h8"/><path d="M11 12h2"/>',
    veg: '<path d="M12 21c0-6 3-10 8-11-1 7-4 10-8 11z"/><path d="M12 21C12 15 9 11 4 10c1 7 4 10 8 11z"/>',
    meat: '<path d="M6 6c4-3 9-2 11 2s0 9-4 10-9-2-9-6z"/><circle cx="10.5" cy="10.5" r="1.6"/>',
    drink: '<path d="M7 3h10l-1.5 7.5a4 4 0 0 1-7 0z"/><path d="M12 14.5V21"/><path d="M9 21h6"/>',
    bakery: '<path d="M4 12c0-3 3-6 8-6s8 3 8 6-3 5-8 5-8-2-8-5z"/><path d="M9 8.5v7M15 8.5v7"/>',
    clean: '<path d="M9 3h5l1 6H8z"/><path d="M8 9h7v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z"/><path d="M11 13h1"/>',
    basket: '<path d="M4 9h16l-1.6 9.2a2 2 0 0 1-2 1.8H7.6a2 2 0 0 1-2-1.8z"/><path d="M9 9 12 4l3 5"/>',
    box: '<path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5z"/><path d="M4 8.5 12 13l8-4.5"/><path d="M12 13v7"/>'
  };
  function iconKey(name) {
    const n = String(name || '');
    if (/لبن|جبن|زبدة|قشطة|زبادي/.test(n)) return 'dairy';
    if (/خضر|فاكه|بقال|حبوب|تمر|مكسرات/.test(n)) return 'veg';
    if (/لحوم|دواجن|فراخ|سمك|مصنع/.test(n)) return 'meat';
    if (/مشروب|عصير|مياه|غازي|شاي|قهوة/.test(n)) return 'drink';
    if (/مخبوز|خبز|كيك|حلويات/.test(n)) return 'bakery';
    if (/منظف|عناية|صابون|ورق/.test(n)) return 'clean';
    if (/بقالة|سوبر|هايبر/.test(n)) return 'basket';
    return 'box';
  }
  const PALETTE = ['#0d3b2e', '#1c7d60', '#2b6cb0', '#8a5a00', '#7a3f8f', '#b03a2e', '#1f6f8b', '#4a6b1f'];
  function secTint(name, color) {
    if (color && /^#[0-9a-f]{3,8}$/i.test(color)) return color;
    let h = 0;
    for (let i = 0; i < String(name).length; i++) h = (h * 31 + String(name).charCodeAt(i)) % 9973;
    return PALETTE[h % PALETTE.length];
  }
  function svg(key, cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + (ICON[key] || ICON.box) + '</svg>';
  }
  function skeleton() {
    document.getElementById('view').innerHTML =
      '<div class="sk-hero sk"></div>' +
      '<div class="sk-row"><div class="sk-card sk"></div><div class="sk-card sk"></div></div>' +
      '<div class="sk-grid">' + Array(8).fill('<div class="sk-tile sk"></div>').join('') + '</div>' +
      '<div class="sk-row"><div class="sk-prod sk"></div><div class="sk-prod sk"></div></div>';
  }

  async function boot() {
    skeleton();
    let home = null, cat = null;
    try {
      const both = await Promise.all([api('order_home', {}), api('order_catalog', {})]);
      home = both[0]; cat = both[1];
    } catch (e) {
      try { cat = await api('order_catalog', {}); } catch (e2) {
        document.getElementById('view').innerHTML = '<div class="empty">مش قادرين نوصل للمتجر دلوقتي — جرّب تحدّث الصفحة.</div>';
        return;
      }
    }
    S.data = cat || { items: [], sections: [], store: {} };
    S.home = home || { store: S.data.store, offers: [], sections: S.data.sections, best: [], fresh: [] };
    const st = S.data.store || S.home.store || {};
    document.getElementById('store-name').textContent = st.name || 'هايبر ابن الوليد';
    document.getElementById('store-sub').textContent = (st.branch || '') + ' · اطلب أونلاين';
    document.title = (st.name || 'هايبر ابن الوليد') + ' — اطلب أونلاين';
    S.mode = 'home';
    paintHome();
    paintBar();
    wireTop();
    showLastOrderBanner();
  }

  function wireTop() {
    const q = document.getElementById('q');
    q.addEventListener('input', e => {
      S.q = e.target.value.trim().toLowerCase();
      if (S.q) { S.mode = 'search'; paintSearch(); }
      else { S.mode = 'home'; paintHome(); }
    });
    document.getElementById('btn-theme').onclick = () => {
      applyTheme((localStorage.getItem(THEME_KEY) || 'light') === 'dark' ? 'light' : 'dark');
    };
    document.getElementById('btn-cart').onclick = openCart;
    const sup = document.getElementById('btn-support');
    if (sup) sup.onclick = openSupport;
    document.getElementById('bar-go').onclick = openCart;
  }

  /* ------------------------------------------------------------ الأقسام */
  function sectionById(id) { return (S.data.sections || []).find(s => s.id === Number(id)); }
  function topSectionOf(secId) {
    let s = sectionById(secId), guard = 0;
    while (s && s.parent_id && guard++ < 6) {
      const p = sectionById(s.parent_id);
      if (!p) break;
      s = p;
    }
    return s;
  }
  function visibleItems() {
    let list = (S.data.items || []).slice();
    if (S.q) list = list.filter(i => (i.name || '').toLowerCase().includes(S.q));
    return list;
  }
  function topSections() {
    const tops = [], seen = {}, names = {};
    (S.data.sections || []).forEach(sc => {
      const top = topSectionOf(sc.id) || sc;
      const key = String(top.name || '').trim();
      if (seen[top.id] || names[key]) { return; }
      seen[top.id] = true; names[key] = true; tops.push(top);
    });
    return tops;
  }
  function sectionCount(secId) {
    const info = (S.home.sections || []).find(s => s.id === Number(secId));
    if (info && info.count) return info.count;
    const ids = {};
    const collect = id => { ids[id] = true; (S.data.sections || []).filter(s => s.parent_id === id).forEach(s => collect(s.id)); };
    collect(Number(secId));
    return (S.data.items || []).filter(i => ids[i.section_id]).length;
  }
  function itemsIn(secId) {
    const list = visibleItems();
    if (!secId) return list;
    const ids = {};
    const collect = id => { ids[id] = true; (S.data.sections || []).filter(s => s.parent_id === id).forEach(s => collect(s.id)); };
    collect(Number(secId));
    return list.filter(i => ids[i.section_id]);
  }

  /* -------------------------------------------------------- الصفحة الرئيسية */
  function paintHome() {
    S.mode = 'home';
    const view = document.getElementById('view');
    const h = S.home || {};
    const st = h.store || {};
    const minOrder = num(h.min_order), fee = num(h.delivery_fee);
    const chips = [];
    if (minOrder > 0) chips.push('<span class="chip-info">أقل طلب ' + money(minOrder) + ' ج.م</span>');
    if (fee > 0) chips.push('<span class="chip-info">توصيل ' + money(fee) + ' ج.م</span>');
    if (h.open === false) chips.push('<span class="chip-info off">استقبال الطلبات مقفول دلوقتي</span>');

    let html = '<section class="hero">' +
      '<div class="hero-t">' + esc(st.branch || 'الفرع الرئيسي') + '</div>' +
      '<div class="hero-s">' + esc(h.greeting || 'اطلب من البيت، وإحنا نوصّلك أو تستلم من الفرع') + '</div>' +
      (chips.length ? '<div class="hero-chips">' + chips.join('') + '</div>' : '') +
      '</section>';

    const banners = (h.banners || []);
    const bnHtml = bn => '<button class="bn bn-wide" type="button" data-bn="' + bn.id + '">' +
      '<img src="' + esc(bn.image) + '" alt="' + esc(bn.title || '') + '" loading="lazy">' +
      (bn.title ? '<span class="bn-t">' + esc(bn.title) + '</span>' : '') + '</button>';
    const topBanners = banners.filter(b => !num(b.position));
    if (topBanners.length) {
      html += '<div class="bn-strip">' + topBanners.map(bnHtml).join('') + '</div>';
    }

    if (h.show_offers !== false && (h.offers || []).length) {
      html += '<div class="h-row-h"><h2>عروض شغالة دلوقتي</h2></div>' +
        '<div class="h-scroll offers">' + h.offers.map(o =>
          '<div class="offer"><div class="offer-n">' + esc(o.name) + '</div>' +
          '<div class="offer-m">' + (num(o.mult) > 1 ? 'نقاط ×' + num(o.mult) : 'عرض') +
          (num(o.min_total) > 0 ? ' · للطلبات فوق ' + money(o.min_total) + ' ج.م' : '') +
          (o.to_date ? ' · لحد ' + esc(o.to_date) : '') + '</div></div>').join('') + '</div>';
    }

    const tops = topSections();
    if (tops.length) {
      html += '<div class="h-row-h"><h2>أقسام المتجر</h2></div><div class="tiles">' +
        tops.map(t => {
          const tint = secTint(t.name, t.color);
          const secInfo = (h.sections || []).find(x => x.id === t.id) || {};
          return '<button class="tile" data-cat="' + t.id + '" type="button" style="--tint:' + esc(tint) + '">' +
            '<span class="tile-ic">' + (secInfo.image ? '<img src="' + esc(secInfo.image) + '" alt="" loading="lazy">' : svg(iconKey(t.name))) + '</span>' +
            '<span class="tile-n">' + esc(t.name) + '</span>' +
            '<span class="tile-c">' + sectionCount(t.id) + ' صنف</span></button>';
        }).join('') + '</div>';
    }

    // كل قسم بصف منتجاته، والبانرات بتظهر في مكانها اللي صاحب النشاط حدده
    const rowSecs = (S.data.sections || []).filter(sc => visibleItems().some(i => Number(i.section_id) === Number(sc.id)));
    const rowsHtml = rowSecs.map(t => {
      const list = visibleItems().filter(i => Number(i.section_id) === Number(t.id)).slice(0, 12);
      if (!list.length) return '';
      const here = banners.filter(b => num(b.position) === Number(t.id));
      return (here.length ? '<div class="bn-strip">' + here.map(bnHtml).join('') + '</div>' : '') +
        '<div class="h-row-h"><h2>' + esc(t.name) + '</h2>' +
        '<button class="more" data-cat-go="' + t.id + '" type="button">شوف الكل</button></div>' +
        '<div class="h-scroll">' + list.map(cardHtml).join('') + '</div>';
    }).join('');
    if (rowsHtml) { html += '<div class="sec-rows">' + rowsHtml + '</div>'; }

    if ((h.best || []).length) {
      html += '<div class="h-row-h"><h2>الأكثر طلبًا</h2>' +
        '<button class="more" data-row="best" type="button">شوف أكثر</button></div><div class="h-scroll">' +
        h.best.map(cardHtml).join('') + '</div>';
    }
    if ((h.fresh || []).length) {
      html += '<div class="h-row-h"><h2>وصل حديثًا</h2>' +
        '<button class="more" data-row="fresh" type="button">شوف أكثر</button></div><div class="h-scroll">' +
        h.fresh.map(cardHtml).join('') + '</div>';
    }
    if (!tops.length && !(h.best || []).length) {
      html += '<div class="empty">مفيش أصناف متاحة للطلب دلوقتي</div>';
    }
    view.innerHTML = html;
    view.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => openCat(Number(b.dataset.cat)));
    view.querySelectorAll('[data-row]').forEach(b => b.onclick = () => openRow(b.dataset.row));
    view.querySelectorAll('[data-bn]').forEach(b => b.onclick = () => {
      const bn = banners.find(x => x.id === Number(b.dataset.bn));
      if (!bn) return;
      if (bn.link_type === 'item' && bn.link_id) openProduct(Number(bn.link_id));
      else if (bn.link_type === 'section' && bn.link_id) openCat(bn.link_id);
    });
    view.querySelectorAll('[data-cat-go]').forEach(b => b.onclick = () => openCat(Number(b.dataset.catGo)));
    wireCards(view);
  }

  function paintSearch() {
    const list = visibleItems();
    const view = document.getElementById('view');
    if (!list.length) { view.innerHTML = '<div class="empty">مفيش صنف بالاسم ده</div>'; return; }
    view.innerHTML = '<div class="h-row-h"><h2>نتيجة البحث</h2><span class="cnt">' + list.length + ' صنف</span></div>' +
      '<div class="items">' + list.map(cardHtml).join('') + '</div>';
    wireCards(view);
  }

  function waLink(num, text) {
    const n = String(num || '').replace(/[^0-9]/g, '');
    if (!n) return '';
    return 'https://wa.me/' + n + (text ? '?text=' + encodeURIComponent(text) : '');
  }
  function openSupport() {
    const h = S.home || {};
    const st = h.store || {};
    const wa = waLink(h.whatsapp, 'مرحبًا، عايز أستفسر عن طلب');
    const rows = [];
    if (st.phone) rows.push(['تليفون الفرع', '<a href="tel:' + esc(String(st.phone).replace(/[^0-9+]/g, '')) + '" style="color:var(--g);font-weight:600">' + esc(st.phone) + '</a>']);
    if (h.whatsapp) rows.push(['واتساب', wa ? '<a href="' + esc(wa) + '" target="_blank" rel="noopener" style="color:var(--g);font-weight:600">كلمنا على واتساب</a>' : esc(h.whatsapp)]);
    if (st.address) rows.push(['العنوان', esc(st.address)]);
    if (h.hours) rows.push(['مواعيد العمل', esc(h.hours)]);
    if (h.prep_time) rows.push(['وقت التحضير', esc(h.prep_time)]);
    const body = (h.support_note ? '<div class="support-note">' + esc(h.support_note) + '</div>' : '') +
      (rows.length ? rows.map(r => '<div class="support-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>').join('') : '') +
      (wa ? '<a class="btn" href="' + esc(wa) + '" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none;margin-top:14px">اتكلم معانا على واتساب</a>' : '') +
      '<div class="hint" style="margin-top:10px">الفرع بيرد على الاستفسارات في مواعيد العمل.</div>';
    S.sheet = 'support';
    const host = sheet('تواصل مع الفرع', body, '');
    return host;
  }

  function openRow(kind) {
    const list = ((S.home || {})[kind] || []).slice();
    S.mode = 'row';
    const view = document.getElementById('view');
    const nav = '<div class="cat-nav"><button class="back" id="to-home" type="button">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>' +
      'الرئيسية</button><div class="cat-nav-s">' + (kind === 'best' ? 'الأكثر طلبًا' : 'وصل حديثًا') + '</div></div>';
    view.innerHTML = nav + (list.length
      ? '<div class="items">' + list.map(cardHtml).join('') + '</div>'
      : '<div class="empty">مفيش أصناف هنا دلوقتي</div>');
    wireCards(view); wireNav();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openProduct(itemId) {
    const it = itemById(itemId);
    if (!it) return;
    S.sec = Number(it.section_id) || 0;
    S.mode = 'cat';
    S.focusItem = Number(itemId);
    paintCat();
    const el = document.querySelector('[data-pid="' + itemId + '"]');
    if (el) {
      el.classList.add('focus');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setTimeout(() => el.classList.remove('focus'), 2600);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openCat(secId) {
    S.sec = Number(secId) || 0;
    S.mode = 'cat';
    paintCat();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function paintCat() {
    const view = document.getElementById('view');
    const list = itemsIn(S.sec);
    const cur = sectionById(S.sec);
    const nav = '<div class="cat-nav"><button class="back" id="to-home" type="button">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>' +
      'الرئيسية</button><div class="cat-nav-s">' + esc(cur ? cur.name : 'كل الأصناف') + '</div></div>';
    if (!list.length) { view.innerHTML = nav + '<div class="empty">مفيش أصناف في القسم ده</div>'; wireNav(); return; }
    const groups = [], idx = {};
    list.forEach(it => {
      const sec = sectionById(it.section_id);
      const key = sec ? sec.id : 0;
      if (!(key in idx)) { idx[key] = groups.length; groups.push({ sec: sec, items: [] }); }
      groups[idx[key]].items.push(it);
    });
    view.innerHTML = nav + groups.map(g =>
      '<div class="sec-title"><i style="background:' + esc(secTint(g.sec ? g.sec.name : '', g.sec && g.sec.color)) + '"></i>' +
      esc(g.sec ? g.sec.name : 'أصناف') + '<small>' + g.items.length + ' صنف</small></div>' +
      '<div class="items">' + g.items.map(cardHtml).join('') + '</div>').join('');
    wireCards(view); wireNav();
  }
  function wireNav() {
    const b = document.getElementById('to-home');
    if (b) b.onclick = () => { S.q = ''; document.getElementById('q').value = ''; paintHome(); };
  }

  function wireCards(root) {
    root.querySelectorAll('[data-add]').forEach(b => b.onclick = () => add(Number(b.dataset.add)));
    root.querySelectorAll('[data-plus]').forEach(b => b.onclick = () => add(Number(b.dataset.plus)));
    root.querySelectorAll('[data-minus]').forEach(b => b.onclick = () => sub(Number(b.dataset.minus)));
  }

  function repaint() {
    if (S.mode === 'home') paintHome();
    else if (S.mode === 'search') paintSearch();
    else paintCat();
  }

  // صورة كل كارت: صورة الصنف، وإلا صورة قسمه، وإلا صورة القسم الأب، وإلا صورة عامة
  function sectionImage(secId, depth) {
    const sec = (S.data.sections || []).find(x => Number(x.id) === Number(secId));
    if (!sec) return '';
    if (sec.image) return sec.image;
    if ((depth || 0) > 4 || !sec.parent_id) return '';
    return sectionImage(sec.parent_id, (depth || 0) + 1);
  }
  const GENERIC_IMG = 'assets/demo/bakery-cover-croissants.jpg';
  function imgFor(it) {
    if (it && it.image) return it.image;
    const s2 = sectionImage(it && it.section_id);
    return s2 || GENERIC_IMG;
  }

  function cardHtml(it) {
    const q = S.cart[it.id] || 0;
    const out = num(it.qty) <= 0;
    const sec = sectionById(it.section_id);
    const tint = secTint(sec ? sec.name : '', sec && sec.color);
    const was = it.was ? num(it.was) : 0;
    const pts = S.home && S.home.loyalty !== false
      ? Math.floor(num(it.price) * num(S.home.points_per_egp || 0) * (num(it.mult) > 1 ? num(it.mult) : 1))
      : 0;
    return '<div class="prod' + (out ? ' out' : '') + '" data-pid="' + it.id + '">' +
      '<div class="prod-ic" style="--tint:' + esc(tint) + '">' +
      '<img src="' + esc(imgFor(it)) + '" alt="' + esc(it.name) + '" loading="lazy">' +
      (num(it.off) > 0 ? '<span class="prod-off">-' + num(it.off) + '%</span>' : '') +
      (num(it.mult) > 1 ? '<span class="prod-tag">نقاط ×' + num(it.mult) + '</span>' : '') +
      (out ? '<span class="prod-out">خلص</span>' : '') +
      (q > 0
        ? '<div class="prod-step"><button class="minus" data-minus="' + it.id + '" type="button">−</button>' +
          '<b class="num">' + qtyText(it, q) + '</b>' +
          '<button data-plus="' + it.id + '" type="button">+</button></div>'
        : '<button class="prod-add" data-add="' + it.id + '" type="button" aria-label="أضف للسلة"' + (out ? ' disabled' : '') + '>+</button>') +
      '</div>' +
      '<div class="prod-b">' +
      '<div class="prod-n">' + esc(it.name) + '</div>' +
      '<div class="prod-u">' + (it.weighed ? 'بالكيلو' : esc(it.unit || 'قطعة')) + '</div>' +
      '<div class="prod-p">' + money(it.price) + ' <small>ج.م</small>' +
      (was > 0 ? '<s>' + money(was) + '</s>' : '') + '</div>' +
      (pts > 0 ? '<div class="prod-pts">+' + pts + ' نقطة</div>' : '') +
      '</div></div>';
  }

  /* --------------------------------------------------------------- السلة */
  function add(id) {
    const it = itemById(id);
    if (!it) return;
    const step = it.weighed ? 0.5 : 1;
    S.cart[id] = Math.round(((S.cart[id] || 0) + step) * 1000) / 1000;
    repaint(); paintBar();
  }
  function sub(id) {
    const it = itemById(id);
    const step = it && it.weighed ? 0.5 : 1;
    const next = Math.round(((S.cart[id] || 0) - step) * 1000) / 1000;
    if (next <= 0) delete S.cart[id]; else S.cart[id] = next;
    repaint(); paintBar();
    if (S.sheet === 'cart') openCart();
  }
  function itemById(id) { return (S.data.items || []).find(i => i.id === Number(id)); }
  function cartLines() {
    return Object.keys(S.cart).map(id => {
      const it = itemById(id);
      if (!it) return null;
      return { item: it, qty: S.cart[id], total: num(it.price) * S.cart[id] };
    }).filter(Boolean);
  }
  function subtotal() { return cartLines().reduce((s, l) => s + l.total, 0); }
  function cartCount() { return Object.keys(S.cart).length; }

  function paintBar() {
    const bar = document.getElementById('cartbar');
    const n = cartCount();
    const badge = document.getElementById('cart-count');
    if (n) { badge.hidden = false; badge.textContent = String(n); } else { badge.hidden = true; }
    if (!n) { bar.hidden = true; return; }
    bar.hidden = false;
    const sub = subtotal();
    document.getElementById('bar-total').textContent = money(sub) + ' ج.م';
    const minOrder = num((S.home && S.home.min_order) || (S.data && S.data.min_order) || 0);
    const fee = num((S.home && S.home.delivery_fee) || (S.data && S.data.delivery_fee) || 0);
    const parts = [];
    if (minOrder > 0 && sub < minOrder) parts.push('فاضل ' + money(minOrder - sub) + ' ج.م للحد الأدنى');
    else if (fee > 0) parts.push('+ ' + money(fee) + ' ج.م توصيل');
    parts.push(n + ' صنف');
    document.getElementById('bar-count').textContent = parts.join(' · ');
  }

  /* --------------------------------------------------------------- الشيت */
  function closeSheet() {
    document.getElementById('sheet-host').innerHTML = '';
    S.sheet = null;
  }
  function sheet(title, bodyHtml, footHtml) {
    const host = document.getElementById('sheet-host');
    host.innerHTML = '<div class="sheet-mask" data-x></div>' +
      '<div class="sheet"><div class="sh-head"><h3>' + esc(title) + '</h3>' +
      '<button class="x" data-x type="button">✕</button></div>' +
      '<div class="sh-body">' + bodyHtml + '</div>' +
      (footHtml ? '<div class="sh-foot">' + footHtml + '</div>' : '') + '</div>';
    host.querySelectorAll('[data-x]').forEach(b => b.onclick = closeSheet);
    return host;
  }

  function openCart() {
    if (!cartCount()) { toast('السلة فاضية — ضيف أصناف الأول'); return; }
    S.sheet = 'cart';
    const lines = cartLines();
    const fee = num(S.data.delivery_fee);
    const sub = subtotal();
    const minOrder = num(S.data.min_order);
    const body = lines.map(l =>
      '<div class="line"><div class="li"><b>' + esc(l.item.name) + '</b>' +
      '<em>' + money(l.item.price) + ' × ' + qtyText(l.item, l.qty) + '</em></div>' +
      '<div class="stepper" style="margin:0;width:132px">' +
      '<button class="minus" data-minus="' + l.item.id + '">−</button>' +
      '<span class="q num" style="font-size:13.5px">' + qtyText(l.item, l.qty) + '</span>' +
      '<button data-plus="' + l.item.id + '">+</button></div>' +
      '<div class="lt num">' + money(l.total) + '</div></div>').join('') +
      '<div class="totrow" style="margin-top:10px"><span>الإجمالي قبل التوصيل</span><b class="num">' + money(sub) + ' ج.م</b></div>' +
      (fee > 0 ? '<div class="totrow"><span>التوصيل</span><b class="num">' + money(fee) + ' ج.م</b></div>' : '') +
      (minOrder > 0 && sub < minOrder
        ? '<div class="notice">أقل قيمة للطلب ' + money(minOrder) + ' ج.م — فاضل ' + money(minOrder - sub) + ' ج.م</div>'
        : '<div class="hint">التوصيل بيتحدد حسب العنوان، والفرع بيأكد الطلب بالتليفون.</div>');
    const host = sheet('السلة', body,
      '<button class="btn" id="to-checkout">متابعة الطلب — ' + money(sub + fee) + ' ج.م</button>');
    host.querySelectorAll('[data-plus]').forEach(b => b.onclick = () => { add(Number(b.dataset.plus)); openCart(); });
    host.querySelectorAll('[data-minus]').forEach(b => b.onclick = () => { sub(Number(b.dataset.minus)); });
    host.querySelector('#to-checkout').onclick = openCheckout;
  }

  /* ------------------------------------------------ حساب العميل (الولاء) */
  const ACC_KEY = 'hyper_order_acc';
  function getAcc() { return safeParse(localStorage.getItem(ACC_KEY)) || null; }
  function setAcc(a) { if (a) { localStorage.setItem(ACC_KEY, JSON.stringify(a)); } else { localStorage.removeItem(ACC_KEY); } }

  function accLoginSheet(onDone) {
    const acc = getAcc() || {};
    const body =
      '<div class="fld"><label>رقم الموبايل</label><input type="tel" id="a-phone" inputmode="numeric" value="' + esc(acc.phone || '') + '" placeholder="01xxxxxxxxx"></div>' +
      '<div class="fld"><label>كلمة السر</label><input type="password" id="a-pass" placeholder="••••"></div>' +
      '<div class="hint">بيانات النقاط بتظهر لصاحب الحساب بس.</div>';
    const host = sheet('دخول حسابك', body,
      '<button class="btn" id="a-go">دخول</button>' +
      '<button class="btn ghost" id="a-reg" style="margin-top:8px">معنديش حساب — أعمل حساب جديد</button>' +
      '<button class="lnk" id="a-forgot" type="button">نسيت كلمة السر؟</button>');
    host.querySelector('#a-reg').onclick = () => { closeSheet(); accRegisterSheet(onDone); };
    host.querySelector('#a-forgot').onclick = () => { closeSheet(); accForgotSheet(host.querySelector('#a-phone') ? host.querySelector('#a-phone').value : ''); };
    host.querySelector('#a-go').onclick = async () => {
      const phone = arDigits(host.querySelector('#a-phone').value).replace(/[^0-9]/g, '');
      const pass = host.querySelector('#a-pass').value;
      if (phone.length < 10) { toast('اكتب رقم موبايل صحيح'); return; }
      if (!pass) { toast('اكتب كلمة السر'); return; }
      const b = host.querySelector('#a-go'); b.disabled = true; b.textContent = 'بندخل…';
      try {
        const r = await api('order_login', { phone: phone, pass: pass, device: navigator.userAgent.slice(0, 60) });
        setAcc({ token: r.token, name: r.name, phone: r.phone });
        closeSheet(); toast('أهلاً ' + r.name); if (onDone) onDone();
      } catch (e) { toast(e.message, 'bad'); b.disabled = false; b.textContent = 'دخول'; }
    };
  }

  function accRegisterSheet(onDone) {
    const acc = getAcc() || {};
    const body =
      '<div class="fld"><label>الاسم</label><input type="text" id="a-name" value="' + esc(acc.name || '') + '" placeholder="اسمك"></div>' +
      '<div class="fld"><label>رقم الموبايل</label><input type="tel" id="a-phone" inputmode="numeric" value="' + esc(acc.phone || '') + '" placeholder="01xxxxxxxxx"></div>' +
      '<div class="fld"><label>كلمة السر</label><input type="password" id="a-pass" placeholder="٤ حروف أو أرقام على الأقل"></div>' +
      '<div class="hint">لو رقمك عليه نقاط من الفرع، اطلب من الكاشير يفعّل حسابك مرة واحدة.</div>';
    const host = sheet('حساب جديد', body, '<button class="btn" id="a-go">إنشاء الحساب</button>');
    host.querySelector('#a-go').onclick = async () => {
      const name = host.querySelector('#a-name').value.trim();
      const phone = arDigits(host.querySelector('#a-phone').value).replace(/[^0-9]/g, '');
      const pass = host.querySelector('#a-pass').value;
      if (name.length < 2) { toast('اكتب اسمك'); return; }
      if (phone.length < 10) { toast('اكتب رقم موبايل صحيح'); return; }
      if (pass.length < 4) { toast('كلمة السر ٤ حروف أو أرقام على الأقل'); return; }
      const b = host.querySelector('#a-go'); b.disabled = true; b.textContent = 'بنعمل الحساب…';
      try {
        const r = await api('order_register', { name: name, phone: phone, pass: pass, device: navigator.userAgent.slice(0, 60) });
        setAcc({ token: r.token, name: r.name, phone: r.phone });
        closeSheet(); toast('اتعمل حسابك'); if (onDone) onDone();
      } catch (e) { toast(e.message, 'bad'); b.disabled = false; b.textContent = 'إنشاء الحساب'; }
    };
  }

  // نسيت كلمة السر: الطلب بيروح للفرع، والفرع بيعمل كلمة سر ويبعتها على واتساب
  function accForgotSheet(prefillPhone) {
    const body =
      '<div class="fld"><label>رقم الموبايل اللي عليه الحساب</label><input type="tel" id="f-phone" inputmode="numeric" value="' + esc(prefillPhone || '') + '" placeholder="01xxxxxxxxx"></div>' +
      '<div class="hint">هنبلّغ الفرع، وهو هيكلمك على واتساب بكلمة سر جديدة. مفيش رسالة أوتوماتيك.</div>';
    const host = sheet('نسيت كلمة السر', body, '<button class="btn" id="f-go">ابعت الطلب للفرع</button>');
    host.querySelector('#f-go').onclick = async () => {
      const phone = arDigits(host.querySelector('#f-phone').value).replace(/[^0-9]/g, '');
      if (phone.length < 10) { toast('اكتب رقم موبايل صحيح'); return; }
      const b = host.querySelector('#f-go'); b.disabled = true; b.textContent = 'بنبعت…';
      try {
        const r = await api('order_pass_request', { phone: phone });
        closeSheet();
        sheet('تم', '<div class="pts" style="background:var(--gs);border-color:var(--gs2);color:var(--g);line-height:1.8">' +
          esc(r.message || 'لو الرقم ده عليه حساب، الفرع هيتواصل معاك على واتساب بكلمة سر جديدة.') + '</div>',
          '<button class="btn" id="f-close">تمام</button>').querySelector('#f-close').onclick = closeSheet;
      } catch (e) { toast(e.message, 'bad'); b.disabled = false; b.textContent = 'ابعت الطلب للفرع'; }
    };
  }

  function openCheckout() {
    const c = safeParse(localStorage.getItem(CUST_KEY)) || {};
    S.sheet = 'checkout';
    const sub = subtotal();
    const fee = num(S.data.delivery_fee);
    const lines = cartLines();
    const linesHtml = lines.map(l =>
      '<div class="line"><div class="li"><b>' + esc(l.item.name) + '</b>' +
      '<em>' + money(l.item.price) + ' ج.م × ' + qtyText(l.item, l.qty) + '</em></div>' +
      '<div class="lt num">' + money(l.total) + ' ج.م</div></div>').join('');
    const body =
      '<div class="seg" id="otype"><button data-t="delivery" class="on">توصيل للبيت</button>' +
      '<button data-t="pickup">استلام من الفرع</button></div>' +
      '<div class="fld"><label>الاسم <span style="color:var(--red)">*</span></label>' +
      '<input type="text" id="c-name" value="' + esc(c.name || '') + '" placeholder="اسمك"></div>' +
      '<div class="fld"><label>رقم الموبايل <span style="color:var(--red)">*</span></label>' +
      '<input type="tel" id="c-phone" inputmode="numeric" value="' + esc(c.phone || '') + '" placeholder="01xxxxxxxxx"></div>' +
      '<div id="pts-slot"></div>' +
      '<div class="fld" id="addr-fld"><label>العنوان بالتفصيل <span style="color:var(--red)">*</span></label>' +
      '<textarea id="c-addr" placeholder="الشارع، رقم العمارة، الدور، علامة مميزة">' + esc(c.address || '') + '</textarea></div>' +
      '<div class="fld"><label>ملاحظات (اختياري)</label>' +
      '<input type="text" id="c-note" placeholder="مثال: من غير سكر، كلمني قبل الوصول"></div>' +
      '<div class="oitems"><div class="h"><span>أصناف الطلب</span><span>' + lines.length + ' صنف</span></div>' + linesHtml + '</div>' +
      '<div class="totrow"><span>إجمالي الأصناف</span><b class="num">' + money(sub) + ' ج.م</b></div>' +
      '<div class="totrow" id="fee-row"' + (fee > 0 ? '' : ' hidden') + '><span>التوصيل</span><b class="num">' + money(fee) + ' ج.م</b></div>' +
      '<div class="totrow" id="pts-row" hidden><span>خصم نقاط الولاء</span><b class="num" id="pts-amt">0 ج.م</b></div>' +
      '<div class="totrow big"><span>الإجمالي</span><b class="num" id="co-total">' + money(sub + fee) + ' ج.م</b></div>' +
      (S.data.note ? '<div class="notice">' + esc(S.data.note) + '</div>' : '') +
      '<div class="hint">الدفع عند الاستلام — كاش أو فيزا للكابتن.</div>';
    const host = sheet('بيانات الطلب', body, '<button class="btn" id="send-order">تأكيد الطلب</button>');
    let otype = S.coType === 'pickup' ? 'pickup' : 'delivery';
    let pts = null;
    let usePts = false;

    const feeRow = host.querySelector('#fee-row');
    const addrFld = host.querySelector('#addr-fld');
    const totalEl = host.querySelector('#co-total');
    const ptsRow = host.querySelector('#pts-row');
    const ptsAmt = host.querySelector('#pts-amt');
    const ptsSlot = host.querySelector('#pts-slot');
    const phoneEl = host.querySelector('#c-phone');
    const saveDraft = () => {
      try {
        localStorage.setItem(CUST_KEY, JSON.stringify({
          name: host.querySelector('#c-name').value.trim(),
          phone: phoneEl.value.trim(),
          address: host.querySelector('#c-addr').value.trim()
        }));
      } catch (e) { }
    };
    ['#c-name', '#c-addr'].forEach(sel => { const el = host.querySelector(sel); if (el) el.addEventListener('input', saveDraft); });
    phoneEl.addEventListener('input', saveDraft);

    // النقاط المسموح بيها: أقل عدد للاستبدال + أقصى نسبة من الفاتورة (نفس قواعد الكاشير)
    const ptsPlan = () => {
      if (!pts || pts.loyalty === false || pts.pv <= 0) return null;
      const cap = Math.round(sub * ((pts.maxPct > 0 ? pts.maxPct : 100) / 100) * 100) / 100;
      const allowedValue = Math.min(pts.value, cap);
      if (pts.points < pts.min || allowedValue <= 0) return null;
      const points = Math.floor((allowedValue / pts.pv) * 1000) / 1000;
      const discount = Math.round(points * pts.pv * 100) / 100;
      return { points: points, discount: discount, cap: cap, allowedValue: allowedValue };
    };

    const recalc = () => {
      const f = otype === 'delivery' ? fee : 0;
      feeRow.hidden = !(f > 0);
      addrFld.hidden = otype !== 'delivery';
      const plan = ptsPlan();
      const disc = usePts && plan ? plan.discount : 0;
      ptsRow.hidden = !(disc > 0);
      ptsAmt.textContent = '-' + money(disc) + ' ج.م';
      totalEl.textContent = money(sub + f - disc) + ' ج.م';
    };

    const paintPts = () => {
      const plan = ptsPlan();
      if (!pts || pts.loyalty === false) { ptsSlot.innerHTML = ''; return; }
      if (!plan) {
        const why = pts.points < pts.min
          ? 'عندك <b>' + (Math.round(pts.points * 100) / 100) + '</b> نقطة — أقل عدد للاستخدام ' + pts.min + ' نقطة'
          : 'قيمة نقاطك أكبر من النسبة المسموح بيها في الفاتورة دي';
        ptsSlot.innerHTML = '<div class="pts" style="background:var(--page);border-color:var(--line2);color:var(--ink2)">⭐ ' + why + '</div>';
        return;
      }
      ptsSlot.innerHTML = '<label class="ptstog"><input type="checkbox" id="use-pts"' + (usePts ? ' checked' : '') + '>' +
        '<span class="g">استخدم <b>' + (Math.round(plan.points * 100) / 100) + '</b> نقطة وخصم <b>' + money(plan.discount) + ' ج.م</b>' +
        '<em style="display:block;font-style:normal;font-size:11.5px;color:var(--ink3)">رصيدك ' + (Math.round(pts.points * 100) / 100) + ' نقطة = ' + money(pts.value) + ' ج.م</em></span></label>';
      const box = ptsSlot.querySelector('#use-pts');
      box.onchange = () => { usePts = box.checked; recalc(); };
    };

    host.querySelectorAll('#otype button').forEach(b => b.classList.toggle('on', b.dataset.t === otype));
    host.querySelectorAll('#otype button').forEach(b => b.onclick = () => {
      otype = b.dataset.t; S.coType = otype;
      host.querySelectorAll('#otype button').forEach(x => x.classList.toggle('on', x === b));
      recalc();
    });

    // النقاط لصاحب الحساب بس: مفيش أي بيانات بتظهر لرقم موبايل لوحده
    const accBar = () => {
      const acc = getAcc();
      if (!acc || !acc.token) {
        ptsSlot.innerHTML = '<div class="accbox"><span>بتجمع نقاط من الفرع؟ سجّل دخولك تشوف رصيدك وتستخدمه هنا.</span>' +
          '<span class="accbtns"><button class="btn ghost" id="acc-login">دخول</button><button class="btn ghost" id="acc-reg">حساب جديد</button></span></div>';
        const reopen = () => { closeSheet(); openCheckout(); };
        const l = ptsSlot.querySelector('#acc-login'); if (l) l.onclick = () => accLoginSheet(reopen);
        const r2 = ptsSlot.querySelector('#acc-reg'); if (r2) r2.onclick = () => accRegisterSheet(reopen);
        return;
      }
      ptsSlot.innerHTML = '<div class="accbox on"><span>حسابك: <b>' + esc(acc.name || '') + '</b></span>' +
        '<span class="accbtns"><button class="btn ghost" id="acc-out">خروج</button></span></div>';
      const out = ptsSlot.querySelector('#acc-out');
      if (out) out.onclick = () => { api('order_logout', { token: acc.token }).catch(() => {}); setAcc(null); pts = null; usePts = false; phoneEl.readOnly = false; recalc(); accBar(); };
    };

    const loadAcc = async () => {
      const acc = getAcc();
      pts = null; usePts = false;
      accBar();
      if (!acc || !acc.token) { recalc(); return; }
      try {
        const r = await api('order_me', { token: acc.token });
        pts = { points: num(r.points), value: num(r.value), pv: num(r.point_value), min: num(r.min_redeem), maxPct: num(r.max_pct), loyalty: r.loyalty !== false };
        if (!host.querySelector('#c-name').value && r.name) host.querySelector('#c-name').value = r.name;
        if (r.phone) { phoneEl.value = r.phone; phoneEl.readOnly = true; }
        const box = document.createElement('div');
        box.innerHTML = '<div class="accbox on"><span>حسابك: <b>' + esc(r.name) + '</b> · رصيدك <b>' + (Math.round(num(r.points) * 100) / 100) + '</b> نقطة = <b>' + money(num(r.value)) + ' ج.م</b>' +
          (num(r.visits) > 0 ? ' · <span style="opacity:.8">' + num(r.visits) + ' زيارة</span>' : '') + '</span>' +
          '<span class="accbtns"><button class="btn ghost" id="acc-out">خروج</button></span></div>';
        box.querySelector('#acc-out').onclick = () => { api('order_logout', { token: acc.token }).catch(() => {}); setAcc(null); pts = null; usePts = false; phoneEl.readOnly = false; recalc(); accBar(); };
        ptsSlot.innerHTML = '';
        ptsSlot.appendChild(box.firstChild);
        const plan = ptsPlan();
        if (plan) {
          const wrap = document.createElement('div');
          wrap.innerHTML = '<label class="ptstog"><input type="checkbox" id="use-pts"' + (usePts ? ' checked' : '') + '>' +
            '<span class="g">استخدم <b>' + (Math.round(plan.points * 100) / 100) + '</b> نقطة وخصم <b>' + money(plan.discount) + ' ج.م</b></span></label>';
          wrap.querySelector('#use-pts').onchange = e => { usePts = e.target.checked; recalc(); };
          ptsSlot.appendChild(wrap.firstChild);
        } else if (pts.loyalty !== false) {
          const why = pts.points < pts.min
            ? 'عندك <b>' + (Math.round(pts.points * 100) / 100) + '</b> نقطة — أقل عدد للاستخدام ' + pts.min + ' نقطة'
            : 'قيمة نقاطك أكبر من النسبة المسموح بيها في الفاتورة دي';
          const d = document.createElement('div');
          d.className = 'pts';
          d.style.cssText = 'background:var(--page);border-color:var(--line2);color:var(--ink2)';
          d.textContent = why;
          ptsSlot.appendChild(d);
        }
      } catch (e) { setAcc(null); accBar(); }
      recalc();
    };
    loadAcc();

    host.querySelector('#send-order').onclick = async () => {
      const btn = host.querySelector('#send-order');
      const name = host.querySelector('#c-name').value.trim();
      const phone = arDigits(phoneEl.value).replace(/[^0-9]/g, '');
      const address = host.querySelector('#c-addr').value.trim();
      const note = host.querySelector('#c-note').value.trim();
      if (name.length < 2) { toast('اكتب اسمك'); return; }
      if (phone.length < 10) { toast('اكتب رقم موبايل صحيح'); return; }
      if (otype === 'delivery' && address.length < 6) { toast('اكتب العنوان بالتفصيل'); return; }
      const plan = ptsPlan();
      const sendPts = usePts && plan ? plan.points : 0;
      btn.disabled = true;
      btn.textContent = 'بنرسل الطلب…';
      try {
        const acc0 = getAcc() || {};
        const r = await api('order_new', {
          name: name, phone: phone, otype: otype,
          address: otype === 'delivery' ? address : '',
          note: note,
          token: acc0.token || '',
          points_used: sendPts,
          items: cartLines().map(l => ({ item_id: l.item.id, qty: l.qty }))
        });
        localStorage.setItem(CUST_KEY, JSON.stringify({ name: name, phone: phone, address: address }));
        S.lastOrder = { no: r.order_no, phone: phone, total: r.total, at: Date.now(), status: 'new' };
        localStorage.setItem(LAST_KEY, JSON.stringify(S.lastOrder));
        S.cart = {};
        paintBar();
        openDone(r);
      } catch (e) {
        toast(e.message, 'bad');
        btn.disabled = false;
        btn.textContent = 'تأكيد الطلب';
      }
    };
  }

  /* -------------------------------------------------------------- النتيجة */
  const STATUS_AR = {
    new: 'مستني تأكيد الفرع',
    accepted: 'الفرع قبل الطلب — جاري التحضير',
    confirmed: 'اتأكد — جاري التحضير',
    ready: 'طلبك جاهز',
    done: 'تم التسليم — بالهنا والشفا',
    canceled: 'الطلب اتلغى'
  };
  function stepsHtml(status) {
    const rank = { new: 1, accepted: 2, confirmed: 2, ready: 3, done: 4, canceled: 0 };
    const st = rank[status] == null ? 1 : rank[status];
    return '<div class="steps">' +
      '<div class="' + (st >= 1 ? 'on' : '') + '">الطلب وصل</div>' +
      '<div class="' + (st >= 2 ? 'on' : '') + '">الفرع قبله</div>' +
      '<div class="' + (st >= 3 ? 'on' : '') + '">جاهز</div>' +
      '<div class="' + (st >= 4 ? 'on' : '') + '">تم التسليم</div>' +
      '</div>';
  }
  function openDone(r) {
    S.sheet = 'done';
    const body =
      '<div class="done"><div class="tick">✓</div>' +
      '<h2>وصلنا طلبك</h2>' +
      '<p>رقم الطلب</p><div class="bigno num">#' + r.order_no + '</div>' +
      '<p>' + (r.otype === 'pickup' ? 'استلام من الفرع' : 'توصيل') + ' · الإجمالي <b>' + money(r.total) + ' ج.م</b></p>' +
      (r.delivery_fee > 0 ? '<p class="hint">منها ' + money(r.delivery_fee) + ' ج.م توصيل</p>' : '') +
      (num(r.points_discount) > 0 ? '<p class="hint">اتخصم ' + money(r.points_discount) + ' ج.م نقاط ولاء (' + (Math.round(num(r.points_used) * 100) / 100) + ' نقطة)</p>' : '') +
      stepsHtml('new') +
      '<div class="hint" id="track-note">الفرع بيراجع الطلب ويأكده بالتليفون. سيب الصفحة مفتوحة وانت هتشوف التحديث.</div>' +
      (r.points_expected > 0 ? '<div class="pts" style="margin-top:14px;justify-content:center">هتكسب <b>' + r.points_expected + '</b> نقطة بعد تأكيد الطلب</div>' : '') +
      '</div>';
    const host = sheet('تم إرسال الطلب', body,
      '<button class="btn" id="track-btn">تحديث حالة الطلب</button>' +
      '<button class="btn ghost" id="again-btn" style="margin-top:8px">طلب جديد</button>');
    host.querySelector('#again-btn').onclick = () => { closeSheet(); repaint(); };
    host.querySelector('#track-btn').onclick = () => track(true);
    track(false);
  }

  async function track(loud) {
    if (!S.lastOrder) return;
    try {
      const r = await api('order_track', { no: S.lastOrder.no, phone: S.lastOrder.phone });
      const o = r.order;
      const host = document.getElementById('sheet-host');
      const note = host.querySelector('#track-note');
      if (note) {
        note.innerHTML = '<b style="color:var(--g)">' + esc(STATUS_AR[o.status] || o.status) + '</b>' +
          (o.status === 'canceled' ? ' — كلم الفرع لو محتاج تعرف السبب' : '');
      }
      const steps = host.querySelector('.steps');
      if (steps) steps.outerHTML = stepsHtml(o.status);
      if (loud) toast('الحالة: ' + (STATUS_AR[o.status] || o.status), o.status === 'canceled' ? 'bad' : 'ok');
      if (o.status === 'new' && !S.tracking) {
        S.tracking = setInterval(() => { if (S.sheet === 'done') track(false); else clearInterval(S.tracking), S.tracking = 0; }, 20000);
      }
      if (o.status !== 'new' && S.tracking) { clearInterval(S.tracking); S.tracking = 0; }
    } catch (e) {
      if (loud) toast(e.message, 'bad');
    }
  }

  function showLastOrderBanner() {
    if (!S.lastOrder) return;
    const wrap = document.getElementById('chips-wrap');
    const el = document.createElement('div');
    el.className = 'reorder';
    el.innerHTML = '<div class="reorder-t"><b>اطلب تاني</b>' +
      '<span>آخر طلب ليك رقم <b class="num">#' + S.lastOrder.no + '</b></span></div>' +
      '<button class="btn" id="again-order" type="button">أضف أصناف طلبك السابق</button>' +
      '<button class="btn ghost" id="last-track" type="button" style="margin-top:6px">تتبع آخر طلب</button>';
    wrap.parentNode.insertBefore(el, wrap.nextSibling);
    el.querySelector('#again-order').onclick = async () => {
      const b = el.querySelector('#again-order');
      b.disabled = true; b.textContent = 'بنجهّز طلبك…';
      try {
        const r = await api('order_reorder', { no: S.lastOrder.no, phone: S.lastOrder.phone });
        let added = 0;
        (r.lines || []).forEach(l => {
          if (!itemById(l.item_id)) { return; }
          S.cart[l.item_id] = Math.round(((S.cart[l.item_id] || 0) + Number(l.qty)) * 1000) / 1000;
          added++;
        });
        repaint(); paintBar();
        if (!added) { toast('أصناف طلبك السابق مش متاحة دلوقتي', 'bad'); }
        else if (r.missing > 0) { toast('ضفنا ' + added + ' صنف — ' + r.missing + ' صنف مش متاح دلوقتي', 'ok'); }
        else { toast('أصناف طلبك السابق بقت في السلة', 'ok'); }
      } catch (e) { toast(e.message, 'bad'); }
      b.disabled = false; b.textContent = 'أضف أصناف طلبك السابق';
    };
    el.querySelector('#last-track').onclick = async () => {
      try {
        const r = await api('order_track', { no: S.lastOrder.no, phone: S.lastOrder.phone });
        toast('طلب #' + r.order.no + ' — ' + (STATUS_AR[r.order.status] || r.order.status), 'ok');
      } catch (e) { toast('مش لاقي الطلب ده', 'bad'); }
    };
  }

  /* ---------------------------------------------------------- تثبيت التطبيق */
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    const chips = document.getElementById('chips');
    if (!chips || document.getElementById('btn-install')) return;
    const b = document.createElement('button');
    b.id = 'btn-install';
    b.textContent = '⬇ ثبّت التطبيق';
    b.onclick = async () => {
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      b.remove();
    };
    chips.appendChild(b);
  });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') &&
      !/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) {
    const tag = document.querySelector('script[src*="order.js"]');
    const q = tag ? (String(tag.getAttribute('src')).split('?')[1] || '') : '';
    navigator.serviceWorker.register('order-sw.js' + (q ? '?' + q : '')).catch(() => { });
  }

  boot();
})();
