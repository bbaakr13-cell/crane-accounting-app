export const EXPENSE_STORAGE_KEY =
  'crane_accounting_driver_equipment_expenses_v1';

const DB_NAME = 'bakr_expenses_live_v1';
const STORE = 'records';

type ExpenseRow = {
  id: number;
  amount: number;
};

type Snapshot<T> = {
  revision: number;
  rows: T[];
};

function validate<T extends ExpenseRow>(value: unknown): T[] {
  if (!Array.isArray(value)) {
    throw new Error('سجلات المصروفات غير صالحة');
  }

  const ids = new Set<number>();

  for (const row of value) {
    if (
      !row ||
      !Number.isSafeInteger(row.id) ||
      !Number.isFinite(row.amount) ||
      ids.has(row.id)
    ) {
      throw new Error('حركة مالية غير صالحة أو مكررة');
    }

    ids.add(row.id);
  }

  return value as T[];
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };

    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error('قاعدة التخزين مشغولة'));
  });
}

async function transaction<T extends ExpenseRow>(
  update?: {
    rows: T[];
    expectedRevision: number;
  }
): Promise<Snapshot<T>> {
  const db = await openDB();

  try {
    return await new Promise<Snapshot<T>>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);

      let result: Snapshot<T>;
      let failure: unknown;

      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(failure || tx.error || new Error('تعذر الحفظ'));
      tx.onerror = () =>
        reject(tx.error || new Error('خطأ في التخزين'));

      const request = store.get('active');

      request.onsuccess = () => {
        try {
          let current = request.result as Snapshot<T> | undefined;

          if (current === undefined) {
            const raw = localStorage.getItem(EXPENSE_STORAGE_KEY);

            current = {
              revision: 1,
              rows: validate<T>(raw === null ? [] : JSON.parse(raw)),
            };

            store.put(current, 'active');
          }

          validate<T>(current.rows);

          if (
            !Number.isSafeInteger(current.revision) ||
            current.revision < 1
          ) {
            throw new Error('إصدار السجل غير صالح');
          }

          if (update) {
            if (current.revision !== update.expectedRevision) {
              throw new Error('تغيرت البيانات، أعد تحميل الصفحة');
            }

            result = {
              revision: current.revision + 1,
              rows: validate<T>(update.rows),
            };

            store.put(result, 'active');
          } else {
            result = current;
          }
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
    });
  } finally {
    db.close();
  }
}

export function loadExpenseRecords<T extends ExpenseRow>() {
  return transaction<T>();
}

export async function saveExpenseRecords<T extends ExpenseRow>(
  rows: T[],
  expectedRevision: number
) {
  const result = await transaction<T>({
    rows: structuredClone(rows),
    expectedRevision,
  });

  window.dispatchEvent(
    new Event('driver-equipment-expenses-updated')
  );

  return result;
}
