export type BillingMode = 'fixed' | 'prorated';
export type ContractStatus = 'active' | 'paused' | 'completed' | 'archived';
export type DayStatus = 'worked' | 'stopped';

export interface DayLogEntry {
  status: DayStatus;
  reason?: string;
  note?: string;
}

export interface ContractPayment {
  id: string;
  contractId: string;
  period: string;
  date: string;
  amount: number;
  method: 'cash' | 'transfer';
  reference?: string;
  notes?: string;
  createdAt: string;
}

export interface ContractExpense {
  id: string;
  contractId: string;
  period: string;
  date: string;
  kind: 'crane_expense' | 'driver_withdrawal';
  title: string;
  amount: number;
  notes?: string;
  createdAt: string;
}

export interface RentalContract {
  id: string;
  companyName: string;
  companyPhone?: string;
  equipmentId: string;
  equipmentName: string;
  equipmentType: string;
  capacity: string;
  driverId?: string;
  driverName?: string;
  projectName: string;
  workLocation: string;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  billingMode: BillingMode;
  status: ContractStatus;
  notes?: string;
  monthlyLogs: Record<string, Record<string, DayLogEntry>>;
  payments: ContractPayment[];
  expenses: ContractExpense[];
  createdAt: string;
  updatedAt: string;
}

export const CONTRACTS_STORAGE_KEY = 'bakr_pro_rental_contracts_v1';
const DB_NAME = 'bakr_pro_contracts_db_v1';
const STORE_NAME = 'contracts';

function openContractsDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function loadContracts(): RentalContract[] {
  try {
    const raw = localStorage.getItem(CONTRACTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function loadContractsAsync(): Promise<RentalContract[]> {
  try {
    const db = await openContractsDB();
    try {
      const fromIdb = await new Promise<RentalContract[] | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(CONTRACTS_STORAGE_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (Array.isArray(fromIdb) && fromIdb.length > 0) {
        try {
          localStorage.setItem(CONTRACTS_STORAGE_KEY, JSON.stringify(fromIdb));
        } catch {
          // تجاهل امتلاء localStorage
        }
        return fromIdb;
      }
    } finally {
      db.close();
    }
  } catch (e) {
    console.warn('IndexedDB read fallback:', e);
  }

  const local = loadContracts();
  if (local.length > 0) {
    void persistToIdb(local);
  }
  return local;
}

async function persistToIdb(contracts: RentalContract[]): Promise<void> {
  const db = await openContractsDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('فشل حفظ العقود'));
      tx.objectStore(STORE_NAME).put(contracts, CONTRACTS_STORAGE_KEY);
    });
  } finally {
    db.close();
  }
}

export async function saveContractsAsync(contracts: RentalContract[]): Promise<boolean> {
  let savedIdb = false;
  let savedLocal = false;

  try {
    await persistToIdb(contracts);
    savedIdb = true;
  } catch (e) {
    console.error('Failed to save contracts in IndexedDB:', e);
  }

  try {
    localStorage.setItem(CONTRACTS_STORAGE_KEY, JSON.stringify(contracts));
    savedLocal = true;
  } catch (e) {
    console.warn('localStorage full or unavailable for contracts:', e);
  }

  window.dispatchEvent(new Event('bakr-contracts-updated'));
  return savedIdb || savedLocal;
}

export function saveContracts(contracts: RentalContract[]): boolean {
  void saveContractsAsync(contracts);
  try {
    localStorage.setItem(CONTRACTS_STORAGE_KEY, JSON.stringify(contracts));
  } catch {
    // IndexedDB يتكفل بالحفظ
  }
  window.dispatchEvent(new Event('bakr-contracts-updated'));
  return true;
}

