// Unified IndexedDB key-value store for heavy operational records
// (monthly ledgers, month locks, partner settlements, equipment panel docs, AI audit).

const DB_NAME = 'bakr_app_state_live_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

export const APP_STATE_PREFIXES = [
  'monthly-ledger-v3-',
  'monthly-ledger-lock-v1-',
  'baakr-equipment-documents-v2-',
];

export const APP_STATE_EXACT_KEYS = [
  'bakr_pro_partner_settlements_v3',
  'bakr_pro_partner_settlements_v2',
  'baakr_ai_audit_v1',
];

export function isAppStateManagedKey(key: string): boolean {
  return (
    APP_STATE_EXACT_KEYS.includes(key) ||
    APP_STATE_PREFIXES.some((prefix) => key.startsWith(prefix))
  );
}

function openStateDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error('قاعدة بيانات التطبيق مشغولة'));
  });
}

function reqPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readAppState<T>(key: string, fallback: T): Promise<T> {
  const db = await openStateDB();
  let shouldRemoveLegacy = false;

  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const existing = await reqPromise(store.get(key));

    if (existing !== undefined) {
      if (localStorage.getItem(key) !== null) {
        shouldRemoveLegacy = true;
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      return existing as T;
    }

    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw) as T;
      store.put(parsed, key);
      shouldRemoveLegacy = true;
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      return parsed;
    }

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return fallback;
  } finally {
    db.close();
    if (shouldRemoveLegacy) {
      try {
        localStorage.removeItem(key);
      } catch {
        // تجاهل
      }
    }
  }
}

export async function writeAppState<T>(key: string, value: T): Promise<void> {
  const db = await openStateDB();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(structuredClone(value), key);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('تعذر الحفظ'));
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء الحفظ'));
    });
    try {
      localStorage.removeItem(key);
    } catch {
      // تجاهل
    }
  } finally {
    db.close();
  }
}

export async function deleteAppState(key: string): Promise<void> {
  const db = await openStateDB();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('تعذر الحذف'));
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء الحذف'));
    });
    try {
      localStorage.removeItem(key);
    } catch {
      // تجاهل
    }
  } finally {
    db.close();
  }
}

export async function migrateAllLegacyAppState(): Promise<void> {
  const keysToMigrate: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isAppStateManagedKey(k)) {
      keysToMigrate.push(k);
    }
  }
  for (const key of keysToMigrate) {
    try {
      await readAppState(key, null);
    } catch (e) {
      console.warn('AppState migration skipped for key:', key, e);
    }
  }
}

export async function exportAllAppStateForBackup(): Promise<Record<string, string>> {
  await migrateAllLegacyAppState();
  const db = await openStateDB();
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const keys = (await reqPromise(store.getAllKeys())) as string[];
    const values = (await reqPromise(store.getAll())) as unknown[];
    const out: Record<string, string> = {};
    keys.forEach((k, idx) => {
      if (typeof k === 'string' && values[idx] !== undefined) {
        out[k] = JSON.stringify(values[idx]);
      }
    });
    return out;
  } finally {
    db.close();
  }
}

export async function restoreAllAppStateFromBackup(
  entries: Record<string, string>
): Promise<void> {
  const db = await openStateDB();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    for (const [k, raw] of Object.entries(entries)) {
      if (isAppStateManagedKey(k)) {
        store.put(JSON.parse(raw), k);
      }
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('تعذر استعادة بيانات التشغيل'));
      tx.onabort = () => reject(tx.error || new Error('تم إلغاء استعادة بيانات التشغيل'));
    });
    for (const k of Object.keys(entries)) {
      if (isAppStateManagedKey(k)) {
        try {
          localStorage.removeItem(k);
        } catch {
          // تجاهل
        }
      }
    }
  } finally {
    db.close();
  }
}
