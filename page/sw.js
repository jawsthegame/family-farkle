/* Shows the notes that arrive when it's your turn. It does nothing else: the page itself always comes from the site. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json(); } catch { /* shown without details */ }
  e.waitUntil(self.registration.showNotification(n.title || 'Farkle', { body: n.body || 'Something happened in your game.', tag: 'farkle-' + (n.id || ''), renotify: true, icon: '/icon.png', data: { id: n.id } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = /^[a-z]{4,12}$/.test(e.notification.data?.id) ? e.notification.data.id : '', to = '/' + (id ? '#game-' + id : '');
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }), c = open.find((x) => x.visibilityState === 'visible') || open[0];
    if (!c) return self.clients.openWindow(to);
    c.postMessage({ game: id });
    return c.focus().catch(() => self.clients.openWindow(to));
  })());
});
