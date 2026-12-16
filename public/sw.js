const CACHE_NAME = 'vynity-pwa-v6';
const OFFLINE_AUDIO_CACHE = 'vynity-audio-offline-v1';
const PRECACHE_URLS = [
  '/manifest.json',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME && key !== OFFLINE_AUDIO_CACHE) {
              console.log('[PWA] Purging obsolete cache:', key);
              return caches.delete(key);
            }
          })
        )
      ),
    ])
  );
});

self.addEventListener('message', (event) => {
  if (event.data && (event.data.type === 'SKIP_WAITING' || event.data === 'skipWaiting')) {
    self.skipWaiting();
  }
});

/**
 * Retrieve offline audio blob from Cache API or IndexedDB
 */
async function getOfflineBlob(trackId) {
  // 1. Check Cache API
  try {
    const audioCache = await caches.open(OFFLINE_AUDIO_CACHE);
    const cached =
      (await audioCache.match(`/offline-stream/${encodeURIComponent(trackId)}`)) ||
      (await audioCache.match(`/offline-stream/${trackId}`));
    if (cached) {
      return await cached.blob();
    }
  } catch {}

  // 2. Check IndexedDB
  try {
    return await new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const openReq = indexedDB.open('vynity_offline_db', 1);
      openReq.onerror = () => resolve(null);
      openReq.onsuccess = () => {
        const db = openReq.result;
        if (!db.objectStoreNames.contains('audio_tracks')) {
          db.close();
          return resolve(null);
        }
        const tx = db.transaction(['audio_tracks'], 'readonly');
        const store = tx.objectStore('audio_tracks');
        const getReq = store.get(trackId);
        getReq.onsuccess = () => {
          db.close();
          const rec = getReq.result;
          if (rec && rec.blob) {
            resolve(rec.blob);
          } else {
            resolve(null);
          }
        };
        getReq.onerror = () => {
          db.close();
          resolve(null);
        };
      };
    });
  } catch {
    return null;
  }
}

/**
 * Serve offline audio stream with HTTP 206 Partial Content byte ranges
 */
async function handleOfflineStream(request) {
  const url = new URL(request.url);
  const trackId = decodeURIComponent(url.pathname.replace(/^\/offline-stream\//, ''));
  if (!trackId) {
    return new Response('Track ID missing', { status: 400 });
  }

  const blob = await getOfflineBlob(trackId);
  if (!blob) {
    return new Response('Offline audio not found', { status: 404 });
  }

  const totalSize = blob.size;
  const mimeType = blob.type || 'audio/mp4';
  const rangeHeader = request.headers.get('range');

  if (rangeHeader) {
    const parts = rangeHeader.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;

    if (start >= totalSize || end >= totalSize || start > end) {
      return new Response(null, {
        status: 416,
        statusText: 'Range Not Satisfiable',
        headers: {
          'Content-Range': `bytes */${totalSize}`,
        },
      });
    }

    const chunk = blob.slice(start, end + 1);
    const chunkSize = end - start + 1;

    return new Response(chunk, {
      status: 206,
      statusText: 'Partial Content',
      headers: {
        'Content-Type': mimeType,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Content-Length': String(chunkSize),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Vynity-Offline': 'HIT',
      },
    });
  }

  // Non-range full stream response
  return new Response(blob, {
    status: 200,
    statusText: 'OK',
    headers: {
      'Content-Type': mimeType,
      'Content-Length': String(totalSize),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Vynity-Offline': 'HIT',
    },
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1. Offline Audio Streaming with HTTP 206 Partial Content byte ranges
  if (url.pathname.startsWith('/offline-stream/')) {
    event.respondWith(handleOfflineStream(request));
    return;
  }

  // Ignore non-GET requests or audio streams
  if (request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/stream') || url.pathname.startsWith('/api/ws')) return;
  if (
    url.pathname.includes('/@vite/') ||
    url.pathname.includes('/@fs/') ||
    url.pathname.includes('/src/') ||
    url.pathname.includes('/node_modules/')
  )
    return;
  if (request.headers.get('upgrade') === 'websocket') return;

  // SPA Navigation: network-first so user ALWAYS gets the freshest HTML when online
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', clone));
          }
          return res;
        })
        .catch(() => caches.match('/') || caches.match('/index.html'))
    );
    return;
  }

  // Static Assets (JS, CSS, Fonts, Images)
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/assets/') ||
      url.pathname.endsWith('.js') ||
      url.pathname.endsWith('.css') ||
      url.pathname.endsWith('.svg') ||
      url.pathname.endsWith('.png') ||
      url.pathname.endsWith('.jpg') ||
      url.pathname.endsWith('.woff2'))
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((res) => {
            if (res && res.status === 200) {
              const ct = (res.headers.get('content-type') || '').toLowerCase();
              // Critical safeguard: NEVER cache HTML responses for .js or .css files!
              if (url.pathname.endsWith('.js') && !ct.includes('javascript')) {
                return res;
              }
              if (url.pathname.endsWith('.css') && !ct.includes('css')) {
                return res;
              }
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            }
            return res;
          })
          .catch(() => null);
      })
    );
    return;
  }

  // General local GET requests
  if (url.origin === self.location.origin && !url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
  }
});
