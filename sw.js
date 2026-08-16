/* ============================================================
   شطبلي — Service Worker
   ------------------------------------------------------------
   ملاحظات مهمة:
   • كل المسارات نسبية (./) لأن التطبيق على GitHub Pages بيشتغل
     داخل مجلد فرعي مثل /shatably/ وليس على جذر النطاق.
   • غيّر رقم CACHE_VERSION مع كل نشر جديد، وإلا هيفضل المستخدم
     شايف النسخة القديمة المخزّنة.
   ============================================================ */

const CACHE_VERSION = 'v2.3.0';
const SHELL_CACHE = 'shatably-shell-' + CACHE_VERSION;
const RUNTIME_CACHE = 'shatably-runtime-' + CACHE_VERSION;

/* ملفات التطبيق الأساسية التي تُخزَّن عند التثبيت */
const SHELL_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icons/favicon-32.png',
  './icons/icon-96.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

/* ---------------------- التثبيت ---------------------- */
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // نخزّن كل ملف على حدة: فشل ملف واحد لا يُفشل التثبيت بالكامل
    await Promise.all(SHELL_ASSETS.map(async url => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res);
      } catch (err) { /* نتجاهل الملف الذي فشل تحميله */ }
    }));
  })());
});

/* ---------------------- التفعيل ---------------------- */
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter(k => k.startsWith('shatably-') && k !== SHELL_CACHE && k !== RUNTIME_CACHE)
          .map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (!event.data) return;

  /* التحديث الفوري عند ضغط المستخدم على زر "تحديث الآن" */
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();

  /* يرد برقم نسخته حتى يعرض التطبيق ما إذا كان الكاش قديماً */
  if (event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: CACHE_VERSION });
  }
});

/* ---------------------- الجلب ---------------------- */
self.addEventListener('fetch', event => {
  const req = event.request;

  // لا نتعامل إلا مع طلبات القراءة
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // طلبات التنقّل: نحاول الشبكة أولاً ثم نرجع لصفحة التطبيق المخزّنة
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(SHELL_CACHE);
        cache.put('./index.html', fresh.clone());
        return fresh;
      } catch (err) {
        const cached = await caches.match('./index.html', { ignoreSearch: true });
        return cached || new Response(
          '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
          '<body style="font-family:sans-serif;padding:40px;text-align:center">' +
          '<h1>شطبلي غير متاح</h1><p>افتح التطبيق مرة واحدة وأنت متصل بالإنترنت ليعمل بعدها بدون اتصال.</p>' +
          '</body></html>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' }, status: 503 }
        );
      }
    })());
    return;
  }

  // ملفات التطبيق: من الكاش فوراً، مع تحديث صامت في الخلفية
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cached = await caches.match(req);
      const network = fetch(req).then(async res => {
        if (res && res.ok) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(req, res.clone());
        }
        return res;
      }).catch(() => null);

      return cached || (await network) || new Response('', { status: 504 });
    })());
    return;
  }

  // مصادر خارجية (خطوط جوجل فقط): نخزّنها بعد أول تحميل ناجح
  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) {
        const cache = await caches.open(RUNTIME_CACHE);
        cache.put(req, res.clone());
      }
      return res;
    } catch (err) {
      // الخطوط تحسين اختياري: نرد برد فارغ حتى لا تتعطّل الصفحة
      return new Response('', { status: 504 });
    }
  })());
});
