import { loadExpenseRecords as readExpenseSnapshot, saveExpenseRecords, mutateExpenseRecords } from '@/lib/driverExpenseStore';
import { BakrBottomNav } from '@/components/layout/BakrBottomNav';
import { useDriverRecords } from '@/lib/useDriverRecords';
import React, { useEffect, useMemo, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Capacitor, registerPlugin } from '@capacitor/core';

type Driver = {
  id: number;
  name: string;
  phone: string;
  equipment: string;
  salary: number;
  workDays: number;
  absentDays: number;
  extraAmount: number;
  withdrawals: number;
  driverImage?: string;
  equipmentImage?: string;
};

type ExpenseRecord = {
  id: number;
  date: string;
  driverId: string;
  driverName: string;
  equipmentId: string;
  equipmentName: string;
  category: string;
  amount: number;
  location: string;
  notes: string;
  affectsDriverBalance: boolean;
  createdAt: string;
  updatedAt: string;
};

type PhoneContact = {
  displayName?: string;
  givenName?: string;
  familyName?: string;
  phoneNumbers?: Array<{ value?: string }>;
};

const PhoneContactPicker = registerPlugin<{
  pickContacts(options: { property: 'phoneNumber'; multiple: false }): Promise<{ contacts?: PhoneContact[] }>;
}>('CapacitorContacts');

function normalizeContactNumber(input: string) {
  const number = String(input || '').trim().replace(/[^\d+]/g, '');
  return number.startsWith('00') ? `+${number.slice(2)}` : number;
}

function formatWhatsAppPhone(input: string) {
  let digits = String(input || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('05') && digits.length === 10) {
    digits = '966' + digits.slice(1);
  } else if (digits.startsWith('5') && digits.length === 9) {
    digits = '966' + digits;
  }
  return digits;
}

const EXPENSE_STORAGE_KEY = 'crane_accounting_driver_equipment_expenses_v1';
const AUDIT_KEY = 'bakr_pro_driver_expense_edit_audit_v1';

type DriverSettlement = {
  id: string;
  driverId: number;
  driverName: string;
  equipment: string;
  period: string;
  createdAt: string;
  salary: number;
  extra: number;
  manualWithdrawals: number;
  automaticWithdrawals: number;
  previousPayments: number;
  previousAbsenceDeductions: number;
  workDays: number;
  absentDays: number;
  absenceDeduction: number;
  paidNow: number;
  balanceBefore: number;
  balanceAfter: number;
  note: string;
};

const SETTLEMENTS_KEY = 'bakr_pro_driver_settlements_v1';

function safeMoney(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function currentPeriod() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
}

function todayDate() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

function periodText(period: string) {
  const [y, m] = period.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString('ar-SA-u-ca-gregory', {
    month: 'long',
    year: 'numeric',
  });
}

function safeText(text: unknown) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const isAdvanceRecord = (r: ExpenseRecord) =>
  r.category === 'سلفة / سحب' ||
  r.category === 'سلفة' ||
  (r.affectsDriverBalance === true && r.category !== 'خصم' && r.category !== 'إضافي');

const isDeductionRecord = (r: ExpenseRecord) => r.category === 'خصم';
const isExtraRecord = (r: ExpenseRecord) => r.category === 'إضافي';

