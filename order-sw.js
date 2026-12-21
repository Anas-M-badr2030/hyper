/* عامل خدمة تطبيق الطلبات — يفتح من غير إنترنت، والبيانات دايماً من الشبكة
   رقم النسخة بييجي من لينك التسجيل (order-sw.js?v=X) فكل تحديث بيفتح كاش جديد. */
const VER = new URL(self.location.href).searchParams.get('v') || '1';
const V = 'hyper-order-v' + VER;
const withVer = u => (u.indexOf('?') >= 0 ? u : u + '?v=' + VER);
const SHELL = [
  'order.html',
  'order.css',
  'js/order.js',
  'manifest-order.json',
  'assets/fonts/fonts.css',
  'assets/icon.svg'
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
  if (url.pathname.endsWith('api.php') || e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res && res.ok && url.origin === location.origin) {
        const copy = res.clone();
        caches.open(V).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })
      .then(hit => hit || caches.match(withVer('order.html'))))
  );
});
