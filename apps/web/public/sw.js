// Self-destroying cleanup Service Worker for retiring legacy Web PWA installations.
// Browsers that previously installed /sw.js will fetch this script, skip waiting,
// disable navigation preload, clear legacy caches, and unregister the Service Worker.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        if (self.registration.navigationPreload) {
          await self.registration.navigationPreload.disable();
        }
      } catch {
        // Ignore unsupported or already-disabled navigation preload.
      }
      try {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));
      } catch {
        // Ignore cache cleanup errors in restricted browsing modes.
      }
      await self.registration.unregister();
    })(),
  );
});