const ARABIC_DAYS = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export function getCurrentPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function shiftPeriod(period: string, deltaMonths: number): string {
  const [y, m] = period.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function formatPeriodArabic(period: string): string {
  const [y, m] = period.split('-').map(Number);
  const monthName = ARABIC_MONTHS[(m || 1) - 1] || '';
  return `${monthName} ${y}`;
}

export function getDaysInMonthCount(period: string): number {
  const [y, m] = period.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export interface CalendarDayItem {
  dateStr: string;
  dayNumber: number;
  dayName: string;
  monthName: string;
  fullArabicLabel: string;
  inContractRange: boolean;
  status: DayStatus;
  reason?: string;
  note?: string;
}

export function buildMonthCalendar(
  contract: RentalContract,
  period: string
): CalendarDayItem[] {
  const [year, month] = period.split('-').map(Number);
  const totalDays = getDaysInMonthCount(period);
  const monthName = ARABIC_MONTHS[(month || 1) - 1] || '';
  const savedMonth = contract.monthlyLogs?.[period] || {};

  const items: CalendarDayItem[] = [];
  for (let d = 1; d <= totalDays; d++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dt = new Date(year, (month || 1) - 1, d, 12, 0, 0);
    const dayName = ARABIC_DAYS[dt.getDay()];
    const afterStart = !contract.startDate || dateStr >= contract.startDate;
    const beforeEnd = !contract.endDate || dateStr <= contract.endDate;
    const inContractRange = afterStart && beforeEnd;

    const existing = savedMonth[dateStr];
    const status: DayStatus = existing?.status || 'worked';

    items.push({
      dateStr,
      dayNumber: d,
      dayName,
      monthName,
      fullArabicLabel: `${dayName} ${d} ${monthName}`,
      inContractRange,
      status,
      reason: existing?.reason || '',
      note: existing?.note || '',
    });
  }
  return items;
}

export interface MonthFinancialSummary {
  period: string;
  daysInMonth: number;
  activeRangeDays: number;
  workedDays: number;
  stoppedDays: number;
  monthlyRent: number;
  dueAmount: number;
  receivedAmount: number;
  remainingAmount: number;
  craneExpenses: number;
  driverWithdrawals: number;
  totalExpenses: number;
  netIncome: number;
}

export function calculateMonthSummary(
  contract: RentalContract,
  period: string
): MonthFinancialSummary {
  const calendar = buildMonthCalendar(contract, period);
  const daysInMonth = calendar.length;
  const activeDaysList = calendar.filter((d) => d.inContractRange);
  const activeRangeDays = activeDaysList.length;
  const workedDays = activeDaysList.filter((d) => d.status === 'worked').length;
  const stoppedDays = activeDaysList.filter((d) => d.status === 'stopped').length;

  const monthlyRent = Number(contract.monthlyRent) || 0;
  let dueAmount = 0;

  if (activeRangeDays > 0) {
    if (contract.billingMode === 'fixed') {
      dueAmount = monthlyRent;
    } else {
      const dailyRate = monthlyRent / daysInMonth;
      dueAmount = Math.round(dailyRate * workedDays * 100) / 100;
    }
  }

  const receivedAmount = (contract.payments || [])
    .filter((p) => p.period === period)
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const monthExpenses = (contract.expenses || []).filter((e) => e.period === period);
  const craneExpenses = monthExpenses
    .filter((e) => e.kind === 'crane_expense')
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const driverWithdrawals = monthExpenses
    .filter((e) => e.kind === 'driver_withdrawal')
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  const totalExpenses = craneExpenses + driverWithdrawals;
  const remainingAmount = Math.round((dueAmount - receivedAmount) * 100) / 100;
  const netIncome = Math.round((dueAmount - totalExpenses) * 100) / 100;

  return {
    period,
    daysInMonth,
    activeRangeDays,
    workedDays,
    stoppedDays,
    monthlyRent,
    dueAmount,
    receivedAmount,
    remainingAmount,
    craneExpenses,
    driverWithdrawals,
    totalExpenses,
    netIncome,
  };
}

export function getContractPeriods(contract: RentalContract): string[] {
  const start = contract.startDate?.slice(0, 7) || getCurrentPeriod();
  const current = getCurrentPeriod();
  const endCandidate = contract.endDate?.slice(0, 7) || current;
  const end = endCandidate > current ? endCandidate : current;

  const periods: string[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 120) {
    periods.push(cursor);
    cursor = shiftPeriod(cursor, 1);
    guard++;
  }
  return periods.length ? periods : [getCurrentPeriod()];
}

export function calculateMultiMonthSummary(contract: RentalContract) {
  const periods = getContractPeriods(contract);
  const breakdown = periods.map((p) => calculateMonthSummary(contract, p));
  return breakdown.reduce(
    (acc, item) => {
      acc.totalWorkedDays += item.workedDays;
      acc.totalStoppedDays += item.stoppedDays;
      acc.totalDue += item.dueAmount;
      acc.totalReceived += item.receivedAmount;
      acc.totalRemaining += item.remainingAmount;
      acc.totalCraneExpenses += item.craneExpenses;
      acc.totalDriverWithdrawals += item.driverWithdrawals;
      acc.totalExpenses += item.totalExpenses;
      acc.totalNetIncome += item.netIncome;
      return acc;
    },
    {
      monthsCount: periods.length,
      totalWorkedDays: 0,
      totalStoppedDays: 0,
      totalDue: 0,
      totalReceived: 0,
      totalRemaining: 0,
      totalCraneExpenses: 0,
      totalDriverWithdrawals: 0,
      totalExpenses: 0,
      totalNetIncome: 0,
      breakdown,
    }
  );
}

export interface RegisteredEquipmentItem {
  id: string;
  name: string;
  type: string;
  capacity: string;
}

function mapEquipmentList(arr: unknown[]): RegisteredEquipmentItem[] {
  return arr
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawName = String(
        item.name || item.equipmentName || item.title || item.model || ''
      ).trim();
      const rawType = String(
        item.type || item.category || item.equipmentType || 'كرين'
      ).trim();
      const rawCap = String(
        item.capacity || item.tonnage || item.load || item.weight || ''
      ).trim();
      return {
        id: String(item.id ?? `eq-${idx + 1}`),
        name: rawName || `معدة ${idx + 1}`,
        type: rawType || 'كرين',
        capacity: rawCap,
      };
    })
    .filter((eq) => eq.name);
}