export function DriversPage() {
  const {
    rows: drivers,
    update: setDrivers,
    ready: driversReady,
    pending: driversPending,
    error: driversError,
  } = useDriverRecords<Driver>();

  const [expenseRecords, setExpenseRecords] = useState<ExpenseRecord[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pickingPhoneContact, setPickingPhoneContact] = useState(false);
  const [equipment, setEquipment] = useState('');
  const [salary, setSalary] = useState('');
  const [workDays, setWorkDays] = useState('');
  const [absentDays, setAbsentDays] = useState('');
  const [extraAmount, setExtraAmount] = useState('');
  const [withdrawals, setWithdrawals] = useState('');
  const [driverImage, setDriverImage] = useState('');
  const [equipmentImage, setEquipmentImage] = useState('');

  const [settlements, setSettlements] = useState<DriverSettlement[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTLEMENTS_KEY) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  const [period, setPeriod] = useState(currentPeriod());
  const [statementMonth, setStatementMonth] = useState(currentPeriod());
  const [statementAllMovements, setStatementAllMovements] = useState(false);
  const [previewDriver, setPreviewDriver] = useState<Driver | null>(null);
  const [previewSettlement, setPreviewSettlement] = useState<DriverSettlement | null>(null);
  const [showAddDriver, setShowAddDriver] = useState(false);
  const [editingDriver, setEditingDriver] = useState<number | null>(null);
  const [openDriverId, setOpenDriverId] = useState<number | null>(null);
  const [openAuditId, setOpenAuditId] = useState<number | null>(null);
  const [settlingId, setSettlingId] = useState<number | null>(null);
  const [paidNow, setPaidNow] = useState('');
  const [absenceDeduction, setAbsenceDeduction] = useState('');
  const [settlementNote, setSettlementNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [driverSearch, setDriverSearch] = useState('');
  const [openDocumentsId, setOpenDocumentsId] = useState<number | null>(null);

  const [quickMoveDriver, setQuickMoveDriver] = useState<Driver | null>(null);
  const [quickMoveType, setQuickMoveType] = useState<'سلفة' | 'خصم' | 'إضافي'>('سلفة');
  const [quickMoveAmount, setQuickMoveAmount] = useState('');
  const [quickMoveDate, setQuickMoveDate] = useState(todayDate());
  const [quickMoveNotes, setQuickMoveNotes] = useState('');
  const [quickMoveBusy, setQuickMoveBusy] = useState(false);

  const [editingMove, setEditingMove] = useState<{ driver: Driver; record: ExpenseRecord } | null>(null);
  const [editMoveAmount, setEditMoveAmount] = useState('');
  const [editMoveDate, setEditMoveDate] = useState('');
  const [editMoveNotes, setEditMoveNotes] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(SETTLEMENTS_KEY, JSON.stringify(settlements));
    } catch (e) {
      console.error('تعذر حفظ التسويات:', e);
    }
  }, [settlements]);

  async function loadExpenseRecords() {
    try {
      const snapshot = await readExpenseSnapshot<ExpenseRecord>();
      setExpenseRecords(snapshot.rows);
    } catch (error) {
      console.error('تعذر تحميل حركات السائقين:', error);
    }
  }

  useEffect(() => {
    loadExpenseRecords();
    const handleStorage = (event: StorageEvent) => {
      if (!event.key || event.key === EXPENSE_STORAGE_KEY) loadExpenseRecords();
    };
    const handleRefresh = () => loadExpenseRecords();
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleRefresh);
    window.addEventListener('driver-equipment-expenses-updated', handleRefresh);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleRefresh);
      window.removeEventListener('driver-equipment-expenses-updated', handleRefresh);
    };
  }, []);

  function getDriverExpenseRecords(driver: Driver) {
    return expenseRecords
      .filter((record) => {
        const idMatch = String(record.driverId || '') === String(driver.id);
        const nameMatch =
          !record.driverId &&
          String(record.driverName || '').trim() === String(driver.name || '').trim();
        return idMatch || nameMatch;
      })
      .sort(
        (a, b) =>
          String(b.date || '').localeCompare(String(a.date || '')) ||
          String(b.createdAt || '').localeCompare(String(a.createdAt || '')) ||
          Number(b.id) - Number(a.id)
      );
  }

  function getAutomaticWithdrawals(driver: Driver) {
    return getDriverExpenseRecords(driver)
      .filter(isAdvanceRecord)
      .reduce((sum, r) => sum + safeMoney(r.amount), 0);
  }

  function getAutomaticDeductions(driver: Driver) {
    return getDriverExpenseRecords(driver)
      .filter(isDeductionRecord)
      .reduce((sum, r) => sum + safeMoney(r.amount), 0);
  }

  function getAutomaticExtra(driver: Driver) {
    return getDriverExpenseRecords(driver)
      .filter(isExtraRecord)
      .reduce((sum, r) => sum + safeMoney(r.amount), 0);
  }

  function getSettledPayments(driver: Driver) {
    return settlements
      .filter((s) => String(s.driverId) === String(driver.id))
      .reduce((n, s) => n + safeMoney(s.paidNow), 0);
  }

  function getAbsenceDeductions(driver: Driver) {
    return settlements
      .filter((s) => String(s.driverId) === String(driver.id))
      .reduce((n, s) => n + safeMoney(s.absenceDeduction), 0);
  }

  function getTotalAdvances(driver: Driver) {
    return safeMoney(driver.withdrawals) + getAutomaticWithdrawals(driver);
  }

  function getTotalDeductions(driver: Driver) {
    return getAutomaticDeductions(driver) + getAbsenceDeductions(driver);
  }

  function getTotalExtra(driver: Driver) {
    return safeMoney(driver.extraAmount) + getAutomaticExtra(driver);
  }

  function getRemaining(driver: Driver) {
    return (
      safeMoney(driver.salary) +
      getTotalExtra(driver) -
      getTotalAdvances(driver) -
      getTotalDeductions(driver) -
      getSettledPayments(driver)
    );
  }

  const totals = useMemo(() => {
    return drivers.reduce(
      (res, d) => {
        res.salaries += safeMoney(d.salary);
        res.withdrawals += getTotalAdvances(d);
        res.remaining += getRemaining(d);
        return res;
      },
      { salaries: 0, withdrawals: 0, remaining: 0 }
    );
  }, [drivers, expenseRecords, settlements]);

  function englishNumber(value: number) {
    return Number(value || 0).toLocaleString('en-US');
  }
  const moneyText = (n: number) => `${englishNumber(n)} ر.س`;

  async function saveQuickMovement() {
    if (!quickMoveDriver || quickMoveBusy) return;
    const amt = Number(quickMoveAmount);
    if (!quickMoveAmount.trim() || !Number.isFinite(amt) || amt <= 0) {
      alert('أدخل مبلغاً صحيحاً أكبر من صفر');
      return;
    }
    setQuickMoveBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const newRec: ExpenseRecord = {
        id: Date.now(),
        date: quickMoveDate || todayDate(),
        driverId: String(quickMoveDriver.id),
        driverName: quickMoveDriver.name,
        equipmentId: '',
        equipmentName: quickMoveDriver.equipment || '',
        category: quickMoveType === 'سلفة' ? 'سلفة / سحب' : quickMoveType,
        amount: amt,
        location: '',
        notes:
          quickMoveNotes.trim() ||
          (quickMoveType === 'سلفة' ? 'سلفة نقدية' : quickMoveType === 'خصم' ? 'خصم' : 'إضافي عمل'),
        affectsDriverBalance: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await mutateExpenseRecords<ExpenseRecord>((rows) => [newRec, ...rows]);
      await loadExpenseRecords();
      setQuickMoveDriver(null);
      setQuickMoveAmount('');
      setQuickMoveNotes('');
    } catch (e) {
      console.error(e);
      alert('تعذر حفظ الحركة');
    } finally {
      setQuickMoveBusy(false);
    }
  }

  async function deleteMovement(driver: Driver, record: ExpenseRecord) {
    if (!window.confirm(`هل تريد حذف هذه الحركة (${record.category} - ${moneyText(record.amount)}) نهائياً؟`)) return;
    try {
      const snap = await readExpenseSnapshot<ExpenseRecord>();
      const next = snap.rows.filter((r) => String(r.id) !== String(record.id));
      await saveExpenseRecords(next, snap.revision, {
        action: 'delete',
        recordId: record.id,
        driverId: String(driver.id),
        oldAmount: record.amount,
        oldDate: record.date,
        details: `حذف حركة ${record.category}`,
      });
      await loadExpenseRecords();
    } catch (e) {
      console.error(e);
      alert('تعذر حذف الحركة');
    }
  }

  async function saveEditedMovement() {
    if (!editingMove) return;
    const { driver, record } = editingMove;
    const amt = Number(editMoveAmount);
    if (!editMoveAmount.trim() || !Number.isFinite(amt) || amt < 0) {
      alert('أدخل مبلغاً صحيحاً');
      return;
    }
    try {
      const snap = await readExpenseSnapshot<ExpenseRecord>();
      const nowIso = new Date().toISOString();
      const next = snap.rows.map((r) =>
        String(r.id) === String(record.id)
          ? { ...r, amount: amt, date: editMoveDate || r.date, notes: editMoveNotes.trim(), updatedAt: nowIso }
          : r
      );
      await saveExpenseRecords(next, snap.revision, {
        action: 'edit',
        recordId: record.id,
        driverId: String(driver.id),
        oldAmount: record.amount,
        newAmount: amt,
        oldDate: record.date,
        newDate: editMoveDate || record.date,
        details: `تعديل حركة ${record.category}`,
      });
      try {
        const oldAudit = JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]');
        const entry = {
          id: `edit-${Date.now()}`,
          recordId: record.id,
          driverId: driver.id,
          driverName: driver.name,
          editedAt: nowIso,
          before: { amount: record.amount, date: record.date, notes: record.notes },
          after: { amount: amt, date: editMoveDate || record.date, notes: editMoveNotes.trim() },
        };
        localStorage.setItem(AUDIT_KEY, JSON.stringify([entry, ...(Array.isArray(oldAudit) ? oldAudit : [])].slice(0, 40)));
      } catch {}
      await loadExpenseRecords();
      setEditingMove(null);
    } catch (e) {
      console.error(e);
      alert('تعذر تعديل الحركة');
    }
  }

  function openSettlement(driver: Driver) {
    setSettlingId(driver.id);
    setPaidNow(String(Math.max(0, getRemaining(driver))));
    setAbsenceDeduction('');
    setSettlementNote('');
  }

  function buildDraftSettlement(driver: Driver): DriverSettlement {
    const balanceBefore = getRemaining(driver);
    const deduction = safeMoney(absenceDeduction);
    const paid = safeMoney(paidNow);
    return {
      id: `draft-${Date.now()}`,
      driverId: driver.id,
      driverName: driver.name,
      equipment: driver.equipment,
      period: currentPeriod(),
      createdAt: new Date().toISOString(),
      salary: safeMoney(driver.salary),
      extra: getTotalExtra(driver),
      manualWithdrawals: safeMoney(driver.withdrawals),
      automaticWithdrawals: getAutomaticWithdrawals(driver),
      previousPayments: getSettledPayments(driver),
      previousAbsenceDeductions: getTotalDeductions(driver),
      workDays: safeMoney(driver.workDays),
      absentDays: safeMoney(driver.absentDays),
      absenceDeduction: deduction,
      paidNow: paid,
      balanceBefore,
      balanceAfter: balanceBefore - deduction - paid,
      note: settlementNote.trim(),
    };
  }

  function confirmSettlement(driver: Driver) {
    if (driversPending || driversError) {
      alert('تأكد من اكتمال حفظ بيانات السائق قبل التصفية');
      return;
    }
    const balanceBefore = getRemaining(driver);
    const deduction = safeMoney(absenceDeduction);
    const paid = safeMoney(paidNow);
    if (deduction + paid <= 0) {
      alert('أدخل مبلغ الدفعة أو خصم الغياب');
      return;
    }
    if (deduction + paid > Math.max(0, balanceBefore) + 0.001) {
      alert('إجمالي الدفعة والخصم أكبر من المتبقي الحالي');
      return;
    }
    if (!window.confirm(`تأكيد حفظ التصفية للسائق ${driver.name}؟\nالدفعة: ${paid} ر.س\nخصم الغياب: ${deduction} ر.س`)) return;
    const settlement: DriverSettlement = {
      ...buildDraftSettlement(driver),
      id: `settlement-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    setSettlements((prev) => [settlement, ...prev]);
    setSettlingId(null);
    alert('تم حفظ التصفية بنجاح.');
  }

  function buildStatementMarkup(driver: Driver) {
    const monthOnly = !statementAllMovements;
    const movements = getDriverExpenseRecords(driver)
      .filter((m) => (monthOnly ? String(m.date || '').slice(0, 7) === statementMonth : true))
      .slice()
      .sort(
        (a, b) =>
          String(a.date || '').localeCompare(String(b.date || '')) ||
          Number(a.id || 0) - Number(b.id || 0)
      );

    const advanceRows = movements.filter(isAdvanceRecord);
    const deductionRows = movements.filter(isDeductionRecord);
    const extraRows = movements.filter(isExtraRecord);

    const manualOld = monthOnly ? 0 : safeMoney(driver.withdrawals);
    const totalAdv =
      advanceRows.reduce((s, r) => s + safeMoney(r.amount), 0) + manualOld;

    const settledInPeriod = settlements.filter(
      (s) =>
        String(s.driverId) === String(driver.id) &&
        (monthOnly ? s.period === statementMonth : true)
    );
    const paidInPeriod = settledInPeriod.reduce((s, x) => s + safeMoney(x.paidNow), 0);
    const dedInSettlements = settledInPeriod.reduce(
      (s, x) => s + safeMoney(x.absenceDeduction),
      0
    );

    const totalDed =
      deductionRows.reduce((s, r) => s + safeMoney(r.amount), 0) + dedInSettlements;
    const totalExt =
      safeMoney(driver.extraAmount) +
      extraRows.reduce((s, r) => s + safeMoney(r.amount), 0);
    const totalEarn = safeMoney(driver.salary) + totalExt;
    const remaining = totalEarn - totalAdv - totalDed - paidInPeriod;

    const fmt = (n: number) => `${englishNumber(n)}.00`;
    const issueDate = new Date().toLocaleDateString('ar-SA-u-ca-gregory', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
    const periodLabel = monthOnly ? periodText(statementMonth) : 'جميع الأشهر';

    const advItems: Array<{ date: string; amount: number }> = [];
    if (manualOld > 0) {
      advItems.push({ date: 'سحوبات سابقة', amount: manualOld });
    }
    advanceRows.forEach((r) => {
      advItems.push({ date: r.date || '-', amount: safeMoney(r.amount) });
    });

    const advHtml = advItems.length
      ? advItems
          .map(
            (r, i) => `
          <tr>
            <td>${i + 1}</td>
            <td>${safeText(r.date)}</td>
            <td class="num">${fmt(r.amount)}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="3" style="color:#64748b;padding:12px;">لا توجد سلف مسجلة</td></tr>`;

    const dedItems: Array<{ date: string; reason: string; amount: number }> = deductionRows.map(
      (r) => ({
        date: r.date || '-',
        reason: r.notes || r.category || 'خصم',
        amount: safeMoney(r.amount),
      })
    );
    if (dedInSettlements > 0) {
      dedItems.push({
        date: monthOnly ? statementMonth : '-',
        reason: 'خصم غياب (تصفية)',
        amount: dedInSettlements,
      });
    }

    const dedHtml = dedItems.length
      ? dedItems
          .map(
            (r, i) => `
          <tr>
            <td>${i + 1}</td>
            <td>${safeText(r.date)}</td>
            <td>${safeText(r.reason)}</td>
            <td class="num">${fmt(r.amount)}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="4" style="color:#64748b;padding:12px;">لا توجد خصومات مسجلة</td></tr>`;

    return `
    <div dir="rtl" class="stl-page">
      <style>
        .stl-page { box-sizing:border-box; width:794px; min-height:1122px; background:#f4f7fb; color:#0b1e36; font-family:Cairo,Tajawal,Tahoma,Arial,sans-serif; display:flex; flex-direction:column; overflow:hidden; position:relative; }
        .stl-page * { box-sizing:border-box; }
        .stl-hero { position:relative; height:190px; background:linear-gradient(125deg,#071c35 50%,#143860); border-bottom:7px solid #e5b84b; overflow:hidden; flex-shrink:0; }
        .stl-hero img { position:absolute; left:0; bottom:0; height:100%; width:56%; object-fit:contain; object-position:left bottom; }
        .stl-brand { position:relative; z-index:2; padding:26px 34px; width:48%; height:100%; display:flex; flex-direction:column; justify-content:center; }
        .stl-brand-title { font-size:38px; font-weight:900; color:#f6d06b; line-height:1; letter-spacing:1px; }
        .stl-brand-sub { font-size:13px; color:#cbd5e1; margin-top:6px; font-weight:700; }
        .stl-brand-desc { font-size:14px; color:#f8fafc; margin-top:4px; font-weight:700; }
        .stl-title-bar { margin:-22px 30px 14px; position:relative; z-index:3; background:linear-gradient(90deg,#071c35,#0e2d52,#071c35); border:2.5px solid #e5b84b; border-radius:16px; padding:12px 24px; text-align:center; color:#fff; box-shadow:0 6px 18px rgba(7,28,53,0.22); }
        .stl-title-bar h1 { margin:0; font-size:27px; font-weight:900; }
        .stl-title-bar div { font-size:12px; color:#f6d06b; letter-spacing:1.2px; margin-top:2px; font-weight:700; }
        .stl-meta { margin:0 30px 14px; background:#fff; border:1.5px solid #cbd5e1; border-radius:14px; display:grid; grid-template-columns:1.2fr 1fr 1fr; text-align:center; overflow:hidden; box-shadow:0 3px 10px rgba(7,28,53,0.05); }
        .stl-meta > div { padding:12px 10px; border-left:1.5px solid #e2e8f0; }
        .stl-meta > div:last-child { border-left:0; }
        .stl-meta small { display:block; font-size:12px; color:#475569; font-weight:700; }
        .stl-meta strong { display:block; font-size:19px; color:#071c35; font-weight:900; margin-top:3px; }
        .stl-card { margin:0 30px 14px; background:#fff; border:1.5px solid #cbd5e1; border-radius:14px; overflow:hidden; box-shadow:0 3px 10px rgba(7,28,53,0.05); }
        .stl-card-head { background:#f1f5f9; border-bottom:2px solid #071c35; padding:9px 18px; font-size:17px; font-weight:900; color:#071c35; }
        .stl-table { width:100%; border-collapse:collapse; text-align:center; font-size:13.5px; }
        .stl-table th { background:#071c35; color:#fff; padding:9px 8px; font-weight:800; border-left:1px solid #1e3a5f; }
        .stl-table td { padding:9px 8px; border-bottom:1px solid #e2e8f0; border-left:1px solid #e2e8f0; font-weight:700; color:#0f172a; }
        .stl-table .num { direction:ltr; font-weight:900; }
        .stl-total-row td { background:linear-gradient(90deg,#f5cb5c,#e5b84b); color:#071c35; font-size:16px; font-weight:900; border-bottom:0; }
        .stl-grid-two { margin:0 30px 14px; display:grid; grid-template-columns:1.3fr 1fr; gap:12px; }
        .stl-summary { margin:0 30px 14px; background:#fff; border:1.5px solid #cbd5e1; border-radius:14px; overflow:hidden; box-shadow:0 4px 12px rgba(7,28,53,0.07); }
        .stl-summary-head { background:#071c35; color:#fff; padding:10px 18px; font-size:18px; font-weight:900; text-align:right; }
        .stl-summary-grid { display:grid; grid-template-columns:repeat(4,1fr); text-align:center; }
        .stl-sum-box { border-left:1.5px solid #e2e8f0; }
        .stl-sum-box:last-child { border-left:0; }
        .stl-sum-top { background:#0d2b49; color:#f8fafc; font-size:12px; font-weight:800; padding:10px 6px; min-height:40px; display:flex; align-items:center; justify-content:center; }
        .stl-sum-val { font-size:20px; font-weight:900; color:#071c35; padding:14px 6px; direction:ltr; }
        .stl-sum-final .stl-sum-top { background:#133a63; color:#f6d06b; }
        .stl-sum-final .stl-sum-val { background:linear-gradient(135deg,#f6d06b,#e0ae36); color:#071c35; }
        .stl-signs { margin:auto 30px 16px; display:grid; grid-template-columns:1fr 1fr; gap:30px; text-align:center; padding-top:8px; }
        .stl-signs strong { font-size:16px; color:#071c35; display:block; margin-bottom:28px; }
        .stl-signs div { border-bottom:1.5px solid #94a3b8; width:75%; margin:0 auto; }
        .stl-footer { height:20px; background:linear-gradient(90deg,#071c35 65%,#e5b84b 100%); border-top:4px solid #e5b84b; flex-shrink:0; }
      </style>

      <div class="stl-hero">
        <img src="/vip-sany-crane.webp" alt="Crane" />
        <div class="stl-brand">
          <div class="stl-brand-title" dir="ltr">BAKR PRO</div>
          <div class="stl-brand-sub" dir="ltr">Bakr Almasbhi</div>
          <div class="stl-brand-desc">إدارة معداتك نحو نجاح أكبر</div>
        </div>
      </div>

      <div class="stl-title-bar">
        <h1>كشف حساب السائق</h1>
        <div dir="ltr">— Driver Account Statement —</div>
      </div>

      <div class="stl-meta">
        <div><small>اسم السائق</small><strong>${safeText(driver.name)}</strong></div>
        <div><small>الشهر</small><strong>${safeText(periodLabel)}</strong></div>
        <div><small>تاريخ الإصدار</small><strong>${safeText(issueDate)}</strong></div>
      </div>

      <div class="stl-card">
        <div class="stl-card-head">الاستحقاقات (الراتب والإضافي)</div>
        <table class="stl-table">
          <thead>
            <tr><th style="width:55px;">م</th><th>البيان</th><th style="width:180px;">المبلغ (ر.س)</th></tr>
          </thead>
          <tbody>
            <tr><td>1</td><td>الراتب الأساسي</td><td class="num">${fmt(safeMoney(driver.salary))}</td></tr>
            <tr><td>2</td><td>الإضافي</td><td class="num">${fmt(totalExt)}</td></tr>
            <tr class="stl-total-row"><td colspan="2">إجمالي الاستحقاقات</td><td class="num">${fmt(totalEarn)}</td></tr>
          </tbody>
        </table>
      </div>

      <div class="stl-grid-two">
        <div class="stl-card" style="margin:0;">
          <div class="stl-card-head">تفاصيل الخصومات</div>
          <table class="stl-table">
            <thead>
              <tr><th style="width:36px;">م</th><th style="width:92px;">التاريخ</th><th>سبب الخصم</th><th style="width:82px;">المبلغ</th></tr>
            </thead>
            <tbody>
              ${dedHtml}
              <tr class="stl-total-row"><td colspan="3">إجمالي الخصومات</td><td class="num">${fmt(totalDed)}</td></tr>
            </tbody>
          </table>
        </div>

        <div class="stl-card" style="margin:0;">
          <div class="stl-card-head">السلف</div>
          <table class="stl-table">
            <thead>
              <tr><th style="width:36px;">م</th><th>التاريخ</th><th style="width:88px;">المبلغ</th></tr>
            </thead>
            <tbody>
              ${advHtml}
              <tr class="stl-total-row"><td colspan="2">إجمالي السلف</td><td class="num">${fmt(totalAdv)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="stl-summary">
        <div class="stl-summary-head">ملخص الحساب</div>
        <div class="stl-summary-grid">
          <div class="stl-sum-box"><div class="stl-sum-top">إجمالي الاستحقاقات</div><div class="stl-sum-val">${fmt(totalEarn)}</div></div>
          <div class="stl-sum-box"><div class="stl-sum-top">إجمالي السلف</div><div class="stl-sum-val">${fmt(totalAdv)}</div></div>
          <div class="stl-sum-box"><div class="stl-sum-top">إجمالي الخصومات</div><div class="stl-sum-val">${fmt(totalDed)}</div></div>
          <div class="stl-sum-box stl-sum-final"><div class="stl-sum-top">الصافي المستحق</div><div class="stl-sum-val">${fmt(remaining)}</div></div>
        </div>
      </div>

      <div class="stl-signs">
        <div><strong>توقيع السائق</strong><div></div></div>
        <div><strong>توقيع المسؤول</strong><div></div></div>
      </div>

      <div class="stl-footer"></div>
    </div>`;
  }

  function buildSettlementMarkup(entry: DriverSettlement) {
    const driver = drivers.find((d) => String(d.id) === String(entry.driverId));
    const monthMovements = driver
      ? getDriverExpenseRecords(driver).filter((m) => String(m.date || '').slice(0, 7) === entry.period)
      : [];

    const advanceRows = monthMovements.filter(isAdvanceRecord);
    const deductionRows = monthMovements.filter(isDeductionRecord);

    const totalAdv =
      safeMoney(entry.manualWithdrawals) +
      safeMoney(entry.automaticWithdrawals) +
      safeMoney(entry.previousPayments);

    const totalDed =
      deductionRows.reduce((s, r) => s + safeMoney(r.amount), 0) +
      safeMoney(entry.previousAbsenceDeductions) +
      safeMoney(entry.absenceDeduction);

    const totalEarn = safeMoney(entry.salary) + safeMoney(entry.extra);
    const fmt = (n: number) => `${englishNumber(n)}.00`;
    const settleDate = new Date(entry.createdAt).toLocaleDateString('ar-SA-u-ca-gregory', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const advHtml = advanceRows.length
      ? advanceRows
          .map(
            (r, i) => `
          <tr>
            <td>${i + 1}</td>
            <td>${safeText(r.date || '-')}</td>
            <td class="num">${fmt(safeMoney(r.amount))}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="3" style="color:#64748b;padding:12px;">لا توجد سلف مسجلة</td></tr>`;

    const dedItems: Array<{ date: string; reason: string; amount: number }> = [
      ...deductionRows.map((r) => ({
        date: r.date || '-',
        reason: r.notes || r.category || 'خصم',
        amount: safeMoney(r.amount),
      })),
    ];
    if (safeMoney(entry.absenceDeduction) > 0) {
      dedItems.push({
        date: new Date(entry.createdAt).toISOString().slice(0, 10),
        reason: entry.note ? `خصم غياب: ${entry.note}` : 'خصم غياب متفق عليه',
        amount: safeMoney(entry.absenceDeduction),
      });
    }

    const dedHtml = dedItems.length
      ? dedItems
          .map(
            (r, i) => `
          <tr>
            <td>${i + 1}</td>
            <td>${safeText(r.date)}</td>
            <td>${safeText(r.reason)}</td>
            <td class="num">${fmt(r.amount)}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="4" style="color:#64748b;padding:12px;">لا توجد خصومات مسجلة</td></tr>`;

    return `
    <div dir="rtl" class="stl-page">
      <style>
        .stl-page { box-sizing:border-box; width:794px; height:1122px; background:#f4f7fb; color:#0b1e36; font-family:Cairo,Tajawal,Tahoma,Arial,sans-serif; display:flex; flex-direction:column; overflow:hidden; position:relative; }
        .stl-page * { box-sizing:border-box; }
        .stl-hero { position:relative; height:190px; background:linear-gradient(125deg,#071c35 50%,#143860); border-bottom:7px solid #e5b84b; overflow:hidden; flex-shrink:0; }
        .stl-hero img { position:absolute; left:0; bottom:0; height:100%; width:56%; object-fit:contain; object-position:left bottom; }
        .stl-brand { position:relative; z-index:2; padding:26px 34px; width:48%; height:100%; display:flex; flex-direction:column; justify-content:center; }
        .stl-brand-title { font-size:38px; font-weight:900; color:#f6d06b; line-height:1; letter-spacing:1px; }
        .stl-brand-sub { font-size:13px; color:#cbd5e1; margin-top:6px; font-weight:700; }
        .stl-brand-desc { font-size:14px; color:#f8fafc; margin-top:4px; font-weight:700; }
        .stl-title-bar { margin:-22px 30px 14px; position:relative; z-index:3; background:linear-gradient(90deg,#071c35,#0e2d52,#071c35); border:2.5px solid #e5b84b; border-radius:16px; padding:12px 24px; text-align:center; color:#fff; box-shadow:0 6px 18px rgba(7,28,53,0.22); }
        .stl-title-bar h1 { margin:0; font-size:27px; font-weight:900; }
        .stl-title-bar div { font-size:12px; color:#f6d06b; letter-spacing:1.2px; margin-top:2px; font-weight:700; }
        .stl-meta { margin:0 30px 14px; background:#fff; border:1.5px solid #cbd5e1; border-radius:14px; display:grid; grid-template-columns:1.2fr 1fr 1fr; text-align:center; overflow:hidden; box-shadow:0 3px 10px rgba(7,28,53,0.05); }
        .stl-meta > div { padding:12px 10px; border-left:1.5px solid #e2e8f0; }
        .stl-meta > div:last-child { border-left:0; }
        .stl-meta small { display:block; font-size:12px; color:#475569; font-weight:700; }
        .stl-meta strong { display:block; font-size:19px; color:#071c35; font-weight:900; margin-top:3px; }
        .stl-card { margin:0 30px 14px; background:#fff; border:1.5px solid #cbd5e1; border-radius:14px; overflow:hidden; box-shadow:0 3px 10px rgba(7,28,53,0.05); }
        .stl-card-head { background:#f1f5f9; border-bottom:2px solid #071c35; padding:9px 18px; font-size:17px; font-weight:900; color:#071c35; }
        .stl-table { width:100%; border-collapse:collapse; text-align:center; font-size:13.5px; }
        .stl-table th { background:#071c35; color:#fff; padding:9px 8px; font-weight:800; border-left:1px solid #1e3a5f; }
        .stl-table td { padding:9px 8px; border-bottom:1px solid #e2e8f0; border-left:1px solid #e2e8f0; font-weight:700; color:#0f172a; }
        .stl-table .num { direction:ltr; font-weight:900; }
        .stl-total-row td { background:linear-gradient(90deg,#f5cb5c,#e5b84b); color:#071c35; font-size:16px; font-weight:900; border-bottom:0; }
        .stl-grid-two { margin:0 30px 14px; display:grid; grid-template-columns:1.3fr 1fr; gap:12px; }
        .stl-summary { margin:0 30px 14px; background:#fff; border:1.5px solid #cbd5e1; border-radius:14px; overflow:hidden; box-shadow:0 4px 12px rgba(7,28,53,0.07); }
        .stl-summary-head { background:#071c35; color:#fff; padding:10px 18px; font-size:18px; font-weight:900; text-align:right; }
        .stl-summary-grid { display:grid; grid-template-columns:repeat(4,1fr); text-align:center; }
        .stl-sum-box { border-left:1.5px solid #e2e8f0; }
        .stl-sum-box:last-child { border-left:0; }
        .stl-sum-top { background:#0d2b49; color:#f8fafc; font-size:12px; font-weight:800; padding:10px 6px; min-height:40px; display:flex; align-items:center; justify-content:center; }
        .stl-sum-val { font-size:20px; font-weight:900; color:#071c35; padding:14px 6px; direction:ltr; }
        .stl-sum-final .stl-sum-top { background:#133a63; color:#f6d06b; }
        .stl-sum-final .stl-sum-val { background:linear-gradient(135deg,#f6d06b,#e0ae36); color:#071c35; }
        .stl-signs { margin:auto 30px 16px; display:grid; grid-template-columns:1fr 1fr; gap:30px; text-align:center; padding-top:8px; }
        .stl-signs strong { font-size:16px; color:#071c35; display:block; margin-bottom:28px; }
        .stl-signs div { border-bottom:1.5px solid #94a3b8; width:75%; margin:0 auto; }
        .stl-footer { height:20px; background:linear-gradient(90deg,#071c35 65%,#e5b84b 100%); border-top:4px solid #e5b84b; flex-shrink:0; }
      </style>

      <div class="stl-hero">
        <img src="/vip-sany-crane.webp" alt="Crane" />
        <div class="stl-brand">
          <div class="stl-brand-title" dir="ltr">BAKR PRO</div>
          <div class="stl-brand-sub" dir="ltr">Bakr Almasbhi</div>
          <div class="stl-brand-desc">إدارة معداتك نحو نجاح أكبر</div>
        </div>
      </div>

      <div class="stl-title-bar">
        <h1>كشف تصفية حساب السائق</h1>
        <div dir="ltr">— Driver Settlement Statement —</div>
      </div>

      <div class="stl-meta">
        <div><small>اسم السائق</small><strong>${safeText(entry.driverName)}</strong></div>
        <div><small>الشهر</small><strong>${safeText(periodText(entry.period))}</strong></div>
        <div><small>تاريخ التصفية</small><strong>${safeText(settleDate)}</strong></div>
      </div>

      <div class="stl-card">
        <div class="stl-card-head">الاستحقاقات (الراتب والإضافي)</div>
        <table class="stl-table">
          <thead>
            <tr><th style="width:55px;">م</th><th>البيان</th><th style="width:180px;">المبلغ (ر.س)</th></tr>
          </thead>
          <tbody>
            <tr><td>1</td><td>الراتب الأساسي</td><td class="num">${fmt(safeMoney(entry.salary))}</td></tr>
            <tr><td>2</td><td>الإضافي</td><td class="num">${fmt(safeMoney(entry.extra))}</td></tr>
            <tr class="stl-total-row"><td colspan="2">إجمالي الاستحقاقات</td><td class="num">${fmt(totalEarn)}</td></tr>
          </tbody>
        </table>
      </div>

      <div class="stl-grid-two">
        <div class="stl-card" style="margin:0;">
          <div class="stl-card-head">تفاصيل الخصومات</div>
          <table class="stl-table">
            <thead>
              <tr><th style="width:36px;">م</th><th style="width:92px;">التاريخ</th><th>سبب الخصم</th><th style="width:82px;">المبلغ</th></tr>
            </thead>
            <tbody>
              ${dedHtml}
              <tr class="stl-total-row"><td colspan="3">إجمالي الخصومات</td><td class="num">${fmt(totalDed)}</td></tr>
            </tbody>
          </table>
        </div>

        <div class="stl-card" style="margin:0;">
          <div class="stl-card-head">السلف</div>
          <table class="stl-table">
            <thead>
              <tr><th style="width:36px;">م</th><th>التاريخ</th><th style="width:88px;">المبلغ</th></tr>
            </thead>
            <tbody>
              ${advHtml}
              <tr class="stl-total-row"><td colspan="2">إجمالي السلف</td><td class="num">${fmt(totalAdv)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="stl-summary">
        <div class="stl-summary-head">ملخص التصفية</div>
        <div class="stl-summary-grid">
          <div class="stl-sum-box"><div class="stl-sum-top">إجمالي الاستحقاقات</div><div class="stl-sum-val">${fmt(totalEarn)}</div></div>
          <div class="stl-sum-box"><div class="stl-sum-top">إجمالي السلف</div><div class="stl-sum-val">${fmt(totalAdv)}</div></div>
          <div class="stl-sum-box"><div class="stl-sum-top">إجمالي الخصومات</div><div class="stl-sum-val">${fmt(totalDed)}</div></div>
          <div class="stl-sum-box stl-sum-final"><div class="stl-sum-top">المتبقي بعد التصفية</div><div class="stl-sum-val">${fmt(entry.balanceAfter)}</div></div>
        </div>
      </div>

      <div class="stl-signs">
        <div><strong>توقيع السائق</strong><div></div></div>
        <div><strong>توقيع المسؤول</strong><div></div></div>
      </div>

      <div class="stl-footer"></div>
    </div>`;
  }

  async function saveOrSharePdf(driver: Driver, shareAfterSave = false) {
    setBusy(true);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-12000px;top:0;width:794px;background:#fff;z-index:-1;';
    host.innerHTML = buildStatementMarkup(driver);
    document.body.appendChild(host);
    try {
      await document.fonts.ready;
      const imgs = Array.from(host.querySelectorAll('img')) as HTMLImageElement[];
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
                setTimeout(resolve, 3500);
              })
        )
      );
      const canvas = await html2canvas(host.firstElementChild as HTMLElement, { scale: 2, backgroundColor: '#fff', useCORS: true, logging: false });
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');
      const fileName = `BAKR-PRO-Driver-${driver.name.replace(/[^\w\u0600-\u06FF-]+/g, '-')}.pdf`;
      if (Capacitor.isNativePlatform()) {
        const base64 = pdf.output('datauristring').split(',')[1];
        const result = await Filesystem.writeFile({ path: fileName, data: base64, directory: Directory.Cache, recursive: true });
        if (shareAfterSave) {
          await Share.share({ title: `كشف حساب ${driver.name}`, files: [result.uri], dialogTitle: 'مشاركة كشف الحساب' });
        } else {
          await Filesystem.writeFile({ path: `BAKR_PRO/${fileName}`, data: base64, directory: Directory.Documents, recursive: true });
          alert('تم حفظ PDF في المستندات: BAKR_PRO');
        }
      } else {
        pdf.save(fileName);
      }
    } catch (e) {
      console.error(e);
      alert('تعذر إنشاء ملف PDF');
    } finally {
      host.remove();
      setBusy(false);
    }
  }

  async function saveSettlementPdf(entry: DriverSettlement, shareAfterSave = false) {
    setBusy(true);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;z-index:-1;';
    host.innerHTML = buildSettlementMarkup(entry);
    document.body.appendChild(host);
    try {
      await document.fonts.ready;
      const imgs = Array.from(host.querySelectorAll('img')) as HTMLImageElement[];
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
                setTimeout(resolve, 3500);
              })
        )
      );
      const canvas = await html2canvas(host.firstElementChild as HTMLElement, { scale: 2, backgroundColor: '#fff', useCORS: true, logging: false });
      const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');
      const fileName = `BAKR-PRO-Settlement-${entry.driverName.replace(/[^\w\u0600-\u06FF-]+/g, '-')}-${entry.period}.pdf`;
      if (Capacitor.isNativePlatform()) {
        const base64 = doc.output('datauristring').split(',')[1];
        const cached = await Filesystem.writeFile({ path: fileName, data: base64, directory: Directory.Cache, recursive: true });
        if (shareAfterSave) {
          await Share.share({ title: `كشف تصفية ${entry.driverName}`, files: [cached.uri] });
        } else {
          await Filesystem.writeFile({ path: `BAKR_PRO/${fileName}`, data: base64, directory: Directory.Documents, recursive: true });
          alert('تم حفظ كشف التصفية في المستندات');
        }
      } else {
        doc.save(fileName);
      }
    } finally {
      host.remove();
      setBusy(false);
    }
  }

  function shareDriverOnWhatsApp(driver: Driver) {
    const waPhone = formatWhatsAppPhone(driver.phone);
    if (!waPhone) {
      alert('رقم جوال السائق غير مسجل.');
      return;
    }
    const text = encodeURIComponent(
      `كشف حساب السائق: ${driver.name}\nالراتب: ${englishNumber(driver.salary)} ر.س\nالإضافي: ${englishNumber(
        getTotalExtra(driver)
      )} ر.س\nالسلف: ${englishNumber(getTotalAdvances(driver))} ر.س\nالخصومات: ${englishNumber(
        getTotalDeductions(driver)
      )} ر.س\nالصافي المستحق: ${englishNumber(getRemaining(driver))} ر.س`
    );
    window.open(`https://wa.me/${waPhone}?text=${text}`, '_blank');
  }

  function readImageFile(file: File | undefined, onDone: (value: string) => void) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => onDone(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  function updateDriverImage(id: number, field: 'driverImage' | 'equipmentImage', file: File | undefined) {
    readImageFile(file, (value) => {
      setDrivers((old) => old.map((d) => (d.id === id ? { ...d, [field]: value } : d)));
    });
  }

  function addDriver() {
    if (!name.trim() || !salary || Number(salary) <= 0) {
      alert('اكتب اسم السائق والراتب');
      return;
    }
    const driver: Driver = {
      id: Date.now(),
      name: name.trim(),
      phone: phone.trim(),
      equipment: equipment.trim(),
      salary: Number(salary),
      workDays: Number(workDays || 0),
      absentDays: Number(absentDays || 0),
      extraAmount: Number(extraAmount || 0),
      withdrawals: Number(withdrawals || 0),
      driverImage: driverImage || '',
      equipmentImage: equipmentImage || '',
    };
    if (!setDrivers((old) => [driver, ...old])) return;
    setName('');
    setPhone('');
    setEquipment('');
    setSalary('');
    setWorkDays('');
    setAbsentDays('');
    setExtraAmount('');
    setWithdrawals('');
    setDriverImage('');
    setEquipmentImage('');
    setShowAddDriver(false);
  }

  function deleteDriver(id: number) {
    if (!confirm('هل تريد حذف هذا السائق؟')) return;
    setDrivers((old) => old.filter((d) => d.id !== id));
  }

  function updateDriver(id: number, field: keyof Driver, value: string) {
    setDrivers((old) =>
      old.map((d) =>
        d.id === id
          ? {
              ...d,
              [field]: ['name', 'phone', 'equipment', 'driverImage', 'equipmentImage'].includes(field)
                ? value
                : Number(value || 0),
            }
          : d
      )
    );
  }

  async function pickDriverPhone(driverId?: number) {
    if (pickingPhoneContact) return;
    setPickingPhoneContact(true);
    try {
      if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('CapacitorContacts')) {
        const result = await PhoneContactPicker.pickContacts({ property: 'phoneNumber', multiple: false });
        const picked = result.contacts?.[0];
        if (!picked) return;
        const cleanPhone = normalizeContactNumber(picked.phoneNumbers?.[0]?.value || '');
        if (!cleanPhone) return;
        if (driverId !== undefined) {
          setDrivers((prev) => prev.map((d) => (d.id === driverId ? { ...d, phone: cleanPhone } : d)));
        } else {
          setPhone(cleanPhone);
          const cname = picked.displayName || [picked.givenName, picked.familyName].filter(Boolean).join(' ');
          if (cname.trim()) setName((o) => (o.trim() ? o : cname.trim()));
        }
      } else {
        alert('اختيار جهات الاتصال متاح في تطبيق أندرويد.');
      }
    } finally {
      setPickingPhoneContact(false);
    }
  }

  const visibleDrivers = drivers.filter((d) =>
    [d.name, d.equipment, d.phone].some((v) => String(v || '').toLowerCase().includes(driverSearch.trim().toLowerCase()))
  );

  const panel: React.CSSProperties = {
    background: 'linear-gradient(180deg, #0b1e36 0%, #061322 100%)',
    border: '1px solid rgba(212, 169, 75, 0.3)',
    borderRadius: 20,
    padding: 14,
  };
  const field: React.CSSProperties = {
    width: '100%',
    background: '#061426',
    color: '#f8fafc',
    border: '1px solid #294460',
    borderRadius: 12,
    padding: '11px 10px',
    fontSize: 14,
    boxSizing: 'border-box',
    outline: 'none',
  };
  const btn: React.CSSProperties = {
    minHeight: 44,
    borderRadius: 12,
    padding: '8px 12px',
    fontSize: 13,
    fontWeight: 800,
    cursor: 'pointer',
    border: '1px solid #355270',
    background: '#0d2642',
    color: '#f8fafc',
  };

  if (!driversReady) {
    return (
      <div dir="rtl" style={{ minHeight: '100vh', background: '#071320', color: '#fff', padding: 24 }}>
        <h2>حساب السائقين</h2>
        <p>{driversError || 'جاري تحميل بيانات السائقين...'}</p>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg,#071320,#020915)',
        color: '#f8fafc',
        padding: '14px 12px 110px',
        fontFamily: 'Cairo,Tahoma,Arial,sans-serif',
      }}
    >
      <div style={{ maxWidth: 680, margin: '0 auto' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, padding: '6px 4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ fontSize: 21, fontWeight: 900 }}>👤 حساب السائق</div>
            <span style={{ color: '#e8ba61', fontWeight: 900, fontSize: 14 }} dir="ltr">
              BAKR PRO
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAddDriver((x) => !x)}
            style={{ ...btn, background: 'linear-gradient(135deg,#f6d379,#d99e2e)', color: '#091a2e', border: 0, padding: '8px 14px' }}
          >
            {showAddDriver ? '✕ إغلاق' : '+ سائق جديد'}
          </button>
        </header>

        <div style={{ ...panel, marginBottom: 14, padding: 11 }}>
          <input value={driverSearch} onChange={(e) => setDriverSearch(e.target.value)} placeholder="🔎 ابحث باسم السائق أو المعدة..." style={field} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, marginTop: 10, textAlign: 'center' }}>
            <div style={{ background: '#07182b', borderRadius: 10, padding: '8px 4px', border: '1px solid #1e3a5f' }}>
              <div style={{ fontSize: 10, color: '#94a3b8' }}>السائقون</div>
              <strong style={{ color: '#f6d48c', fontSize: 14 }}>{drivers.length}</strong>
            </div>
            <div style={{ background: '#07182b', borderRadius: 10, padding: '8px 4px', border: '1px solid #5e3e1c' }}>
              <div style={{ fontSize: 10, color: '#94a3b8' }}>إجمالي السلف</div>
              <strong style={{ color: '#f5b041', fontSize: 13 }}>{moneyText(totals.withdrawals)}</strong>
            </div>
            <div style={{ background: '#07182b', borderRadius: 10, padding: '8px 4px', border: '1px solid #145a32' }}>
              <div style={{ fontSize: 10, color: '#94a3b8' }}>المستحق الحالي</div>
              <strong style={{ color: '#4ade80', fontSize: 13 }}>{moneyText(totals.remaining)}</strong>
            </div>
          </div>
        </div>

        {showAddDriver && (
          <section style={{ ...panel, marginBottom: 14 }}>
            <h3 style={{ margin: '0 0 12px', color: '#f6d079' }}>➕ إضافة سائق جديد</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
              <input style={{ ...field, gridColumn: '1/-1' }} placeholder="اسم السائق" value={name} onChange={(e) => setName(e.target.value)} />
              <input style={field} placeholder="رقم الجوال" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <button type="button" onClick={() => pickDriverPhone()} style={{ ...btn, fontSize: 11 }}>
                📱 جهات الاتصال
              </button>
              <input style={field} placeholder="المعدة / الكرين" value={equipment} onChange={(e) => setEquipment(e.target.value)} />
              <input style={field} type="number" placeholder="الراتب الشهري" value={salary} onChange={(e) => setSalary(e.target.value)} />
              <input style={field} type="number" placeholder="إضافي قديم" value={extraAmount} onChange={(e) => setExtraAmount(e.target.value)} />
              <input style={field} type="number" placeholder="سلف قديمة" value={withdrawals} onChange={(e) => setWithdrawals(e.target.value)} />
            </div>
            <button
              type="button"
              onClick={addDriver}
              style={{ ...btn, width: '100%', marginTop: 12, background: 'linear-gradient(135deg,#f6d379,#d99e2e)', color: '#091a2e', border: 0 }}
            >
              💾 حفظ السائق
            </button>
          </section>
        )}

        <div style={{ display: 'grid', gap: 16 }}>
          {visibleDrivers.map((driver) => {
            const totalAdv = getTotalAdvances(driver);
            const totalDed = getTotalDeductions(driver);
            const totalExt = getTotalExtra(driver);
            const remaining = getRemaining(driver);
            const movements = getDriverExpenseRecords(driver);
            const showAll = openDriverId === driver.id;
            const visibleMovements = showAll ? movements : movements.slice(0, 3);
            const isEditing = editingDriver === driver.id;
            const docsOpen = openDocumentsId === driver.id;
            const auditOpen = openAuditId === driver.id;

            return (
              <article key={driver.id} style={panel}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <label style={{ cursor: 'pointer', flexShrink: 0 }}>
                      {driver.driverImage ? (
                        <img
                          src={driver.driverImage}
                          alt={driver.name}
                          style={{ width: 62, height: 62, borderRadius: 16, objectFit: 'cover', border: '2px solid #e8ba61' }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 62,
                            height: 62,
                            borderRadius: 16,
                            background: '#163554',
                            border: '2px solid #e8ba61',
                            display: 'grid',
                            placeItems: 'center',
                            fontSize: 30,
                          }}
                        >
                          👷
                        </div>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => updateDriverImage(driver.id, 'driverImage', e.target.files?.[0])}
                      />
                    </label>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 20, fontWeight: 900, color: '#fff' }}>{driver.name}</div>
                      <div style={{ fontSize: 13, color: '#cbd5e1', marginTop: 2 }}>☸ {driver.equipment || 'سائق كرين'}</div>
                      <div style={{ fontSize: 12, color: '#e8ba61', marginTop: 2 }} dir="ltr">
                        {driver.phone || 'بدون رقم'} 📞
                      </div>
                    </div>
                  </div>
                  <label style={{ cursor: 'pointer', flexShrink: 0 }}>
                    {driver.equipmentImage ? (
                      <img
                        src={driver.equipmentImage}
                        alt="المعدة"
                        style={{ width: 92, height: 60, borderRadius: 12, objectFit: 'cover', border: '1.5px solid #e8ba61' }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 88,
                          height: 58,
                          borderRadius: 12,
                          background: '#0e2842',
                          border: '1.5px solid rgba(232,186,97,0.5)',
                          display: 'grid',
                          placeItems: 'center',
                          fontSize: 26,
                        }}
                      >
                        🏗️
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => updateDriverImage(driver.id, 'equipmentImage', e.target.files?.[0])}
                    />
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 7, marginTop: 14, textAlign: 'center' }}>
                  <div style={{ background: 'linear-gradient(180deg,#163e66,#0c2642)', border: '1px solid #3b82f6', borderRadius: 12, padding: '10px 4px' }}>
                    <div style={{ fontSize: 10, color: '#bfdbfe', fontWeight: 700 }}>الراتب الشهري</div>
                    <div style={{ fontSize: 13, fontWeight: 900, color: '#fff', marginTop: 4 }}>{englishNumber(driver.salary)}</div>
                  </div>
                  <div style={{ background: 'linear-gradient(180deg,#5c401c,#33210c)', border: '1px solid #d97706', borderRadius: 12, padding: '10px 4px' }}>
                    <div style={{ fontSize: 10, color: '#fde68a', fontWeight: 700 }}>السلف</div>
                    <div style={{ fontSize: 13, fontWeight: 900, color: '#fff', marginTop: 4 }}>{englishNumber(totalAdv)}</div>
                  </div>
                  <div style={{ background: 'linear-gradient(180deg,#642029,#360f14)', border: '1px solid #ef4444', borderRadius: 12, padding: '10px 4px' }}>
                    <div style={{ fontSize: 10, color: '#fecaca', fontWeight: 700 }}>الخصومات</div>
                    <div style={{ fontSize: 13, fontWeight: 900, color: '#fff', marginTop: 4 }}>{englishNumber(totalDed)}</div>
                  </div>
                  <div
                    style={{
                      background: remaining < 0 ? 'linear-gradient(180deg,#7f1d1d,#450a0a)' : 'linear-gradient(180deg,#145a32,#0a361d)',
                      border: `1px solid ${remaining < 0 ? '#f87171' : '#22c55e'}`,
                      borderRadius: 12,
                      padding: '10px 4px',
                    }}
                  >
                    <div style={{ fontSize: 10, color: remaining < 0 ? '#fecaca' : '#bbf7d0', fontWeight: 700 }}>الصافي المستحق</div>
                    <div style={{ fontSize: 13, fontWeight: 900, color: '#fff', marginTop: 4 }}>{englishNumber(remaining)}</div>
                  </div>
                </div>
                {totalExt > 0 && (
                  <div style={{ marginTop: 6, fontSize: 11, color: '#86efac', textAlign: 'center' }}>
                    * شامل إضافي عمل: <b>{moneyText(totalExt)}</b>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9, marginTop: 12 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMoveDriver(driver);
                      setQuickMoveType('سلفة');
                      setQuickMoveAmount('');
                      setQuickMoveDate(todayDate());
                      setQuickMoveNotes('');
                    }}
                    style={{
                      ...btn,
                      minHeight: 48,
                      background: 'linear-gradient(180deg,#f9d976,#d4982a)',
                      color: '#091a2e',
                      border: 0,
                      fontSize: 15,
                      fontWeight: 900,
                    }}
                  >
                    + إضافة حركة
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenDocumentsId(docsOpen ? null : driver.id)}
                    style={{ ...btn, minHeight: 48, background: 'linear-gradient(180deg,#163e66,#0c2642)', borderColor: '#3b82f6', fontSize: 15 }}
                  >
                    📄 كشف الحساب
                  </button>
                </div>

                {docsOpen && (
                  <div style={{ marginTop: 10, padding: 12, background: '#07182b', borderRadius: 14, border: '1px solid #294460' }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
                      <input
                        type="month"
                        disabled={statementAllMovements}
                        value={statementMonth}
                        onChange={(e) => setStatementMonth(e.target.value)}
                        style={{ ...field, maxWidth: 165, padding: '8px' }}
                      />
                      <label style={{ fontSize: 12, display: 'flex', gap: 5, alignItems: 'center' }}>
                        <input type="checkbox" checked={statementAllMovements} onChange={(e) => setStatementAllMovements(e.target.checked)} /> كل الحركات
                      </label>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 7 }}>
                      <button type="button" onClick={() => setPreviewDriver(driver)} style={{ ...btn, fontSize: 11, background: '#1e3a5f', borderColor: '#e8ba61' }}>
                        👁 معاينة
                      </button>
                      <button type="button" onClick={() => saveOrSharePdf(driver, false)} style={{ ...btn, fontSize: 11, background: '#1d4ed8' }}>
                        ⬇ PDF
                      </button>
                      <button type="button" onClick={() => shareDriverOnWhatsApp(driver)} style={{ ...btn, fontSize: 11, background: '#15803d' }}>
                        🟢 واتساب
                      </button>
                    </div>
                  </div>
                )}

                <div style={{ marginTop: 14, background: '#07182b', borderRadius: 14, border: '1px solid #1e3a5f', padding: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <strong style={{ fontSize: 13, color: '#f6d079' }}>⏱ آخر الحركات ({movements.length})</strong>
                    {movements.length > 3 && (
                      <button type="button" onClick={() => setOpenDriverId(showAll ? null : driver.id)} style={{ ...btn, minHeight: 28, padding: '2px 10px', fontSize: 11 }}>
                        {showAll ? 'أقل' : 'عرض الكل'}
                      </button>
                    )}
                  </div>
                  {visibleMovements.length === 0 ? (
                    <div style={{ textAlign: 'center', fontSize: 12, color: '#64748b', padding: '10px 0' }}>لا توجد حركات مسجلة بعد</div>
                  ) : (
                    visibleMovements.map((m) => {
                      const isDed = isDeductionRecord(m);
                      const isExt = isExtraRecord(m);
                      const badgeBg = isDed ? '#7f1d1d' : isExt ? '#14532d' : '#1e3a8a';
                      const badgeLabel = isDed ? 'خصم' : isExt ? 'إضافي' : 'سلفة';
                      return (
                        <div
                          key={m.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            padding: '8px 4px',
                            borderTop: '1px solid #16304d',
                            fontSize: 12,
                          }}
                        >
                          <span style={{ color: '#94a3b8', fontSize: 10, whiteSpace: 'nowrap' }}>{m.date}</span>
                          <span style={{ background: badgeBg, color: '#fff', padding: '2px 8px', borderRadius: 999, fontSize: 10, fontWeight: 800 }}>
                            {badgeLabel}
                          </span>
                          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#e2e8f0' }}>
                            {m.notes || m.category}
                          </span>
                          <strong style={{ color: isExt ? '#4ade80' : isDed ? '#f87171' : '#fcd34d', whiteSpace: 'nowrap' }}>
                            {englishNumber(m.amount)}
                          </strong>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMove({ driver, record: m });
                              setEditMoveAmount(String(m.amount));
                              setEditMoveDate(m.date);
                              setEditMoveNotes(m.notes || '');
                            }}
                            style={{ border: 0, background: 'transparent', color: '#f6d079', cursor: 'pointer', padding: '2px 4px' }}
                            title="تعديل"
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMovement(driver, m)}
                            style={{ border: 0, background: 'transparent', color: '#f87171', cursor: 'pointer', padding: '2px 4px' }}
                            title="حذف"
                          >
                            🗑️
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr 1fr', gap: 7, marginTop: 12 }}>
                  <button type="button" onClick={() => setOpenAuditId(auditOpen ? null : driver.id)} style={{ ...btn, fontSize: 11, padding: '8px 4px' }}>
                    ↺ سجل التعديلات
                  </button>
                  <button
                    type="button"
                    onClick={() => openSettlement(driver)}
                    style={{
                      ...btn,
                      background: 'linear-gradient(180deg,#f9d976,#d4982a)',
                      color: '#091a2e',
                      border: 0,
                      fontSize: 11,
                      fontWeight: 900,
                      padding: '8px 4px',
                    }}
                  >
                    🧮 تصفية الحساب
                    <br />
                    <span style={{ fontSize: 9 }}>(نهاية الشهر)</span>
                  </button>
                  <button type="button" onClick={() => setEditingDriver(isEditing ? null : driver.id)} style={{ ...btn, fontSize: 11, padding: '8px 4px' }}>
                    👤 بيانات السائق
                  </button>
                </div>

                {auditOpen && (
                  <div style={{ marginTop: 10, padding: 10, background: '#07182b', borderRadius: 12, border: '1px solid #294460', fontSize: 11 }}>
                    <strong style={{ color: '#f6d079' }}>
                      سجل التصفيات السابقة ({settlements.filter((s) => String(s.driverId) === String(driver.id)).length})
                    </strong>
                    {settlements
                      .filter((s) => String(s.driverId) === String(driver.id))
                      .slice(0, 5)
                      .map((s) => (
                        <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid #16304d' }}>
                          <span>
                            {periodText(s.period)} • مدفوع {moneyText(s.paidNow)}
                          </span>
                          <button type="button" onClick={() => setPreviewSettlement(s)} style={{ border: 0, background: 'transparent', color: '#60a5fa', cursor: 'pointer' }}>
                            معاينة PDF
                          </button>
                        </div>
                      ))}
                  </div>
                )}

                {isEditing && (
                  <div style={{ marginTop: 10, padding: 12, background: '#07182b', borderRadius: 14, border: '1px solid #294460' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <label style={{ fontSize: 11 }}>
                        الاسم
                        <input style={field} value={driver.name} onChange={(e) => updateDriver(driver.id, 'name', e.target.value)} />
                      </label>
                      <label style={{ fontSize: 11 }}>
                        الجوال
                        <input style={field} value={driver.phone} onChange={(e) => updateDriver(driver.id, 'phone', e.target.value)} />
                      </label>
                      <label style={{ fontSize: 11 }}>
                        المعدة
                        <input style={field} value={driver.equipment} onChange={(e) => updateDriver(driver.id, 'equipment', e.target.value)} />
                      </label>
                      <label style={{ fontSize: 11 }}>
                        الراتب
                        <input style={field} type="number" value={driver.salary} onChange={(e) => updateDriver(driver.id, 'salary', e.target.value)} />
                      </label>
                    </div>
                    <button type="button" onClick={() => deleteDriver(driver.id)} style={{ ...btn, width: '100%', marginTop: 10, background: '#7f1d1d', borderColor: '#ef4444' }}>
                      حذف السائق
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>

      {/* نافذة إضافة حركة سريعة (سلفة / خصم / إضافي) */}
      {quickMoveDriver && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 10040, background: 'rgba(0,0,0,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}>
          <div style={{ width: '100%', maxWidth: 420, background: '#0d2239', border: '2px solid #e8ba61', borderRadius: 20, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, color: '#f6d079' }}>+ إضافة حركة — {quickMoveDriver.name}</h3>
              <button type="button" onClick={() => setQuickMoveDriver(null)} style={{ ...btn, minHeight: 34, padding: '4px 10px' }}>
                ✕
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, marginBottom: 12 }}>
              {(['سلفة', 'خصم', 'إضافي'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setQuickMoveType(t)}
                  style={{
                    ...btn,
                    background: quickMoveType === t ? (t === 'خصم' ? '#b91c1c' : t === 'إضافي' ? '#15803d' : '#1d4ed8') : '#061426',
                    borderColor: quickMoveType === t ? '#fff' : '#294460',
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            <input style={{ ...field, marginBottom: 10 }} type="date" value={quickMoveDate} onChange={(e) => setQuickMoveDate(e.target.value)} />
            <input
              style={{ ...field, marginBottom: 10, fontSize: 18, fontWeight: 900, textAlign: 'center' }}
              type="number"
              inputMode="decimal"
              placeholder="المبلغ (ريال)"
              value={quickMoveAmount}
              onChange={(e) => setQuickMoveAmount(e.target.value)}
            />
            <input style={{ ...field, marginBottom: 14 }} placeholder="الوصف / السبب (اختياري)" value={quickMoveNotes} onChange={(e) => setQuickMoveNotes(e.target.value)} />
            <button
              type="button"
              disabled={quickMoveBusy}
              onClick={saveQuickMovement}
              style={{ ...btn, width: '100%', background: 'linear-gradient(135deg,#f6d379,#d99e2e)', color: '#091a2e', border: 0, fontSize: 15 }}
            >
              {quickMoveBusy ? 'جاري الحفظ...' : `حفظ ${quickMoveType}`}
            </button>
          </div>
        </div>
      )}

      {/* نافذة تعديل حركة */}
      {editingMove && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 10050, background: 'rgba(0,0,0,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}>
          <div style={{ width: '100%', maxWidth: 420, background: '#0d2239', border: '2px solid #e8ba61', borderRadius: 20, padding: 18 }}>
            <h3 style={{ margin: '0 0 12px', color: '#f6d079' }}>✏️ تعديل الحركة</h3>
            <input style={{ ...field, marginBottom: 10 }} type="date" value={editMoveDate} onChange={(e) => setEditMoveDate(e.target.value)} />
            <input style={{ ...field, marginBottom: 10 }} type="number" value={editMoveAmount} onChange={(e) => setEditMoveAmount(e.target.value)} />
            <input style={{ ...field, marginBottom: 14 }} value={editMoveNotes} onChange={(e) => setEditMoveNotes(e.target.value)} placeholder="الوصف" />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button type="button" onClick={() => setEditingMove(null)} style={btn}>
                إلغاء
              </button>
              <button type="button" onClick={saveEditedMovement} style={{ ...btn, background: '#e8ba61', color: '#091a2e', border: 0 }}>
                حفظ التعديل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة تصفية الحساب */}
      {settlingId !== null &&
        (() => {
          const d = drivers.find((x) => x.id === settlingId);
          if (!d) return null;
          const before = getRemaining(d);
          const after = before - safeMoney(paidNow) - safeMoney(absenceDeduction);
          return (
            <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 10030, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
              <div style={{ width: '100%', maxWidth: 440, background: '#08182b', border: '2px solid #d4a94b', borderRadius: 20, padding: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h3 style={{ margin: 0, color: '#f6d079' }}>💰 تصفية حساب {d.name}</h3>
                  <button type="button" onClick={() => setSettlingId(null)} style={{ ...btn, minHeight: 34, padding: '4px 10px' }}>
                    ✕
                  </button>
                </div>
                <div style={{ background: '#063a2d', padding: 12, borderRadius: 12, textAlign: 'center', fontWeight: 900, fontSize: 17, marginBottom: 12 }}>
                  المتبقي الحالي: {moneyText(before)}
                </div>
                <label style={{ fontSize: 12 }}>
                  مبلغ الدفعة الآن
                  <input style={{ ...field, marginTop: 4, marginBottom: 10 }} type="number" value={paidNow} onChange={(e) => setPaidNow(e.target.value)} />
                </label>
                <label style={{ fontSize: 12 }}>
                  خصم غياب (اختياري)
                  <input style={{ ...field, marginTop: 4, marginBottom: 10 }} type="number" value={absenceDeduction} onChange={(e) => setAbsenceDeduction(e.target.value)} />
                </label>
                <label style={{ fontSize: 12 }}>
                  ملاحظة
                  <input style={{ ...field, marginTop: 4, marginBottom: 12 }} value={settlementNote} onChange={(e) => setSettlementNote(e.target.value)} />
                </label>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, fontWeight: 900 }}>
                  <span>المتبقي بعد التصفية:</span>
                  <span style={{ color: after < 0 ? '#f87171' : '#4ade80' }}>{moneyText(after)}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button type="button" onClick={() => setPreviewSettlement(buildDraftSettlement(d))} style={btn}>
                    👁 معاينة PDF
                  </button>
                  <button type="button" onClick={() => confirmSettlement(d)} style={{ ...btn, background: 'linear-gradient(135deg,#f6d379,#d99e2e)', color: '#091a2e', border: 0 }}>
                    تأكيد التصفية
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* نافذة معاينة كشف السائق */}
      {previewDriver && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 10060, background: 'rgba(2,8,18,0.94)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: 12, background: '#0d2b49', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ color: '#f5d076' }}>👁 معاينة كشف: {previewDriver.name}</strong>
            <button type="button" onClick={() => setPreviewDriver(null)} style={{ ...btn, minHeight: 36 }}>
              ✕ إغلاق
            </button>
          </div>
          <div style={{ flex: 1, overflow: 'auto', padding: 10, display: 'flex', justifyContent: 'center' }}>
            <div style={{ width: 794, zoom: Math.min(1, (window.innerWidth - 16) / 794), background: '#fff', borderRadius: 10, overflow: 'hidden' }} dangerouslySetInnerHTML={{ __html: buildStatementMarkup(previewDriver) }} />
          </div>
          <div style={{ padding: 12, background: '#08182b', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <button type="button" onClick={() => saveOrSharePdf(previewDriver, false)} style={{ ...btn, background: '#1d4ed8' }}>
              ⬇ حفظ PDF
            </button>
            <button type="button" onClick={() => saveOrSharePdf(previewDriver, true)} style={{ ...btn, background: '#0f766e' }}>
              ↗ مشاركة PDF
            </button>
            <button type="button" onClick={() => shareDriverOnWhatsApp(previewDriver)} style={{ ...btn, background: '#15803d' }}>
              🟢 واتساب
            </button>
          </div>
        </div>
      )}

      {/* نافذة معاينة كشف التصفية */}
      {previewSettlement && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 10070, background: 'rgba(2,8,18,0.94)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: 12, background: '#0d2b49', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ color: '#f5d076' }}>👁 معاينة تصفية: {previewSettlement.driverName}</strong>
            <button type="button" onClick={() => setPreviewSettlement(null)} style={{ ...btn, minHeight: 36 }}>
              ✕ إغلاق
            </button>
          </div>
          <div style={{ flex: 1, overflow: 'auto', padding: 10, display: 'flex', justifyContent: 'center' }}>
            <div style={{ width: 794, zoom: Math.min(1, (window.innerWidth - 16) / 794), background: '#fff', borderRadius: 10, overflow: 'hidden' }} dangerouslySetInnerHTML={{ __html: buildSettlementMarkup(previewSettlement) }} />
          </div>
          <div style={{ padding: 12, background: '#08182b', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button type="button" disabled={busy} onClick={() => saveSettlementPdf(previewSettlement, false)} style={{ ...btn, background: '#1d4ed8' }}>
              ⬇ حفظ PDF
            </button>
            <button type="button" disabled={busy} onClick={() => saveSettlementPdf(previewSettlement, true)} style={{ ...btn, background: '#15803d' }}>
              ↗ مشاركة PDF
            </button>
          </div>
        </div>
      )}

      <BakrBottomNav />
    </div>
  );
}
