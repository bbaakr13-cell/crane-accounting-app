import { loadExpenseRecords as readExpenseSnapshot, saveExpenseRecords } from '@/lib/driverExpenseStore';
import { BakrBottomNav } from '@/components/layout/BakrBottomNav';
import { useDriverRecords } from '@/lib/useDriverRecords';
import React, {
  useEffect,
  useMemo,
  useState,
} from 'react';

import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import {
  Filesystem,
  Directory,
} from '@capacitor/filesystem';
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

const EXPENSE_STORAGE_KEY = 'crane_accounting_driver_equipment_expenses_v1';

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
  const [showAddDriver, setShowAddDriver] = useState(false);
  const [editingDriver, setEditingDriver] = useState<number | null>(null);
  const [openDriverId, setOpenDriverId] = useState<number | null>(null);
  const [settlingId, setSettlingId] = useState<number | null>(null);
  const [paidNow, setPaidNow] = useState('');
  const [absenceDeduction, setAbsenceDeduction] = useState('');
  const [settlementNote, setSettlementNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [driverSearch, setDriverSearch] = useState('');
  const [openDocumentsId, setOpenDocumentsId] = useState<number | null>(null);
  const [openSettlementsId, setOpenSettlementsId] = useState<number | null>(null);
  const [openSummaryId, setOpenSummaryId] = useState<number | null>(null);
  const [showSettlementArchive, setShowSettlementArchive] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SETTLEMENTS_KEY, JSON.stringify(settlements));
    } catch (e) {
      console.error('تعذر حفظ التسويات:', e);
      alert('تعذر حفظ التسوية؛ تأكد من المساحة المتاحة');
    }
  }, [settlements]);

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

  function openSettlement(driver: Driver) {
    setSettlingId(driver.id);
    setPaidNow(String(Math.max(0, getRemaining(driver))));
    setAbsenceDeduction('');
    setSettlementNote('');
  }

  function confirmSettlement(driver: Driver) {
    if (driversPending || driversError) {
      alert('تأكد من اكتمال حفظ بيانات السائق قبل التصفية');
      return;
    }
    const balanceBefore = getRemaining(driver);
    const deduction = safeMoney(absenceDeduction);
    const paid = safeMoney(paidNow);
    if (
      !Number.isFinite(Number(absenceDeduction || 0)) ||
      !Number.isFinite(Number(paidNow || 0)) ||
      Number(absenceDeduction || 0) < 0 ||
      Number(paidNow || 0) < 0
    ) {
      alert('أدخل مبالغ صحيحة غير سالبة');
      return;
    }
    if (deduction + paid <= 0) {
      alert('أدخل مبلغ الدفعة أو خصم الغياب');
      return;
    }
    if (deduction + paid > Math.max(0, balanceBefore) + 0.001) {
      alert('إجمالي الدفعة والخصم أكبر من المتبقي الحالي');
      return;
    }
    if (
      !window.confirm(
        `تأكيد حفظ التصفية للسائق ${driver.name}؟\nالدفعة: ${paid} ر.س\nخصم الغياب: ${deduction} ر.س`
      )
    )
      return;

    const settlement: DriverSettlement = {
      id: `settlement-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      driverId: driver.id,
      driverName: driver.name,
      equipment: driver.equipment,
      period: currentPeriod(),
      createdAt: new Date().toISOString(),
      salary: safeMoney(driver.salary),
      extra: safeMoney(driver.extraAmount),
      manualWithdrawals: safeMoney(driver.withdrawals),
      automaticWithdrawals: getAutomaticWithdrawals(driver),
      previousPayments: getSettledPayments(driver),
      previousAbsenceDeductions: getAbsenceDeductions(driver),
      workDays: safeMoney(driver.workDays),
      absentDays: safeMoney(driver.absentDays),
      absenceDeduction: deduction,
      paidNow: paid,
      balanceBefore,
      balanceAfter: balanceBefore - deduction - paid,
      note: settlementNote.trim(),
    };
    setSettlements((prev) => [settlement, ...prev]);
    setSettlingId(null);
    alert('تم حفظ التصفية. أصبحت الدفعة والخصم ضمن رصيد السائق، وحُفظ كشف مستقل.');
  }

  async function saveSettlementPdf(entry: DriverSettlement) {
    setBusy(true);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;z-index:-1;';
    const row = (label: string, value: string) =>
      `<div style="display:flex;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding:15px 4px"><span>${safeText(label)}</span><strong>${safeText(value)}</strong></div>`;
    const amount = (n: number) => `${englishNumber(n)} ر.س`;
    host.innerHTML = `<div dir="rtl" style="box-sizing:border-box;width:794px;min-height:1122px;background:#fff;color:#112540;font:20px Tahoma,Arial,sans-serif;padding:36px">
       <div style="background:#071c35;color:#fff;border-bottom:7px solid #d5a84c;border-radius:18px;padding:33px"><div style="color:#e8ba61;font-size:23px;font-weight:900">BAKR PRO</div><h1 style="font-size:32px;margin:18px 0 8px">كشف تصفية حساب السائق</h1><div style="font-size:16px;color:#dbe3ec">كشف مالي محفوظ • ${safeText(periodText(entry.period))}</div></div>
       <div style="margin:28px 0;padding:22px;background:#f4f7fb;border-radius:16px">${row('اسم السائق', entry.driverName)}${row('المعدة', entry.equipment || '-')}${row('تاريخ التصفية', entry.createdAt.slice(0, 10))}${row('الشهر', periodText(entry.period))}</div>
       ${row('الراتب الأساسي', amount(entry.salary))}${row('الإضافي', amount(entry.extra))}${row('السلف اليدوية السابقة', amount(entry.manualWithdrawals))}${row('السلف والحركات المرتبطة', amount(entry.automaticWithdrawals))}${row('دفعات تصفية سابقة', amount(entry.previousPayments))}${row('خصومات غياب سابقة', amount(entry.previousAbsenceDeductions))}
       <div style="background:#f2f6fb;border-radius:13px;padding:5px 20px;margin-top:15px">${row('المتبقي قبل هذه التصفية', amount(entry.balanceBefore))}${row('دفعة السائق الحالية', amount(entry.paidNow))}${row('خصم الغياب المعتمد', amount(entry.absenceDeduction))}</div>
       <div style="background:#0a392c;color:#fff;border-radius:13px;padding:20px;display:flex;justify-content:space-between;font-weight:bold;margin-top:25px"><span>المتبقي بعد التصفية</span><span>${amount(entry.balanceAfter)}</span></div>
       <p style="font-size:15px;margin-top:18px;line-height:1.8">ملاحظات: ${safeText(entry.note || 'لا توجد')}</p>
       <div style="display:flex;gap:45px;justify-content:space-between;margin-top:65px"><div>توقيع السائق<br/>____________________</div><div>توقيع المسؤول<br/>____________________</div></div>
       <div style="text-align:center;font-size:12px;color:#64748b;margin-top:52px">BAKR PRO • وثيقة إدارية داخلية لحساب السائق</div>
       </div>`;
    document.body.appendChild(host);
    try {
      const canvas = await html2canvas(host.firstElementChild as HTMLElement, {
        scale: 3,
        backgroundColor: '#fff',
        useCORS: true,
        logging: false,
      });
      const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');
      const fileName = `BAKR-PRO-Driver-${entry.driverName.replace(/[^\w\u0600-\u06FF-]+/g, '-')}-${entry.period}.pdf`;
      if (Capacitor.isNativePlatform()) {
        try {
          const uri = await Filesystem.writeFile({
            path: `BAKR_PRO/${fileName}`,
            data: doc.output('datauristring').split(',')[1],
            directory: Directory.Documents,
            recursive: true,
          });
          alert('تم حفظ كشف التصفية في المستندات: BAKR_PRO');
          console.info('Saved settlement:', uri.uri);
        } catch {
          const fallback = await Filesystem.writeFile({
            path: fileName,
            data: doc.output('datauristring').split(',')[1],
            directory: Directory.Cache,
          });
          await Share.share({
            title: 'كشف تصفية السائق',
            files: [fallback.uri],
            dialogTitle: 'حفظ أو مشاركة كشف التصفية',
          });
        }
      } else doc.save(fileName);
    } catch (e) {
      console.error(e);
      alert('تعذر حفظ الكشف، حاول مرة أخرى');
    } finally {
      host.remove();
      setBusy(false);
    }
  }

  async function loadExpenseRecords() {
    try {
      const snapshot = await readExpenseSnapshot<ExpenseRecord>();
      setExpenseRecords(snapshot.rows);
    } catch (error) {
      console.error('تعذر تحميل حركات السائقين:', error);
      alert('تعذر قراءة السلف والمصروفات. لا تعتمد على الأرصدة حتى تعيد فتح الصفحة.');
    }
  }

  useEffect(() => {
    loadExpenseRecords();
    const handleStorage = (event: StorageEvent) => {
      if (!event.key || event.key === EXPENSE_STORAGE_KEY) loadExpenseRecords();
    };
    const handleFocus = () => loadExpenseRecords();
    const handleUpdated = () => loadExpenseRecords();

    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('driver-equipment-expenses-updated', handleUpdated);

    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('driver-equipment-expenses-updated', handleUpdated);
    };
  }, []);

  function getDriverExpenseRecords(driver: Driver) {
    return expenseRecords.filter((record) => {
      const idMatch = String(record.driverId || '') === String(driver.id);
      const nameMatch =
        !record.driverId &&
        String(record.driverName || '').trim() === String(driver.name || '').trim();
      return idMatch || nameMatch;
    });
  }

  function getAutomaticWithdrawals(driver: Driver) {
    return getDriverExpenseRecords(driver)
      .filter(
        (record) =>
          record.affectsDriverBalance === true || record.category === 'سلفة / سحب'
      )
      .reduce((sum, record) => sum + (Number(record.amount) || 0), 0);
  }

  function getTotalWithdrawals(driver: Driver) {
    return (Number(driver.withdrawals) || 0) + getAutomaticWithdrawals(driver);
  }

  function getRemaining(driver: Driver) {
    return (
      (Number(driver.salary) || 0) +
      (Number(driver.extraAmount) || 0) -
      getTotalWithdrawals(driver) -
      getSettledPayments(driver) -
      getAbsenceDeductions(driver)
    );
  }

  const totals = useMemo(() => {
    return drivers.reduce(
      (result, driver) => {
        const automatic = getAutomaticWithdrawals(driver);
        const totalWithdrawal = (Number(driver.withdrawals) || 0) + automatic;
        result.salaries += Number(driver.salary) || 0;
        result.extra += Number(driver.extraAmount) || 0;
        result.manualWithdrawals += Number(driver.withdrawals) || 0;
        result.autoWithdrawals += automatic;
        result.withdrawals += totalWithdrawal;
        result.remaining +=
          (Number(driver.salary) || 0) +
          (Number(driver.extraAmount) || 0) -
          totalWithdrawal -
          getSettledPayments(driver) -
          getAbsenceDeductions(driver);
        return result;
      },
      {
        salaries: 0,
        extra: 0,
        manualWithdrawals: 0,
        autoWithdrawals: 0,
        withdrawals: 0,
        remaining: 0,
      }
    );
  }, [drivers, expenseRecords, settlements]);

  function readImageFile(file: File | undefined, onDone: (value: string) => void) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('اختر ملف صورة فقط');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onDone(String(reader.result || ''));
    reader.onerror = () => alert('تعذر قراءة الصورة');
    reader.readAsDataURL(file);
  }

  function updateDriverImage(
    id: number,
    field: 'driverImage' | 'equipmentImage',
    file: File | undefined
  ) {
    readImageFile(file, (value) => {
      setDrivers((old) =>
        old.map((driver) => (driver.id === id ? { ...driver, [field]: value } : driver))
      );
    });
  }

  function addDriver() {
    if (!name.trim()) {
      alert('اكتب اسم السائق');
      return;
    }
    if (!salary || Number(salary) <= 0) {
      alert('اكتب راتب السائق');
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
  }

  function deleteDriver(id: number) {
    if (!confirm('هل تريد حذف هذا السائق؟')) return;
    setDrivers((old) => old.filter((driver) => driver.id !== id));
  }

  function updateDriver(id: number, field: keyof Driver, value: string) {
    setDrivers((old) =>
      old.map((driver) =>
        driver.id === id
          ? {
              ...driver,
              [field]:
                field === 'name' ||
                field === 'phone' ||
                field === 'equipment' ||
                field === 'driverImage' ||
                field === 'equipmentImage'
                  ? value
                  : Number(value || 0),
            }
          : driver
      )
    );
  }

  async function pickDriverPhone(driverId?: number) {
    if (pickingPhoneContact) return;
    setPickingPhoneContact(true);
    try {
      let contactName = '';
      let contactPhone = '';
      if (Capacitor.isNativePlatform()) {
        if (!Capacitor.isPluginAvailable('CapacitorContacts')) {
          alert(
            'ميزة جهات الاتصال غير مفعّلة في نسخة التطبيق المثبتة. يلزم بناء APK مع إضافة @capgo/capacitor-contacts.'
          );
          return;
        }
        const result = await PhoneContactPicker.pickContacts({
          property: 'phoneNumber',
          multiple: false,
        });
        const picked = result.contacts?.[0];
        if (!picked) return;
        contactName =
          picked.displayName ||
          [picked.givenName, picked.familyName].filter(Boolean).join(' ');
        contactPhone = picked.phoneNumbers?.[0]?.value || '';
      } else {
        const browser = navigator as Navigator & {
          contacts?: {
            select(
              fields: string[],
              options: { multiple: false }
            ): Promise<Array<{ name?: string[]; tel?: string[] }>>;
          };
        };
        if (!browser.contacts?.select) {
          alert(
            'اختيار جهات الاتصال متاح في تطبيق أندرويد المحدث. استخدم الإدخال اليدوي في المتصفح.'
          );
          return;
        }
        const selected = await browser.contacts.select(['name', 'tel'], {
          multiple: false,
        });
        if (!selected.length) return;
        contactName = selected[0]?.name?.[0] || '';
        contactPhone = selected[0]?.tel?.[0] || '';
      }
      const cleanPhone = normalizeContactNumber(contactPhone);
      if (!cleanPhone) {
        alert('جهة الاتصال المحددة لا تحتوي على رقم جوال.');
        return;
      }
      if (driverId !== undefined) {
        setDrivers((previous) =>
          previous.map((driver) =>
            driver.id === driverId ? { ...driver, phone: cleanPhone } : driver
          )
        );
      } else {
        setPhone(cleanPhone);
        if (contactName.trim())
          setName((old) => (old.trim() ? old : contactName.trim()));
      }
    } catch (error) {
      const message = String((error as Error)?.message || error).toLowerCase();
      if (!/cancel|dismiss|aborted/.test(message)) {
        console.error('Could not pick driver contact:', error);
        alert('تعذر اختيار جهة الاتصال. تأكد من تحديث التطبيق ومنح الأذونات اللازمة عند الطلب.');
      }
    } finally {
      setPickingPhoneContact(false);
    }
  }

  function englishNumber(value: number) {
    return Number(value || 0).toLocaleString('en-US');
  }

  function getDriverSummaryText(driver: Driver) {
    const automatic = getAutomaticWithdrawals(driver);
    const totalWithdrawals = getTotalWithdrawals(driver);
    const remaining = getRemaining(driver);

    return [
      'ملخص حساب السائق / المشغل',
      '━━━━━━━━━━━━━━━━━━',
      `الاسم: ${driver.name}`,
      `رقم الجوال: ${driver.phone || '-'}`,
      `المعدة: ${driver.equipment || '-'}`,
      '',
      `الراتب الشهري: ${englishNumber(driver.salary)} ر.س`,
      `أيام العمل: ${englishNumber(driver.workDays)}`,
      `أيام الغياب: ${englishNumber(driver.absentDays)}`,
      `العمل الإضافي: ${englishNumber(driver.extraAmount)} ر.س`,
      `السحوبات اليدوية: ${englishNumber(driver.withdrawals)} ر.س`,
      `السلف / السحوبات التلقائية: ${englishNumber(automatic)} ر.س`,
      `إجمالي السحوبات: ${englishNumber(totalWithdrawals)} ر.س`,
      `دفعات تصفية الراتب: ${englishNumber(getSettledPayments(driver))} ر.س`,
      `خصومات الغياب المعتمدة: ${englishNumber(getAbsenceDeductions(driver))} ر.س`,
      '━━━━━━━━━━━━━━━━━━',
      `صافي المتبقي: ${englishNumber(remaining)} ر.س`,
    ].join('\n');
  }

  function buildStatementMarkup(driver: Driver) {
    const movements = getDriverExpenseRecords(driver)
      .filter(
        (m) =>
          statementAllMovements ||
          String(m.date || '').slice(0, 7) === statementMonth
      )
      .slice()
      .sort((a, b) => {
        const dateCompare = String(a.date || '').localeCompare(String(b.date || ''));
        if (dateCompare) return dateCompare;
        const createdCompare = String(a.createdAt || '').localeCompare(
          String(b.createdAt || '')
        );
        return createdCompare || Number(a.id || 0) - Number(b.id || 0);
      });

    const isDriverDebit = (m: ExpenseRecord) =>
      m.affectsDriverBalance === true || m.category === 'سلفة / سحب';

    const debitMovements = movements.filter(isDriverDebit);
    const filteredDebitAmount = debitMovements.reduce(
      (sum, m) => sum + safeMoney(m.amount),
      0
    );

    const salary = safeMoney(driver.salary);
    const extra = safeMoney(driver.extraAmount);
    const totalEarnings = salary + extra;
    const manual = safeMoney(driver.withdrawals);
    const automatic = getAutomaticWithdrawals(driver);
    const totalWithdrawals = getTotalWithdrawals(driver);
    const previousPayments = getSettledPayments(driver);
    const absenceDeductions = getAbsenceDeductions(driver);
    const remaining = getRemaining(driver);

    const issueDate = new Date().toLocaleDateString('en-GB');
    const scopeLabel = statementAllMovements
      ? 'سجل جميع الحركات والسلف المسجلة'
      : `حركات شهر ${periodText(statementMonth)}`;
    const statementNo = `DRV-${String(driver.id).slice(-6)}-${
      statementAllMovements ? 'ALL' : statementMonth.replace('-', '')
    }`;
    const amount = (n: number) => `${englishNumber(n)} ر.س`;
    const esc = (v: unknown) => safeText(v == null || v === '' ? '—' : v);

    let orgName = 'مؤسسة صقر الجنوب';
    let orgActivity = 'لتأجير المعدات والرافعات';
    let orgCr = '702529684';
    try {
      const qSaved = JSON.parse(
        localStorage.getItem('bakr_pro_professional_quotation_v4') || '{}'
      );
      if (qSaved.companyName) orgName = String(qSaved.companyName);
      if (qSaved.companyActivity) orgActivity = String(qSaved.companyActivity);
      if (qSaved.crNumber) orgCr = String(qSaved.crNumber);
    } catch {
      // default values
    }

    const hasDriverImg = Boolean(
      driver.driverImage &&
        /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(driver.driverImage)
    );
    const hasEquipImg = Boolean(
      driver.equipmentImage &&
        /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(driver.equipmentImage)
    );

    const driverAvatarHtml = hasDriverImg
      ? `<img src="${driver.driverImage}" alt="${esc(driver.name)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" />`
      : `<div style="width:100%;height:100%;border-radius:50%;background:linear-gradient(135deg,#0c2c4d,#1a4b7c);color:#f3cf7a;display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:900;">${esc(String(driver.name || 'س').trim().charAt(0))}</div>`;

    const equipmentBoxHtml = hasEquipImg
      ? `<div style="height:64px;width:140px;margin:0 auto 6px;border-radius:10px;overflow:hidden;border:1.5px solid #cbd5e1;"><img src="${driver.equipmentImage}" alt="المعدة" style="width:100%;height:100%;object-fit:cover;" /></div>`
      : `<div style="display:inline-block;background:#0c2c4d;color:#f3cf7a;font-size:11px;font-weight:900;padding:4px 12px;border-radius:20px;margin-bottom:6px;">المعدة المخصصة</div>`;

    const card = (label: string, value: string, bg: string, border: string, color: string) => `
      <div class="drv-metric" style="background:${bg};border-color:${border}">
        <div class="drv-metric-label">${label}</div>
        <div class="drv-metric-amount" style="color:${color}">${value}</div>
      </div>`;

    const detail = (label: string, val: string, strongColor = '#0b1e36', bg = '#ffffff') => `
      <div class="drv-detail-row" style="background:${bg}">
        <span>${label}</span>
        <strong style="color:${strongColor}">${val}</strong>
      </div>`;

    const combinedRowsHtml: string[] = [];
    if (manual > 0) {
      combinedRowsHtml.push(`
        <div class="drv-tx-row" style="background:#fffbeb">
          <div style="direction:ltr;text-align:center;font-weight:800;color:#1e293b">رصيد سابق</div>
          <div style="font-weight:900;color:#92400e">سحوبات يدوية</div>
          <div class="drv-tx-note" style="color:#1e293b">سلف وسحوبات يدوية مسجلة في ملف السائق</div>
          <div style="font-weight:900;color:#b45309;text-align:center">${amount(manual)}</div>
          <div style="font-size:12px;font-weight:900;color:#b45309;text-align:center">محتسبة</div>
        </div>
      `);
    }

    movements.forEach((m, i) => {
      const deductible = isDriverDebit(m);
      const rowBg = (combinedRowsHtml.length + i) % 2 === 0 ? '#ffffff' : '#f8fafc';
      combinedRowsHtml.push(`
        <div class="drv-tx-row" style="background:${rowBg}">
          <div style="direction:ltr;text-align:center;font-weight:800;color:#0f172a">${esc(m.date || '-')}</div>
          <div style="font-weight:900;color:#0c2c4d">${esc(m.category || 'حركة')}</div>
          <div class="drv-tx-note" style="color:#1e293b">${esc(m.notes || m.location || '—')}</div>
          <div style="font-weight:900;color:${deductible ? '#b45309' : '#1e293b'};text-align:center">${amount(safeMoney(m.amount))}</div>
          <div style="font-size:12px;font-weight:900;color:${deductible ? '#b45309' : '#475569'};text-align:center">${deductible ? 'على السائق' : 'للعرض فقط'}</div>
        </div>
      `);
    });

    const tableHeader = `<div class="drv-tx-head"><div>التاريخ</div><div>النوع</div><div>البيان والتفاصيل</div><div>المبلغ</div><div>الحالة</div></div>`;

    const maxOnFirstPage = 6;
    const continuationSize = 12;
    const firstRows = combinedRowsHtml.slice(0, maxOnFirstPage);
    const restRows = combinedRowsHtml.slice(maxOnFirstPage);
    const chunks: string[][] = [];
    for (let i = 0; i < restRows.length; i += continuationSize) {
      chunks.push(restRows.slice(i, i + continuationSize));
    }
    const pageCount = 1 + chunks.length;

    const stampAndSignBlock = `
      <div class="drv-signatures">
        <div class="drv-sign-box">
          <div class="drv-sign-title">توقيع السائق / المشغل بالاستلام والمصادقة</div>
          <div class="drv-sign-line"></div>
        </div>
        <div class="drv-sign-box" style="position:relative;">
          <div class="drv-sign-title">اعتماد وختم الإدارة</div>
          <svg width="175" height="92" viewBox="0 0 220 120" style="margin:2px auto -18px;display:block;transform:rotate(-4deg);">
            <defs><path id="drvStampArc" d="M 24,66 A 86,44 0 0,1 196,66" fill="none" /></defs>
            <ellipse cx="110" cy="60" rx="103" ry="53" fill="rgba(255,255,255,0.8)" stroke="#163c8c" stroke-width="3.2" />
            <ellipse cx="110" cy="60" rx="96" ry="46" fill="none" stroke="#163c8c" stroke-width="1.4" />
            <text fill="#163c8c" font-size="15.5" font-weight="900" font-family="Tahoma, Arial, sans-serif">
              <textPath href="#drvStampArc" startOffset="50%" text-anchor="middle">${esc(orgName)}</textPath>
            </text>
            <text x="26" y="67" fill="#163c8c" font-size="14" text-anchor="middle">★</text>
            <text x="194" y="67" fill="#163c8c" font-size="14" text-anchor="middle">★</text>
            <text x="110" y="65" fill="#163c8c" font-size="12.5" font-weight="800" text-anchor="middle" font-family="Tahoma, Arial, sans-serif">${esc(orgActivity)}</text>
            <text x="110" y="89" fill="#163c8c" font-size="13.5" font-weight="800" text-anchor="middle" font-family="Tahoma, Arial, sans-serif">س.ت : ${esc(orgCr)}</text>
          </svg>
          <div class="drv-sign-line"></div>
        </div>
      </div>
    `;

    const header = (page: number, sub: string) => `<div class="drv-header">
      <div class="drv-brand-col">
        <div style="font-size:18px;font-weight:900;color:#ffffff;line-height:1.25">${esc(orgName)}</div>
        <div style="font-size:11px;font-weight:800;color:#f1c978;margin-top:2px">${esc(orgActivity)}</div>
        <div class="drv-tag" dir="ltr">BAKR PRO • FLEET & PAYROLL</div>
      </div>
      <div class="drv-heading">
        <div class="drv-super">DRIVER FINANCIAL STATEMENT</div>
        <h1>كشف حساب السائق / المشغل</h1>
        <p>${sub}</p>
      </div>
      <div class="drv-head-date">
        <div class="drv-date-caption">تاريخ الإصدار</div>
        <strong dir="ltr">${issueDate}</strong>
        <div class="drv-page-chip">صفحة ${page} من ${pageCount}</div>
      </div>
    </div>`;

    const footer = (page: number) =>
      `<div class="drv-footer"><span>${esc(orgName)} &nbsp; | &nbsp; كشف حساب مالي معتمد</span><span dir="ltr">${statementNo}</span><span dir="ltr">${page} / ${pageCount}</span></div>`;

    const page = (content: string, pageNo: number, title: string) => `
      <section data-bakr-driver-pdf-page="${pageNo}" class="drv-page" dir="rtl">
        ${header(pageNo, title)}
        <div class="drv-page-body">${content}</div>
        ${footer(pageNo)}
      </section>`;

    const first = `
      <div class="drv-doc-line"><span class="drv-doc-symbol">■</span> بيانات السائق والمعدة <span class="drv-code" dir="ltr">${statementNo}</span></div>
      <div class="drv-profile">
        <div class="drv-avatar">${driverAvatarHtml}</div>
        <div class="drv-profile-text">
          <span class="drv-small-label">اسم السائق / المشغل</span>
          <div class="drv-driver-name">${esc(driver.name)}</div>
          <div class="drv-driver-phone">☎ ${esc(driver.phone || 'رقم الجوال غير مسجل')}</div>
          <div class="drv-note">أيام العمل: <b>${englishNumber(driver.workDays)} يوم</b> &nbsp; | &nbsp; أيام الغياب: <b>${englishNumber(driver.absentDays)} يوم</b></div>
        </div>
        <div class="drv-equipment">
          ${equipmentBoxHtml}
          <strong style="font-size:16px;color:#0c2c4d">${esc(driver.equipment || 'غير محددة')}</strong>
        </div>
      </div>

      <div class="drv-metrics">
        ${card('إجمالي المستحقات', amount(totalEarnings), '#eef5fc', '#1d4ed8', '#0c2c4d')}
        ${card('إجمالي السحوبات', amount(totalWithdrawals), '#fffbeb', '#d97706', '#b45309')}
        ${card('دفعات وخصومات', amount(previousPayments + absenceDeductions), '#f8fafc', '#64748b', '#1e293b')}
        ${card('صافي المتبقي', amount(remaining), remaining > 0 ? '#ecfdf5' : '#f1f5f9', remaining > 0 ? '#059669' : '#475569', remaining > 0 ? '#065f46' : '#0f172a')}
      </div>

      <div class="drv-section-heading"><span class="drv-title-mark">▮</span> تفاصيل الحساب المالي التراكمي</div>
      <div class="drv-details">
        ${detail('الراتب الأساسي', amount(salary), '#0c2c4d')}
        ${detail('العمل الإضافي', amount(extra), '#047857')}
        ${detail('السلف اليدوية السابقة', amount(manual), '#b45309')}
        ${detail('السلف من سجل الحركات', amount(automatic), '#b45309')}
        ${detail('دفعات تصفية سابقة', amount(previousPayments), '#334155')}
        ${detail('خصومات الغياب المعتمدة', amount(absenceDeductions), '#be123c')}
      </div>

      <div class="drv-balance">
        <div>
          <div class="drv-balance-en" dir="ltr">NET PAYABLE BALANCE</div>
          <span>صافي المستحق المتبقي للسائق</span>
        </div>
        <strong>${amount(remaining)}</strong>
      </div>

      <div class="drv-section-heading drv-movement-label">
        <span>${scopeLabel}</span>
        <span>إجمالي السلف بالفترة: ${amount(filteredDebitAmount + manual)}</span>
      </div>
      <div class="drv-table">
        ${tableHeader}
        ${firstRows.length ? firstRows.join('') : '<div class="drv-empty">لا توجد حركات مسجلة في هذه الفترة</div>'}
      </div>

      ${chunks.length
        ? `<div class="drv-more">تستكمل بقية الحركات في الصفحة التالية (${englishNumber(restRows.length)} حركة)</div>`
        : stampAndSignBlock}
    `;

    const extraPages = chunks.map((chunk, index) => {
      const isLast = index === chunks.length - 1;
      const body = `
        <div class="drv-followup">
          <strong>السائق: ${esc(driver.name)}</strong>
          <span>المعدة: ${esc(driver.equipment || 'غير محددة')}</span>
        </div>
        <div class="drv-section-heading">تكملة سجل الحركات والسلف</div>
        <div class="drv-table">${tableHeader}${chunk.join('')}</div>
        ${isLast
          ? `<div class="drv-followup-total"><span>صافي المستحق المتبقي</span><strong>${amount(remaining)}</strong></div>${stampAndSignBlock}`
          : `<div class="drv-more">توجد حركات أخرى في الصفحة التالية</div>`}
      `;
      return page(body, index + 2, 'تكملة سجل الحركات والسلف');
    }).join('');

    return `<div id="bakr-driver-pdf-root" style="font-family:Tahoma,Arial,sans-serif;color:#0b1e36;background:#fff">
      <style>
        .drv-page{box-sizing:border-box;width:794px;height:1123px;background:#ffffff;display:flex;flex-direction:column;overflow:hidden;page-break-after:always;position:relative;}
        .drv-page *{box-sizing:border-box}
        .drv-header{height:126px;flex-shrink:0;display:grid;grid-template-columns:210px 1fr 145px;align-items:center;gap:10px;padding:0 26px;background:linear-gradient(135deg,#071728 0%,#0c2c4d 60%,#144270 100%);color:#fff;border-bottom:5px solid #d5a54a;}
        .drv-tag{font-family:Arial,sans-serif;color:#cbd5e1;font-size:9px;letter-spacing:1px;margin-top:6px;font-weight:700}
        .drv-heading{text-align:center}
        .drv-heading .drv-super{font-size:9.5px;color:#f1c978;letter-spacing:1px;font-weight:800;margin-bottom:5px}
        .drv-heading h1{margin:0;font-size:23px;color:#fff;font-weight:900;line-height:1.3}
        .drv-heading p{margin:5px 0 0;color:#e2e8f0;font-size:12.5px;font-weight:700}
        .drv-head-date{text-align:left;color:#f1f5f9;font-size:12px;line-height:1.4}
        .drv-head-date strong{display:block;font-size:15px;color:#fff;text-align:left;direction:ltr;margin-top:2px}
        .drv-date-caption{color:#f1c978;font-weight:800}
        .drv-page-chip{margin-top:6px;display:inline-block;background:rgba(255,255,255,.12);border:1px solid rgba(241,201,120,.4);padding:3px 9px;border-radius:6px;font-size:10.5px;font-weight:800}
        .drv-page-body{padding:16px 28px 10px;flex:1;min-height:0;display:flex;flex-direction:column}
        .drv-doc-line{display:flex;align-items:center;gap:8px;color:#0c2c4d;font-size:14.5px;font-weight:900;margin-bottom:9px}
        .drv-doc-symbol{color:#c99b38;font-size:13px}
        .drv-code{margin-right:auto;font-family:Arial,sans-serif;font-size:12px;font-weight:900;color:#785a22;background:#fef9ec;border:1px solid #e6cfa0;padding:3px 9px;border-radius:6px}
        .drv-profile{display:grid;grid-template-columns:84px 1fr 185px;gap:14px;border:1.5px solid #cbd5e1;border-right:5px solid #c99b38;border-radius:14px;padding:12px 14px;background:#f8fafc;align-items:center;}
        .drv-avatar{width:80px;height:80px;border:3px solid #c99b38;border-radius:50%;overflow:hidden;}
        .drv-small-label{font-size:12px;color:#475569;font-weight:800}
        .drv-driver-name{font-size:25px;font-weight:900;color:#071728;margin:2px 0 4px;line-height:1.2}
        .drv-driver-phone{font-size:14.5px;font-weight:900;color:#1e3a5f;direction:ltr;text-align:right}
        .drv-note{margin-top:6px;font-size:12.5px;color:#334155;font-weight:700}
        .drv-equipment{text-align:center;border-right:1.5px solid #cbd5e1;padding-right:12px}
        .drv-metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:12px}
        .drv-metric{border:1.5px solid;border-radius:12px;padding:9px 8px;text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
        .drv-metric-label{font-size:12.5px;color:#1e293b;font-weight:900;white-space:nowrap}
        .drv-metric-amount{font-size:19.5px;font-weight:900;white-space:nowrap}
        .drv-section-heading{font-size:15px;font-weight:900;background:#0c2c4d;color:#fff;padding:8px 14px;border-radius:9px 9px 0 0;margin-top:12px;border-bottom:3px solid #c99b38;}
        .drv-title-mark{color:#f1c978;margin-left:6px}
        .drv-details{border:1.5px solid #cbd5e1;border-top:0;border-radius:0 0 10px 10px;overflow:hidden;display:grid;grid-template-columns:1fr 1fr}
        .drv-detail-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 13px;font-size:13.5px;border-bottom:1px solid #e2e8f0;border-left:1px solid #e2e8f0}
        .drv-detail-row span{color:#1e293b;font-weight:800}
        .drv-detail-row strong{font-size:14.5px;font-weight:900;white-space:nowrap}
        .drv-balance{background:linear-gradient(100deg,#071728,#0f355c);color:#fff;border:2px solid #c99b38;border-radius:12px;margin-top:12px;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;}
        .drv-balance span{font-weight:900;font-size:18px}
        .drv-balance strong{font-size:27px;color:#f5d076;font-weight:900}
        .drv-balance-en{font-family:Arial,sans-serif;font-size:9.5px;color:#f1c978;letter-spacing:1.2px;font-weight:800;margin-bottom:2px}
        .drv-movement-label{display:flex;justify-content:space-between;align-items:center;margin-top:12px}
        .drv-movement-label span:last-child{font-size:13px;color:#f5d076;font-weight:900}
        .drv-table{border:1.5px solid #cbd5e1;border-top:0;border-radius:0 0 10px 10px;overflow:hidden}
        .drv-tx-head,.drv-tx-row{display:grid;grid-template-columns:104px 128px 1fr 116px 86px;align-items:center}
        .drv-tx-head{font-size:13px;font-weight:900;background:#e2e8f0;text-align:center;color:#0c2c4d;min-height:36px;border-bottom:1.5px solid #cbd5e1}
        .drv-tx-row{font-size:12.8px;min-height:38px;border-top:1px solid #e2e8f0;text-align:center;padding:4px}
        .drv-tx-note{text-align:right;padding:2px 6px;font-weight:700;line-height:1.35}
        .drv-empty{padding:16px;text-align:center;font-size:14px;font-weight:800;color:#475569}
        .drv-more{font-weight:800;color:#92400e;text-align:left;font-size:12px;margin-top:8px}
        .drv-signatures{margin-top:auto;display:grid;grid-template-columns:1fr 1fr;gap:22px;padding-top:12px;}
        .drv-sign-box{border:1.5px solid #cbd5e1;border-radius:11px;padding:10px 14px 12px;background:#f8fafc;text-align:center;display:flex;flex-direction:column;justify-content:space-between;min-height:96px;}
        .drv-sign-title{font-size:13px;font-weight:900;color:#0c2c4d}
        .drv-sign-line{border-bottom:2px solid #0f172a;width:82%;margin:24px auto 2px}
        .drv-followup{display:flex;justify-content:space-between;gap:16px;border:1.5px solid #cbd5e1;border-right:5px solid #c99b38;border-radius:11px;padding:14px 18px;background:#f8fafc;font-size:16px;font-weight:900}
        .drv-followup-total{display:flex;justify-content:space-between;margin-top:18px;border:2px solid #c99b38;border-radius:12px;padding:16px 22px;background:#0c2c4d;color:#fff;font-size:19px;font-weight:900}
        .drv-followup-total strong{color:#f5d076;font-size:25px}
        .drv-footer{flex-shrink:0;height:34px;display:flex;justify-content:space-between;align-items:center;padding:0 26px;background:#071728;color:#f1f5f9;font-size:11.5px;font-weight:800;border-top:4px solid #c99b38}
      </style>
      ${page(first, 1, 'كشف الرواتب والسلف والمستحقات')}
      ${extraPages}
    </div>`;
  }
  async function createDriverPdf(driver: Driver) {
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
      const pages = Array.from(
        host.querySelectorAll('[data-bakr-driver-pdf-page]')
      ) as HTMLElement[];
      if (!pages.length) throw new Error('No statement pages to export');
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });
      for (let index = 0; index < pages.length; index += 1) {
        const canvas = await html2canvas(pages[index], {
          scale: Capacitor.isNativePlatform() ? 2 : 3,
          backgroundColor: '#ffffff',
          useCORS: true,
          allowTaint: false,
          logging: false,
          imageTimeout: 5000,
        });
        if (index) pdf.addPage();
        pdf.addImage(
          canvas.toDataURL('image/png'),
          'PNG',
          0,
          0,
          210,
          297,
          undefined,
          'FAST'
        );
        canvas.width = 1;
        canvas.height = 1;
      }
      return pdf;
    } finally {
      host.remove();
    }
  }

  function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        resolve(result.includes(',') ? result.split(',')[1] : result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function saveOrSharePdf(driver: Driver, shareAfterSave = false) {
    try {
      const pdf = await createDriverPdf(driver);
      const safeName = driver.name.replace(/[^\w\u0600-\u06FF-]+/g, '-');
      const fileName = `ملخص-حساب-${safeName || 'سائق'}.pdf`;

      if (Capacitor.isNativePlatform()) {
        const blob = pdf.output('blob');
        const base64 = await blobToBase64(blob);
        const result = await Filesystem.writeFile({
          path: fileName,
          data: base64,
          directory: Directory.Cache,
          recursive: true,
        });

        if (shareAfterSave) {
          await Share.share({
            title: `ملخص حساب ${driver.name}`,
            text: getDriverSummaryText(driver),
            files: [result.uri],
            dialogTitle: 'مشاركة ملخص الحساب',
          });
        } else {
          try {
            await Filesystem.writeFile({
              path: `BAKR_PRO/${fileName}`,
              data: base64,
              directory: Directory.Documents,
              recursive: true,
            });
            alert('تم حفظ PDF في مجلد المستندات / BAKR_PRO');
          } catch (saveError) {
            console.warn('تعذر حفظ المستندات؛ فتح نافذة المشاركة', saveError);
            await Share.share({
              title: fileName,
              files: [result.uri],
              dialogTitle: 'حفظ PDF',
            });
          }
        }
      } else {
        pdf.save(fileName);
      }
    } catch (error) {
      console.error(error);
      alert('تعذر إنشاء ملف PDF. حاول مرة أخرى.');
    }
  }

  async function openDriverStatement(driver: Driver) {
    await saveOrSharePdf(driver, false);
  }

  async function shareDriverOnWhatsApp(driver: Driver) {
    const text = encodeURIComponent(getDriverSummaryText(driver));
    try {
      if (Capacitor.isNativePlatform()) {
        window.location.href = `whatsapp://send?text=${text}`;
        return;
      }
      window.open(`https://wa.me/?text=${text}`, '_blank');
    } catch {
      try {
        await Share.share({
          title: `ملخص حساب ${driver.name}`,
          text: getDriverSummaryText(driver),
          dialogTitle: 'اختر واتساب',
        });
      } catch {
        alert('تعذر فتح واتساب. استخدم زر المشاركة واختر واتساب.');
      }
    }
  }

  async function shareDriver(driver: Driver) {
    try {
      if (Capacitor.isNativePlatform()) {
        await saveOrSharePdf(driver, true);
        return;
      }
      if (navigator.share) {
        await navigator.share({
          title: `ملخص حساب ${driver.name}`,
          text: getDriverSummaryText(driver),
        });
      } else {
        await navigator.clipboard.writeText(getDriverSummaryText(driver));
        alert('تم نسخ ملخص الحساب.');
      }
    } catch (error) {
      console.error(error);
    }
  }

  const panel: React.CSSProperties = {
    background: 'linear-gradient(145deg,#102943,#081629 85%)',
    border: '1px solid rgba(227,184,94,.25)',
    borderRadius: 19,
    padding: 16,
    boxShadow: '0 10px 28px rgba(0,0,0,.18)',
  };
  const field: React.CSSProperties = {
    width: '100%',
    background: '#061426',
    color: '#f8fafc',
    border: '1px solid #294460',
    borderRadius: 13,
    padding: '12px 10px',
    fontSize: 15,
    boxSizing: 'border-box',
    outline: 'none',
  };
  const button: React.CSSProperties = {
    minHeight: 46,
    borderRadius: 13,
    padding: '10px 12px',
    fontSize: 13,
    fontWeight: 800,
    cursor: 'pointer',
    border: '1px solid #4e6982',
    background: '#102a47',
    color: '#e8f0ff',
  };
  const moneyText = (n: number) => `${englishNumber(n)} ر.س`;
  const monthSettlements = settlements.filter((s) => s.period === period);
  const visibleDrivers = drivers.filter((d) =>
    [d.name, d.equipment, d.phone].some((v) =>
      String(v || '')
        .toLowerCase()
        .includes(driverSearch.trim().toLowerCase())
    )
  );

  if (!driversReady)
    return (
      <div
        dir="rtl"
        style={{
          minHeight: '100vh',
          background: '#071320',
          color: '#f8fafc',
          padding: 24,
        }}
      >
        <h2>حسابات السائقين</h2>
        <p role={driversError ? 'alert' : 'status'}>
          {driversError || 'جاري تحميل بيانات السائقين…'}
        </p>
        <button style={button} onClick={() => window.history.back()}>
          رجوع
        </button>
      </div>
    );

  return (
    <div
      dir="rtl"
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg,#071320,#020915)',
        color: '#f8fafc',
        padding: '18px 13px calc(env(safe-area-inset-bottom,0px) + 108px)',
        fontFamily: 'Tahoma,Arial,sans-serif',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: 980, margin: '0 auto' }}>
        {driversError ? (
          <p role="alert" style={{ ...panel, color: '#fda4af' }}>
            {driversError}
          </p>
        ) : driversPending > 0 ? (
          <p role="status" style={{ color: '#e9c777' }}>
            جاري حفظ تعديلات السائقين…
          </p>
        ) : null}

        <header
          style={{
            ...panel,
            marginBottom: 14,
            background: 'linear-gradient(125deg,#163859,#071827)',
            border: '1px solid #a98449',
            padding: '19px 17px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 900,
                  letterSpacing: 2,
                  color: '#dbb66c',
                }}
              >
                BAKR PRO / DRIVERS
              </div>
              <h1 style={{ fontSize: 23, fontWeight: 900, margin: '8px 0 6px' }}>
                حسابات السائقين
              </h1>
              <div style={{ fontSize: 12, color: '#b9cce0' }}>
                سجل واضح للرواتب والسلف والتسويات
              </div>
            </div>
            <button
              type="button"
              style={{
                ...button,
                minWidth: 112,
                background: '#e5bd6b',
                border: 0,
                color: '#112237',
              }}
              onClick={() => setShowAddDriver((x) => !x)}
            >
              {showAddDriver ? '✕ إغلاق' : '+ سائق جديد'}
            </button>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
              gap: 8,
              marginTop: 17,
            }}
          >
            {(
              [
                ['السائقون', String(drivers.length), '#f6d48c'],
                ['إجمالي السلف', moneyText(totals.withdrawals), '#ffbd78'],
                ['المستحق الحالي', moneyText(totals.remaining), '#83ebbd'],
              ] as const
            ).map(([label, value, color]) => (
              <div
                key={label}
                style={{
                  border: '1px solid #37516d',
                  background: '#081a2e',
                  borderRadius: 12,
                  padding: '12px 8px',
                  minWidth: 0,
                }}
              >
                <div style={{ fontSize: 10, color: '#9eafc4' }}>{label}</div>
                <div
                  style={{
                    color,
                    fontSize: 15,
                    fontWeight: 900,
                    marginTop: 7,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {value}
                </div>
              </div>
            ))}
          </div>
        </header>

        <div style={{ ...panel, marginBottom: 15, padding: 12 }}>
          <input
            aria-label="البحث عن السائق"
            value={driverSearch}
            onChange={(e) => setDriverSearch(e.target.value)}
            placeholder="🔎 ابحث باسم السائق أو المعدة أو رقم الجوال"
            style={field}
          />
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 10,
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 12, color: '#a9bbce' }}>
              عرض {visibleDrivers.length} من {drivers.length} سائق
            </span>
            <button
              type="button"
              style={{
                ...button,
                minHeight: 33,
                padding: '6px 11px',
                fontSize: 12,
              }}
              onClick={() => setShowSettlementArchive((x) => !x)}
            >
              {showSettlementArchive
                ? 'إخفاء أرشيف التصفيات'
                : '📆 أرشيف التصفيات'}
            </button>
          </div>
          {showSettlementArchive && (
            <div
              style={{
                marginTop: 12,
                borderTop: '1px solid #29415b',
                paddingTop: 12,
              }}
            >
              <div style={{ fontSize: 12, color: '#dfc58c', marginBottom: 9 }}>
                اختيار الشهر لعرض التصفيات القديمة، دون تغيير الرصيد التراكمي
              </div>
              <input
                type="month"
                aria-label="شهر أرشيف التسويات"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                style={{ ...field, maxWidth: 205, colorScheme: 'dark' }}
              />
              <div style={{ fontSize: 12, color: '#bac9d8', marginTop: 8 }}>
                {periodText(period)} — {monthSettlements.length} تصفية محفوظة
              </div>
            </div>
          )}
        </div>

        {showAddDriver && (
          <section style={{ ...panel, marginBottom: 17 }}>
            <h2 style={{ fontSize: 19, margin: '0 0 15px', color: '#f2cf7d' }}>
              ➕ إضافة سائق جديد
            </h2>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
                gap: 10,
              }}
            >
              <label style={{ gridColumn: '1 / -1' }}>
                اسم السائق
                <input
                  style={field}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="اسم السائق"
                />
              </label>
              <label>
                رقم الجوال
                <input
                  style={field}
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="يُملأ تلقائيًا من جهات الاتصال"
                />
                <button
                  type="button"
                  disabled={pickingPhoneContact}
                  style={{
                    ...button,
                    width: '100%',
                    marginTop: 7,
                    background: '#18395a',
                    borderColor: '#caa24c',
                    color: '#f6d68f',
                    fontSize: 11,
                  }}
                  onClick={() => pickDriverPhone()}
                >
                  {pickingPhoneContact
                    ? 'جاري فتح جهات الاتصال...'
                    : '📱 اختيار الاسم والرقم من جهات الاتصال'}
                </button>
              </label>
              <label>
                المعدة
                <input
                  style={field}
                  value={equipment}
                  onChange={(e) => setEquipment(e.target.value)}
                  placeholder="كرين / بوم ترك"
                />
              </label>
              <label>
                الراتب الأساسي
                <input
                  style={field}
                  type="number"
                  min="0"
                  value={salary}
                  onChange={(e) => setSalary(e.target.value)}
                />
              </label>
              <label>
                أيام العمل
                <input
                  style={field}
                  type="number"
                  min="0"
                  value={workDays}
                  onChange={(e) => setWorkDays(e.target.value)}
                />
              </label>
              <label>
                أيام الغياب
                <input
                  style={field}
                  type="number"
                  min="0"
                  value={absentDays}
                  onChange={(e) => setAbsentDays(e.target.value)}
                />
              </label>
              <label>
                الإضافي
                <input
                  style={field}
                  type="number"
                  min="0"
                  value={extraAmount}
                  onChange={(e) => setExtraAmount(e.target.value)}
                />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                سحوبات يدوية قديمة
                <input
                  style={field}
                  type="number"
                  min="0"
                  value={withdrawals}
                  onChange={(e) => setWithdrawals(e.target.value)}
                />
              </label>
              <label
                style={{
                  ...panel,
                  textAlign: 'center',
                  borderStyle: 'dashed',
                  fontSize: 12,
                }}
              >
                📷 صورة السائق (اختياري)
                {driverImage && (
                  <img
                    src={driverImage}
                    alt="السائق"
                    style={{
                      width: '100%',
                      height: 85,
                      objectFit: 'cover',
                      borderRadius: 10,
                    }}
                  />
                )}
                <input
                  type="file"
                  accept="image/*"
                  style={{ width: '100%', fontSize: 9, marginTop: 9 }}
                  onChange={(e) =>
                    readImageFile(e.target.files?.[0], setDriverImage)
                  }
                />
              </label>
              <label
                style={{
                  ...panel,
                  textAlign: 'center',
                  borderStyle: 'dashed',
                  fontSize: 12,
                }}
              >
                🏗️ صورة المعدة (اختياري)
                {equipmentImage && (
                  <img
                    src={equipmentImage}
                    alt="المعدة"
                    style={{
                      width: '100%',
                      height: 85,
                      objectFit: 'cover',
                      borderRadius: 10,
                    }}
                  />
                )}
                <input
                  type="file"
                  accept="image/*"
                  style={{ width: '100%', fontSize: 9, marginTop: 9 }}
                  onChange={(e) =>
                    readImageFile(e.target.files?.[0], setEquipmentImage)
                  }
                />
              </label>
            </div>
            <button
              style={{
                ...button,
                width: '100%',
                background: '#ecc56f',
                color: '#0b1a2c',
                border: 0,
                marginTop: 14,
              }}
              onClick={() => {
                addDriver();
                if (name.trim() && Number(salary) > 0) setShowAddDriver(false);
              }}
            >
              💾 حفظ السائق
            </button>
          </section>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            margin: '19px 3px 12px',
          }}
        >
          <h2 style={{ margin: 0, fontSize: 17 }}>👷 السائقون والمشغلون</h2>
          <span style={{ fontSize: 12, color: '#dcb96e' }}>
            {visibleDrivers.length} سائق
          </span>
        </div>

        {drivers.length === 0 && (
          <div style={panel}>
            لا يوجد سائقون حتى الآن. استخدم «سائق جديد» لإضافة أول سائق.
          </div>
        )}
        {drivers.length > 0 && visibleDrivers.length === 0 && (
          <div style={panel}>لا توجد نتائج تطابق البحث.</div>
        )}

        <div style={{ display: 'grid', gap: 13 }}>
          {visibleDrivers.map((driver) => {
            const automatic = getAutomaticWithdrawals(driver);
            const total = getTotalWithdrawals(driver);
            const paid = getSettledPayments(driver);
            const deductions = getAbsenceDeductions(driver);
            const remaining = getRemaining(driver);
            const movements = getDriverExpenseRecords(driver);
            const isEditing = editingDriver === driver.id;
            const isOpen = openDriverId === driver.id;
            const docsOpen = openDocumentsId === driver.id;
            const historyOpen = openSettlementsId === driver.id;
            const detailsOpen = openSummaryId === driver.id;
            const driverSettlements = settlements.filter(
              (s) => String(s.driverId) === String(driver.id)
            );

            return (
              <article
                key={driver.id}
                style={{ ...panel, padding: 13, borderColor: '#476080' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                  <label
                    title="تغيير صورة السائق"
                    style={{ cursor: 'pointer', flexShrink: 0 }}
                  >
                    {driver.driverImage ? (
                      <img
                        src={driver.driverImage}
                        alt={driver.name}
                        style={{
                          width: 58,
                          height: 58,
                          borderRadius: 16,
                          objectFit: 'cover',
                          border: '2px solid #d5a856',
                        }}
                      />
                    ) : (
                      <span
                        style={{
                          width: 58,
                          height: 58,
                          borderRadius: 16,
                          background: '#203b54',
                          display: 'grid',
                          placeItems: 'center',
                          fontSize: 27,
                          border: '1px solid #ad8b50',
                        }}
                      >
                        👷
                      </span>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) =>
                        updateDriverImage(
                          driver.id,
                          'driverImage',
                          e.target.files?.[0]
                        )
                      }
                    />
                  </label>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong
                      style={{
                        fontSize: 18,
                        color: '#fff',
                        display: 'block',
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {driver.name}
                    </strong>
                    <div
                      style={{ fontSize: 12, color: '#aabfd2', marginTop: 5 }}
                    >
                      🏗️ {driver.equipment || 'لم تُحدد معدة'}
                    </div>
                    <div
                      style={{ fontSize: 11, color: '#aabfd2', marginTop: 4 }}
                    >
                      ☎ {driver.phone || 'بدون رقم'}
                    </div>
                  </div>
                  <label
                    title="تغيير صورة المعدة"
                    style={{ cursor: 'pointer', flexShrink: 0 }}
                  >
                    {driver.equipmentImage ? (
                      <img
                        src={driver.equipmentImage}
                        alt="المعدة"
                        style={{
                          width: 66,
                          height: 55,
                          borderRadius: 12,
                          objectFit: 'cover',
                          border: '1px solid #aa8d60',
                        }}
                      />
                    ) : (
                      <span
                        style={{
                          width: 55,
                          height: 53,
                          borderRadius: 11,
                          display: 'grid',
                          placeItems: 'center',
                          background: '#213149',
                          fontSize: 24,
                        }}
                      >
                        🏗️
                      </span>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) =>
                        updateDriverImage(
                          driver.id,
                          'equipmentImage',
                          e.target.files?.[0]
                        )
                      }
                    />
                  </label>
                </div>

                <div
                  style={{
                    border: '1px solid #3d785e',
                    borderRadius: 15,
                    background: 'linear-gradient(125deg,#123a32,#09291f)',
                    padding: '13px 15px',
                    marginTop: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 9,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 11, color: '#a3d4bf' }}>
                      صافي المستحق الحالي
                    </div>
                    <div
                      style={{
                        fontSize: 23,
                        fontWeight: 950,
                        color: '#94f0bd',
                        marginTop: 5,
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {moneyText(remaining)}
                    </div>
                  </div>
                  <span style={{ fontSize: 23 }}>💚</span>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
                    gap: 8,
                    marginTop: 9,
                  }}
                >
                  <div
                    style={{
                      background: '#0a1b30',
                      border: '1px solid #284965',
                      borderRadius: 12,
                      padding: 11,
                    }}
                  >
                    <div style={{ fontSize: 11, color: '#a6bad1' }}>
                      الراتب + الإضافي
                    </div>
                    <strong
                      style={{
                        display: 'block',
                        fontSize: 16,
                        color: '#dceafe',
                        marginTop: 6,
                      }}
                    >
                      {moneyText(
                        safeMoney(driver.salary) + safeMoney(driver.extraAmount)
                      )}
                    </strong>
                  </div>
                  <div
                    style={{
                      background: '#231d1b',
                      border: '1px solid #755438',
                      borderRadius: 12,
                      padding: 11,
                    }}
                  >
                    <div style={{ fontSize: 11, color: '#e1ba84' }}>
                      إجمالي السلف
                    </div>
                    <strong
                      style={{
                        display: 'block',
                        fontSize: 16,
                        color: '#f7c982',
                        marginTop: 6,
                      }}
                    >
                      {moneyText(total)}
                    </strong>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
                    gap: 8,
                    marginTop: 12,
                  }}
                >
                  <button
                    type="button"
                    style={{
                      ...button,
                      background: isOpen ? '#e9c779' : '#173956',
                      color: isOpen ? '#152338' : '#f6d791',
                      borderColor: '#b99554',
                      fontSize: 13,
                    }}
                    onClick={() => {
                      setOpenDriverId(isOpen ? null : driver.id);
                      setEditingDriver(null);
                      setOpenDocumentsId(null);
                      setOpenSettlementsId(null);
                      setOpenSummaryId(null);
                    }}
                  >
                    💰 {isOpen ? 'إخفاء السلف' : 'السلف والحركات'} (
                    {movements.length})
                  </button>
                  <button
                    type="button"
                    style={{
                      ...button,
                      background: '#e9c779',
                      border: 0,
                      color: '#152338',
                      fontSize: 13,
                    }}
                    onClick={() => openSettlement(driver)}
                  >
                    ✓ تصفية الراتب
                  </button>
                  <button
                    type="button"
                    style={{ ...button, fontSize: 12 }}
                    onClick={() => {
                      setOpenDocumentsId(docsOpen ? null : driver.id);
                      setOpenDriverId(null);
                      setEditingDriver(null);
                      setOpenSettlementsId(null);
                      setOpenSummaryId(null);
                    }}
                  >
                    📄 {docsOpen ? 'إخفاء الكشف' : 'الكشف والمشاركة'}
                  </button>
                  <button
                    type="button"
                    style={{ ...button, fontSize: 12 }}
                    onClick={() => {
                      setEditingDriver(isEditing ? null : driver.id);
                      setOpenDriverId(null);
                      setOpenDocumentsId(null);
                      setOpenSettlementsId(null);
                      setOpenSummaryId(null);
                    }}
                  >
                    ✏️ {isEditing ? 'إغلاق التعديل' : 'بيانات السائق'}
                  </button>
                </div>

                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    marginTop: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <button
                    type="button"
                    style={{
                      ...button,
                      minHeight: 34,
                      padding: '7px 10px',
                      fontSize: 11,
                      background: 'transparent',
                    }}
                    onClick={() => {
                      setOpenSummaryId(detailsOpen ? null : driver.id);
                      setOpenDriverId(null);
                      setEditingDriver(null);
                      setOpenDocumentsId(null);
                      setOpenSettlementsId(null);
                    }}
                  >
                    {detailsOpen ? '▴ إخفاء التفاصيل' : '▾ تفاصيل الحساب'}
                  </button>
                  <button
                    type="button"
                    style={{
                      ...button,
                      minHeight: 34,
                      padding: '7px 10px',
                      fontSize: 11,
                      background: 'transparent',
                    }}
                    onClick={() => {
                      setOpenSettlementsId(historyOpen ? null : driver.id);
                      setOpenDriverId(null);
                      setEditingDriver(null);
                      setOpenDocumentsId(null);
                      setOpenSummaryId(null);
                    }}
                  >
                    {historyOpen
                      ? '▴ إخفاء التصفيات'
                      : `▾ التصفيات السابقة (${driverSettlements.length})`}
                  </button>
                </div>

                {detailsOpen && (
                  <section
                    style={{ ...panel, marginTop: 11, background: '#0a1b30' }}
                  >
                    {(
                      [
                        ['الراتب الأساسي', moneyText(safeMoney(driver.salary))],
                        ['الإضافي', moneyText(safeMoney(driver.extraAmount))],
                        [
                          'السلف اليدوية القديمة',
                          moneyText(safeMoney(driver.withdrawals)),
                        ],
                        ['سلف الحركات', moneyText(automatic)],
                        ['دفعات التصفية', moneyText(paid)],
                        ['خصومات الغياب', moneyText(deductions)],
                        ['أيام العمل', `${driver.workDays || 0} يوم`],
                        ['أيام الغياب', `${driver.absentDays || 0} يوم`],
                      ] as const
                    ).map(([label, value]) => (
                      <div
                        key={label}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '9px 0',
                          borderBottom: '1px solid #223c56',
                          fontSize: 12,
                        }}
                      >
                        <span style={{ color: '#aac0d7' }}>{label}</span>
                        <strong>{value}</strong>
                      </div>
                    ))}
                  </section>
                )}

                {docsOpen && (
                  <section
                    style={{ ...panel, marginTop: 11, background: '#0a1b30' }}
                  >
                    <div
                      style={{
                        color: '#f1d18c',
                        fontWeight: 900,
                        marginBottom: 10,
                        fontSize: 14,
                      }}
                    >
                      كشف حساب السائق PDF
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: 9,
                        alignItems: 'center',
                        flexWrap: 'wrap',
                      }}
                    >
                      <input
                        type="month"
                        aria-label="شهر كشف السائق"
                        disabled={statementAllMovements}
                        value={statementMonth}
                        onChange={(e) => setStatementMonth(e.target.value)}
                        style={{
                          ...field,
                          maxWidth: 180,
                          colorScheme: 'dark',
                          opacity: statementAllMovements ? 0.45 : 1,
                        }}
                      />
                      <label
                        style={{
                          fontSize: 12,
                          display: 'flex',
                          gap: 6,
                          alignItems: 'center',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={statementAllMovements}
                          onChange={(e) =>
                            setStatementAllMovements(e.target.checked)
                          }
                        />{' '}
                        جميع الحركات
                      </label>
                    </div>
                    <p
                      style={{
                        fontSize: 11,
                        color: '#aac0d2',
                        lineHeight: 1.8,
                      }}
                    >
                      فترة الحركات المعروضة:{' '}
                      {statementAllMovements
                        ? 'جميع التواريخ'
                        : periodText(statementMonth)}
                      . الرصيد الحالي تراكمي.
                    </p>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        style={{ ...button, background: '#16466d' }}
                        onClick={() => openDriverStatement(driver)}
                      >
                        ⬇ حفظ PDF
                      </button>
                      <button
                        type="button"
                        style={{ ...button, background: '#173c38' }}
                        onClick={() => shareDriver(driver)}
                      >
                        ↗ مشاركة PDF
                      </button>
                      <button
                        type="button"
                        style={{
                          ...button,
                          gridColumn: '1 / -1',
                          background: '#123d2d',
                          color: '#91f1b9',
                          borderColor: '#388e5e',
                        }}
                        onClick={() => shareDriverOnWhatsApp(driver)}
                      >
                        🟢 إرسال الملخص عبر واتساب
                      </button>
                    </div>
                  </section>
                )}

                {isEditing && (
                  <section
                    style={{ ...panel, marginTop: 11, background: '#0a1b30' }}
                  >
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 900,
                        color: '#f2d18c',
                        marginBottom: 9,
                      }}
                    >
                      تعديل بيانات السائق — الحفظ تلقائي
                    </div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
                        gap: 9,
                      }}
                    >
                      {(
                        [
                          ['الاسم', 'name'],
                          ['الجوال', 'phone'],
                          ['المعدة', 'equipment'],
                          ['الراتب', 'salary'],
                          ['أيام العمل', 'workDays'],
                          ['أيام الغياب', 'absentDays'],
                          ['الإضافي', 'extraAmount'],
                          ['السلف اليدوية القديمة', 'withdrawals'],
                        ] as Array<[string, keyof Driver]>
                      ).map(([label, key]) => (
                        <label
                          key={key}
                          style={{ fontSize: 12, color: '#bcd1e5' }}
                        >
                          {label}
                          <input
                            style={{ ...field, marginTop: 5, fontSize: 13 }}
                            type={
                              [
                                'salary',
                                'workDays',
                                'absentDays',
                                'extraAmount',
                                'withdrawals',
                              ].includes(key)
                                ? 'number'
                                : 'text'
                            }
                            min="0"
                            value={String(driver[key] ?? '')}
                            onChange={(e) =>
                              updateDriver(driver.id, key, e.target.value)
                            }
                          />
                        </label>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={pickingPhoneContact}
                      style={{ ...button, width: '100%', marginTop: 11 }}
                      onClick={() => pickDriverPhone(driver.id)}
                    >
                      📇 اختيار رقم الجوال من جهات الاتصال
                    </button>
                    <button
                      type="button"
                      style={{
                        ...button,
                        width: '100%',
                        marginTop: 10,
                        borderColor: '#a35353',
                        color: '#ffaaaa',
                        background: 'transparent',
                      }}
                      onClick={() => deleteDriver(driver.id)}
                    >
                      حذف السائق بعد التأكيد
                    </button>
                  </section>
                )}

                {isOpen && (
                  <DriverMovementsPanel
                    driver={driver}
                    records={movements}
                    onUpdated={loadExpenseRecords}
                  />
                )}

                {historyOpen && (
                  <section
                    style={{ ...panel, background: '#0a1b30', marginTop: 11 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                      }}
                    >
                      <strong style={{ color: '#f5d287', fontSize: 14 }}>
                        أرشيف التصفيات
                      </strong>
                      <input
                        type="month"
                        aria-label="تصفية شهر"
                        value={period}
                        onChange={(e) => setPeriod(e.target.value)}
                        style={{ ...field, maxWidth: 173, colorScheme: 'dark' }}
                      />
                    </div>
                    {driverSettlements.filter((s) => s.period === period)
                      .length === 0 && (
                      <p style={{ fontSize: 12, color: '#a6b9cd' }}>
                        لا توجد تصفيات محفوظة لهذا الشهر.
                      </p>
                    )}
                    {driverSettlements
                      .filter((s) => s.period === period)
                      .map((entry) => (
                        <div
                          key={entry.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: 10,
                            alignItems: 'center',
                            borderTop: '1px solid #29415b',
                            padding: '13px 0',
                            marginTop: 7,
                          }}
                        >
                          <div style={{ fontSize: 12, lineHeight: 1.8 }}>
                            <div style={{ color: '#aabed3' }}>
                              {new Date(entry.createdAt).toLocaleDateString(
                                'en-GB'
                              )}
                            </div>
                            <strong style={{ color: '#9af3c0' }}>
                              مدفوع {moneyText(entry.paidNow)}
                            </strong>{' '}
                            · خصم {moneyText(entry.absenceDeduction)}
                            <div>
                              المتبقي وقت التصفية:{' '}
                              {moneyText(entry.balanceAfter)}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            style={{ ...button, minHeight: 37, fontSize: 11 }}
                            onClick={() => saveSettlementPdf(entry)}
                          >
                            📄 PDF
                          </button>
                        </div>
                      ))}
                  </section>
                )}
              </article>
            );
          })}
        </div>

        <p
          style={{
            fontSize: 11,
            lineHeight: 1.9,
            color: '#8fa6bb',
            marginTop: 20,
          }}
        >
          تنبيه محاسبي: الأرصدة القديمة من بيانات السائق السابقة، وتشمل السلف
          اليدوية والحركات المرتبطة مهما كان تاريخها. اختيار الشهر هنا مخصص
          لأرشفة تصفيات الراتب الجديدة؛ لا ننقل السجلات القديمة تلقائيًا إلى شهر
          معين حتى لا تتغير حساباتك.
        </p>
      </div>

      {settlingId !== null &&
        (() => {
          const d = drivers.find((x) => x.id === settlingId);
          if (!d) return null;
          const before = getRemaining(d),
            deduction = safeMoney(absenceDeduction),
            payout = safeMoney(paidNow);
          return (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 10000,
                background: 'rgba(0,0,0,.78)',
                overflowY: 'auto',
                padding: '25px 10px',
                display: 'grid',
                placeItems: 'start center',
              }}
            >
              <section
                dir="rtl"
                style={{
                  ...panel,
                  maxWidth: 540,
                  width: '100%',
                  boxSizing: 'border-box',
                  border: '2px solid #d4a94b',
                  background: '#0c2038',
                  margin: 'auto',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 9,
                  }}
                >
                  <h2
                    style={{
                      fontSize: 21,
                      margin: '0 0 12px',
                      color: '#f6d079',
                    }}
                  >
                    💰 تصفية حساب السائق
                  </h2>
                  <button
                    style={{ ...button, minHeight: 35 }}
                    onClick={() => setSettlingId(null)}
                  >
                    ✕
                  </button>
                </div>
                <p style={{ fontSize: 13, color: '#cbd5e1' }}>
                  {d.name} • {d.equipment || 'بدون معدة'} •{' '}
                  {periodText(currentPeriod())}
                </p>
                <div
                  style={{
                    background: '#071728',
                    padding: 13,
                    borderRadius: 14,
                    lineHeight: 2.4,
                    fontSize: 13,
                  }}
                >
                  <div>
                    الراتب الأساسي:{' '}
                    <strong>{moneyText(safeMoney(d.salary))}</strong>
                  </div>
                  <div>
                    الإضافي:{' '}
                    <strong>{moneyText(safeMoney(d.extraAmount))}</strong>
                  </div>
                  <div>
                    إجمالي السلف والحركات المحسوبة:{' '}
                    <strong>{moneyText(getTotalWithdrawals(d))}</strong>
                  </div>
                  <div>
                    دفعات تسوية سابقة:{' '}
                    <strong>{moneyText(getSettledPayments(d))}</strong>
                  </div>
                  <div>
                    خصومات غياب سابقة:{' '}
                    <strong>{moneyText(getAbsenceDeductions(d))}</strong>
                  </div>
                  <div
                    style={{
                      color: '#66e0a3',
                      fontWeight: 900,
                      fontSize: 17,
                    }}
                  >
                    المتبقي الحالي: {moneyText(before)}
                  </div>
                </div>
                <p
                  style={{
                    fontSize: 11,
                    color: '#f6c77c',
                    lineHeight: 1.8,
                  }}
                >
                  لن نخصم أيام الغياب تلقائيًا. أدخل قيمة الخصم بنفسك عند
                  الموافقة على تسوية الغياب.
                </p>
                <p
                  style={{
                    fontSize: 11,
                    color: '#a9d7c8',
                    margin: '12px 0 -4px',
                  }}
                >
                  💡 تم اقتراح كامل المتبقي تلقائيًا، ويمكنك تغيير مبلغ الدفعة.
                  لن يُسجّل الدفع قبل الضغط على «تأكيد وحفظ التصفية».
                </p>
                <label style={{ display: 'block', marginTop: 12, fontSize: 13 }}>
                  مبلغ دفعة الراتب الآن
                  <input
                    style={{ ...field, marginTop: 6 }}
                    inputMode="decimal"
                    type="number"
                    min="0"
                    value={paidNow}
                    placeholder="0"
                    onChange={(e) => setPaidNow(e.target.value)}
                  />
                </label>
                <label style={{ display: 'block', marginTop: 12, fontSize: 13 }}>
                  خصم غياب متفق عليه (اختياري)
                  <input
                    style={{ ...field, marginTop: 6 }}
                    inputMode="decimal"
                    type="number"
                    min="0"
                    value={absenceDeduction}
                    placeholder="0"
                    onChange={(e) => setAbsenceDeduction(e.target.value)}
                  />
                </label>
                <label style={{ display: 'block', marginTop: 12, fontSize: 13 }}>
                  ملاحظات التصفية
                  <textarea
                    style={{ ...field, marginTop: 6, minHeight: 65 }}
                    value={settlementNote}
                    onChange={(e) => setSettlementNote(e.target.value)}
                    placeholder="سبب الدفعة أو ملاحظة"
                  />
                </label>
                <div
                  style={{
                    background: '#063a2d',
                    color: '#abf9ce',
                    borderRadius: 13,
                    padding: 14,
                    fontWeight: 900,
                    margin: '14px 0',
                  }}
                >
                  المتبقي بعد التصفية:{' '}
                  {moneyText(before - payout - deduction)}
                </div>
                <button
                  style={{
                    ...button,
                    width: '100%',
                    background: 'linear-gradient(130deg,#f9dd88,#be8b34)',
                    border: 0,
                    color: '#122035',
                    fontSize: 16,
                  }}
                  onClick={() => confirmSettlement(d)}
                >
                  💾 تأكيد وحفظ التصفية
                </button>
                <button
                  style={{ ...button, width: '100%', marginTop: 8 }}
                  onClick={() => setSettlingId(null)}
                >
                  إلغاء
                </button>
              </section>
            </div>
          );
        })()}

      <BakrBottomNav />
    </div>
  );
}

const AUDIT_KEY = 'bakr_pro_driver_expense_edit_audit_v1';
const isDebit = (r: ExpenseRecord) =>
  r.affectsDriverBalance === true || r.category === 'سلفة / سحب';
const formatMoney = (n: number) =>
  `${(Number(n) || 0).toLocaleString('en-US')} ر.س`;
const cleanDate = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const test = new Date(`${d}T12:00:00`);
  return (
    !Number.isNaN(test.getTime()) &&
    [
      test.getFullYear(),
      String(test.getMonth() + 1).padStart(2, '0'),
      String(test.getDate()).padStart(2, '0'),
    ].join('-') === d
  );
};

function DriverMovementsPanel({
  driver,
  records,
  onUpdated,
}: {
  driver: Driver;
  records: ExpenseRecord[];
  onUpdated: () => void;
}) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<'all' | 'advances' | 'other'>('all');
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const all = useMemo(
    () =>
      records
        .slice()
        .sort(
          (a, b) =>
            String(b.date || '').localeCompare(String(a.date || '')) ||
            String(b.createdAt || '').localeCompare(
              String(a.createdAt || '')
            ) ||
            Number(b.id) - Number(a.id)
        ),
    [records]
  );

  const filtered = useMemo(
    () =>
      all.filter((r) => {
        if (kind === 'advances' && !isDebit(r)) return false;
        if (kind === 'other' && isDebit(r)) return false;
        const needle = search.trim().toLowerCase();
        return (
          !needle ||
          [r.date, r.category, r.notes, r.location, r.amount].some((v) =>
            String(v ?? '')
              .toLowerCase()
              .includes(needle)
          )
        );
      }),
    [all, kind, search]
  );

  const shown = expanded ? filtered : filtered.slice(0, 12);
  const advanceTotal = all
    .filter(isDebit)
    .reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const advanceCount = all.filter(isDebit).length;

  const field: React.CSSProperties = {
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 45,
    padding: '10px 12px',
    background: '#0a1c30',
    border: '1px solid #36506b',
    borderRadius: 12,
    color: '#f8fafc',
    fontFamily: 'inherit',
    fontSize: 14,
  };
  const btn: React.CSSProperties = {
    border: '1px solid #425c75',
    background: '#142b44',
    color: '#e4edf8',
    borderRadius: 11,
    minHeight: 40,
    padding: '9px 12px',
    fontWeight: 800,
    fontFamily: 'inherit',
    cursor: 'pointer',
  };

  function begin(r: ExpenseRecord) {
    setEditing(r);
    setAmount(String(r.amount));
    setDate(String(r.date || ''));
    setNotes(r.notes || '');
    setError('');
  }
  function close() {
    if (!busy) {
      setEditing(null);
      setError('');
    }
  }

  async function save() {
    if (!editing || busy) return;
    const amountNum = Number(amount);
    if (!amount.trim() || !Number.isFinite(amountNum) || amountNum < 0) {
      setError('اكتب مبلغاً صحيحاً لا يقل عن صفر.');
      return;
    }
    if (!cleanDate(date)) {
      setError('اختر تاريخاً صحيحاً.');
      return;
    }
    const target = editing;
    let latest: ExpenseRecord[];
    let revision: number;
    try {
      const snapshot = await readExpenseSnapshot<ExpenseRecord>();
      latest = snapshot.rows;
      revision = snapshot.revision;
    } catch {
      setError('تعذر قراءة السجل الأصلي. لم يتم تعديل أي بيانات.');
      return;
    }
    const matches = latest.filter((r) => String(r.id) === String(target.id));
    if (matches.length !== 1) {
      setError('لا يمكن تحديد الحركة بأمان؛ رقم الحركة غير فريد أو غير موجود.');
      return;
    }
    const current = matches[0];
    const linked =
      String(current.driverId || '') === String(driver.id) ||
      (!current.driverId &&
        String(current.driverName || '').trim() === driver.name.trim());
    if (!linked) {
      setError('هذه الحركة لم تعد مرتبطة بهذا السائق. أعد فتح الصفحة.');
      return;
    }
    if (
      current.updatedAt !== target.updatedAt ||
      current.amount !== target.amount ||
      current.date !== target.date
    ) {
      setError(
        'تم تغيير الحركة من مكان آخر؛ أغلق النافذة وأعد تحميل البيانات.'
      );
      return;
    }
    if (
      amountNum === Number(current.amount) &&
      date === current.date &&
      notes.trim() === String(current.notes || '').trim()
    ) {
      close();
      return;
    }
    const confirmed = window.confirm(
      `تأكيد تعديل الحركة القديمة؟\nالسائق: ${driver.name}\nالمبلغ: ${formatMoney(
        current.amount
      )} ← ${formatMoney(amountNum)}\nالتاريخ: ${
        current.date
      } ← ${date}\n\nسيتم تحديث نفس الحركة، وليس إضافة حركة جديدة.`
    );
    if (!confirmed) return;
    setBusy(true);
    setError('');
    try {
      const updated = {
        ...current,
        amount: amountNum,
        date,
        notes: notes.trim(),
        updatedAt: new Date().toISOString(),
      };
      const next = latest.map((r) =>
        String(r.id) === String(current.id) ? updated : r
      );
      const entry = {
        id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        recordId: current.id,
        driverId: driver.id,
        driverName: driver.name,
        editedAt: updated.updatedAt,
        before: {
          amount: current.amount,
          date: current.date,
          notes: current.notes,
        },
        after: { amount: amountNum, date, notes: notes.trim() },
      };
      await saveExpenseRecords(next, revision);
      let auditSaved = true;
      try {
        const oldAudit = JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]');
        const audit = Array.isArray(oldAudit) ? oldAudit : [];
        localStorage.setItem(
          AUDIT_KEY,
          JSON.stringify([entry, ...audit].slice(0, 40))
        );
      } catch (auditError) {
        auditSaved = false;
        console.warn(
          'Movement updated; audit entry could not be stored:',
          auditError
        );
      }
      window.dispatchEvent(new Event('driver-equipment-expenses-updated'));
      onUpdated();
      setEditing(null);
      alert(
        auditSaved
          ? 'تم تعديل السلفة الأصلية وتحديث حساب السائق بنجاح.'
          : 'تم تعديل السلفة وتحديث الحساب، لكن تعذر حفظ سجل التعديل الإضافي بسبب التخزين. احتفظ بنسخة احتياطية.'
      );
    } catch (err) {
      console.error('Advance edit failed', err);
      const errorName = String((err as { name?: string })?.name || '');
      setError(
        errorName === 'QuotaExceededError'
          ? 'التخزين الداخلي المخصص لبيانات التطبيق ممتلئ. لم يتغير مبلغ السلفة. خذ نسخة احتياطية من داخل التطبيق؛ لا تمسح بيانات التطبيق.'
          : 'تعذر حفظ السلفة. لم يتم تطبيق التعديل. راجع سجل الأخطاء واحتفظ بنسخة احتياطية.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      dir="rtl"
      style={{
        border: '1px solid #36506b',
        background: 'linear-gradient(145deg,#122d48,#08182b)',
        borderRadius: 19,
        padding: 14,
        marginTop: 14,
        fontFamily: 'Tahoma,Arial,sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 10,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: 17, fontWeight: 900, color: '#f4d187' }}>
            📋 سجل الحركات والسلف
          </div>
          <div style={{ color: '#afc2d7', fontSize: 11, marginTop: 5 }}>
            كل الحركات القديمة • تعديل آمن • كشف PDF يتحدث من السجل الأصلي
          </div>
        </div>
        <span
          style={{
            background: '#2b3c43',
            color: '#f4d187',
            borderRadius: 10,
            padding: '8px 11px',
            fontSize: 12,
            fontWeight: 900,
          }}
        >
          {all.length} حركة
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
          gap: 9,
          margin: '14px 0',
        }}
      >
        <div
          style={{
            background: '#091c2e',
            border: '1px solid #284b67',
            padding: 12,
            borderRadius: 13,
          }}
        >
          <div style={{ color: '#a8bfd4', fontSize: 11 }}>السلف المحتسبة</div>
          <strong style={{ color: '#f7c677', fontSize: 17 }}>
            {formatMoney(advanceTotal)}
          </strong>
        </div>
        <div
          style={{
            background: '#091c2e',
            border: '1px solid #284b67',
            padding: 12,
            borderRadius: 13,
          }}
        >
          <div style={{ color: '#a8bfd4', fontSize: 11 }}>عدد السلف</div>
          <strong style={{ color: '#fff', fontSize: 17 }}>{advanceCount}</strong>
        </div>
      </div>

      <input
        aria-label="البحث عن حركة"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="🔎 ابحث بالتاريخ أو المبلغ أو الوصف..."
        style={field}
      />

      <div
        style={{
          display: 'flex',
          gap: 7,
          margin: '10px 0 14px',
          flexWrap: 'wrap',
        }}
      >
        {(
          [
            ['all', 'كل الحركات'],
            ['advances', 'السلف فقط'],
            ['other', 'مصاريف أخرى'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setKind(k);
              setExpanded(false);
            }}
            style={{
              ...btn,
              background: kind === k ? '#dfb55b' : '#102842',
              color: kind === k ? '#17233a' : '#e7edf5',
              borderColor: kind === k ? '#dfb55b' : '#36516c',
              fontSize: 12,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p style={{ textAlign: 'center', color: '#9eb1c5', fontSize: 13 }}>
          لا توجد حركات مطابقة.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 9 }}>
          {shown.map((r) => (
            <div
              key={String(r.id)}
              style={{
                background: '#07192d',
                border: '1px solid #304b68',
                borderRadius: 13,
                padding: 12,
                display: 'flex',
                gap: 10,
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{ fontWeight: 900, fontSize: 13, color: '#f4d18d' }}
                >
                  {r.category || 'حركة'}
                </div>
                <div style={{ fontSize: 11, color: '#a9bed2', marginTop: 5 }}>
                  {r.date || 'بدون تاريخ'} •{' '}
                  {r.notes || r.location || 'بدون ملاحظات'}
                </div>
                <div style={{ color: '#cad9e9', fontSize: 11, marginTop: 5 }}>
                  {isDebit(r) ? 'تُحتسب على السائق' : 'للعرض فقط'}
                </div>
              </div>
              <div style={{ display: 'grid', gap: 7, textAlign: 'center' }}>
                <strong
                  style={{
                    fontSize: 14,
                    color: '#f7cb80',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formatMoney(r.amount)}
                </strong>
                <button
                  type="button"
                  onClick={() => begin(r)}
                  style={{
                    ...btn,
                    background: '#213d5a',
                    borderColor: '#caa15e',
                    color: '#f5d38e',
                    fontSize: 12,
                  }}
                >
                  ✏️ تعديل
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {filtered.length > 12 && (
        <button
          type="button"
          style={{ ...btn, width: '100%', marginTop: 12 }}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'عرض عدد أقل' : `عرض كل الحركات (${filtered.length})`}
        </button>
      )}

      <p
        style={{
          fontSize: 11,
          color: '#a8bbcf',
          margin: '13px 0 0',
          lineHeight: 1.8,
        }}
      >
        تنبيه: تصفيات الراتب المحفوظة سابقاً هي لقطات تاريخية؛ تعديل السلفة يحدث
        الرصيد الحالي والكشوف الجديدة، لكنه لا يعيد حساب التصفية القديمة
        تلقائياً.
      </p>

      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تعديل حركة قديمة"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10050,
            background: 'rgba(0,0,0,.78)',
            overflowY: 'auto',
            padding: '16px 10px',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 500,
              background: '#102941',
              border: '2px solid #d7ac58',
              padding: 18,
              borderRadius: 20,
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <h3 style={{ color: '#f5d38c', fontSize: 19, margin: 0 }}>
                ✏️ تعديل الحركة القديمة
              </h3>
              <button type="button" onClick={close} style={btn}>
                ✕
              </button>
            </div>
            <p style={{ color: '#c7d6e8', fontSize: 12 }}>
              السائق: {driver.name} • {editing.category}
            </p>
            <p
              style={{
                fontSize: 12,
                color: '#f6d99c',
                background: '#092036',
                padding: 11,
                borderRadius: 10,
              }}
            >
              المبلغ القديم: {formatMoney(editing.amount)} — التاريخ القديم:{' '}
              {editing.date}
            </p>
            <label
              style={{
                display: 'block',
                fontSize: 12,
                color: '#dfebf8',
                marginTop: 12,
              }}
            >
              المبلغ الصحيح
              <input
                inputMode="decimal"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                style={{ ...field, marginTop: 6 }}
              />
            </label>
            <label
              style={{
                display: 'block',
                fontSize: 12,
                color: '#dfebf8',
                marginTop: 12,
              }}
            >
              تاريخ الحركة
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                style={{ ...field, colorScheme: 'dark', marginTop: 6 }}
              />
            </label>
            <label
              style={{
                display: 'block',
                fontSize: 12,
                color: '#dfebf8',
                marginTop: 12,
              }}
            >
              الملاحظات
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                style={{ ...field, marginTop: 6, resize: 'vertical' }}
              />
            </label>
            {error && (
              <p role="alert" style={{ color: '#ff9c9c', fontSize: 12 }}>
                {error}
              </p>
            )}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
                marginTop: 17,
              }}
            >
              <button
                type="button"
                disabled={busy}
                onClick={close}
                style={btn}
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={save}
                style={{
                  ...btn,
                  background: '#e6bd64',
                  color: '#0a1d32',
                  borderColor: '#e6bd64',
                }}
              >
                {busy ? 'جارٍ الحفظ...' : 'حفظ التعديل'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