/**
 * يقرأ المعدات والكرينات المسجلة من localStorage و IndexedDB في التطبيق الأصلي تلقائياً
 */
export async function readAllRegisteredEquipments(): Promise<RegisteredEquipmentItem[]> {
  const found: RegisteredEquipmentItem[] = [];
  const seenNames = new Set<string>();

  const pushItems = (list: RegisteredEquipmentItem[]) => {
    for (const item of list) {
      const key = item.name.toLowerCase();
      if (!seenNames.has(key)) {
        seenNames.add(key);
        found.push(item);
      }
    }
  };

  // 1) فحص جميع مفاتيح localStorage المحتملة للمعدات
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (/equip|crane|machin|fleet/i.test(k) && !/expense|contract|driver/i.test(k)) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          pushItems(mapEquipmentList(parsed));
        } else if (parsed && Array.isArray(parsed.rows)) {
          pushItems(mapEquipmentList(parsed.rows));
        }
      }
    }
  } catch {
    // تجاهل
  }

  // 2) فحص قواعد بيانات IndexedDB الخاصة بالتطبيق
  const idbCandidates = [
    'bakr_pro_equipments_db',
    'bakr_equipment_db_v1',
    'crane_accounting_db',
    'bakr_pro_db',
  ];
  for (const dbName of idbCandidates) {
    try {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(dbName);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const storeNames = Array.from(db.objectStoreNames);
      for (const sName of storeNames) {
        if (/equip|crane|asset/i.test(sName)) {
          const allVals = await new Promise<unknown[]>((resolve) => {
            try {
              const tx = db.transaction(sName, 'readonly');
              const req = tx.objectStore(sName).getAll();
              req.onsuccess = () => resolve(req.result || []);
              req.onerror = () => resolve([]);
            } catch {
              resolve([]);
            }
          });
          for (const entry of allVals) {
            if (Array.isArray(entry)) pushItems(mapEquipmentList(entry));
            else if (entry && typeof entry === 'object') pushItems(mapEquipmentList([entry]));
          }
        }
      }
      db.close();
    } catch {
      // تجاهل
    }
  }

  return found;
}

export function readRegisteredEquipments(): RegisteredEquipmentItem[] {
  const candidateKeys = [
    'bakr_pro_equipments_v1',
    'crane_accounting_equipments_v1',
    'equipments',
    'cranes',
  ];
  for (const key of candidateKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 0) {
        return mapEquipmentList(arr);
      }
    } catch {
      // تجاهل
    }
  }
  return [];
}

export function readRegisteredClients(): Array<{ name: string; phone: string }> {
  const candidateKeys = [
    'bakr_pro_clients_v1',
    'crane_accounting_clients_v1',
    'clients',
    'customers',
  ];
  for (const key of candidateKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 0) {
        return arr
          .map((c) => ({
            name: String(c.name || c.companyName || c.clientName || '').trim(),
            phone: String(c.phone || c.mobile || '').trim(),
          }))
          .filter((c) => c.name);
      }
    } catch {
      // تجاهل
    }
  }
  return [];
}
