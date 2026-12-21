/* ==========================================================================
   الأساس: الحالة، الاتصال بالسيرفر، الأدوات المشتركة، الدخول، التنقل
   ========================================================================== */
const App = (function () {

  const S = {
    token: localStorage.getItem('hyper_token') || '',
    user: safeParse(localStorage.getItem('hyper_user')),
    store: { name: 'هايبر ابن الوليد', branch: 'الفرع الرئيسي' },
    settings: {},
    sections: [],
    branches: [],
    units: [],
    items: [],
    warehouses: [],
    device: localStorage.getItem('hyper_device') || '',
    view: 'pos',
    online: true,
    syncing: false,
    cart: [],
    secFilter: 0,
    views: {},
    lastSync: null
  };

  const ROLE_AR = { owner: 'صاحب النشاط', manager: 'مدير فرع', cashier: 'كاشير', stock: 'موظف مخزن' };

  /* ------------------------------------------------------------- أدوات عامة */
  function safeParse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function arDigits(s) {
    return String(s).replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660));
  }
  function parseNum(v) {
    const n = parseFloat(arDigits(String(v == null ? '' : v)).replace(/[^\d.\-]/g, ''));
    return isNaN(n) ? 0 : n;
  }
  const money = n => (Math.round((parseNum(n) + Number.EPSILON) * 100) / 100)
    .toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money0 = n => Math.round(parseNum(n)).toLocaleString('en-US');
  function qtyText(item, q) {
    q = parseNum(q);
    if (item && item.weighed) {
      const g = Math.round(q * 1000);
      return g >= 1000 ? (g / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' كجم' : g + ' جم';
    }
    return (Math.round(q * 1000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
  }
  function unitLabel(item) { return item && item.weighed ? 'كيلو' : (item ? item.unit : 'قطعة'); }
  function isManager() { return S.user && (S.user.role === 'owner' || S.user.role === 'manager'); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDT(s) {
    s = String(s || '');
    if (s.length < 16) return esc(s);
    return esc(s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) + ' · ' + s.slice(11, 16));
  }

  /* --------------------------------------------------------------- الاتصال */
  class ApiError extends Error {
    constructor(msg, status, data) { super(msg); this.status = status; this.data = data || {}; }
  }

  async function api(action, data) {
    let res;
    try {
      res = await fetch('api.php?action=' + encodeURIComponent(action), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + S.token
        },
        body: JSON.stringify(Object.assign({ action: action }, data || {}))
      });
    } catch (e) {
      setOnline(false);
      throw new ApiError('مفيش اتصال بالإنترنت — جرّب تاني', 0, {});
    }
    const txt = await res.text();
    let j = null;
    try { j = JSON.parse(txt); } catch (e) { /* رد غير متوقع */ }
    if (!j) {
      setOnline(false);
      throw new ApiError('حصلت مشكلة مؤقتة، جرّب تاني', res.status, { raw: txt });
    }
    if (res.status === 401) {
      setOnline(true);
      logout(true);
      throw new ApiError(j.error || 'انتهت الجلسة', 401, j);
    }
    if (!res.ok || !j.ok) {
      setOnline(true);
      throw new ApiError(j.error || 'حدث خطأ', res.status, j);
    }
    setOnline(true);
    return j;
  }

  function setOnline(v) {
    if (S.online === v) return;
    S.online = v;
    const chip = document.getElementById('chip-net');
    const txt = document.getElementById('net-text');
    if (chip && txt) {
      chip.classList.toggle('off', !v);
      txt.textContent = v ? 'متصل' : 'غير متصل';
    }
    if (v) flushQueue();
  }

  /* ------------------------------------------------------- طابور الأوفلاين */
  function queueGet() { return safeParse(localStorage.getItem('hyper_queue')) || []; }
  function queueSet(a) { localStorage.setItem('hyper_queue', JSON.stringify(a)); renderPending(); }
  function queueAdd(payload) {
    if (window.HyperSync) { window.HyperSync.add(payload); }
    else { const q = queueGet(); q.push(payload); queueSet(q); }
  }
  function renderPending() {
    if (window.HyperSync && window.HyperSync.ready) {
      window.HyperSync.pendingCount().then(function (k) {
        S.pending = k;
        var box = document.getElementById('offbar');
        if (box) {
          box.hidden = k === 0 && S.online;
          box.innerHTML = k
            ? '<b>' + k + '</b> فاتورة محفوظة على الجهاز في انتظار المزامنة'
            : 'الاتصال رجع — جاري مزامنة الفواتير المحفوظة';
        }
        paintSync();
      }).catch(function () { });
    }
    const n = queueGet().length;
    S.pending = n;
    const el = document.getElementById('offbar');
    if (el) {
      el.hidden = n === 0 && S.online;
      el.innerHTML = n
        ? '<b>' + n + '</b> فاتورة محفوظة على الجهاز في انتظار المزامنة'
        : 'الاتصال رجع — جاري مزامنة الفواتير المحفوظة';
    }
  }
  let flushing = false;
  function conflictsGet() { return safeParse(localStorage.getItem('hyper_conflicts')) || []; }
  function conflictsSet(a) { localStorage.setItem('hyper_conflicts', JSON.stringify(a)); paintSync(); }

  async function flushQueue() {
    if (flushing) return;
    if (!navigator.onLine && !S.online) return;
    if (window.HyperSync && window.HyperSync.ready) {
      flushing = true;
      try {
        const r = await window.HyperSync.flush(api);
        if (r.sent) { toast('تمت مزامنة ' + r.sent + ' فاتورة', 'ok'); refreshCatalog(); }
        if (r.conflicts) { toast(r.conflicts + ' فاتورة محتاجة قرار المدير', 'bad'); }
      } catch (e) { }
      flushing = false;
      renderPending();
      return;
    }
    const q = queueGet();
    if (!q.length) { renderPending(); return; }
    flushing = true;
    const left = [];
    const conflicts = conflictsGet();
    for (const p of q) {
      try {
        await api('sale', p);
      } catch (e) {
        if (e.status === 0) { left.push(p); }
        else {
          // تعارض: الفاتورة اترفضت من السيرفر (رصيد خلص / صلاحية / تكرار) — بتتحفظ في قائمة التعارضات
          conflicts.push({ payload: p, reason: e.message || 'مرفوضة', at: new Date().toISOString(), status: e.status || 0 });
          toast('فاتورة محفوظة لم تُرحّل — اتحفظت في تعارضات المزامنة: ' + e.message, 'bad');
        }
      }
    }
    flushing = false;
    queueSet(left);
    conflictsSet(conflicts);
    if (!left.length && q.length) { toast('تمت مزامنة ' + q.length + ' فاتورة', 'ok'); refreshCatalog(); }
    paintSync();
  }

  function paintSync() {
    const el = document.getElementById('sync-text');
    const chip = document.getElementById('chip-sync');
    if (!el || !chip) return;
    const pend = (S.pending || 0) + conflictsGet().length;
    const t = S.lastSync ? Math.max(0, Math.round((Date.now() - S.lastSync.getTime()) / 1000)) : null;
    if (!S.online) { el.textContent = 'غير متصل'; chip.classList.add('off'); }
    else { el.textContent = 'مزامنة ' + (t === null ? '—' : (t < 60 ? t + 'ث' : Math.round(t / 60) + 'د')); chip.classList.remove('off'); }
    chip.style.color = pend ? 'var(--red)' : '';
    if (pend) el.textContent += ' · ' + pend + ' معلّقة';
  }

  function syncPanel() {
    const pend = queueGet();
    const conf = conflictsGet();
    const row = (title, body) => '<div class="tot"><span>' + title + '</span><b>' + body + '</b></div>';
    modal({
      title: 'حالة المزامنة', size: 'narrow',
      body: row('آخر مزامنة ناجحة', S.lastSync ? fmtDT(S.lastSync) : '—') +
        row('الاتصال', S.online ? 'متصل' : 'غير متصل') +
        row('فواتير في انتظار الإرسال', String(pend.length)) +
        row('فواتير فيها تعارض', String(conf.length)) +
        '<div class="hint" style="margin-top:10px">الفواتير المعلّقة بتتبعت تلقائي أول ما الاتصال يرجع. اللي فيها تعارض محتاجة قرار: ترحيل بالقوة (لو المشكلة رصيد) أو حذف.</div>' +
        (conf.length ? '<div style="margin-top:12px">' + conf.map((c, i) =>
          '<div style="border:1px solid var(--line);border-radius:10px;padding:9px 11px;margin-bottom:8px">' +
          '<div style="font-size:12.5px;font-weight:600">فاتورة محفوظة — ' + esc(String(c.at || '').slice(0, 16).replace('T', ' ')) + '</div>' +
          '<div style="font-size:11.5px;color:var(--red)">' + esc(c.reason) + '</div>' +
          '<div style="display:flex;gap:6px;margin-top:7px"><button class="btn ghost" data-force="' + i + '" style="font-size:11.5px;padding:3px 9px">ترحيل بالقوة</button>' +
          '<button class="btn ghost" data-drop="' + i + '" style="font-size:11.5px;padding:3px 9px;color:var(--red)">حذف</button></div></div>').join('') + '</div>'
          : ''),
      footer: '<button class="btn pri" data-now>مزامنة الآن</button><button class="btn" data-no>إغلاق</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-now]').onclick = async () => { close(); await flushQueue(); await refreshCatalog(true); toast('تمت المحاولة', 'ok'); };
        el.querySelectorAll('[data-force]').forEach(b => b.onclick = async () => {
          const c = conflictsGet()[Number(b.dataset.force)];
          if (!c) return;
          try {
            await api('sale', Object.assign({}, c.payload, { force: true }));
            const list = conflictsGet().filter((_, i) => i !== Number(b.dataset.force));
            conflictsSet(list);
            toast('اترحّلت بالقوة', 'ok');
            close(); refreshCatalog(true);
          } catch (e) { toast(e.message, 'bad'); }
        });
        el.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => {
          const list = conflictsGet().filter((_, i) => i !== Number(b.dataset.drop));
          conflictsSet(list);
          close();
          toast('اتحذفت من التعارضات', 'ok');
        });
      }
    });
  }

  /* ------------------------------------------------------------- تنبيهات */
  function toast(msg, type) {
    const host = document.getElementById('toast-host');
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
      (type === 'bad' ? '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/>' : '<path d="m4 12 5 5L20 6"/>') +
      '</svg><span>' + esc(msg) + '</span>';
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; el.style.transition = '.25s'; }, 2600);
    setTimeout(() => el.remove(), 3000);
  }

  /* --------------------------------------------------------------- النوافذ */
  function modal(opt) {
    const host = document.getElementById('modal-host');
    const mask = document.createElement('div');
    mask.className = 'mask';
    mask.innerHTML =
      '<div class="modal ' + (opt.size || '') + '">' +
      '<div class="m-h"><h3>' + esc(opt.title || '') + '</h3><div class="spacer"></div>' +
      '<button class="btn-icon" data-x type="button" aria-label="إغلاق"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
      '<div class="m-b">' + (opt.body || '') + '</div>' +
      (opt.footer ? '<div class="m-f">' + opt.footer + '</div>' : '') +
      '</div>';
    host.appendChild(mask);
    const close = () => { mask.remove(); if (opt.onClose) { try { opt.onClose(); } catch (e) { } } };
    mask.querySelector('[data-x]').onclick = close;
    mask.addEventListener('mousedown', e => { if (e.target === mask && !opt.locked) close(); });
    const el = mask.querySelector('.modal');
    if (opt.onMount) opt.onMount(el, close);
    return { el: el, close: close, mask: mask };
  }

  function confirmBox(title, msg, okText, cb) {
    modal({
      title: title, size: 'narrow',
      body: '<div style="font-size:13.5px;line-height:1.7">' + msg + '</div>',
      footer: '<button class="btn pri" data-ok>' + esc(okText || 'تأكيد') + '</button>' +
        '<button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-ok]').onclick = () => { close(); cb(); };
        el.querySelector('[data-no]').onclick = close;
      }
    });
  }

  /* --------------------------------------------------------------- الدخول */
  function renderLogin(data) {
    document.getElementById('login').hidden = false;
    document.getElementById('app').hidden = true;
    document.getElementById('login-store').textContent = (data.store && data.store.name) || 'هايبر ابن الوليد';
    document.getElementById('login-ver').textContent = data.version || '1.0';
    const body = document.getElementById('login-body');
    let picked = null;

    const users = data.users || [];
    function step1() {
      body.innerHTML =
        '<div style="font-size:12.5px;color:var(--ink2);margin-bottom:10px">اختار حسابك للدخول</div>' +
        users.map(u =>
          '<button class="uopt" data-u="' + u.id + '">' +
          '<span class="av">' + esc((u.name || '?').trim().charAt(0)) + '</span>' +
          '<span><b>' + esc(u.name) + '</b><em>' + esc(ROLE_AR[u.role] || u.role) + '</em></span>' +
          '</button>').join('');
      body.querySelectorAll('[data-u]').forEach(b => {
        b.onclick = () => {
          picked = users.find(x => String(x.id) === b.dataset.u);
          step2();
        };
      });
    }

    function step2() {
      body.innerHTML =
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">' +
        '<span class="av" style="width:34px;height:34px;border-radius:99px;background:var(--gs);color:var(--g2);display:grid;place-items:center;font-weight:600">' + esc(picked.name.charAt(0)) + '</span>' +
        '<div><b style="font-size:13.5px">' + esc(picked.name) + '</b><div style="font-size:11px;color:var(--ink2)">' + esc(ROLE_AR[picked.role] || picked.role) + '</div></div>' +
        '<button class="btn ghost" data-back style="margin-inline-start:auto;font-size:12px">تغيير</button></div>' +
        '<div class="fld"><label>الرقم السري</label>' +
        '<input type="password" id="pin" inputmode="numeric" maxlength="8" placeholder="••••" style="font-size:20px;letter-spacing:8px;text-align:center;padding:14px"></div>' +
        '<div class="err" id="pinerr" hidden></div>' +
        '<button class="btn pri lg" id="dologin" style="width:100%;justify-content:center;margin-top:14px">دخول</button>';
      const pin = body.querySelector('#pin');
      pin.focus();
      const go = async () => {
        const btn = body.querySelector('#dologin');
        btn.disabled = true;
        try {
          const r = await api('login', { username: picked.username || picked.name, pin: pin.value, device: deviceName() });
          S.token = r.token; S.user = r.user;
          localStorage.setItem('hyper_token', r.token);
          localStorage.setItem('hyper_user', JSON.stringify(r.user));
          document.getElementById('login').hidden = true;
          document.getElementById('app').hidden = false;
          await boot();
        } catch (e) {
          const err = body.querySelector('#pinerr');
          err.hidden = false; err.textContent = e.message;
          btn.disabled = false; pin.value = ''; pin.focus();
        }
      };
      body.querySelector('#dologin').onclick = go;
      pin.onkeydown = e => { if (e.key === 'Enter') go(); };
      body.querySelector('[data-back]').onclick = step1;
    }
    step1();
  }

  function deviceName() {
    if (!S.device) {
      S.device = 'كاشير 1';
      localStorage.setItem('hyper_device', S.device);
    }
    return S.device;
  }

  function logout(silent) {
    if (!silent) { api('logout').catch(() => { }); }
    S.token = ''; S.user = null;
    localStorage.removeItem('hyper_token');
    localStorage.removeItem('hyper_user');
    document.getElementById('app').hidden = true;
    document.getElementById('login').hidden = false;
    bootstrap();
  }

  /* ---------------------------------------------------------------- التنقل */
  const NAV = [
    { id: 'home', label: 'الرئيسية', icon: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/>' },
    { id: 'pos', label: 'الكاشير', icon: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.2l2.4 11.2h11.3l2.1-8.2H6"/>' },
    { id: 'items', label: 'الأصناف', icon: '<path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>' },
    { id: 'sections', label: 'الأقسام', icon: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>' },
    { id: 'stock', label: 'المخزون', icon: '<path d="M3 8.5h18"/><path d="M5 8.5V20h14V8.5"/><path d="M3 4.5h18v4H3z"/><path d="M9.5 12.5h5"/>' },
    { id: 'stocktake', label: 'الجرد', icon: '<rect x="4.5" y="4" width="15" height="17" rx="2.2"/><path d="M9 4V2.6h6V4"/><path d="m8.4 13.2 2.3 2.3 4.9-4.9"/>', mgr: true },
    { id: 'orders', label: 'طلبات الأونلاين', mgr: true, icon: '<path d="M4 7h16l-1.4 12.1a2 2 0 0 1-2 1.9H7.4a2 2 0 0 1-2-1.9z"/><path d="M8.5 7V5.5a3.5 3.5 0 0 1 7 0V7"/><path d="M9.5 12.5h5"/>' },
    { id: 'invoices', label: 'الفواتير', icon: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>' },
    { id: 'returns', label: 'المرتجعات', icon: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>' },
    { id: 'purchases', label: 'المشتريات', icon: '<path d="M4 6h16l-1.5 11.5a2 2 0 0 1-2 1.5H7.5a2 2 0 0 1-2-1.5z"/><path d="M8.5 6V4.5a3.5 3.5 0 0 1 7 0V6"/>', mgr: true },
    { id: 'suppliers', label: 'الموردون', icon: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.4 6-5.4s6 2.1 6 5.4"/><path d="M16 5.5a3 3 0 0 1 0 5.8"/><path d="M17.5 14.6c2.1.5 3.5 2.3 3.5 5.4"/>', mgr: true },
    { id: 'tills', label: 'الأدراج', icon: '<rect x="3" y="8" width="18" height="11" rx="2"/><path d="M3 12h18"/><path d="M8 8V5.5h8V8"/><path d="M12 15.5h.01"/>', mgr: true },
    { id: 'treasury', label: 'الخزينة', icon: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.4"/>', mgr: true },
    { id: 'loyalty', label: 'الولاء والعملاء', icon: '<path d="M20.5 8.6a4.7 4.7 0 0 0-8-2.4l-.5.5-.5-.5a4.7 4.7 0 1 0-6.6 6.7l7.1 7.1 7.1-7.1a4.7 4.7 0 0 0 1.4-4.3z"/>', mgr: true },
    { id: 'branches', label: 'الفروع', icon: '<path d="M4 20V9.5L12 4l8 5.5V20"/><path d="M9 20v-5h6v5"/><path d="M3 20h18"/>', mgr: true },
    { id: 'staff', label: 'الموظفين', icon: '<path d="M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20"/><circle cx="9.5" cy="7" r="3.4"/><path d="M17 11.5a3 3 0 1 0 0-6"/><path d="M21 20v-1.2a3.4 3.4 0 0 0-2.4-3.2"/>', mgr: true },
    { id: 'accounting', label: 'المحاسبة', icon: '<path d="M4 20h16"/><path d="M6 20V9l6-4 6 4v11"/><path d="M9.5 20v-5h5v5"/><path d="M9 11h6"/>', mgr: true },
    { id: 'factory', label: 'التصنيع', icon: '<path d="M4 8h13v6.5A4.5 4.5 0 0 1 12.5 19h-4A4.5 4.5 0 0 1 4 14.5z"/><path d="M17 9h2.2a2.3 2.3 0 0 1 0 4.6H17"/><path d="M6 5.5c0-1 1-1.2 1-2M10 5.5c0-1 1-1.2 1-2"/>', mgr: true },
    { id: 'backup', label: 'النسخ الاحتياطي', icon: '<path d="M12 3v11"/><path d="m7.5 9.5 4.5 4.5 4.5-4.5"/><path d="M4.5 16.5V19a1.6 1.6 0 0 0 1.6 1.6h11.8A1.6 1.6 0 0 0 19.5 19v-2.5"/>', mgr: true },
    { id: 'audit', label: 'سجل المراجعة', icon: '<path d="M5 4.5h9l5 5V20H5z"/><path d="M14 4.5V10h5"/><path d="M8.5 13h7M8.5 16.5h4.5"/>', mgr: true },
    { id: 'reports', label: 'التقارير', icon: '<path d="M4 19h16"/><rect x="6" y="11" width="3.2" height="8" rx="1"/><rect x="11" y="6" width="3.2" height="13" rx="1"/><rect x="16" y="9" width="3.2" height="10" rx="1"/>', mgr: true },
    { id: 'import', label: 'استيراد الأصناف', icon: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/>', mgr: true },
    { id: 'services', label: 'خدمات المدفوعات', icon: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/><path d="M6.5 15h3"/>', mgr: true }
  ];
  function navFor() {
    return NAV.filter(n => !n.mgr || isManager(S.user || {}));
  }

  const ICON_SET = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>';
  function svgWrap(icon) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg>'; }

  function renderBotnav() {
    const el = document.getElementById('botnav');
    if (!el) return;
    const ids = botnavList();
    const av = activeView();
    el.innerHTML = ids.map(id => {
      const n = NAV.find(x => x.id === id) || { id: id, label: 'الإعدادات', icon: ICON_SET };
      return '<button type="button" data-v="' + id + '" class="' + (av === id ? 'on' : '') + '">' + svgWrap(n.icon) + '<span>' + n.label + '</span></button>';
    }).join('') +
      '<button type="button" id="bn-more">' + svgWrap('<path d="M4 7h16M4 12h16M4 17h16"/>') + '<span>المزيد</span></button>';
    el.querySelectorAll('[data-v]').forEach(b => { b.onclick = () => go(b.dataset.v); });
    el.querySelector('#bn-more').onclick = openSheet;
  }

  function botnavForm() {
    const cur = botnavList();
    const all = navFor().concat([{ id: 'settings', label: 'الإعدادات' }]);
    modal({
      title: 'تخصيص الشريط السفلي', size: 'narrow',
      body: '<div class="hint" style="margin-bottom:10px">اختار من ٢ لـ ٤ أيقونات تظهر في الشريط السفلي. الباقي بيفضل متاح جوه «المزيد».</div>' +
        '<div class="bnav-pick">' + all.map(n =>
          '<label><input type="checkbox" value="' + n.id + '"' + (cur.includes(n.id) ? ' checked' : '') + '><span>' + n.label + '</span></label>').join('') + '</div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const picked = Array.from(el.querySelectorAll('.bnav-pick input:checked')).map(i => i.value);
          if (picked.length < 2 || picked.length > 4) { toast('اختار من ٢ لـ ٤ أيقونات', 'bad'); return; }
          try {
            const r = await api('botnav_save', { views: picked });
            S.user = Object.assign({}, S.user, { botnav: r.views });
            localStorage.setItem('hyper_user', JSON.stringify(S.user));
            renderBotnav();
            close();
            toast('تم تحديث الشريط السفلي', 'ok');
          } catch (e) { toast(e.message, 'bad'); }
        };
      }
    });
  }

  function openSheet() {
    const sheet = document.getElementById('msheet');
    const card = document.getElementById('ms-card');
    if (!sheet || !card) return;
    const u = S.user || {};
    const all = navFor().concat([{ id: 'settings', label: 'الإعدادات', icon: ICON_SET }]);
    card.innerHTML =
      '<div class="ms-grip"></div>' +
      '<div class="ms-user"><span class="av">' + ((u.name || '?').trim().charAt(0)) + '</span>' +
      '<span><b>' + (u.name || '') + '</b><em>' + (ROLE_AR[u.role] || u.role || '') + '</em></span></div>' +
      '<div class="ms-grid">' + all.map(n =>
        '<button type="button" data-v="' + n.id + '" class="' + (activeView() === n.id ? 'on' : '') + '">' + svgWrap(n.icon) + '<span>' + n.label + '</span></button>').join('') + '</div>' +
      '<div class="ms-rows">' +
      '<button type="button" data-act="botnav">' + svgWrap('<rect x="3" y="4" width="18" height="4" rx="1.5"/><rect x="3" y="14" width="7" height="6" rx="1.5"/><rect x="12" y="14" width="9" height="6" rx="1.5"/>') + '<span>تخصيص الشريط السفلي</span></button>' +
      '<button type="button" data-act="theme">' + svgWrap(theme() === 'dark' ? SUN : MOON) + '<span>' + (theme() === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن') + '</span></button>' +
      '<button type="button" data-act="install">' + svgWrap('<path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>') + '<span>تثبيت البرنامج على الجهاز</span></button>' +
      '<button type="button" data-act="shift">' + svgWrap('<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>') + '<span>' + (S.shift ? 'تقفيل الوردية' : 'فتح وردية') + '</span></button>' +
      '<button type="button" data-act="logout" class="danger">' + svgWrap('<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13A1.5 1.5 0 0 1 18.5 20H15"/><path d="M10 8 6 12l4 4"/><path d="M6 12h9"/>') + '<span>تسجيل الخروج</span></button>' +
      '</div>' +
      '<div class="ms-note">' + deviceName() + ' · ' + (S.shift ? 'وردية مفتوحة' : 'لا توجد وردية مفتوحة') + '</div>';
    card.querySelectorAll('[data-v]').forEach(b => { b.onclick = () => { closeSheet(); go(b.dataset.v); }; });
    card.querySelectorAll('[data-act]').forEach(b => {
      b.onclick = () => {
        const act = b.dataset.act;
        if (act === 'theme') { toggleTheme(); openSheet(); return; }
        if (act === 'botnav') { closeSheet(); botnavForm(); return; }
        if (act === 'install') { closeSheet(); installHelp(); return; }
        closeSheet();
        if (act === 'logout') confirmBox('تسجيل الخروج', 'هل تريد الخروج من الحساب؟', 'خروج', () => logout(false));
        if (act === 'shift') { shiftDialog().then(loadShift); }
      };
    });
    sheet.classList.add('open');
  }
  function closeSheet() {
    const sheet = document.getElementById('msheet');
    if (sheet) sheet.classList.remove('open');
  }

  function renderRail() {
    const rail = document.getElementById('rail');
    const av = activeView();
    rail.innerHTML = navFor().map(n =>
      '<a href="#' + n.id + '" data-v="' + n.id + '" class="' + (av === n.id ? 'on' : '') + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' + n.icon + '</svg>' +
      '<span>' + n.label + '</span></a>').join('') +
      '<div class="sep"></div>' +
      '<a href="#settings" data-v="settings" class="' + (av === 'settings' ? 'on' : '') + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' + ICON_SET + '</svg>' +
      '<span>الإعدادات</span></a>';
    const oLink = rail.querySelector('a[data-v="orders"]');
    if (oLink) oLink.insertAdjacentHTML('beforeend', '<span class="bell-count" data-orders-badge hidden></span>');
    rail.querySelectorAll('[data-v]').forEach(a => {
      a.onclick = e => { e.preventDefault(); go(a.dataset.v); };
    });
  }

  function go(view) {
    // فاتورة مفتوحة على الكاشير: أي شاشة تانية بتفتح في نافذة فوقها، مش بدل منها
    if (view !== 'pos' && invoiceOpen()) { openWin(view); return; }
    if (WIN.view) {
      if (view === 'pos') { closeWin(); return; }
      // مفيش فاتورة مفتوحة: النافذة بتتقفل والتنقل بيبقى عادي
      closeWin();
    }
    S.view = view;
    location.hash = view;
    renderRail();
    renderBotnav();
    const main = document.getElementById('view');
    main.innerHTML = '';
    const fn = S.views[view] || S.views.pos;
    fn(main);
    main.scrollTop = 0;
  }

  /* ---------------------------------------- نافذة فوق شاشة الكاشير */
  // الفاتورة والسلة والعميل بيفضلوا زي ما هما جوه شاشة الكاشير،
  // وأي شاشة تانية بتفتح فوقها في نافذة لوحدها تتقفل أو تتصغّر.
  const WIN = { view: '', min: false, onCat: null };

  function activeView() { return WIN.view || S.view; }
  function invoiceOpen() { return !!(S.view === 'pos' && S.cart && S.cart.length); }

  function winHostEl() {
    let h = document.getElementById('winhost');
    if (!h) {
      h = document.createElement('div');
      h.id = 'winhost';
      const app = document.getElementById('app');
      if (app) app.appendChild(h); else document.body.appendChild(h);
    }
    return h;
  }

  function openWin(view) {
    const fn = S.views[view];
    if (!fn) { return; }
    if (!WIN.view) WIN.onCat = S.onCatalog || null;
    const n = NAV.find(x => x.id === view) || { label: view === 'settings' ? 'الإعدادات' : view };
    const host = winHostEl();
    host.innerHTML =
      '<div class="win" id="win">' +
      '<div class="win-h">' +
      '<b>' + esc(n.label) + '</b><div class="spacer"></div>' +
      '<button class="btn-icon" type="button" data-wmin title="تصغير"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 12h12"/></svg></button>' +
      '<button class="btn-icon" type="button" data-wclose title="إغلاق"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
      '</div>' +
      '<div class="win-b" id="win-body"></div>' +
      '</div>';
    WIN.view = view; WIN.min = false;
    host.querySelector('[data-wclose]').onclick = () => closeWin();
    host.querySelector('[data-wmin]').onclick = () => minWin();
    const box = host.querySelector('#win-body');
    try { fn(box); } catch (e) { box.innerHTML = '<div class="err">' + esc(e.message || 'حصل خطأ') + '</div>'; }
    renderRail(); renderBotnav();
  }

  function closeWin() {
    const host = document.getElementById('winhost');
    if (host) host.innerHTML = '';
    WIN.view = ''; WIN.min = false;
    if (WIN.onCat) { S.onCatalog = WIN.onCat; WIN.onCat = null; }
    renderRail(); renderBotnav();
    const s = document.getElementById('scan');
    if (s && S.view === 'pos') s.focus();
  }

  function minWin() {
    const w = document.getElementById('win');
    if (!w) return;
    WIN.min = !WIN.min;
    w.classList.toggle('min', WIN.min);
    const b = w.querySelector('[data-wmin]');
    if (b) {
      b.title = WIN.min ? 'تكبير' : 'تصغير';
      b.innerHTML = WIN.min
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9V4h5M20 15v5h-5"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 12h12"/></svg>';
    }
    if (WIN.min) { const s = document.getElementById('scan'); if (s) s.focus(); }
  }

  /* ------------------------------------------------------- رفع الصور */
  async function uploadImage(file, max) {
    if (!file) throw new Error('اختار صورة الأول');
    const fd = new FormData();
    fd.append('file', file);
    if (max) fd.append('max', String(max));
    const res = await fetch('api.php?action=upload_image', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + S.token },
      body: fd
    });
    const j = await res.json().catch(() => null);
    if (!j || j.ok === false) throw new Error((j && (j.error || j.message)) || 'مش قادر أرفع الصورة');
    return j.url;
  }

  /* --------------------------------------------------- مستحقات الموردين (أجل) */
  let duesTimer = null;
  async function paintDues() {
    const btn = document.getElementById('btn-dues');
    const cnt = document.getElementById('dues-count');
    if (!btn || !cnt) return;
    const mgr = S.user && (S.user.role === 'owner' || S.user.role === 'manager');
    btn.hidden = !mgr;
    if (!mgr) return;
    btn.onclick = () => go('suppliers');
    try {
      const d = await api('dues_summary', {});
      const late = Number(d.overdue_count || 0);
      const soon = Number(d.soon_count || 0);
      const total = late + soon;
      cnt.hidden = total === 0;
      cnt.textContent = String(total);
      cnt.style.background = late > 0 ? '#a8271f' : '';
      btn.title = late > 0
        ? 'متأخر: ' + late + ' (' + money(d.overdue_amount) + ' ج.م) — مستحق خلال أسبوع: ' + soon
        : 'مستحق خلال أسبوع: ' + soon + ' (' + money(d.soon_amount) + ' ج.م)';
    } catch (e) { cnt.hidden = true; }
    if (!duesTimer) { duesTimer = setInterval(function () { if (S.user) { paintDues(); } }, 120000); }
  }

  /* --------------------------------------------------------------- الترويسة */
  function paintHeader() {
    document.getElementById('store-name').textContent = S.store.name;
    document.getElementById('store-branch').textContent = S.store.branch;
    document.getElementById('device-name').textContent = deviceName();
    if (S.user) {
      document.getElementById('user-name').textContent = S.user.name;
      document.getElementById('user-role').textContent = ROLE_AR[S.user.role] || S.user.role;
      document.getElementById('user-av').textContent = (S.user.name || '?').trim().charAt(0);
    }
    paintDues();
    const bell = document.getElementById('btn-bell');
    if (bell) bell.onclick = () => { if (S.views && S.views.orders) { go('orders'); } else { ordersPanel(); } };
    paintBell();
    const th = document.getElementById('btn-theme');
    if (th) th.onclick = toggleTheme;
    const more = document.getElementById('btn-more');
    if (more) more.onclick = openSheet;
    const msheet = document.getElementById('msheet');
    if (msheet) msheet.querySelectorAll('[data-close]').forEach(m => { m.onclick = closeSheet; });
    wireInstall();
    const sc = document.getElementById('chip-shift');
    if (sc) sc.onclick = () => shiftDialog().then(loadShift);
    const menu = document.getElementById('user-menu');
    document.getElementById('btn-user').onclick = e => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    };
    document.addEventListener('click', () => { menu.hidden = true; });
    menu.onclick = e => {
      const act = e.target.dataset.act;
      if (!act) return;
      menu.hidden = true;
      if (act === 'logout') confirmBox('تسجيل الخروج', 'هل تريد الخروج من الحساب؟', 'خروج', () => logout(false));
      if (act === 'settings') go('settings');
      if (act === 'shift') { shiftDialog().then(loadShift); }
    };
  }

  function tickClock() {
    const el = document.getElementById('clock');
    if (!el) return;
    const d = new Date();
    el.textContent = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* --------------------------------------------------------------- الوردية */
  async function loadShift() {
    const chip = document.getElementById('chip-shift');
    if (!chip) return;
    try {
      const r = await api('shift_current', {});
      S.shift = r.shift;
      chip.hidden = false;
      if (r.shift) {
        chip.classList.remove('warn');
        chip.innerHTML = '<i class="dot"></i><span>وردية مفتوحة من ' + A_esc(r.shift.opened_at.slice(11, 16)) + '</span>';
      } else {
        chip.classList.add('warn');
        chip.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 2"/></svg><span>ابدأ وردية</span>';
      }
    } catch (e) { chip.hidden = true; }
  }
  function A_esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function payRows(list) {
    if (!list || !list.length) return '<div class="hint" style="margin:8px 0">مفيش حركة دفع في الوردية دي.</div>';
    return list.map(m => '<div class="mach-row"><span class="nm">' + esc(m.name) + '</span>' +
      '<span class="sp"></span><b>' + money(m.amount) + '</b></div>').join('');
  }

  function machRows(list) {
    if (!list || !list.length) return '<div class="hint" style="margin:8px 0">مفيش عمليات على مكنات المدفوعات في الوردية دي.</div>';
    return list.map(m => '<div class="mach-row">' + (m.color ? '<i class="scdot" style="background:' + esc(m.color) + '"></i>' : '') + '<span class="nm">' + esc(m.name) + '</span>' +
      '<span style="color:var(--ink3);font-size:11.5px">' + m.count + ' عملية</span>' +
      '<span class="sp"></span><b>' + money(m.net) + '</b></div>').join('');
  }

  async function shiftDialog() {
    let cur = null, machines = [], payList = [];
    try { const r = await api('shift_summary'); cur = r.shift; machines = r.machines || []; payList = r.payments || []; }
    catch (e) { toast(e.message, 'bad'); return; }
    if (!cur) {
      modal({
        title: 'فتح وردية', size: 'narrow',
        body: '<div class="fld"><label>النقدية الافتتاحية في الدرج</label>' +
          '<input type="text" inputmode="decimal" id="opencash" value="0.00" style="font-size:18px;text-align:center"></div>' +
          '<div class="hint">تُسجَّل الوردية باسمك على هذا الجهاز، وتُقفل بنهاية اليوم بمطابقة النقدية.</div>',
        footer: '<button class="btn pri" data-ok>فتح الوردية</button><button class="btn" data-no>إلغاء</button>',
        onMount: (el, close) => {
          el.querySelector('[data-no]').onclick = close;
          el.querySelector('[data-ok]').onclick = async () => {
            try {
              await api('shift_open', { opening_cash: parseNum(el.querySelector('#opencash').value), device: deviceName() });
              close(); toast('تم فتح الوردية', 'ok');
            } catch (e) { toast(e.message, 'bad'); }
          };
        }
      });
    } else {
      modal({
        title: 'تقفيل الوردية', size: 'narrow',
        body: '<div class="tot"><span>بدأت</span><b>' + esc(cur.opened_at.slice(11, 16)) + '</b></div>' +
          '<div class="tot"><span>النقدية الافتتاحية</span><b>' + money(cur.opening_cash) + '</b></div>' +
          '<div style="margin-top:12px;border-top:1px solid var(--line2);padding-top:6px">' +
          '<div style="font-size:12px;color:var(--ink2);font-weight:600;margin-bottom:2px">تحصيل طرق الدفع</div>' +
          payRows(payList) + '</div>' +
          '<div style="margin-top:10px;border-top:1px solid var(--line2);padding-top:6px">' +
          '<div style="font-size:12px;color:var(--ink2);font-weight:600;margin-bottom:2px">حساب المكنات (خدمات مدفوعة)</div>' +
          machRows(machines) + '</div>' +
          '<div class="fld" style="margin-top:12px"><label>النقدية المعدودة في الدرج</label>' +
          '<input type="text" inputmode="decimal" id="countcash" value="0.00" style="font-size:18px;text-align:center"></div>' +
          '<div class="fld" style="margin-top:10px"><label>ملاحظة على الوردية (اختياري)</label>' +
          '<textarea id="shiftnote" rows="2" placeholder="مثال: اشتغلت من فرع المهندسين النهاردة" style="width:100%;padding:9px;border:1.5px solid var(--line);border-radius:9px;font-family:inherit;font-size:13.5px;resize:vertical"></textarea>' +
          '<div class="hint">لو الشغل اتعمل من فرع تاني، اكتبه هنا — الملاحظة بتتحفظ مع الوردية عشان المخزون والموردين والحسابات والتقارير يتصححوا والأرصدة تتعدّل.</div></div>',
        footer: '<button class="btn pri" data-ok>تقفيل</button><button class="btn" data-no>إلغاء</button>',
        onMount: (el, close) => {
          el.querySelector('[data-no]').onclick = close;
          el.querySelector('[data-ok]').onclick = async () => {
            try {
              const r = await api('shift_close', { counted_cash: parseNum(el.querySelector('#countcash').value), note: (el.querySelector('#shiftnote') || {}).value || '' });
              close();
              const mach = (r.machines || []).map(m => m.name + ': ' + money(m.net)).join(' · ');
              modal({
                title: 'تقفيل الوردية', size: 'narrow',
                body: '<div class="tot"><span>المتوقع في الدرج</span><b>' + money(r.expected) + '</b></div>' +
                  '<div class="tot"><span>المعدود</span><b>' + money(r.counted) + '</b></div>' +
                  '<div class="tot big"><span>الفرق</span><b style="color:' + (Math.abs(r.diff) < 0.01 ? 'var(--g2)' : 'var(--red)') + '">' + money(r.diff) + '</b></div>' +
                  '<div style="margin-top:12px;border-top:1px solid var(--line2);padding-top:6px">' +
                  '<div style="font-size:12px;color:var(--ink2);font-weight:600;margin-bottom:2px">تحصيل طرق الدفع</div>' +
                  payRows(r.payments) + '</div>' +
                  '<div style="margin-top:10px;border-top:1px solid var(--line2);padding-top:6px">' +
                  '<div style="font-size:12px;color:var(--ink2);font-weight:600;margin-bottom:2px">حساب المكنات (خدمات مدفوعة)</div>' +
                  machRows(r.machines) + '</div>' +
                  '<div class="hint">' + (mach ? 'كل مكنة لها حسابها: ' + esc(mach) : '') + '</div>',
                footer: '<button class="btn pri" data-ok>تم</button>',
                onMount: (el2, c2) => { el2.querySelector('[data-ok]').onclick = c2; }
              });
              loadShift();
            } catch (e) { toast(e.message, 'bad'); }
          };
        }
      });
    }
  }

  /* -------------------------------------------------------------- البيانات */
  async function bootstrap() {
    try {
      const d = await api('bootstrap', {});
      S.store = d.store; S.settings = d.settings || {};
      if (S.token && S.user) {
        document.getElementById('login').hidden = true;
        document.getElementById('app').hidden = false;
        await boot();
      } else {
        renderLogin(d);
      }
    } catch (e) {
      document.getElementById('login').hidden = false;
      document.getElementById('app').hidden = true;
      document.getElementById('login-body').innerHTML =
        '<div class="err">' + esc(e.message) + '</div><button class="btn pri lg" id="retry" style="width:100%;justify-content:center">إعادة المحاولة</button>';
      document.getElementById('retry').onclick = bootstrap;
    }
  }

  async function boot() {
    paintHeader();
    renderRail();
    renderBotnav();
    try {
      const me = await api('me', {});
      S.user = me.user;
    } catch (e) { return; }
    await refreshCatalog();
    const h = (location.hash || '').replace('#', '');
    go(S.views[h] ? h : 'pos');
    loadShift();
    tickClock();
    setInterval(tickClock, 20000);
    setInterval(() => { if (S.online) refreshCatalog(true); }, 25000);
    setInterval(() => { if (queueGet().length) flushQueue(); }, 12000);
    setInterval(paintSync, 5000);
    const syncChip = document.getElementById('chip-sync');
    if (syncChip) syncChip.onclick = syncStatus;
    paintSync();
    if (window.HyperSync) { window.HyperSync.init().then(() => { if (window.HyperSync.onChange) window.HyperSync.onChange(() => { renderPending(); }); }); }
    setInterval(() => { if (S.token && S.online) flushQueue(); }, 20000);
    pollOrders();
    setInterval(pollOrders, 15000);
    window.addEventListener('online', () => { setOnline(true); flushQueue(); });
    flushQueue();
  }

  async function refreshCatalog(quiet) {
    if (S.syncing) return;
    S.syncing = true;
    try {
      const d = await api('catalog', {});
      S.sections = d.sections;
      S.items = d.items;
      S.machines = d.machines || S.machines || [];
      S.payMethods = d.pay_methods || S.payMethods || [];
      S.warehouses = d.warehouses || S.warehouses || [];
      S.branches = d.branches || S.branches || [];
      S.units = d.units || S.units || [];
      S.lastSync = new Date();
      localStorage.setItem('hyper_cache', JSON.stringify({ sections: d.sections, items: d.items, t: Date.now() }));
      if (typeof S.onCatalog === 'function') { S.onCatalog(); }
    } catch (e) {
      const c = safeParse(localStorage.getItem('hyper_cache'));
      if (c) {
        S.sections = c.sections; S.items = c.items;
        S.machines = c.machines || S.machines || [];
        S.payMethods = c.pay_methods || S.payMethods || [];
      }
      if (e.status !== 0) toast(e.message, 'bad');
    }
    S.syncing = false;
    renderPending();
  }

  function itemById(id) { return S.items.find(i => i.id === Number(id)) || null; }
  function sectionName(id) {
    const s = S.sections.find(x => x.id === Number(id));
    return s ? s.name : 'بدون قسم';
  }
  function mainSections() { return S.sections.filter(s => !s.parent_id); }

  const BOT_ALL = ['home', 'pos', 'items', 'sections', 'stock', 'stocktake', 'invoices', 'returns', 'settings', 'services', 'purchases', 'suppliers', 'treasury', 'import', 'reports', 'factory', 'loyalty', 'staff', 'accounting', 'audit', 'backup', 'tills'];
  function botnavList() {
    const mgr = isManager(S.user || {});
    const b = (S.user && Array.isArray(S.user.botnav))
      ? S.user.botnav.filter(v => BOT_ALL.includes(v) && (!['services', 'purchases', 'suppliers', 'treasury', 'import', 'reports', 'factory', 'loyalty', 'staff', 'accounting', 'stocktake', 'audit', 'backup', 'tills'].includes(v) || mgr)) : [];
    return b.length >= 2 ? b.slice(0, 4) : ['home', 'pos', 'items', 'stock'];
  }

  function warehouses() { return S.warehouses || []; }
  function cashierWh() { const w = warehouses().find(x => x.is_default); return w ? w.id : 1; }
  function mfgWh() { const w = warehouses().find(x => !x.is_default && (x.name || '').indexOf('التصنيع') >= 0); return w ? w.id : cashierWh(); }
  function whName(id) { const w = warehouses().find(x => x.id === Number(id)); return w ? w.name : '—'; }
  function whQty(item, whId) {
    if (!item) return 0;
    const m = item.qty_all || {};
    if (m[String(whId)] != null) return parseNum(m[String(whId)]);
    return Number(whId) === cashierWh() ? parseNum(item.qty) : parseNum(item.qty_mfg);
  }
  function machines() { return S.machines || []; }
  function payMethods() { return S.payMethods || []; }
  function payMethodName(code) {
    const m = payMethods().find(x => x.code === code);
    if (m) return m.name;
    if (code === 'cash') return 'كاش';
    if (code === 'visa') return 'فيزا';
    return code || '';
  }
  function cashMethod() {
    return payMethods().find(m => m.is_cash) || { code: 'cash', name: 'كاش', is_cash: true };
  }
  function machineName(code) {
    const m = machines().find(x => x.code === code);
    if (m) return m.name;
    if (code === 'fawry') return 'فوري';
    if (code === 'makseb') return 'مكسب';
    return code || 'خدمة';
  }
  function machineColors() {
    const out = {};
    machines().forEach(m => { if (m.color) out[m.code] = m.color; });
    return out;
  }
  function sectionColor(id) {
    let sid = Number(id), guard = 0;
    while (sid && guard++ < 6) {
      const s = S.sections.find(x => Number(x.id) === sid);
      if (!s) return null;
      if (s.color) return s.color;
      sid = s.parent_id ? Number(s.parent_id) : 0;
    }
    return null;
  }
  function itemColor(it) {
    if (!it) return null;
    if (it.kind === 'service') {
      const mc = machineColors();
      return (it.machine && mc[it.machine]) ? mc[it.machine] : null;
    }
    return sectionColor(it.section_id);
  }
  function subSections(pid) { return S.sections.filter(s => Number(s.parent_id) === Number(pid)); }
  function descendants(pid, acc) {
    acc = acc || [Number(pid)];
    S.sections.filter(s => Number(s.parent_id) === Number(pid)).forEach(s => {
      if (!acc.includes(s.id)) { acc.push(s.id); descendants(s.id, acc); }
    });
    return acc;
  }
  function sectionItems(pid) {
    const ids = descendants(pid);
    return S.items.filter(i => ids.includes(Number(i.section_id)));
  }

  /* --------------------------------------------------- طلبات أونلاين (جرس) */
  let bellCount = 0, ordersSince = -1;

  function paintBell() {
    const b = document.getElementById('bell-count');
    if (!b) return;
    b.hidden = bellCount <= 0;
    b.textContent = bellCount;
  }

  function ringBell() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const t = ctx.currentTime;
      [0, 0.2].forEach((d, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = i ? 1240 : 900;
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.exponentialRampToValueAtTime(0.28, t + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.38);
        o.connect(g); g.connect(ctx.destination);
        o.start(t + d); o.stop(t + d + 0.42);
      });
      setTimeout(() => ctx.close(), 1400);
    } catch (e) { }
  }

  async function pollOrders() {
    if (!S.token) return;
    try {
      const r = await api('orders_watch', { since: Math.max(0, ordersSince) });
      bellCount = r.count;
      paintBell();
      if (ordersSince === -1) {
        ordersSince = r.max_id;
      } else if (r.has_new) {
        ordersSince = r.max_id;
        ringBell();
        toast('طلب أونلاين جديد — عندك ' + r.count + ' طلب مستني', 'ok');
        if (S.view === 'home' && typeof S.onCatalog === 'function') { /* تحديث تلقائي */ }
      }
    } catch (e) { }
  }

  async function ordersPanel() {
    let data;
    try { data = await api('orders_list', { status: 'new' }); }
    catch (e) { toast(e.message, 'bad'); return; }
    const list = data.orders;
    const body = list.length
      ? list.map(o => '<div class="ord" data-o="' + o.id + '">' +
        '<div class="ord-h"><b>طلب #' + o.no + '</b><span class="badge info">جديد</span><span class="sp"></span>' +
        '<b style="color:var(--g2)">' + money(o.total) + ' ج.م</b></div>' +
        '<div class="ord-i">' + o.items.map(i => esc(i.name) + ' × ' + (Math.round(i.qty * 1000) / 1000)).join(' · ') + '</div>' +
        '<div class="ord-i">العميل: ' + esc(o.customer_name || '—') + (o.phone ? ' · ' + esc(o.phone) : '') + '</div>' +
        (o.address ? '<div class="ord-i">العنوان: ' + esc(o.address) + '</div>' : '') +
        '<div class="ord-i" style="color:var(--ink3)">' + fmtDT(o.created_at) + '</div>' +
        '<div class="ord-f"><button class="btn pri" data-ok="' + o.id + '">تأكيد وتحويل لفاتورة</button>' +
        '<button class="btn" data-cancel="' + o.id + '">إلغاء الطلب</button></div></div>').join('')
      : '<div class="empty">مفيش طلبات جديدة دلوقتي</div>';

    const m = modal({
      title: 'طلبات أونلاين جديدة', size: 'wide', body: body,
      footer: '<div class="spacer"></div><button class="btn" data-x>إغلاق</button>',
      onMount: (el, close) => {
        el.querySelector('[data-x]').onclick = close;
        el.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => {
          b.disabled = true;
          try {
            const r = await api('order_confirm', { id: Number(b.dataset.ok), device: deviceName() });
            toast('اتحول لفاتورة رقم ' + r.invoice.no, 'ok');
            await refreshCatalog(true);
            close(); pollOrders();
            if (A.receiptModal) A.receiptModal(r.invoice);
          } catch (e) { toast(e.message, 'bad'); b.disabled = false; }
        });
        el.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => {
          try { await api('order_cancel', { id: Number(b.dataset.cancel) }); toast('الطلب اتلغى', 'ok'); close(); pollOrders(); }
          catch (e) { toast(e.message, 'bad'); }
        });
      }
    });
    return m;
  }

  /* --------------------------------------------- حالة المزامنة والمراجعة */
  async function syncStatus() {
    const rows = window.HyperSync ? await window.HyperSync.list() : [];
    let review = [];
    if (isManager(S.user || {})) {
      try { const rv = await api('review_list', {}); review = rv.invoices || []; } catch (e) { }
    }
    const stAr = { pending: 'في انتظار الإرسال', done: 'اترفعت', conflict: 'مرفوضة' };
    const stCls = { pending: 'warn', done: 'ok', conflict: 'bad' };
    const q = rows.slice().reverse().map(r =>
      '<tr><td class="num" style="font-size:11.5px">' + esc(String(r.uuid).slice(0, 14)) + '</td>' +
      '<td><span class="badge ' + (stCls[r.status] || 'info') + '">' + (stAr[r.status] || r.status) + '</span>' +
      (r.error ? '<div style="font-size:10.5px;color:var(--red)">' + esc(String(r.error).slice(0, 50)) + '</div>' : '') + '</td>' +
      '<td style="white-space:nowrap">' +
      (r.status === 'pending' ? '<button class="btn ghost" data-retry="' + esc(r.uuid) + '" style="font-size:11px;padding:3px 8px">حاول دلوقتي</button>' : '') +
      (r.status !== 'done' ? '<button class="btn ghost" data-drop="' + esc(r.uuid) + '" style="font-size:11px;padding:3px 8px;color:var(--red)">حذف</button>' : '') +
      '</td></tr>').join('');
    const rv = review.map(v => {
      const lines = (v.lines || []).map(l =>
        '<tr><td>' + esc(l.name || '') + '</td>' +
        '<td class="n"><input type="text" inputmode="decimal" data-qty="' + v.id + ':' + l.item_id + '" value="' + (l.qty || 1) + '" style="width:64px;text-align:center"></td>' +
        '<td class="n"><input type="text" inputmode="decimal" data-price="' + v.id + ':' + l.item_id + '" value="' + (l.price || l.client_price || 0) + '" style="width:74px;text-align:center"></td></tr>').join('');
      return '<div style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:10px">' +
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>فاتورة الجهاز ' + esc(v.device || '') + '</b>' +
        '<span class="badge warn">' + money(v.total) + ' ج.م</span>' +
        '<span style="font-size:11.5px;color:var(--ink2)">' + esc(String(v.reason || '').slice(0, 80)) + '</span></div>' +
        '<div class="tw" style="margin:8px 0"><table class="tbl"><thead><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th></tr></thead><tbody>' + lines + '</tbody></table></div>' +
        '<input type="text" placeholder="ملاحظة المدير (تظهر في السجل)" data-note="' + v.id + '" style="width:100%;margin-bottom:8px">' +
        '<div style="display:flex;gap:8px"><button class="btn pri" data-approve="' + v.id + '" style="font-size:12px;padding:6px 14px">اعتماد وترحيل</button>' +
        '<button class="btn danger" data-reject="' + v.id + '" style="font-size:12px;padding:6px 14px">رفض</button></div></div>';
    }).join('');
    const m = modal({
      title: 'حالة المزامنة ومراجعة الفواتير', size: 'wide',
      body: '<div class="tot"><span>الاتصال</span><b>' + (S.online ? 'متصل' : 'غير متصل') + '</b></div>' +
        '<div class="tot"><span>فواتير على الجهاز</span><b>' + rows.length + '</b></div>' +
        '<h3 style="font-size:13px;margin:14px 0 6px">فواتير محفوظة على الجهاز</h3>' +
        (rows.length ? '<div class="tw"><table class="tbl"><thead><tr><th>الفاتورة</th><th>الحالة</th><th></th></tr></thead><tbody>' + q + '</tbody></table></div>'
          : '<div class="hint">مفيش فواتير محفوظة على الجهاز.</div>') +
        (isManager(S.user || {}) ? '<h3 style="font-size:13px;margin:16px 0 6px">مراجعة المدير (' + review.length + ')</h3>' +
          (review.length ? rv : '<div class="hint">مفيش فواتير محتاجة مراجعة.</div>') : ''),
      footer: '<button class="btn pri" data-now>مزامنة الآن</button><button class="btn" data-no>إغلاق</button>'
    });
    m.querySelector('[data-no]').onclick = () => m.close();
    m.querySelector('[data-now]').onclick = async () => { m.close(); await flushQueue(); syncStatus(); };
    m.querySelectorAll('[data-retry]').forEach(b => b.onclick = async () => { await window.HyperSync.retryNow(b.dataset.retry); m.close(); await flushQueue(); syncStatus(); });
    m.querySelectorAll('[data-drop]').forEach(b => b.onclick = async () => { await window.HyperSync.drop(b.dataset.drop); m.close(); syncStatus(); });
    const decide = async (id, action) => {
      const noteEl = m.querySelector('[data-note="' + id + '"]');
      const lines = [];
      m.querySelectorAll('[data-qty^="' + id + ':"]').forEach(qEl => {
        const itemId = Number(qEl.dataset.qty.split(':')[1]);
        const pEl = m.querySelector('[data-price="' + id + ':' + itemId + '"]');
        lines.push({ item_id: itemId, qty: parseFloat(qEl.value) || 1, price: parseFloat(pEl ? pEl.value : '0') || 0 });
      });
      try {
        const r = await api('review_decide', { id: id, action: action, note: noteEl ? noteEl.value.trim() : '', lines: lines });
        toast(action === 'approve' ? ('اتعمدت واترحّلت — فاتورة رقم ' + (r.invoice ? r.invoice.no : '')) : 'اترفضت', 'ok');
        m.close(); syncStatus();
      } catch (e) { toast(e.message, 'bad'); }
    };
    m.querySelectorAll('[data-approve]').forEach(b => b.onclick = () => decide(Number(b.dataset.approve), 'approve'));
    m.querySelectorAll('[data-reject]').forEach(b => b.onclick = () => decide(Number(b.dataset.reject), 'reject'));
  }

  /* ------------------------------------------------------- الوضع والتثبيت */
  const THEME_KEY = 'hyper_theme';
  const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

  function theme() { return localStorage.getItem(THEME_KEY) || 'light'; }
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(THEME_KEY, t);
    const b = document.getElementById('btn-theme');
    if (b) b.innerHTML = t === 'dark' ? SUN : MOON;
    // الرسومات البيانية بتاخد ألوانها وقت الرسم — بنعيد رسم التقارير بس عند تبديل الثيم
    if (S.view === 'reports' && S.views && S.views.reports) {
      const main = document.getElementById('view');
      if (main) { main.innerHTML = ''; S.views.reports(main); }
    }
  }
  function toggleTheme() { applyTheme(theme() === 'dark' ? 'light' : 'dark'); }

  let installPrompt = null;
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  }
  function installHelp() {
    modal({
      title: 'تثبيت البرنامج على الجهاز', size: 'narrow',
      body: '<div style="font-size:13px;line-height:1.9">' +
        '<div style="margin-bottom:10px">البرنامج بيتثبت كأيقونة على الكمبيوتر أو الموبايل، ويفتح في شاشة كاملة زي أي تطبيق:</div>' +
        '<div><b>كروم / إيدج على الكمبيوتر:</b> من أيقونة التثبيت اللي في شريط العنوان، أو قائمة ⋮ ← تثبيت التطبيق.</div>' +
        '<div><b>أندرويد (كروم):</b> قائمة ⋮ ← إضافة إلى الشاشة الرئيسية.</div>' +
        '<div><b>آيفون (سفاري):</b> زر المشاركة ← إضافة إلى الشاشة الرئيسية.</div>' +
        '<div style="margin-top:10px;color:var(--ink2);font-size:12px">بعد التثبيت هيبقى فيه أيقونة باسم المتجر على الجهاز، وتفتح على الكاشير مباشرة.</div>' +
        '</div>',
      footer: '<button class="btn pri" data-ok>تمام</button>',
      onMount: (el, close) => { el.querySelector('[data-ok]').onclick = close; }
    });
  }
  function wireInstall() {
    const btn = document.getElementById('btn-install');
    if (!btn) return;
    btn.hidden = isStandalone();
    btn.onclick = async () => {
      if (installPrompt) {
        installPrompt.prompt();
        try { await installPrompt.userChoice; } catch (e) { }
        installPrompt = null;
      } else {
        installHelp();
      }
    };
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });

  function start() {
    applyTheme(theme());
    bootstrap();
    wireInstall();
    const isDev = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
    if (!isDev && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
      // نفس رقم نسخة الملفات اللي في index.html — كل تحديث بيسجّل عامل خدمة جديد ويمسح الكاش القديم
      const tag = document.querySelector('script[src*="core.js"]');
      const q = tag ? (String(tag.getAttribute('src')).split('?')[1] || '') : '';
      navigator.serviceWorker.register('sw.js' + (q ? '?' + q : '')).catch(() => { });
    }
    window.addEventListener('hashchange', () => {
      const h = (location.hash || '').replace('#', '');
      if (h && S.views[h] && h !== S.view) go(h);
    });
  }

  return {
    S, views: S.views, start, api, go, toast, fmtDT, modal, confirmBox, esc, money, money0, parseNum, qtyText, unitLabel,
    openWin, closeWin, minWin, activeView, invoiceOpen,
    isManager, itemById, sectionName, mainSections, subSections, sectionItems, deviceName,
    botnavList, machineColors, sectionColor, itemColor, botnavForm, renderBotnav, machines, machineName,
    warehouses, cashierWh, mfgWh, whName, whQty,
    payMethods, payMethodName, cashMethod,
    loadShift, pollOrders, ordersPanel, refreshCatalog, queueAdd, queueGet, renderPending, flushQueue, ApiError, ROLE_AR, shiftDialog, logout,
    syncPanel, paintSync, conflictsGet, uploadImage, syncStatus
  };
})();
