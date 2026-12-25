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
  const [previewDriver, setPreviewDriver] = useState<Driver | null>(null);
  const [previewSettlement, setPreviewSettlement] = useState<DriverSettlement | null>(null);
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
      ...buildDraftSettlement(driver),
      id: `settlement-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    setSettlements((prev) => [settlement, ...prev]);
    setSettlingId(null);
    alert('تم حفظ التصفية. أصبحت الدفعة والخصم ضمن رصيد السائق، وحُفظ كشف مستقل.');
  }

  function buildSettlementMarkup(entry: DriverSettlement) {
    const amount = (n: number) => `${englishNumber(n)} ر.س`;
    const isDraft = entry.id.startsWith('draft-');
    const totalWithdrawn =
      safeMoney(entry.manualWithdrawals) +
      safeMoney(entry.automaticWithdrawals) +
      safeMoney(entry.previousPayments) +
      safeMoney(entry.previousAbsenceDeductions);

    return `
    <div dir="rtl" style="box-sizing:border-box;width:794px;height:1122px;background:#f8fafc;color:#0b1e36;font-family:Cairo,Tajawal,Tahoma,Arial,sans-serif;display:flex;flex-direction:column;overflow:hidden;position:relative;">
      
      <!-- الترويسة العلوية مع صورة الكرين -->
      <div style="position:relative;height:210px;background:linear-gradient(125deg,#071c35 55%,#143860);border-bottom:8px solid #d4a94b;overflow:hidden;flex-shrink:0;">
        <img src="/vip-sany-crane.webp" alt="SANY Crane" style="position:absolute;left:0;top:0;height:100%;width:52%;object-fit:cover;opacity:0.92;mask-image:linear-gradient(to right, rgba(0,0,0,1) 60%, rgba(0,0,0,0) 100%);-webkit-mask-image:linear-gradient(to right, rgba(0,0,0,1) 60%, rgba(0,0,0,0) 100%);" />
        <div style="position:relative;z-index:2;padding:28px 34px;display:flex;flex-direction:column;justify-content:center;height:100%;max-width:58%;">
          <div style="font-size:38px;font-weight:900;color:#ffffff;letter-spacing:1px;line-height:1;" dir="ltr">BAKR <span style="color:#e8ba61;">PRO</span></div>
          <div style="font-size:13px;color:#e8ba61;letter-spacing:2px;margin-top:6px;font-weight:800;" dir="ltr">— BAKR AL-MASBAHI —</div>
          <div style="font-size:16px;color:#e2e8f0;margin-top:8px;font-weight:700;">إدارة حسابات كرينات ومعدات ثقيلة</div>
          ${isDraft ? '<span style="display:inline-block;width:fit-content;margin-top:10px;background:#f59e0b;color:#0b1e36;padding:3px 12px;border-radius:999px;font-size:11.5px;font-weight:900;">مسودة معاينة</span>' : ''}
        </div>
      </div>

      <!-- عنوان الكشف -->
      <div style="text-align:center;padding:22px 24px 14px;background:#ffffff;">
        <div style="font-size:34px;font-weight:900;color:#071c35;line-height:1.2;">كشف تصفية حساب السائق</div>
        <div style="font-size:16px;color:#475569;font-weight:700;margin-top:4px;" dir="ltr">Driver Settlement Statement</div>
      </div>

      <!-- المحتوى -->
      <div style="flex:1;padding:8px 34px 20px;background:#ffffff;display:flex;flex-direction:column;gap:14px;">

        <!-- بطاقة الشهر واسم السائق -->
        <div style="display:grid;grid-template-columns:1fr 1.25fr;background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:16px;overflow:hidden;box-shadow:0 3px 10px rgba(7,28,53,0.05);">
          <div style="padding:16px 20px;display:flex;align-items:center;gap:14px;border-left:1.5px solid #cbd5e1;">
            <span style="font-size:28px;">📅</span>
            <div>
              <div style="font-size:13px;color:#64748b;font-weight:700;">الشهر</div>
              <div style="font-size:20px;font-weight:900;color:#071c35;">${safeText(periodText(entry.period))}</div>
            </div>
          </div>
          <div style="padding:16px 20px;display:flex;align-items:center;gap:14px;">
            <span style="font-size:28px;">👷</span>
            <div>
              <div style="font-size:13px;color:#64748b;font-weight:700;">اسم السائق</div>
              <div style="font-size:21px;font-weight:900;color:#071c35;">${safeText(entry.driverName)}</div>
            </div>
          </div>
        </div>

        <!-- الراتب الأساسي + السلف -->
        <div style="background:#ffffff;border:1.5px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 3px 10px rgba(7,28,53,0.04);">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:1px solid #e2e8f0;">
            <span style="font-size:19px;font-weight:800;color:#1e293b;">💼 الراتب الأساسي ${entry.extra > 0 ? `+ الإضافي (${amount(entry.extra)})` : ''}</span>
            <strong style="font-size:22px;font-weight:900;color:#071c35;">${amount(safeMoney(entry.salary) + safeMoney(entry.extra))}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;">
            <span style="font-size:19px;font-weight:800;color:#1e293b;">⇄ إجمالي السلف والحركات المحسوبة</span>
            <strong style="font-size:22px;font-weight:900;color:#071c35;">${amount(totalWithdrawn)}</strong>
          </div>
        </div>

        <!-- شريط المتبقي الحالي (كحلي + ذهبي) -->
        <div style="display:flex;border-radius:16px;overflow:hidden;box-shadow:0 5px 14px rgba(7,28,53,0.14);min-height:74px;">
          <div style="flex:1;background:#071c35;color:#ffffff;padding:16px 26px;display:flex;align-items:center;font-size:24px;font-weight:900;">
            🪙 &nbsp; المتبقي الحالي
          </div>
          <div style="width:230px;background:linear-gradient(135deg,#f0c766,#c99632);color:#071c35;padding:16px 24px;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:900;">
            ${amount(entry.balanceBefore)}
          </div>
        </div>

        <!-- دفعة اليوم + خصم الغياب -->
        <div style="background:#ffffff;border:1.5px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 3px 10px rgba(7,28,53,0.04);">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:1px solid #e2e8f0;">
            <span style="font-size:19px;font-weight:800;color:#1e293b;">💵 مبلغ دفعة السائق الآن</span>
            <strong style="font-size:22px;font-weight:900;color:#071c35;">${amount(entry.paidNow)}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;">
            <span style="font-size:19px;font-weight:800;color:#1e293b;">📆 خصم غياب متفق عليه (اختياري)</span>
            <strong style="font-size:22px;font-weight:900;color:#071c35;">${amount(entry.absenceDeduction)}</strong>
          </div>
        </div>

        <!-- شريط المتبقي بعد التصفية (أخضر) -->
        <div style="background:linear-gradient(135deg,#0f6a2e,#074d1f);color:#ffffff;border-radius:16px;padding:18px 28px;display:flex;justify-content:space-between;align-items:center;box-shadow:0 6px 16px rgba(7,77,31,0.22);">
          <div style="font-size:25px;font-weight:900;display:flex;align-items:center;gap:12px;">
            <span style="font-size:26px;">✅</span>
            <span>المتبقي بعد التصفية</span>
          </div>
          <div style="font-size:32px;font-weight:900;">${amount(entry.balanceAfter)}</div>
        </div>

        ${entry.note ? `<div style="background:#f8fafc;border:1px dashed #94a3b8;border-radius:10px;padding:10px 16px;font-size:14px;color:#334155;"><strong>ملاحظات:</strong> ${safeText(entry.note)}</div>` : ''}

        <!-- التوقيعات -->
        <div style="margin-top:auto;display:grid;grid-template-columns:1fr 1fr;gap:40px;padding:16px 20px 10px;text-align:center;">
          <div>
            <div style="font-size:20px;font-weight:900;color:#071c35;margin-bottom:42px;">توقيع السائق</div>
            <div style="border-bottom:2px solid #94a3b8;width:78%;margin:0 auto;"></div>
          </div>
          <div style="border-right:1.5px solid #e2e8f0;">
            <div style="font-size:20px;font-weight:900;color:#071c35;margin-bottom:42px;">توقيع المسؤول</div>
            <div style="border-bottom:2px solid #94a3b8;width:78%;margin:0 auto;"></div>
          </div>
        </div>
      </div>

      <!-- التذييل -->
      <div style="height:26px;background:linear-gradient(90deg,#071c35 0%,#071c35 70%,#d4a94b 100%);border-top:4px solid #d4a94b;flex-shrink:0;"></div>
    </div>`;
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
      const canvas = await html2canvas(host.firstElementChild as HTMLElement, {
        scale: Capacitor.isNativePlatform() ? 2 : 3,
        backgroundColor: '#fff',
        useCORS: true,
        logging: false,
      });
      const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');
      const fileName = `BAKR-PRO-Settlement-${entry.driverName.replace(/[^\w\u0600-\u06FF-]+/g, '-')}-${entry.period}.pdf`;
      if (Capacitor.isNativePlatform()) {
        const base64 = doc.output('datauristring').split(',')[1];
        if (shareAfterSave) {
          const cached = await Filesystem.writeFile({
            path: fileName,
            data: base64,
            directory: Directory.Cache,
            recursive: true,
          });
          await Share.share({
            title: `كشف تصفية ${entry.driverName}`,
            files: [cached.uri],
            dialogTitle: 'مشاركة كشف التصفية PDF',
          });
        } else {
          try {
            await Filesystem.writeFile({
              path: `BAKR_PRO/${fileName}`,
              data: base64,
              directory: Directory.Documents,
              recursive: true,
            });
            alert('تم حفظ كشف التصفية في المستندات: BAKR_PRO');
          } catch {
            const fallback = await Filesystem.writeFile({
              path: fileName,
              data: base64,
              directory: Directory.Cache,
            });
            await Share.share({
              title: 'كشف تصفية السائق',
              files: [fallback.uri],
              dialogTitle: 'حفظ أو مشاركة كشف التصفية',
            });
          }
        }
      } else {
        doc.save(fileName);
      }
    } catch (e) {
      console.error(e);
      alert('تعذر إنشاء الكشف، حاول مرة أخرى');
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
    const monthOnly = !statementAllMovements;
    const monthMovements = getDriverExpenseRecords(driver).filter((m) =>
      monthOnly ? String(m.date || '').slice(0, 7) === statementMonth : true
    );
    const movementsDebitSum = monthMovements
      .filter(
        (m) => m.affectsDriverBalance === true || m.category === 'سلفة / سحب'
      )
      .reduce((sum, m) => sum + safeMoney(m.amount), 0);

    const relevantSettlements = settlements.filter(
      (s) =>
        String(s.driverId) === String(driver.id) &&
        (monthOnly ? s.period === statementMonth : true)
    );
    const paid = relevantSettlements.reduce(
      (n, s) => n + safeMoney(s.paidNow),
      0
    );
    const deductions = relevantSettlements.reduce(
      (n, s) => n + safeMoney(s.absenceDeduction),
      0
    );
    const manualOld = monthOnly ? 0 : safeMoney(driver.withdrawals);
    const totalWithdrawals = movementsDebitSum + manualOld;
    const remaining =
      safeMoney(driver.salary) +
      safeMoney(driver.extraAmount) -
      totalWithdrawals -
      paid -
      deductions;

    return [
      `كشف حساب سائق المعدة (${
        monthOnly ? periodText(statementMonth) : 'جميع الأشهر'
      })`,
      '━━━━━━━━━━━━━━━━━━',
      `الاسم: ${driver.name}`,
      `رقم الجوال: ${driver.phone || '-'}`,
      `المعدة: ${driver.equipment || '-'}`,
      '',
      `الراتب الأساسي: ${englishNumber(driver.salary)} ر.س`,
      `العمل الإضافي: ${englishNumber(driver.extraAmount)} ر.س`,
      `سلف وسحوبات الفترة: ${englishNumber(totalWithdrawals)} ر.س`,
      `دفعات التصفية والخصومات: ${englishNumber(paid + deductions)} ر.س`,
      '━━━━━━━━━━━━━━━━━━',
      `صافي المستحق: ${englishNumber(remaining)} ر.س`,
    ].join('\n');
  }

  function buildStatementMarkup(driver: Driver) {
    const monthOnly = !statementAllMovements;

    const movements = getDriverExpenseRecords(driver)
      .filter((m) =>
        monthOnly ? String(m.date || '').slice(0, 7) === statementMonth : true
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
    const movementsDebitSum = debitMovements.reduce(
      (sum, m) => sum + safeMoney(m.amount),
      0
    );

    const relevantSettlements = settlements.filter(
      (s) =>
        String(s.driverId) === String(driver.id) &&
        (monthOnly ? s.period === statementMonth : true)
    );

    const periodPaid = relevantSettlements.reduce(
      (n, s) => n + safeMoney(s.paidNow),
      0
    );
    const periodDeductions = relevantSettlements.reduce(
      (n, s) => n + safeMoney(s.absenceDeduction),
      0
    );

    const manualOld = monthOnly ? 0 : safeMoney(driver.withdrawals);
    const totalPeriodWithdrawals = movementsDebitSum + manualOld;

    const salary = safeMoney(driver.salary);
    const extra = safeMoney(driver.extraAmount);
    const totalEarnings = salary + extra;
    const totalPaidAndDeductions = periodPaid + periodDeductions;
    const remaining = totalEarnings - totalPeriodWithdrawals - totalPaidAndDeductions;

    const [yStr, mStr] = statementMonth.split('-');
    const monthShortName = new Date(
      Number(yStr) || 2026,
      (Number(mStr) || 1) - 1,
      1
    ).toLocaleDateString('ar-SA-u-ca-gregory', { month: 'long' });

    const fullMonthLabel = periodText(statementMonth);
    const issueDate = new Date().toLocaleDateString('en-GB');
    const headerSub = monthOnly
      ? `كشف شهر ${fullMonthLabel} م`
      : 'كشف حساب شامل لجميع الأشهر';

    const amount = (n: number) => `${englishNumber(n)} ر.س`;
    const esc = (v: unknown) => safeText(v == null || v === '' ? '—' : v);

    const hasDriverImg = Boolean(
      driver.driverImage &&
        /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(driver.driverImage)
    );

    const avatarHtml = hasDriverImg
      ? `<img src="${driver.driverImage}" alt="${esc(driver.name)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" />`
      : `<div style="width:100%;height:100%;border-radius:50%;background:#c99b38;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:32px;font-weight:900;">${esc(
          String(driver.name || 'س').trim().charAt(0)
        )}</div>`;

    const allRowsHtml: string[] = [];

    if (manualOld > 0) {
      allRowsHtml.push(`
        <tr style="background:#ffffff;">
          <td style="direction:ltr;">رصيد سابق</td>
          <td>سحوبات يدوية</td>
          <td>سلف وسحوبات يدوية مسجلة</td>
          <td style="font-weight:900;">${amount(manualOld)}</td>
        </tr>
      `);
    }

    movements.forEach((m, idx) => {
      const bg = (allRowsHtml.length + idx) % 2 === 0 ? '#ffffff' : '#f8fafc';
      allRowsHtml.push(`
        <tr style="background:${bg};">
          <td style="direction:ltr;">${esc(m.date || '-')}</td>
          <td>${esc(m.category || 'سلفة / سحب')}</td>
          <td>${esc(m.notes || m.location || '—')}</td>
          <td style="font-weight:900;">${amount(safeMoney(m.amount))}</td>
        </tr>
      `);
    });

    const maxFirstPage = 6;
    const perNextPage = 13;
    const firstRows = allRowsHtml.slice(0, maxFirstPage);
    const restRows = allRowsHtml.slice(maxFirstPage);
    const chunks: string[][] = [];
    for (let i = 0; i < restRows.length; i += perNextPage) {
      chunks.push(restRows.slice(i, i + perNextPage));
    }
    const pageCount = 1 + chunks.length;

    const renderHeader = (pageNo: number, subText: string) => `
      <header class="st-header">
        <div class="st-brand">
          <div class="st-brand-title" dir="ltr">BAKR <span>PRO</span></div>
          <div class="st-brand-sub" dir="ltr">FLEET &amp; PAYROLL</div>
        </div>
        <div class="st-center-title">
          <div class="st-en-label" dir="ltr">DRIVER FINANCIAL STATEMENT</div>
          <h1>كشف حساب سائق المعدة</h1>
          <p>${esc(subText)}</p>
        </div>
        <div class="st-meta">
          <div class="st-issue">تاريخ الإصدار: <span dir="ltr">${issueDate}</span></div>
          <div class="st-page-pill">صفحة ${pageNo} من ${pageCount}</div>
        </div>
      </header>
    `;

    const renderFooter = () => `
      <footer class="st-footer">
        BAKR PRO &nbsp;•&nbsp; كشف حساب سائق المعدة الشهري
      </footer>
    `;

    const renderSignatures = () => `
      <div class="st-sign-grid">
        <div class="st-sign-box">
          <div class="st-sign-label">توقيع السائق / المشغل</div>
          <div class="st-sign-line"></div>
        </div>
        <div class="st-sign-box">
          <div class="st-sign-label">توقيع المسؤول</div>
          <div class="st-sign-line"></div>
        </div>
      </div>
    `;

    const pageOneBody = `
      <section class="st-profile-card">
        <div class="st-profile-right">
          <div class="st-avatar">${avatarHtml}</div>
          <div>
            <div class="st-driver-name">${esc(driver.name)}</div>
            <div class="st-driver-meta">
              <span>📞 <b dir="ltr">${esc(driver.phone || 'غير مسجل')}</b></span>
              <span>📅 <b>${englishNumber(driver.workDays)} يوم</b></span>
            </div>
          </div>
        </div>
        <div class="st-profile-left">
          <div class="st-equip-pill">المعدة المخصصة</div>
          <div class="st-equip-name">${esc(driver.equipment || 'غير محددة')}</div>
        </div>
      </section>

      <section class="st-metrics-grid">
        <div class="st-metric-card">
          <div class="st-metric-title">إجمالي المستحقات</div>
          <div class="st-metric-val">${amount(totalEarnings)}</div>
        </div>
        <div class="st-metric-card">
          <div class="st-metric-title">${
            monthOnly ? `سحوبات ${esc(monthShortName)}` : 'إجمالي السحوبات'
          }</div>
          <div class="st-metric-val">${amount(totalPeriodWithdrawals)}</div>
        </div>
        <div class="st-metric-card">
          <div class="st-metric-title">دفعات وخصومات</div>
          <div class="st-metric-val">${amount(totalPaidAndDeductions)}</div>
        </div>
        <div class="st-metric-card">
          <div class="st-metric-title">صافي المتبقي</div>
          <div class="st-metric-val">${amount(remaining)}</div>
        </div>
      </section>

      <section class="st-section">
        <div class="st-section-bar">
          ${
            monthOnly
              ? `تفاصيل حساب شهر ${esc(fullMonthLabel)}`
              : 'تفاصيل الحساب الإجمالي'
          }
        </div>
        <table class="st-details-table">
          <tbody>
            <tr>
              <td>الراتب الأساسي: <strong>${amount(salary)}</strong></td>
              <td>العمل الإضافي: <strong>${amount(extra)}</strong></td>
            </tr>
            <tr>
              <td>${
                monthOnly
                  ? `سلف وسحوبات ${esc(monthShortName)}`
                  : 'إجمالي السلف والسحوبات'
              }: <strong>${amount(totalPeriodWithdrawals)}</strong></td>
              <td>${
                monthOnly ? 'دفعات تصفية الشهر' : 'دفعات التصفية والخصومات'
              }: <strong>${amount(totalPaidAndDeductions)}</strong></td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="st-net-banner">
        <div class="st-net-label">
          ${
            monthOnly
              ? `صافي المستحق لشهر ${esc(monthShortName)}`
              : 'صافي المستحق الإجمالي'
          }
        </div>
        <div class="st-net-amount">${amount(remaining)}</div>
      </section>

      <section class="st-section">
        <div class="st-section-bar">
          ${
            monthOnly
              ? `سجل حركات شهر ${esc(fullMonthLabel)}`
              : 'سجل جميع الحركات المسجلة'
          }
        </div>
        <table class="st-tx-table">
          <thead>
            <tr>
              <th style="width:130px;">التاريخ</th>
              <th style="width:155px;">النوع</th>
              <th>البيان والتفاصيل</th>
              <th style="width:140px;">المبلغ</th>
            </tr>
          </thead>
          <tbody>
            ${
              firstRows.length
                ? firstRows.join('')
                : `<tr><td colspan="4" style="padding:18px;color:#475569;font-weight:800;">لا توجد حركات مسجلة في هذه الفترة</td></tr>`
            }
          </tbody>
        </table>
      </section>

      ${
        chunks.length
          ? `<div style="margin-top:8px;text-align:left;font-size:12px;font-weight:800;color:#0c2c4d;">تستكمل بقية الحركات في الصفحة التالية (${englishNumber(
              restRows.length
            )} حركة)</div>`
          : renderSignatures()
      }
    `;

    const extraPagesHtml = chunks
      .map((chunk, idx) => {
        const isLast = idx === chunks.length - 1;
        const body = `
          <section class="st-section" style="margin-top:0;">
            <div class="st-section-bar">تكملة سجل حركات ${esc(driver.name)}</div>
            <table class="st-tx-table">
              <thead>
                <tr>
                  <th style="width:130px;">التاريخ</th>
                  <th style="width:155px;">النوع</th>
                  <th>البيان والتفاصيل</th>
                  <th style="width:140px;">المبلغ</th>
                </tr>
              </thead>
              <tbody>${chunk.join('')}</tbody>
            </table>
          </section>
          ${isLast ? renderSignatures() : ''}
        `;
        return `
          <section data-bakr-driver-pdf-page="${idx + 2}" class="st-page" dir="rtl">
            ${renderHeader(idx + 2, headerSub)}
            <div class="st-body">${body}</div>
            ${renderFooter()}
          </section>
        `;
      })
      .join('');

    return `
      <div id="bakr-driver-pdf-root" style="font-family:Cairo,Tajawal,Tahoma,Arial,sans-serif;color:#0b1e36;background:#ffffff;">
        <style>
          .st-page {
            box-sizing: border-box;
            width: 794px;
            height: 1123px;
            background: #ffffff;
            display: flex;
            flex-direction: column;
            overflow: hidden;
            page-break-after: always;
          }
          .st-page * { box-sizing: border-box; }
          .st-header {
            height: 132px;
            flex-shrink: 0;
            background: #0d2b49;
            border-bottom: 5px solid #c99b38;
            padding: 0 32px;
            display: grid;
            grid-template-columns: 175px 1fr 175px;
            align-items: center;
            color: #ffffff;
          }
          .st-brand { text-align: right; }
          .st-brand-title { font-size: 27px; font-weight: 900; color: #ffffff; letter-spacing: 0.5px; line-height: 1.1; }
          .st-brand-title span { color: #e2b857; }
          .st-brand-sub { font-size: 11px; font-weight: 700; color: #cbd5e1; letter-spacing: 1.4px; margin-top: 4px; }
          .st-center-title { text-align: center; }
          .st-en-label { font-size: 11px; font-weight: 800; color: #e2b857; letter-spacing: 1.1px; margin-bottom: 4px; }
          .st-center-title h1 { margin: 0; font-size: 26px; font-weight: 900; color: #ffffff; line-height: 1.25; }
          .st-center-title p { margin: 5px 0 0; font-size: 14.5px; font-weight: 700; color: #e2e8f0; }
          .st-meta { text-align: left; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
          .st-issue { font-size: 12.5px; font-weight: 700; color: #e2e8f0; }
          .st-page-pill { background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.22); border-radius: 999px; padding: 4px 14px; font-size: 12px; font-weight: 800; color: #ffffff; }
          .st-body { flex: 1; padding: 20px 32px 14px; display: flex; flex-direction: column; }
          .st-profile-card { border: 1.5px solid #e2e8f0; border-top: 4px solid #c99b38; border-radius: 14px; padding: 16px 22px; background: #ffffff; display: flex; align-items: center; justify-content: space-between; box-shadow: 0 2px 8px rgba(13,43,73,0.04); }
          .st-profile-right { display: flex; align-items: center; gap: 16px; }
          .st-avatar { width: 64px; height: 64px; border-radius: 50%; overflow: hidden; flex-shrink: 0; }
          .st-driver-name { font-size: 25px; font-weight: 900; color: #0b1e36; line-height: 1.2; }
          .st-driver-meta { margin-top: 6px; display: flex; align-items: center; gap: 16px; font-size: 14px; color: #334155; }
          .st-profile-left { text-align: center; }
          .st-equip-pill { background: #0d2b49; color: #ffffff; font-size: 12.5px; font-weight: 800; padding: 5px 18px; border-radius: 999px; }
          .st-equip-name { margin-top: 8px; font-size: 16px; font-weight: 800; color: #1e293b; }
          .st-metrics-grid { margin-top: 16px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
          .st-metric-card { border: 1.5px solid #cbd5e1; border-radius: 12px; padding: 13px 10px; text-align: center; background: #f8fafc; }
          .st-metric-title { font-size: 13.5px; font-weight: 800; color: #1e293b; }
          .st-metric-val { margin-top: 6px; font-size: 21px; font-weight: 900; color: #0b1e36; }
          .st-section { margin-top: 18px; }
          .st-section-bar { background: #0d2b49; color: #ffffff; font-size: 16px; font-weight: 900; padding: 10px 18px; border-radius: 10px 10px 0 0; border-left: 6px solid #c99b38; }
          .st-details-table { width: 100%; border-collapse: collapse; table-layout: fixed; border: 1.5px solid #cbd5e1; border-top: 0; }
          .st-details-table td { border: 1px solid #cbd5e1; padding: 12px 16px; text-align: center; font-size: 15px; font-weight: 700; color: #1e293b; background: #ffffff; }
          .st-details-table td strong { font-weight: 900; color: #0b1e36; }
          .st-net-banner { margin-top: 18px; background: #0d2b49; border-top: 4px solid #c99b38; border-bottom: 4px solid #c99b38; border-radius: 12px; padding: 15px 24px; display: flex; align-items: center; justify-content: space-between; }
          .st-net-label { font-size: 20px; font-weight: 900; color: #ffffff; }
          .st-net-amount { font-size: 27px; font-weight: 900; color: #e2b857; }
          .st-tx-table { width: 100%; border-collapse: collapse; table-layout: fixed; border: 1.5px solid #cbd5e1; border-top: 0; }
          .st-tx-table th { background: #f1f5f9; color: #0b1e36; font-size: 14.5px; font-weight: 900; padding: 11px 8px; border: 1px solid #cbd5e1; text-align: center; }
          .st-tx-table td { padding: 11px 8px; border: 1px solid #cbd5e1; text-align: center; font-size: 14.5px; font-weight: 700; color: #0f172a; }
          .st-sign-grid { margin-top: auto; padding-top: 14px; display: grid; grid-template-columns: 1fr 1fr; gap: 22px; }
          .st-sign-box { border: 1.5px solid #cbd5e1; border-radius: 12px; background: #f8fafc; padding: 14px 20px 18px; text-align: center; min-height: 98px; display: flex; flex-direction: column; justify-content: space-between; }
          .st-sign-label { font-size: 16px; font-weight: 900; color: #0b1e36; }
          .st-sign-line { width: 68%; margin: 32px auto 0; border-bottom: 1.5px solid #94a3b8; }
          .st-footer { height: 36px; flex-shrink: 0; background: #0d2b49; border-top: 4px solid #c99b38; display: flex; align-items: center; justify-content: center; color: #e2e8f0; font-size: 12.5px; font-weight: 700; }
        </style>
        <section data-bakr-driver-pdf-page="1" class="st-page" dir="rtl">
          ${renderHeader(1, headerSub)}
          <div class="st-body">${pageOneBody}</div>
          ${renderFooter()}
        </section>
        ${extraPagesHtml}
      </div>
    `;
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
    const waPhone = formatWhatsAppPhone(driver.phone);
    if (!waPhone) {
      alert('رقم جوال السائق غير مسجل أو غير مكتمل. أضف رقم الجوال من «بيانات السائق» أولاً.');
      return;
    }
    try {
      if (Capacitor.isNativePlatform()) {
        window.location.href = `whatsapp://send?phone=${waPhone}&text=${text}`;
        return;
      }
      window.open(`https://wa.me/${waPhone}?text=${text}`, '_blank');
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
                [
                  'المستحق الحالي',
                  moneyText(totals.remaining),
                  totals.remaining < 0 ? '#fda4af' : '#83ebbd',
                ],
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
            const isOverdrawn = remaining < 0;
            const grossPay =
              safeMoney(driver.salary) + safeMoney(driver.extraAmount);
            const spentRatio =
              grossPay > 0
                ? Math.min(100, Math.round((total / grossPay) * 100))
                : total > 0
                  ? 100
                  : 0;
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
                style={{
                  ...panel,
                  padding: 13,
                  borderColor: isOverdrawn ? '#b91c1c' : '#476080',
                }}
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

                {/* بطاقة صافي المستحق مع تنبيه السحب الزائد */}
                <div
                  style={{
                    border: isOverdrawn
                      ? '1.5px solid #ef4444'
                      : '1px solid #3d785e',
                    borderRadius: 15,
                    background: isOverdrawn
                      ? 'linear-gradient(125deg,#450a0a,#260707)'
                      : 'linear-gradient(125deg,#123a32,#09291f)',
                    padding: '13px 15px',
                    marginTop: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 9,
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: 11,
                        color: isOverdrawn ? '#fca5a5' : '#a3d4bf',
                        fontWeight: 800,
                      }}
                    >
                      {isOverdrawn
                        ? '⚠️ تنبيه: السحوبات تجاوزت المستحقات (مديونية على السائق)'
                        : 'صافي المستحق الحالي'}
                    </div>
                    <div
                      style={{
                        fontSize: 23,
                        fontWeight: 950,
                        color: isOverdrawn ? '#fca5a5' : '#94f0bd',
                        marginTop: 5,
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {moneyText(remaining)}
                    </div>
                  </div>
                  <span style={{ fontSize: 23 }}>
                    {isOverdrawn ? '🚨' : '💚'}
                  </span>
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
                      {moneyText(grossPay)}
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

                <div style={{ marginTop: 10 }}>
                  <div
                    style={{
                      height: 7,
                      borderRadius: 999,
                      background: '#081728',
                      overflow: 'hidden',
                      border: '1px solid #263f59',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${spentRatio}%`,
                        background: isOverdrawn
                          ? '#ef4444'
                          : spentRatio >= 80
                            ? '#f59e0b'
                            : '#e5bd6b',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      color: isOverdrawn ? '#fca5a5' : '#9fb4ca',
                      marginTop: 5,
                      fontWeight: 700,
                    }}
                  >
                    <span>نسبة السحوبات: {spentRatio}%</span>
                    <span>
                      {isOverdrawn
                        ? `تجاوز بمقدار ${moneyText(Math.abs(remaining))}`
                        : `المتبقي: ${Math.max(0, 100 - spentRatio)}%`}
                    </span>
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
                      الحساب المعروض:{' '}
                      {statementAllMovements
                        ? 'جميع الأشهر والحركات التراكمية'
                        : `شهر ${periodText(statementMonth)} فقط (راتب + إضافي − سلف الشهر)`}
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
                        style={{
                          ...button,
                          gridColumn: '1 / -1',
                          background: '#1e3a5f',
                          borderColor: '#e5bd6b',
                          color: '#f6d791',
                        }}
                        onClick={() => setPreviewDriver(driver)}
                      >
                        👁 معاينة الكشف قبل الحفظ والإرسال
                      </button>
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
                        🟢 إرسال مباشرة لرقم السائق ({driver.phone || 'غير مسجل'})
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
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              disabled={busy}
                              style={{ ...button, minHeight: 37, fontSize: 11, background: '#1e3a5f', borderColor: '#e5bd6b' }}
                              onClick={() => setPreviewSettlement(entry)}
                            >
                              👁
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              style={{ ...button, minHeight: 37, fontSize: 11 }}
                              onClick={() => saveSettlementPdf(entry, true)}
                            >
                              📄 PDF
                            </button>
                          </div>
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

      {/* نافذة معاينة كشف السائق قبل الحفظ أو الإرسال */}
      {previewDriver && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="معاينة كشف حساب السائق"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10020,
            background: 'rgba(2,8,18,0.92)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              background: '#0d2b49',
              borderBottom: '2px solid #c99b38',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexShrink: 0,
            }}
          >
            <div>
              <div style={{ fontSize: 15, fontWeight: 900, color: '#f5d076' }}>
                👁 معاينة كشف: {previewDriver.name}
              </div>
              <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 2 }}>
                راجع الأرقام والتفاصيل ثم اختر الحفظ أو الإرسال
              </div>
            </div>
            <button
              type="button"
              style={{
                ...button,
                minHeight: 38,
                padding: '6px 14px',
                background: '#1e293b',
              }}
              onClick={() => setPreviewDriver(null)}
            >
              ✕ إغلاق
            </button>
          </div>

          <div
            style={{
              flex: 1,
              overflow: 'auto',
              padding: '12px 6px',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'flex-start',
            }}
          >
            <div
              style={{
                width: 794,
                minHeight: 1123,
                zoom: Math.min(1, (window.innerWidth - 16) / 794),
                borderRadius: 12,
                overflow: 'hidden',
                boxShadow: '0 14px 40px rgba(0,0,0,0.55)',
                background: '#ffffff',
              }}
              dangerouslySetInnerHTML={{
                __html: buildStatementMarkup(previewDriver),
              }}
            />
          </div>

          <div
            style={{
              padding: '10px 14px calc(env(safe-area-inset-bottom,0px) + 12px)',
              background: '#08182b',
              borderTop: '1px solid #284664',
              display: 'grid',
              gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
              gap: 8,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              style={{ ...button, background: '#16466d', fontSize: 12 }}
              onClick={() => openDriverStatement(previewDriver)}
            >
              ⬇ حفظ PDF
            </button>
            <button
              type="button"
              style={{ ...button, background: '#173c38', fontSize: 12 }}
              onClick={() => shareDriver(previewDriver)}
            >
              ↗ مشاركة PDF
            </button>
            <button
              type="button"
              style={{
                ...button,
                background: '#123d2d',
                color: '#91f1b9',
                borderColor: '#388e5e',
                fontSize: 12,
              }}
              onClick={() => shareDriverOnWhatsApp(previewDriver)}
            >
              🟢 واتساب السائق
            </button>
          </div>
        </div>
      )}

      {/* نافذة معاينة كشف التصفية PDF */}
      {previewSettlement && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="معاينة كشف تصفية حساب السائق"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10030,
            background: 'rgba(2,8,18,0.94)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              background: '#0d2b49',
              borderBottom: '2px solid #c99b38',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexShrink: 0,
            }}
          >
            <div>
              <div style={{ fontSize: 15, fontWeight: 900, color: '#f5d076' }}>
                👁 معاينة تصفية: {previewSettlement.driverName}
              </div>
              <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 2 }}>
                {periodText(previewSettlement.period)} • جاهز للحفظ أو المشاركة PDF
              </div>
            </div>
            <button
              type="button"
              style={{ ...button, minHeight: 38, padding: '6px 14px', background: '#1e293b' }}
              onClick={() => setPreviewSettlement(null)}
            >
              ✕ إغلاق
            </button>
          </div>
          <div
            style={{
              flex: 1,
              overflow: 'auto',
              padding: '12px 6px',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'flex-start',
            }}
          >
            <div
              style={{
                width: 794,
                minHeight: 1122,
                zoom: Math.min(1, (window.innerWidth - 16) / 794),
                borderRadius: 12,
                overflow: 'hidden',
                boxShadow: '0 14px 40px rgba(0,0,0,0.55)',
                background: '#ffffff',
              }}
              dangerouslySetInnerHTML={{
                __html: buildSettlementMarkup(previewSettlement),
              }}
            />
          </div>
          <div
            style={{
              padding: '10px 14px calc(env(safe-area-inset-bottom,0px) + 12px)',
              background: '#08182b',
              borderTop: '1px solid #284664',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 8,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              disabled={busy}
              style={{ ...button, background: '#16466d', fontSize: 13 }}
              onClick={() => saveSettlementPdf(previewSettlement, false)}
            >
              {busy ? 'جارٍ التجهيز...' : '⬇ حفظ PDF'}
            </button>
            <button
              type="button"
              disabled={busy}
              style={{ ...button, background: '#123d2d', color: '#91f1b9', borderColor: '#388e5e', fontSize: 13 }}
              onClick={() => saveSettlementPdf(previewSettlement, true)}
            >
              {busy ? 'جارٍ التجهيز...' : '↗ مشاركة PDF'}
            </button>
          </div>
        </div>
      )}

      {/* نافذة تصفية حساب السائق بالتصميم الاحترافي الجديد */}
      {settlingId !== null &&
        (() => {
          const d = drivers.find((x) => x.id === settlingId);
          if (!d) return null;
          const totalEarned = safeMoney(d.salary) + safeMoney(d.extraAmount);
          const totalWithdrawn = getTotalWithdrawals(d);
          const prevPaid = getSettledPayments(d);
          const prevDeductions = getAbsenceDeductions(d);
          const totalDeducted = totalWithdrawn + prevPaid + prevDeductions;
          const before = getRemaining(d);
          const deduction = safeMoney(absenceDeduction);
          const payout = safeMoney(paidNow);
          const after = before - payout - deduction;
          const maxPay = Math.max(0, before);
          const halfPay = Math.round(maxPay / 2);

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="تصفية حساب السائق"
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 10000,
                background: 'rgba(2, 8, 18, 0.85)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '10px',
              }}
            >
              <section
                dir="rtl"
                style={{
                  maxWidth: 500,
                  width: '100%',
                  maxHeight: '94vh',
                  display: 'flex',
                  flexDirection: 'column',
                  background: '#08182b',
                  border: '2px solid #d4a94b',
                  borderRadius: 22,
                  overflow: 'hidden',
                  boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
                }}
              >
                {/* الرأس العلوي */}
                <div
                  style={{
                    padding: '15px 16px 13px',
                    background: 'linear-gradient(135deg, #102a47, #091a2e)',
                    borderBottom: '1px solid rgba(212,169,75,0.28)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexShrink: 0,
                  }}
                >
                  <div>
                    <h2 style={{ fontSize: 19, margin: 0, color: '#f6d079', fontWeight: 900 }}>
                      💰 تصفية حساب السائق
                    </h2>
                    <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 4 }}>
                      {d.name} • {d.equipment || 'بدون معدة'} • {periodText(currentPeriod())}
                    </div>
                  </div>
                  <button
                    type="button"
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: '50%',
                      border: '1px solid #3c5674',
                      background: '#0b2036',
                      color: '#f8fafc',
                      fontSize: 15,
                      fontWeight: 900,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                    onClick={() => setSettlingId(null)}
                  >
                    ✕
                  </button>
                </div>

                {/* المحتوى القابل للتمرير */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px' }}>
                  {/* بطاقة الخلاصة الرقمية */}
                  <div
                    style={{
                      background: '#0d2239',
                      border: '1px solid #294460',
                      borderTop: '3px solid #d4a94b',
                      borderRadius: 16,
                      padding: 12,
                      marginBottom: 14,
                    }}
                  >
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div
                        style={{
                          background: 'rgba(16, 185, 129, 0.08)',
                          border: '1px solid rgba(52, 211, 153, 0.3)',
                          borderRadius: 12,
                          padding: '10px 10px',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: 11, color: '#a7f3d0', fontWeight: 700 }}>المستحق له</div>
                        <div style={{ fontSize: 18, color: '#34d399', fontWeight: 900, marginTop: 4 }}>
                          {moneyText(totalEarned)}
                        </div>
                        <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
                          أساسي {englishNumber(d.salary)} + إضافي {englishNumber(d.extraAmount)}
                        </div>
                      </div>
                      <div
                        style={{
                          background: 'rgba(239, 68, 68, 0.08)',
                          border: '1px solid rgba(248, 113, 113, 0.3)',
                          borderRadius: 12,
                          padding: '10px 10px',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: 11, color: '#fecaca', fontWeight: 700 }}>المخصوم / السلف</div>
                        <div style={{ fontSize: 18, color: '#f87171', fontWeight: 900, marginTop: 4 }}>
                          {moneyText(totalDeducted)}
                        </div>
                        <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
                          سلف {englishNumber(totalWithdrawn)} • دفعات {englishNumber(prevPaid + prevDeductions)}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        marginTop: 10,
                        background: '#063a2d',
                        border: '1px solid #10b981',
                        borderRadius: 12,
                        padding: '10px 14px',
                        textAlign: 'center',
                        fontSize: 17,
                        fontWeight: 900,
                        color: '#a7f3d0',
                      }}
                    >
                      المتبقي الحالي: {moneyText(before)}
                    </div>
                  </div>

                  {/* خانة دفعة الآن + أزرار الدفع السريع */}
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 800, color: '#e2e8f0' }}>
                    مبلغ دفعة الراتب الآن *
                    <input
                      style={{ ...field, marginTop: 6, fontSize: 17, fontWeight: 900, textAlign: 'center' }}
                      inputMode="decimal"
                      type="number"
                      min="0"
                      value={paidNow}
                      placeholder="0"
                      onChange={(e) => setPaidNow(e.target.value)}
                    />
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.75fr', gap: 7, marginTop: 8 }}>
                    <button
                      type="button"
                      style={{
                        minHeight: 36,
                        borderRadius: 999,
                        border: '1px solid #d4a94b',
                        background: payout === maxPay && maxPay > 0 ? 'rgba(212,169,75,0.22)' : '#0d2239',
                        color: '#f6d079',
                        fontSize: 11,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                      onClick={() => setPaidNow(String(maxPay))}
                    >
                      كامل ({englishNumber(maxPay)})
                    </button>
                    <button
                      type="button"
                      style={{
                        minHeight: 36,
                        borderRadius: 999,
                        border: '1px solid #3c5674',
                        background: payout === halfPay && halfPay > 0 ? 'rgba(212,169,75,0.18)' : '#0d2239',
                        color: '#cbd5e1',
                        fontSize: 11,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                      onClick={() => setPaidNow(String(halfPay))}
                    >
                      نصف ({englishNumber(halfPay)})
                    </button>
                    <button
                      type="button"
                      style={{
                        minHeight: 36,
                        borderRadius: 999,
                        border: '1px solid #3c5674',
                        background: '#0d2239',
                        color: '#94a3b8',
                        fontSize: 11,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                      onClick={() => setPaidNow('0')}
                    >
                      مسح (0)
                    </button>
                  </div>

                  {/* خصم غياب + ملاحظات */}
                  <label style={{ display: 'block', marginTop: 13, fontSize: 12, color: '#cbd5e1', fontWeight: 700 }}>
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

                  <label style={{ display: 'block', marginTop: 11, fontSize: 12, color: '#cbd5e1', fontWeight: 700 }}>
                    ملاحظات التصفية (اختياري)
                    <input
                      style={{ ...field, marginTop: 6 }}
                      value={settlementNote}
                      onChange={(e) => setSettlementNote(e.target.value)}
                      placeholder="سبب الدفعة أو ملاحظة قصيرة"
                    />
                  </label>

                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 9, lineHeight: 1.5 }}>
                    ⓘ تم اقتراح كامل المتبقي تلقائياً، ولن يُسجّل الدفع قبل الضغط على «تأكيد وحفظ التصفية».
                  </div>
                </div>

                {/* الشريط السفلي الثابت */}
                <div
                  style={{
                    padding: '12px 16px 14px',
                    background: '#061322',
                    borderTop: '2px solid #d4a94b',
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 10,
                    }}
                  >
                    <span style={{ fontSize: 13, color: '#e2e8f0', fontWeight: 800 }}>
                      المتبقي بعد التصفية:
                    </span>
                    <span
                      style={{
                        fontSize: 19,
                        fontWeight: 900,
                        color: after < 0 ? '#f87171' : '#34d399',
                      }}
                    >
                      {moneyText(after)}
                    </span>
                  </div>

                  {/* أزرار المعاينة والمشاركة PDF */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7, marginBottom: 8 }}>
                    <button
                      type="button"
                      style={{
                        ...button,
                        minHeight: 39,
                        fontSize: 12,
                        background: '#163859',
                        borderColor: '#caa24c',
                        color: '#f6d68f',
                      }}
                      onClick={() => setPreviewSettlement(buildDraftSettlement(d))}
                    >
                      👁 معاينة PDF
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      style={{
                        ...button,
                        minHeight: 39,
                        fontSize: 12,
                        background: '#173c38',
                        borderColor: '#388e5e',
                        color: '#91f1b9',
                      }}
                      onClick={() => saveSettlementPdf(buildDraftSettlement(d), true)}
                    >
                      {busy ? 'جارٍ التجهيز...' : '↗ مشاركة PDF'}
                    </button>
                  </div>

                  {/* زر الحفظ الرئيسي + واتساب */}
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      style={{
                        ...button,
                        flex: 1,
                        minHeight: 48,
                        background: 'linear-gradient(130deg,#f9dd88,#be8b34)',
                        border: 0,
                        color: '#122035',
                        fontSize: 15,
                        fontWeight: 900,
                      }}
                      onClick={() => confirmSettlement(d)}
                    >
                      تأكيد وحفظ التصفية
                    </button>
                    <button
                      type="button"
                      title="إرسال عبر واتساب"
                      style={{
                        ...button,
                        width: 48,
                        minHeight: 48,
                        padding: 0,
                        background: '#16a34a',
                        borderColor: '#22c55e',
                        fontSize: 20,
                      }}
                      onClick={() => shareDriverOnWhatsApp(d)}
                    >
                      💬
                    </button>
                  </div>
                </div>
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
