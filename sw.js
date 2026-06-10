const CACHE_NAME = 'attendance-v1';
const ASSETS = [
  './index.html',
  './manifest.json'
];

// Install: cache app shell
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// Activate: clean old caches
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch: serve from cache, fall back to network
self.addEventListener('fetch', e => {
  // Don't intercept the Apps Script sync calls — let those go to network
  if (e.request.url.includes('script.google.com')) return;

  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request))
  );
});

// Background sync: flush queued submissions when online
self.addEventListener('sync', e => {
  if (e.tag === 'sync-attendance') {
    e.waitUntil(flushQueue());
  }
});

async function flushQueue() {
  // Open the queue from IndexedDB and send each pending record
  const db = await openDB();
  const tx = db.transaction('queue', 'readwrite');
  const store = tx.objectStore('queue');
  const all = await new Promise((res, rej) => {
    const req = store.getAll();
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });

  for (const record of all) {
    try {
      const resp = await fetch(record.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record.payload)
      });
      if (resp.ok) {
        store.delete(record.id);
      }
    } catch (err) {
      // Will retry on next sync event
    }
  }
}

function openDB() {
  return new Promise((res, rej) => {
    const req = indexedDB.open('attendance-db', 1);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('queue')) {
        db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('submitted')) {
        db.createObjectStore('submitted', { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
