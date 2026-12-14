/* Offline support: use the network when it is there, the saved copy when it is not. */
const CACHE = 'arnold-os-v11';
const CORE = ['./', 'index.html', 'css/system.css', 'css/smooth.css', 'css/store.css', 'js/kernel.js', 'js/ui.js', 'js/system-apps.js', 'js/more-apps.js', 'js/system-extra.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'appstore/manifest.json'];
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(CORE);
  const { apps } = await (await fetch('appstore/manifest.json')).json();
  for (const name of apps) {
    const dir = `appstore/apps/${encodeURIComponent(name)}/`;
    const config = await (await fetch(dir + 'config.json')).json().catch(() => ({ entry: 'index.html' }));
    await Promise.allSettled(['config.json', 'description.txt', 'icon.png', config.entry || 'app.js'].map(f => cache.add(dir + f)));
  }
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(e.request);
      if (response.status === 200) cache.put(e.request, response.clone());
      return response;
    } catch (err) {
      return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
