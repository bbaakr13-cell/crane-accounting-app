export type BillingMode = 'fixed' | 'prorated'; // fixed = ثابت شهرياً | prorated = حسب أيام التشغيل الفعلية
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
  period: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  amount: number;
  method: 'cash' | 'transfer';
  reference?: string;
  notes?: string;
  createdAt: string;
}

export interface ContractExpense {
  id: string;
  contractId: string;
  period: string; // YYYY-MM
  date: string; // YYYY-MM-DD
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
  plateNumber: string;
  driverId?: string;
  driverName?: string;
  projectName: string;
  workLocation: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  monthlyRent: number;
  billingMode: BillingMode;
  status: ContractStatus;
  notes?: string;
  // سجل مستقل لكل شهر: { "2026-12": { "2026-12-01": { status: "worked" }, ... } }
  monthlyLogs: Record<string, Record<string, DayLogEntry>>;
  payments: ContractPayment[];
  expenses: ContractExpense[];
  createdAt: string;
  updatedAt: string;
}

export const CONTRACTS_STORAGE_KEY = 'bakr_pro_rental_contracts_v1';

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

export function saveContracts(contracts: RentalContract[]): boolean {
  try {
    localStorage.setItem(CONTRACTS_STORAGE_KEY, JSON.stringify(contracts));
    window.dispatchEvent(new Event('bakr-contracts-updated'));
    return true;
  } catch (e) {
    console.error('Failed to save contracts:', e);
    return false;
  }
}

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
  dateStr: string; // YYYY-MM-DD
  dayNumber: number;
  dayName: string; // السبت، الأحد...
  monthName: string; // ديسمبر...
  fullArabicLabel: string; // السبت 1 ديسمبر
  inContractRange: boolean; // هل يقع بين بداية العقد ونهايته؟
  status: DayStatus;
  reason?: string;
  note?: string;
}

/**
 * يولد جميع أيام الشهر بالتاريخ الحقيقي واسم اليوم بالعربية،
 * ويضبط الحالة الافتراضية «اشتغل» للأيام الواقعة ضمن نطاق العقد فقط.
 */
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
      // إيجار شهري ثابت لا يتأثر بأيام التوقف
      dueAmount = monthlyRent;
    } else {
      // إيجار يحسب حسب أيام التشغيل الفعلية من إجمالي أيام الشهر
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

/**
 * يستخرج قائمة الأشهر الممتدة من بداية العقد وحتى نهايته (أو الشهر الحالي أيهما أبعد)
 */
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

/**
 * قراءة آمنة للمعدات والعملاء المسجلين في التطبيق الأصلي دون تعديلها
 */
export function readRegisteredEquipments(): Array<{
  id: string;
  name: string;
  type: string;
  capacity: string;
  plateNumber: string;
}> {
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
        return arr.map((item, idx) => ({
          id: String(item.id ?? idx + 1),
          name: String(item.name || item.equipmentName || item.title || `معدة ${idx + 1}`),
          type: String(item.type || item.category || 'كرين'),
          capacity: String(item.capacity || item.tonnage || ''),
          plateNumber: String(item.plateNumber || item.plate || item.code || ''),
        }));
      }
    } catch {
      // تجاهل المفتاح غير المتوافق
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
