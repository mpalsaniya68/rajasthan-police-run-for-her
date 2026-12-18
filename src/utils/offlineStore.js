const DB_NAME = 'rpm_offline_db';
const STORE_NAME = 'kv';
const memCache = new Map();
let dbPromise = null;

function openOfflineDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export function getOfflineJson(key, fallback) {
  if (memCache.has(key)) {
    return memCache.get(key);
  }
  return fallback;
}

export function setOfflineJson(key, value) {
  memCache.set(key, value);
  void openOfflineDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
    } catch {
      // Ignore storage quota or private-mode errors
    }
  });
}

export async function hydrateOfflineStore(keys = []) {
  const db = await openOfflineDb();
  const loaded = {};
  if (db) {
    await Promise.all(
      keys.map(
        (key) =>
          new Promise((resolve) => {
            try {
              const tx = db.transaction(STORE_NAME, 'readonly');
              const req = tx.objectStore(STORE_NAME).get(key);
              req.onsuccess = () => {
                if (req.result !== undefined) {
                  memCache.set(key, req.result);
                  loaded[key] = req.result;
                }
                resolve();
              };
              req.onerror = () => resolve();
            } catch {
              resolve();
            }
          })
      )
    );
  }
  // Clean up any legacy plaintext localStorage keys from older builds
  if (typeof localStorage !== 'undefined') {
    for (const key of keys) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Ignore
      }
    }
  }
  return loaded;
}
