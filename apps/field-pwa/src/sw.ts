import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

// This lets the service worker immediately claim the clients
clientsClaim();

declare const self: any;

// Cache the app shell (index.html, JS, CSS, icons, manifest) at install time,
// so the app opens with no network. vite-plugin-pwa replaces __WB_MANIFEST
// with the list of built files and their revisions. Caches of older builds are
// removed once this one activates.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// The app is a single-page app: serve the precached index.html for every
// in-app navigation (a reload or a deep link such as /beat), offline too.
// In dev the manifest only holds the entry, so only "/" is handled there.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), {
    allowlist: import.meta.env.DEV ? [/^\/$/] : undefined,
  }),
);

// Ensure the service worker activates immediately
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event: any) => {
  console.log('[Service Worker] Activated');
  event.waitUntil(self.clients.claim());
});

self.addEventListener('sync', (event: any) => {
  console.log('[Service Worker] Background sync event triggered:', event.tag);
  if (event.tag === 'bharatsales-sync') {
    console.log('[Service Worker] Starting bharatsales-sync...');
    event.waitUntil(
      (async () => {
        // Find all open clients (the PWA windows)
        const clients = await self.clients.matchAll({ type: 'window' });
        
        if (clients && clients.length > 0) {
          console.log('[Service Worker] Sending TRIGGER_SYNC message to client window');
          // Tell the first open client to run the Dexie sync logic
          clients[0].postMessage({ type: 'TRIGGER_SYNC' });
        } else {
          console.log('[Service Worker] No open windows found to handle sync.');
          // True headless background sync would require running Dexie inside the SW context.
          // For now, postMessage to the client is safer since Dexie is already loaded there.
        }
      })()
    );
  }
});

// Handle push notifications (optional future feature)
self.addEventListener('push', (event: any) => {
  if (event.data) {
    const data = event.data.json();
    event.waitUntil(
      self.registration.showNotification(data.title, {
        body: data.body,
        icon: '/favicon.svg'
      })
    );
  }
});
