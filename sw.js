/* عامل الخدمة — يخلي البرنامج يفتح ويبيع حتى لو الإنترنت قطع
   رقم النسخة بييجي من اللينك اللي بيتسجّل بيه (sw.js?v=X)، فكل تحديث بيفتح كاش جديد
   وبيحذف القديم لوحده — مفيش حاجة تفضل على نسخة قديمة. */
const VER = new URL(self.location.href).searchParams.get('v') || '1';
const V = 'hyper-v' + VER;
const withVer = u => (u.indexOf('?') >= 0 ? u : u + '?v=' + VER);
const SHELL = [
  './',
  'index.html',
  'app.css',
  'manifest.json',
  'js/sync.js',
  'js/core.js',
  'js/home.js',
  'js/pos.js',
  'js/catalog.js',
  'js/stock.js',
  'js/stocktake.js',
  'js/invoices.js',
  'js/orders.js',
  'js/loyalty.js',
  'js/staff.js',
  'js/branches.js',
  'js/accounting.js',
  'js/factory.js',
  'js/charts.js',
  'js/audit.js',
  'js/backup.js',
  'js/reports.js',
  'js/import.js',
  'js/purchases.js',
  'js/suppliers.js',
  'js/tills.js',
  'js/treasury.js',
  'js/services.js',
  'js/settings.js',
].map(withVer);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // كل طلبات السيرفر (البيانات) تروح للشبكة دايماً — ممنوع كاش
  if (url.pathname.endsWith('api.php') || e.request.method !== 'GET') return;

  // الشبكة أولاً (عشان التحديثات تظهر فوراً) والكاش بديل وقت الانقطاع
  e.respondWith(
    fetch(e.request).then(res => {
      if (res && res.ok && url.origin === location.origin) {
        const copy = res.clone();
        caches.open(V).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })
      .then(hit => hit || caches.match(withVer('index.html'))))
  );
});
