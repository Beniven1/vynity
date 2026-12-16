/**
 * Shared IndexedDB instance for Vynity offline audio & lyrics
 */

const DB_NAME = 'vynity_offline_db';
const DB_VERSION = 1;
export const AUDIO_STORE = 'audio_tracks';
export const LYRICS_STORE = 'lyrics_cache';

let dbPromise = null;

export function getDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB not supported'));
    }

    const req = window.indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LYRICS_STORE)) {
        db.createObjectStore(LYRICS_STORE, { keyPath: 'id' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  return dbPromise;
}

const DB_LYRICS_VERSION = 'v16_';

export async function saveLyricsToDB(artist, title, lyricsData) {
  if (!artist || !title || !lyricsData) return false;
  const id = `${DB_LYRICS_VERSION}${artist.toLowerCase().trim()}:::${title.toLowerCase().trim()}`;
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction([LYRICS_STORE], 'readwrite');
      const store = tx.objectStore(LYRICS_STORE);
      const req = store.put({
        id,
        data: lyricsData,
        cachedAt: Date.now(),
      });
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function getLyricsFromDB(artist, title) {
  if (!artist || !title) return null;
  const id = `${DB_LYRICS_VERSION}${artist.toLowerCase().trim()}:::${title.toLowerCase().trim()}`;
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction([LYRICS_STORE], 'readonly');
      const store = tx.objectStore(LYRICS_STORE);
      const req = store.get(id);
      req.onsuccess = () => {
        if (req.result && req.result.data) {
          resolve(req.result.data);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
