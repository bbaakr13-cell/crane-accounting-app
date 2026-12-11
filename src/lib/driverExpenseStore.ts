export const EXPENSE_STORAGE_KEY =
  'crane_accounting_driver_equipment_expenses_v1';

const DB_NAME = 'bakr_expenses_live_v1';
const DB_VERSION = 2;
const STORE = 'records';
const RECEIPTS_STORE = 'receipts';
const AUDIT_STORE = 'audit';

export type ExpenseRow = {
  id: number;
  amount: number;
  [key: string]: unknown;
};

export type ExpenseAuditEntry = {
  id: string;
  action: string;
  recordId: number;
  driverId?: string;
  equipmentId?: string;
  oldAmount?: number;
  newAmount?: number;
  oldDate?: string;
  newDate?: string;
  details?: string;
  changedAt: string;
};

type Snapshot<T> = {
  revision: number;
  rows: T[];
};

function isDataImage(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^data:image\/[a-z0-9.+-]+;base64,/i.test(value)
  );
}

function validate<T extends ExpenseRow>(value: unknown): T[] {
  if (!Array.isArray(value)) {
    throw new Error('سجلات المصروفات غير صالحة');
  }

  const ids = new Set<number>();

  for (const row of value) {
    if (
      !row ||
      typeof row !== 'object' ||
      !Number.isSafeInteger(row.id) ||
      !Number.isFinite(Number(row.amount)) ||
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
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
      if (!db.objectStoreNames.contains(RECEIPTS_STORE)) {
        db.createObjectStore(RECEIPTS_STORE);
      }
      if (!db.objectStoreNames.contains(AUDIT_STORE)) {
        db.createObjectStore(AUDIT_STORE);
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };

    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error('قاعدة تخزين المصروفات مشغولة'));
  });
}

function splitReceipts<T extends ExpenseRow>(rows: T[]) {
  const cleanRows: T[] = [];
  const receipts = new Map<number, string>();

  for (const row of rows) {
    const copy = { ...row } as Record<string, unknown>;
    const img = copy.receiptImage;
    if (isDataImage(img)) {
      receipts.set(row.id, img);
      delete copy.receiptImage;
    } else if (img === '') {
      delete copy.receiptImage;
    }
    cleanRows.push(copy as T);
  }

  return { cleanRows, receipts };
}

function reqPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function runTransaction<T extends ExpenseRow>(options?: {
  mode: 'set' | 'mutate';
  rows?: T[];
  expectedRevision?: number;
  mutator?: (currentRows: T[]) => T[];
  audit?: Omit<ExpenseAuditEntry, 'id' | 'changedAt'>;
  includeReceipts?: boolean;
}): Promise<Snapshot<T>> {
  const db = await openDB();
  const includeReceipts = options?.includeReceipts ?? true;

  try {
    return await new Promise<Snapshot<T>>((resolve, reject) => {
      const storeNames = [STORE, RECEIPTS_STORE, AUDIT_STORE];
      const tx = db.transaction(storeNames, 'readwrite');
      const store = tx.objectStore(STORE);
      const receiptsStore = tx.objectStore(RECEIPTS_STORE);
      const auditStore = tx.objectStore(AUDIT_STORE);

      let result: Snapshot<T>;
      let failure: unknown;
      let migratedFromLocal = false;

      tx.oncomplete = () => {
        if (migratedFromLocal) {
          try {
            localStorage.removeItem(EXPENSE_STORAGE_KEY);
          } catch {
            // تجاهل أي خطأ في تنظيف المفتاح القديم بعد نجاح النقل
          }
        }
        resolve(result);
      };
      tx.onabort = () =>
        reject(failure || tx.error || new Error('تعذر إكمال حفظ المصروفات'));
      tx.onerror = () =>
        reject(tx.error || new Error('خطأ في قاعدة تخزين المصروفات'));

      void (async () => {
        try {
          let current = (await reqPromise(
            store.get('active')
          )) as Snapshot<T> | undefined;

          if (current === undefined) {
            const raw = localStorage.getItem(EXPENSE_STORAGE_KEY);
            const legacyRows = validate<T>(
              raw === null ? [] : JSON.parse(raw)
            );
            const { cleanRows, receipts } = splitReceipts(legacyRows);

            current = {
              revision: 1,
              rows: cleanRows,
            };

            store.put(current, 'active');
            receiptsStore.clear();
            for (const [id, dataUrl] of receipts.entries()) {
              receiptsStore.put(dataUrl, id);
            }
            if (raw !== null) {
              migratedFromLocal = true;
            }
          } else {
            // ترحيل أي صور إيصالات متبقية داخل السجل الرئيسي إلى مخزن الصور المستقل
            const hasInlineReceipt = current.rows.some((r) =>
              isDataImage(r.receiptImage)
            );
            if (hasInlineReceipt) {
              const { cleanRows, receipts } = splitReceipts(current.rows);
              current = {
                revision: current.revision,
                rows: cleanRows,
              };
              store.put(current, 'active');
              for (const [id, dataUrl] of receipts.entries()) {
                receiptsStore.put(dataUrl, id);
              }
            }
          }

          validate<T>(current.rows);

          if (
            !Number.isSafeInteger(current.revision) ||
            current.revision < 1
          ) {
            throw new Error('إصدار سجل المصروفات غير صالح');
          }

          // دمج صور الإيصالات عند القراءة أو قبل التعديل
          const hydratedCurrentRows: T[] = current.rows.map((r) => ({ ...r }));
          if (includeReceipts || options?.mode === 'mutate') {
            const allKeys = (await reqPromise(
              receiptsStore.getAllKeys()
            )) as number[];
            const allVals = (await reqPromise(
              receiptsStore.getAll()
            )) as string[];
            const receiptMap = new Map<number, string>();
            allKeys.forEach((k, idx) => {
              if (typeof allVals[idx] === 'string') {
                receiptMap.set(Number(k), allVals[idx]);
              }
            });
            for (const row of hydratedCurrentRows) {
              const img = receiptMap.get(row.id);
              if (img) {
                (row as Record<string, unknown>).receiptImage = img;
              }
            }
          }

          if (options?.mode === 'set') {
            if (
              options.expectedRevision !== undefined &&
              current.revision !== options.expectedRevision
            ) {
              throw new Error('تغيرت البيانات في نافذة أخرى، أعد المحاولة');
            }
            const nextValidated = validate<T>(
              structuredClone(options.rows ?? [])
            );
            const { cleanRows, receipts } = splitReceipts(nextValidated);

            store.put(
              {
                revision: current.revision + 1,
                rows: cleanRows,
              },
              'active'
            );
            receiptsStore.clear();
            for (const [id, dataUrl] of receipts.entries()) {
              receiptsStore.put(dataUrl, id);
            }

            if (options.audit) {
              const entry: ExpenseAuditEntry = {
                ...options.audit,
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                changedAt: new Date().toISOString(),
              };
              auditStore.put(entry, entry.id);
            }

            result = {
              revision: current.revision + 1,
              rows: nextValidated,
            };
          } else if (options?.mode === 'mutate' && options.mutator) {
            const nextRaw = options.mutator(
              structuredClone(hydratedCurrentRows)
            );
            const nextValidated = validate<T>(structuredClone(nextRaw));
            const { cleanRows, receipts } = splitReceipts(nextValidated);

            store.put(
              {
                revision: current.revision + 1,
                rows: cleanRows,
              },
              'active'
            );
            receiptsStore.clear();
            for (const [id, dataUrl] of receipts.entries()) {
              receiptsStore.put(dataUrl, id);
            }

            if (options.audit) {
              const entry: ExpenseAuditEntry = {
                ...options.audit,
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                changedAt: new Date().toISOString(),
              };
              auditStore.put(entry, entry.id);
            }

            result = {
              revision: current.revision + 1,
              rows: nextValidated,
            };
          } else {
            result = {
              revision: current.revision,
              rows: hydratedCurrentRows,
            };
          }
        } catch (error) {
          failure = error;
          try {
            tx.abort();
          } catch {
            // تجاهل
          }
        }
      })();
    });
  } finally {
    db.close();
  }
}

export function loadExpenseRecords<T extends ExpenseRow>(
  includeReceipts = true
) {
  return runTransaction<T>({ mode: 'mutate', includeReceipts });
}

export async function saveExpenseRecords<T extends ExpenseRow>(
  rows: T[],
  expectedRevision: number,
  audit?: Omit<ExpenseAuditEntry, 'id' | 'changedAt'>
) {
  const result = await runTransaction<T>({
    mode: 'set',
    rows,
    expectedRevision,
    audit,
    includeReceipts: true,
  });

  window.dispatchEvent(
    new Event('driver-equipment-expenses-updated')
  );

  return result;
}

export async function mutateExpenseRecords<T extends ExpenseRow>(
  mutator: (currentRows: T[]) => T[],
  audit?: Omit<ExpenseAuditEntry, 'id' | 'changedAt'>
) {
  const result = await runTransaction<T>({
    mode: 'mutate',
    mutator,
    audit,
    includeReceipts: true,
  });

  window.dispatchEvent(
    new Event('driver-equipment-expenses-updated')
  );

  return result;
}

export async function readExpenseAuditLog(): Promise<ExpenseAuditEntry[]> {
  const db = await openDB();
  try {
    const tx = db.transaction(AUDIT_STORE, 'readonly');
    const all = (await reqPromise(
      tx.objectStore(AUDIT_STORE).getAll()
    )) as ExpenseAuditEntry[];
    return (Array.isArray(all) ? all : []).sort((a, b) =>
      String(b.changedAt || '').localeCompare(String(a.changedAt || ''))
    );
  } finally {
    db.close();
  }
}
