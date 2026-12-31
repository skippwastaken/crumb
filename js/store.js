// Everything the user logs lives here, in IndexedDB on the phone. Nothing is uploaded.

const STORES = ['entries', 'foods', 'weights', 'settings'];
let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('crumb', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date');
      db.createObjectStore('foods', { keyPath: 'id' }).createIndex('barcode', 'barcode');
      db.createObjectStore('weights', { keyPath: 'date' });
      db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

/** Runs `work(tx)` and resolves once the transaction has committed. */
async function run(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const req = work(tx);
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const put = (store, value) => run(store, 'readwrite', (tx) => tx.objectStore(store).put(value));
export const remove = (store, key) => run(store, 'readwrite', (tx) => tx.objectStore(store).delete(key));
export const all = (store) => run(store, 'readonly', (tx) => tx.objectStore(store).getAll());
export const get = (store, key) => run(store, 'readonly', (tx) => tx.objectStore(store).get(key));

export const entriesBetween = (from, to) =>
  run('entries', 'readonly', (tx) => tx.objectStore('entries').index('date').getAll(IDBKeyRange.bound(from, to)));

export const foodsByBarcode = (code) =>
  run('foods', 'readonly', (tx) => tx.objectStore('foods').index('barcode').getAll(code));

const DEFAULTS = { kcalGoal: null, proteinGoal: null, carbsGoal: null, fatGoal: null, weightUnit: 'lb', apiKey: '' };

export async function getSettings() {
  const rows = await all('settings');
  return { ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}
export const setSetting = (key, value) => put('settings', { key, value });

// ---- backup ----

export async function exportAll() {
  const out = { app: 'crumb', version: 1, exportedAt: new Date().toISOString() };
  for (const s of STORES) out[s] = await all(s);
  // Backups get shared and saved to the cloud, so the API key never goes in one.
  out.settings = out.settings.filter((r) => r.key !== 'apiKey');
  return out;
}

/** Throws before touching anything if the file is not a usable backup. Merges by id. */
export async function importAll(data) {
  const KEYS = { entries: 'id', foods: 'id', weights: 'date', settings: 'key' };
  if (data?.app !== 'crumb' || data.version !== 1) throw new Error('This is not a Crumb backup file.');
  for (const s of STORES) {
    if (!Array.isArray(data[s]) || data[s].some((r) => typeof r?.[KEYS[s]] !== 'string')) {
      throw new Error('This backup file is damaged.');
    }
  }
  await run(STORES, 'readwrite', (tx) => {
    for (const s of STORES) for (const row of data[s]) tx.objectStore(s).put(row);
  });
  return data.entries.length;
}
