// Guarda o app no aparelho para abrir sem internet.
// Página e dados: tenta a internet primeiro (para pegar o que é novo) e cai no guardado se não houver sinal.
const CACHE = 'gs-app-v15';
const BASE = ['./', 'index.html', 'pwa.js', 'feira-logica.js', 'feira-ia.js', 'feira-tela.js', 'manifest.webmanifest', 'icone-192.png', 'icone-512.png'];
const ESPERA_REDE = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('gs-app-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
function comPrazo(p, ms) {
  return new Promise((ok, falha) => {
    const t = setTimeout(() => falha(new Error('demorou')), ms);
    p.then((r) => { clearTimeout(t); ok(r); }, (e) => { clearTimeout(t); falha(e); });
  });
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const chave = req.mode === 'navigate' ? 'index.html' : req;
    const rede = fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-store' })
      .then((r) => { if (r.ok) c.put(chave, r.clone()); return r; });
    try { return await comPrazo(rede, ESPERA_REDE); }
    catch (err) { const g = await c.match(chave, { ignoreSearch: true }); if (g) return g; throw err; }
  })());
});
