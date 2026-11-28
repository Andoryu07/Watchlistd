// Local persistence on top of IndexedDB. Everything lives on the device.

const DB_NAME = 'movies-tv';
const DB_VERSION = 2;
export const STORES = ['movies', 'shows', 'diary'];

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('movies')) db.createObjectStore('movies', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('shows')) db.createObjectStore('shows', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('diary')) {
        const diary = db.createObjectStore('diary', { keyPath: 'id' });
        diary.createIndex('date', 'date');
        diary.createIndex('mediaId', 'mediaId');
      }
      // Automatic snapshots of the stores above (see backup.js).
      if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close(); // let a newer version of the app upgrade
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let result;
    Promise.resolve(fn(t.objectStore(store), t)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const getAll = (store) => tx(store, 'readonly', (s) => promisify(s.getAll()));
export const get = (store, id) => tx(store, 'readonly', (s) => promisify(s.get(id)));
export const del = (store, id) => tx(store, 'readwrite', (s) => promisify(s.delete(id)));

export function put(store, record) {
  record.updatedAt = new Date().toISOString();
  if (!record.addedAt) record.addedAt = record.updatedAt;
  const wasPreview = Boolean(record.preview);
  delete record.preview; // an unsaved preview becomes a real library item
  return tx(store, 'readwrite', (s) => promisify(s.put(record))).then(() => {
    window.dispatchEvent(new CustomEvent('db-saved', { detail: { store, record, wasPreview } }));
    return record;
  });
}

/** Store a record as-is, without touching its timestamps. */
export function putRaw(store, record) {
  return tx(store, 'readwrite', (s) => promisify(s.put(record))).then(() => record);
}

export function getByIndex(store, index, value) {
  return tx(store, 'readonly', (s) => promisify(s.index(index).getAll(value)));
}

/** Delete a movie or show together with its diary entries. */
export async function deleteMedia(store, id) {
  const entries = await getByIndex('diary', 'mediaId', id);
  await tx('diary', 'readwrite', (s) => entries.forEach((e) => s.delete(e.id)));
  await del(store, id);
}

/** Find a stored item by its external source id (e.g. "tmdb:603"). */
export async function findBySource(store, sourceId) {
  const all = await getAll(store);
  return all.find((x) => x.sourceId === sourceId) || null;
}

// ---------- Backup ----------

export async function exportAll() {
  const data = { app: 'movies-tv', version: 1, exportedAt: new Date().toISOString() };
  for (const store of STORES) data[store] = await getAll(store);
  return data;
}

/**
 * Import a backup. `replace` wipes current data first; otherwise records are
 * merged and the most recently updated copy of each record wins.
 */
export async function importAll(data, { replace = false } = {}) {
  if (!data || data.app !== 'movies-tv') throw new Error('This is not a Movies & TV backup file.');
  const counts = {};
  for (const store of STORES) {
    const incoming = Array.isArray(data[store]) ? data[store] : [];
    const existing = replace ? new Map() : new Map((await getAll(store)).map((r) => [r.id, r]));
    await tx(store, 'readwrite', (s) => {
      if (replace) s.clear();
      let n = 0;
      for (const rec of incoming) {
        if (!rec || !rec.id) continue;
        const cur = existing.get(rec.id);
        if (cur && (cur.updatedAt || '') > (rec.updatedAt || '')) continue;
        s.put(rec);
        n++;
      }
      counts[store] = n;
    });
  }
  return counts;
}

export async function clearAll() {
  for (const store of STORES) await tx(store, 'readwrite', (s) => s.clear());
}

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) {
    try {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}
