import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { BakrBottomNav } from '@/components/layout/BakrBottomNav';
import { readActiveDrivers } from '@/lib/driverStore';
import {
  BillingMode,
  buildMonthCalendar,
  calculateMonthSummary,
  calculateMultiMonthSummary,
  CalendarDayItem,
  ContractExpense,
  ContractPayment,
  ContractStatus,
  formatPeriodArabic,
  getCurrentPeriod,
  loadContracts,
  loadContractsAsync,
  readRegisteredClients,
  readRegisteredEquipments,
  RentalContract,
  saveContractsAsync,
  shiftPeriod,
} from '@/lib/contractsStore';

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
  const num = String(input || '').trim().replace(/[^\d+]/g, '');
  return num.startsWith('00') ? `+${num.slice(2)}` : num;
}

function formatMoney(n: number) {
  return `${Number(n || 0).toLocaleString('en-US', {
    maximumFractionDigits: 2,
  })} ر.س`;
}

function toEnglishDigits(str: string) {
  return String(str || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^0-9.]/g, '');
}

function escapeHtml(v: unknown) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STATUS_BADGE: Record<
  ContractStatus,
  { label: string; bg: string; color: string; border: string }
> = {
  active: {
    label: 'نشط',
    bg: 'rgba(16, 185, 129, 0.16)',
    color: '#6ee7b7',
    border: '#10b981',
  },
  paused: {
    label: 'متوقف',
    bg: 'rgba(245, 158, 11, 0.16)',
    color: '#fcd34d',
    border: '#f59e0b',
  },
  completed: {
    label: 'مكتمل',
    bg: 'rgba(59, 130, 246, 0.16)',
    color: '#93c5fd',
    border: '#3b82f6',
  },
  archived: {
    label: 'مؤرشف',
    bg: 'rgba(148, 163, 184, 0.16)',
    color: '#cbd5e1',
    border: '#64748b',
  },
};

export function ContractsPage() {
  const [contracts, setContracts] = useState<RentalContract[]>(() => loadContracts());
  const [selectedContractId, setSelectedContractId] = useState<string>(() => {
    const list = loadContracts();
    return list[0]?.id || '';
  });
  const [selectedPeriod, setSelectedPeriod] = useState<string>(getCurrentPeriod());
  const [activeTab, setActiveTab] = useState<
    'calendar' | 'payments' | 'expenses' | 'multimonth'
  >('calendar');
  const [showArchived, setShowArchived] = useState(false);

  // نافذة إضافة / تعديل عقد
  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [editingContractId, setEditingContractId] = useState<string | null>(null);

  // حقول نموذج العقد
  const [companyName, setCompanyName] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  const [equipmentName, setEquipmentName] = useState('');
  const [equipmentType, setEquipmentType] = useState('');
  const [capacity, setCapacity] = useState('');
  const [driverId, setDriverId] = useState('');
  const [driverName, setDriverName] = useState('');
  const [projectName, setProjectName] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState('');
  const [billingMode, setBillingMode] = useState<BillingMode>('fixed');
  const [status, setStatus] = useState<ContractStatus>('active');
  const [contractNotes, setContractNotes] = useState('');

  // نافذة تعديل يوم في التقويم
  const [editingDay, setEditingDay] = useState<CalendarDayItem | null>(null);
  const [dayReason, setDayReason] = useState('');
  const [dayNote, setDayNote] = useState('');

  // نافذة تمديد العقد
  const [extendModalOpen, setExtendModalOpen] = useState(false);
  const [newEndDate, setNewEndDate] = useState('');

  // حقول إضافة / تعديل دفعة
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'transfer'>('transfer');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const savingPaymentLock = useRef(false);

  // حقول إضافة مصروف / سحب سائق
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expKind, setExpKind] = useState<'crane_expense' | 'driver_withdrawal'>(
    'crane_expense'
  );
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');

  const [pdfBusy, setPdfBusy] = useState(false);
  const [pickingContact, setPickingContact] = useState(false);

  const registeredEquipments = useMemo(() => readRegisteredEquipments(), []);
  const registeredClients = useMemo(() => readRegisteredClients(), []);
  const [driversList, setDriversList] = useState<
    Array<{ id: string | number; name: string; equipment?: string }>
  >([]);

  useEffect(() => {
    void readActiveDrivers<{ id: string | number; name: string; equipment?: string }>()
      .then((rows) => setDriversList(rows))
      .catch(() => setDriversList([]));
  }, []);

  useEffect(() => {
    let alive = true;
    void loadContractsAsync().then((rows) => {
      if (!alive) return;
      setContracts(rows);
      setSelectedContractId((prev) => prev || rows[0]?.id || '');
    });

    const sync = () => {
      void loadContractsAsync().then((rows) => {
        if (alive) setContracts(rows);
      });
    };
    window.addEventListener('bakr-contracts-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      alive = false;
      window.removeEventListener('bakr-contracts-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  function persistContracts(updater: (prev: RentalContract[]) => RentalContract[]) {
    setContracts((prev) => {
      const next = updater(prev);
      void saveContractsAsync(next).then((ok) => {
        if (!ok) {
          alert('تنبيه: تعذر حفظ العقد في ذاكرة الجهاز الدائمة. تأكد من توفر مساحة.');
        }
      });
      return next;
    });
  }

  async function handlePickCompanyContact() {
    if (pickingContact) return;
    setPickingContact(true);
    try {
      let cName = '';
      let cPhone = '';
      if (Capacitor.isNativePlatform()) {
        if (!Capacitor.isPluginAvailable('CapacitorContacts')) {
          alert('ميزة جهات الاتصال غير مفعّلة في نسخة التطبيق الحالية.');
          return;
        }
        const res = await PhoneContactPicker.pickContacts({
          property: 'phoneNumber',
          multiple: false,
        });
        const picked = res.contacts?.[0];
        if (!picked) return;
        cName =
          picked.displayName ||
          [picked.givenName, picked.familyName].filter(Boolean).join(' ');
        cPhone = picked.phoneNumbers?.[0]?.value || '';
      } else {
        const nav = navigator as Navigator & {
          contacts?: {
            select(
              fields: string[],
              opts: { multiple: false }
            ): Promise<Array<{ name?: string[]; tel?: string[] }>>;
          };
        };
        if (!nav.contacts?.select) {
          alert('اختيار جهات الاتصال متاح على تطبيق الأندرويد.');
          return;
        }
        const selected = await nav.contacts.select(['name', 'tel'], {
          multiple: false,
        });
        if (!selected.length) return;
        cName = selected[0]?.name?.[0] || '';
        cPhone = selected[0]?.tel?.[0] || '';
      }
      const cleanPhone = normalizeContactNumber(cPhone);
      if (cleanPhone) setCompanyPhone(cleanPhone);
      if (cName.trim()) setCompanyName(cName.trim());
    } catch (err) {
      const msg = String((err as Error)?.message || err).toLowerCase();
      if (!/cancel|dismiss|aborted/.test(msg)) {
        alert('تعذر فتح جهات الاتصال.');
      }
    } finally {
      setPickingContact(false);
    }
  }

  const filteredContracts = useMemo(
    () =>
      contracts.filter((c) =>
        showArchived ? c.status === 'archived' : c.status !== 'archived'
      ),
    [contracts, showArchived]
  );

  const activeContract = useMemo(
    () =>
      contracts.find((c) => c.id === selectedContractId) ||
      filteredContracts[0] ||
      null,
    [contracts, selectedContractId, filteredContracts]
  );

  const calendarDays = useMemo(() => {
    if (!activeContract) return [];
    return buildMonthCalendar(activeContract, selectedPeriod);
  }, [activeContract, selectedPeriod]);

  const monthSummary = useMemo(() => {
    if (!activeContract) return null;
    return calculateMonthSummary(activeContract, selectedPeriod);
  }, [activeContract, selectedPeriod]);

  const multiMonthSummary = useMemo(() => {
    if (!activeContract) return null;
    return calculateMultiMonthSummary(activeContract);
  }, [activeContract]);

  function openNewContractModal() {
    setEditingContractId(null);
    setCompanyName('');
    setCompanyPhone('');
    const firstEq = registeredEquipments[0];
    setEquipmentId(firstEq?.id || '');
    setEquipmentName(firstEq?.name || '');
    setEquipmentType(firstEq?.type || 'كرين');
    setCapacity(firstEq?.capacity || '');
    setDriverId('');
    setDriverName('');
    setProjectName('');
    setWorkLocation('');
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate('');
    setMonthlyRent('');
    setBillingMode('fixed');
    setStatus('active');
    setContractNotes('');
    setContractModalOpen(true);
  }

  function openEditContractModal(c: RentalContract) {
    setEditingContractId(c.id);
    setCompanyName(c.companyName);
    setCompanyPhone(c.companyPhone || '');
    setEquipmentId(c.equipmentId);
    setEquipmentName(c.equipmentName);
    setEquipmentType(c.equipmentType);
    setCapacity(c.capacity);
    setDriverId(c.driverId || '');
    setDriverName(c.driverName || '');
    setProjectName(c.projectName);
    setWorkLocation(c.workLocation);
    setStartDate(c.startDate);
    setEndDate(c.endDate);
    setMonthlyRent(String(c.monthlyRent || ''));
    setBillingMode(c.billingMode);
    setStatus(c.status);
    setContractNotes(c.notes || '');
    setContractModalOpen(true);
  }

  function handleSelectEquipment(id: string) {
    setEquipmentId(id);
    const found = registeredEquipments.find((eq) => eq.id === id);
    if (found) {
      setEquipmentName(found.name);
      setEquipmentType(found.type || 'كرين');
      setCapacity(found.capacity || '');
    } else if (!id) {
      setEquipmentName('');
      setEquipmentType('كرين');
      setCapacity('');
    }
  }

  function handleSaveContract(e: React.FormEvent) {
    e.preventDefault();
    if (!companyName.trim()) {
      alert('يرجى إدخال أو اختيار اسم العميل / المؤسسة');
      return;
    }
    if (!equipmentName.trim()) {
      alert('يرجى اختيار الكرين من القائمة أو كتابة اسمه');
      return;
    }
    if (!startDate) {
      alert('يرجى تحديد تاريخ بداية التشغيل');
      return;
    }
    if (endDate && endDate < startDate) {
      alert('تاريخ نهاية العقد لا يمكن أن يكون قبل تاريخ البداية');
      return;
    }
    const rentNum = Number(monthlyRent);
    if (!Number.isFinite(rentNum) || rentNum <= 0) {
      alert('يرجى إدخال قيمة الإيجار الشهري بشكل صحيح');
      return;
    }

    const nowIso = new Date().toISOString();

    if (editingContractId) {
      persistContracts((prev) =>
        prev.map((c) =>
          c.id === editingContractId
            ? {
                ...c,
                companyName: companyName.trim(),
                companyPhone: companyPhone.trim(),
                equipmentId,
                equipmentName: equipmentName.trim(),
                equipmentType: equipmentType.trim() || 'كرين',
                capacity: capacity.trim(),
                plateNumber: '',
                driverId,
                driverName: driverName.trim(),
                projectName: projectName.trim(),
                workLocation: workLocation.trim(),
                startDate,
                endDate,
                monthlyRent: rentNum,
                billingMode,
                status,
                notes: contractNotes.trim(),
                updatedAt: nowIso,
              }
            : c
        )
      );
      setSelectedPeriod(startDate.slice(0, 7));
    } else {
      const newContract: RentalContract = {
        id: `contract-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        companyName: companyName.trim(),
        companyPhone: companyPhone.trim(),
        equipmentId,
        equipmentName: equipmentName.trim(),
        equipmentType: equipmentType.trim() || 'كرين',
        capacity: capacity.trim(),
        plateNumber: '',
        driverId,
        driverName: driverName.trim(),
        projectName: projectName.trim(),
        workLocation: workLocation.trim(),
        startDate,
        endDate,
        monthlyRent: rentNum,
        billingMode,
        status,
        notes: contractNotes.trim(),
        monthlyLogs: {},
        payments: [],
        expenses: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      persistContracts((prev) => [newContract, ...prev]);
      setSelectedContractId(newContract.id);
      setSelectedPeriod(startDate.slice(0, 7));
    }

    setContractModalOpen(false);
  }

  function handleQuickToggleDay(day: CalendarDayItem) {
    if (!activeContract || !day.inContractRange) return;
    const nextStatus = day.status === 'worked' ? 'stopped' : 'worked';
    persistContracts((prev) =>
      prev.map((c) => {
        if (c.id !== activeContract.id) return c;
        const monthMap = { ...(c.monthlyLogs?.[selectedPeriod] || {}) };
        monthMap[day.dateStr] = {
          status: nextStatus,
          reason: nextStatus === 'stopped' ? day.reason || 'توقف عمل' : '',
          note: day.note || '',
        };
        return {
          ...c,
          monthlyLogs: {
            ...(c.monthlyLogs || {}),
            [selectedPeriod]: monthMap,
          },
          updatedAt: new Date().toISOString(),
        };
      })
    );
  }

  function openDayDetailsModal(day: CalendarDayItem, e: React.MouseEvent) {
    e.stopPropagation();
    if (!day.inContractRange) return;
    setEditingDay(day);
    setDayReason(day.reason || '');
    setDayNote(day.note || '');
  }

  function saveDayDetails(newStatus: 'worked' | 'stopped') {
    if (!activeContract || !editingDay) return;
    persistContracts((prev) =>
      prev.map((c) => {
        if (c.id !== activeContract.id) return c;
        const monthMap = { ...(c.monthlyLogs?.[selectedPeriod] || {}) };
        monthMap[editingDay.dateStr] = {
          status: newStatus,
          reason: newStatus === 'stopped' ? dayReason.trim() : '',
          note: dayNote.trim(),
        };
        return {
          ...c,
          monthlyLogs: {
            ...(c.monthlyLogs || {}),
            [selectedPeriod]: monthMap,
          },
          updatedAt: new Date().toISOString(),
        };
      })
    );
    setEditingDay(null);
  }

  function handleSavePayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeContract || savingPaymentLock.current) return;

    const amt = Number(payAmount);
    if (!payDate) {
      alert('اختر تاريخ الدفعة');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      alert('أدخل مبلغ الدفعة بشكل صحيح');
      return;
    }

    const paymentPeriod = payDate.slice(0, 7);

    if (!editingPaymentId) {
      const duplicate = (activeContract.payments || []).some(
        (p) =>
          p.date === payDate &&
          Number(p.amount) === amt &&
          String(p.reference || '').trim() === payRef.trim()
      );
      if (duplicate) {
        alert('تنبيه: هذه الدفعة مسجلة مسبقاً بنفس التاريخ والمبلغ والمرجع.');
        return;
      }
    }

    savingPaymentLock.current = true;
    try {
      persistContracts((prev) =>
        prev.map((c) => {
          if (c.id !== activeContract.id) return c;
          const list = [...(c.payments || [])];
          if (editingPaymentId) {
            const idx = list.findIndex((p) => p.id === editingPaymentId);
            if (idx >= 0) {
              list[idx] = {
                ...list[idx],
                period: paymentPeriod,
                date: payDate,
                amount: amt,
                method: payMethod,
                reference: payRef.trim(),
                notes: payNotes.trim(),
              };
            }
          } else {
            const entry: ContractPayment = {
              id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              contractId: c.id,
              period: paymentPeriod,
              date: payDate,
              amount: amt,
              method: payMethod,
              reference: payRef.trim(),
              notes: payNotes.trim(),
              createdAt: new Date().toISOString(),
            };
            list.unshift(entry);
          }
          return { ...c, payments: list, updatedAt: new Date().toISOString() };
        })
      );

      setEditingPaymentId(null);
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      setSelectedPeriod(paymentPeriod);
    } finally {
      setTimeout(() => {
        savingPaymentLock.current = false;
      }, 400);
    }
  }

  function handleDeletePayment(paymentId: string) {
    if (!activeContract) return;
    if (!window.confirm('هل تريد حذف هذه الدفعة نهائياً؟')) return;
    persistContracts((prev) =>
      prev.map((c) =>
        c.id === activeContract.id
          ? {
              ...c,
              payments: (c.payments || []).filter((p) => p.id !== paymentId),
              updatedAt: new Date().toISOString(),
            }
          : c
      )
    );
  }

  function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!activeContract) return;
    const amt = Number(expAmount);
    if (!expTitle.trim()) {
      alert('اكتب بيان المصروف أو السحب');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      alert('أدخل المبلغ بشكل صحيح');
      return;
    }
    const expPeriod = expDate.slice(0, 7);
    const item: ContractExpense = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      contractId: activeContract.id,
      period: expPeriod,
      date: expDate,
      kind: expKind,
      title: expTitle.trim(),
      amount: amt,
      notes: expNotes.trim(),
      createdAt: new Date().toISOString(),
    };
    persistContracts((prev) =>
      prev.map((c) =>
        c.id === activeContract.id
          ? {
              ...c,
              expenses: [item, ...(c.expenses || [])],
              updatedAt: new Date().toISOString(),
            }
          : c
      )
    );
    setExpTitle('');
    setExpAmount('');
    setExpNotes('');
    setSelectedPeriod(expPeriod);
  }

  function handleDeleteExpense(expenseId: string) {
    if (!activeContract) return;
    if (!window.confirm('حذف هذا السجل؟')) return;
    persistContracts((prev) =>
      prev.map((c) =>
        c.id === activeContract.id
          ? {
              ...c,
              expenses: (c.expenses || []).filter((x) => x.id !== expenseId),
              updatedAt: new Date().toISOString(),
            }
          : c
      )
    );
  }
  function handleExtendContract(e: React.FormEvent) {
    e.preventDefault();
    if (!activeContract || !newEndDate) return;
    if (newEndDate < activeContract.startDate) {
      alert('تاريخ النهاية الجديد يجب أن يكون بعد تاريخ بداية العقد');
      return;
    }
    persistContracts((prev) =>
      prev.map((c) =>
        c.id === activeContract.id
          ? {
              ...c,
              endDate: newEndDate,
              status: c.status === 'completed' ? 'active' : c.status,
              updatedAt: new Date().toISOString(),
            }
          : c
      )
    );
    setExtendModalOpen(false);
  }

  function handleArchiveToggle(contract: RentalContract) {
    const nextStatus: ContractStatus =
      contract.status === 'archived' ? 'active' : 'archived';
    const msg =
      nextStatus === 'archived'
        ? `هل تريد أرشفة عقد (${contract.companyName} - ${contract.equipmentName})؟`
        : `هل تريد استعادة العقد من الأرشيف وتفعيله؟`;
    if (!window.confirm(msg)) return;

    persistContracts((prev) =>
      prev.map((c) =>
        c.id === contract.id
          ? { ...c, status: nextStatus, updatedAt: new Date().toISOString() }
          : c
      )
    );
  }

  function buildWhatsAppReportText(
    contract: RentalContract,
    mode: 'monthly' | 'multimonth'
  ) {
    if (mode === 'multimonth') {
      const multi = calculateMultiMonthSummary(contract);
      return [
        `📊 *تقرير عقد تأجير كرين (إجمالي ${multi.monthsCount} أشهر)*`,
        `━━━━━━━━━━━━━━━━━━`,
        `🏢 العميل / المؤسسة: *${contract.companyName}*`,
        `🏗️ المعدة: *${contract.equipmentName}* ${contract.capacity ? `(${contract.capacity})` : ''}`,
        `📍 المشروع: ${contract.projectName || '-'} — ${contract.workLocation || '-'}`,
        `📅 المدة: من ${contract.startDate} إلى ${contract.endDate || 'مفتوح'}`,
        ``,
        `✅ إجمالي أيام التشغيل: *${multi.totalWorkedDays} يوم*`,
        `🛑 إجمالي أيام التوقف: *${multi.totalStoppedDays} يوم*`,
        `💰 إجمالي المستحق: *${formatMoney(multi.totalDue)}*`,
        `💵 إجمالي المستلم: *${formatMoney(multi.totalReceived)}*`,
        `⏳ المتبقي: *${formatMoney(multi.totalRemaining)}*`,
        `🔧 مصاريف وسحوبات: ${formatMoney(multi.totalExpenses)}`,
        `📈 صافي الدخل: *${formatMoney(multi.totalNetIncome)}*`,
        `━━━━━━━━━━━━━━━━━━`,
        `BAKR PRO • إدارة العقود والمعدات`,
      ].join('\n');
    }

    const sum = calculateMonthSummary(contract, selectedPeriod);
    return [
      `📄 *كشف حساب شهري — ${formatPeriodArabic(selectedPeriod)}*`,
      `━━━━━━━━━━━━━━━━━━`,
      `🏢 العميل / المؤسسة: *${contract.companyName}*`,
      `🏗️ المعدة: *${contract.equipmentName}* ${contract.capacity ? `(${contract.capacity})` : ''}`,
      `📍 المشروع: ${contract.projectName || '-'}`,
      `⚙️ نظام الحساب: ${
        contract.billingMode === 'fixed'
          ? 'إيجار شهري ثابت'
          : 'حسب أيام التشغيل الفعلية'
      }`,
      ``,
      `✅ أيام التشغيل: *${sum.workedDays} يوم*`,
      `🛑 أيام التوقف: *${sum.stoppedDays} يوم*`,
      `💰 المستحق للشهر: *${formatMoney(sum.dueAmount)}*`,
      `💵 المستلم: *${formatMoney(sum.receivedAmount)}*`,
      `⏳ المتبقي: *${formatMoney(sum.remainingAmount)}*`,
      `━━━━━━━━━━━━━━━━━━`,
      `BAKR PRO • إدارة العقود والمعدات`,
    ].join('\n');
  }

  async function shareContractWhatsApp(mode: 'monthly' | 'multimonth') {
    if (!activeContract) return;
    const text = encodeURIComponent(buildWhatsAppReportText(activeContract, mode));
    let digits = String(activeContract.companyPhone || '').replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('05') && digits.length === 10) digits = '966' + digits.slice(1);
    else if (digits.startsWith('5') && digits.length === 9) digits = '966' + digits;

    try {
      if (Capacitor.isNativePlatform()) {
        window.location.href = digits
          ? `whatsapp://send?phone=${digits}&text=${text}`
          : `whatsapp://send?text=${text}`;
        return;
      }
      window.open(
        digits
          ? `https://wa.me/${digits}?text=${text}`
          : `https://wa.me/?text=${text}`,
        '_blank'
      );
    } catch {
      await Share.share({
        title: `تقرير عقد ${activeContract.companyName}`,
        text: buildWhatsAppReportText(activeContract, mode),
      });
    }
  }

  async function exportContractPdf(
    reportType: 'company_statement' | 'operations_log' | 'payments_expenses' | 'multi_month'
  ) {
    if (!activeContract || pdfBusy) return;
    setPdfBusy(true);

    const sum = calculateMonthSummary(activeContract, selectedPeriod);
    const multi = calculateMultiMonthSummary(activeContract);
    const cal = buildMonthCalendar(activeContract, selectedPeriod).filter(
      (d) => d.inContractRange
    );
    const monthPayments = (activeContract.payments || []).filter(
      (p) => p.period === selectedPeriod
    );
    const monthExpenses = (activeContract.expenses || []).filter(
      (e) => e.period === selectedPeriod
    );

    const titlesMap = {
      company_statement: {
        ar: 'كشف حساب عقد تأجير كرين',
        en: 'CRANE RENTAL MONTHLY STATEMENT',
        sub: `فترة الكشف: ${formatPeriodArabic(selectedPeriod)}`,
      },
      operations_log: {
        ar: 'تقرير أيام التشغيل والتوقف الشهري',
        en: 'MONTHLY OPERATIONS & DOWNTIME LOG',
        sub: `سجل تشغيل شهر ${formatPeriodArabic(selectedPeriod)}`,
      },
      payments_expenses: {
        ar: 'تقرير الدفعات والمصاريف الشهرية',
        en: 'PAYMENTS & EXPENSES REPORT',
        sub: `حركات شهر ${formatPeriodArabic(selectedPeriod)}`,
      },
      multi_month: {
        ar: 'تقرير إجمالي العقد متعدد الأشهر',
        en: 'MULTI-MONTH CONTRACT SUMMARY',
        sub: `إجمالي ${multi.monthsCount} أشهر (${activeContract.startDate} إلى ${
          activeContract.endDate || 'مستمر'
        })`,
      },
    };

    const meta = titlesMap[reportType];
    const issueDate = new Date().toLocaleDateString('en-GB');

    let sectionBodyHtml = '';

    if (reportType === 'company_statement') {
      sectionBodyHtml = `
        <div class="kpi-grid">
          <div class="kpi"><div class="kpi-t">الإيجار الشهري</div><div class="kpi-v">${formatMoney(sum.monthlyRent)}</div></div>
          <div class="kpi"><div class="kpi-t">المستحق للفترة</div><div class="kpi-v">${formatMoney(sum.dueAmount)}</div></div>
          <div class="kpi"><div class="kpi-t">المستلم</div><div class="kpi-v">${formatMoney(sum.receivedAmount)}</div></div>
          <div class="kpi"><div class="kpi-t">المتبقي</div><div class="kpi-v">${formatMoney(sum.remainingAmount)}</div></div>
        </div>
        <div class="sec-bar">ملخص التشغيل والحساب — ${escapeHtml(formatPeriodArabic(selectedPeriod))}</div>
        <table class="tbl">
          <tbody>
            <tr><td>طريقة احتساب الإيجار</td><td><strong>${
              activeContract.billingMode === 'fixed'
                ? 'إيجار شهري ثابت (لا يتأثر بالتوقف)'
                : 'حسب أيام التشغيل الفعلية'
            }</strong></td></tr>
            <tr><td>أيام التشغيل / أيام التوقف</td><td><strong>${sum.workedDays} يوم تشغيل</strong> — <strong>${sum.stoppedDays} يوم توقف</strong> (من أصل ${sum.activeRangeDays} يوم)</td></tr>
            <tr><td>مصاريف الكرين وسحوبات السائق</td><td>${formatMoney(sum.craneExpenses)} مصاريف + ${formatMoney(sum.driverWithdrawals)} سحوبات = <strong>${formatMoney(sum.totalExpenses)}</strong></td></tr>
            <tr><td>صافي دخل الكرين بعد المصاريف</td><td><strong style="color:#0f5132;font-size:16px;">${formatMoney(sum.netIncome)}</strong></td></tr>
          </tbody>
        </table>
        <div class="sec-bar" style="margin-top:16px;">الدفعات المستلمة خلال الشهر</div>
        <table class="tbl">
          <thead><tr><th>التاريخ</th><th>الطريقة</th><th>رقم المرجع</th><th>ملاحظات</th><th>المبلغ</th></tr></thead>
          <tbody>
            ${
              monthPayments.length
                ? monthPayments
                    .map(
                      (p) =>
                        `<tr><td dir="ltr">${escapeHtml(p.date)}</td><td>${
                          p.method === 'transfer' ? 'تحويل بنكي' : 'نقدي'
                        }</td><td dir="ltr">${escapeHtml(p.reference || '—')}</td><td>${escapeHtml(
                          p.notes || '—'
                        )}</td><td><strong>${formatMoney(p.amount)}</strong></td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="5">لا توجد دفعات مسجلة في هذا الشهر</td></tr>`
            }
          </tbody>
        </table>
      `;
    } else if (reportType === 'operations_log') {
      sectionBodyHtml = `
        <div class="kpi-grid">
          <div class="kpi"><div class="kpi-t">أيام نطاق العقد</div><div class="kpi-v">${sum.activeRangeDays} يوم</div></div>
          <div class="kpi"><div class="kpi-t">أيام التشغيل</div><div class="kpi-v" style="color:#15803d;">${sum.workedDays} يوم</div></div>
          <div class="kpi"><div class="kpi-t">أيام التوقف</div><div class="kpi-v" style="color:#b91c1c;">${sum.stoppedDays} يوم</div></div>
          <div class="kpi"><div class="kpi-t">الإيجار المحتسب</div><div class="kpi-v">${formatMoney(sum.dueAmount)}</div></div>
        </div>
        <div class="sec-bar">الجدول اليومي للتشغيل والتوقف — ${escapeHtml(formatPeriodArabic(selectedPeriod))}</div>
        <table class="tbl">
          <thead><tr><th style="width:120px;">التاريخ</th><th style="width:170px;">اليوم</th><th style="width:110px;">الحالة</th><th>سبب التوقف / ملاحظات</th></tr></thead>
          <tbody>
            ${
              cal.length
                ? cal
                    .map(
                      (d) =>
                        `<tr>
                          <td dir="ltr">${escapeHtml(d.dateStr)}</td>
                          <td>${escapeHtml(d.fullArabicLabel)}</td>
                          <td style="font-weight:900;color:${
                            d.status === 'worked' ? '#15803d' : '#b91c1c'
                          };">${d.status === 'worked' ? 'اشتغل' : 'متوقف'}</td>
                          <td>${escapeHtml(
                            [d.reason, d.note].filter(Boolean).join(' — ') || '—'
                          )}</td>
                        </tr>`
                    )
                    .join('')
                : `<tr><td colspan="4">هذا الشهر خارج نطاق بداية ونهاية العقد</td></tr>`
            }
          </tbody>
        </table>
      `;
    } else if (reportType === 'payments_expenses') {
      sectionBodyHtml = `
        <div class="sec-bar">سجل الدفعات المستلمة — ${escapeHtml(formatPeriodArabic(selectedPeriod))}</div>
        <table class="tbl">
          <thead><tr><th>التاريخ</th><th>طريقة الدفع</th><th>رقم المرجع</th><th>ملاحظات</th><th>المبلغ</th></tr></thead>
          <tbody>
            ${
              monthPayments.length
                ? monthPayments
                    .map(
                      (p) =>
                        `<tr><td dir="ltr">${escapeHtml(p.date)}</td><td>${
                          p.method === 'transfer' ? 'تحويل' : 'نقدي'
                        }</td><td dir="ltr">${escapeHtml(p.reference || '—')}</td><td>${escapeHtml(
                          p.notes || '—'
                        )}</td><td><strong>${formatMoney(p.amount)}</strong></td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="5">لا توجد دفعات مسجلة</td></tr>`
            }
          </tbody>
        </table>
        <div class="sec-bar" style="margin-top:18px;">سجل المصاريف وسحوبات السائق — ${escapeHtml(formatPeriodArabic(selectedPeriod))}</div>
        <table class="tbl">
          <thead><tr><th>التاريخ</th><th>التصنيف</th><th>البيان</th><th>ملاحظات</th><th>المبلغ</th></tr></thead>
          <tbody>
            ${
              monthExpenses.length
                ? monthExpenses
                    .map(
                      (ex) =>
                        `<tr><td dir="ltr">${escapeHtml(ex.date)}</td><td>${
                          ex.kind === 'crane_expense' ? 'مصروف كرين' : 'سحب سائق'
                        }</td><td>${escapeHtml(ex.title)}</td><td>${escapeHtml(
                          ex.notes || '—'
                        )}</td><td><strong>${formatMoney(ex.amount)}</strong></td></tr>`
                    )
                    .join('')
                : `<tr><td colspan="5">لا توجد مصاريف أو سحوبات مسجلة</td></tr>`
            }
          </tbody>
        </table>
      `;
    } else {
      sectionBodyHtml = `
        <div class="kpi-grid">
          <div class="kpi"><div class="kpi-t">إجمالي المستحق</div><div class="kpi-v">${formatMoney(multi.totalDue)}</div></div>
          <div class="kpi"><div class="kpi-t">إجمالي المستلم</div><div class="kpi-v">${formatMoney(multi.totalReceived)}</div></div>
          <div class="kpi"><div class="kpi-t">المتبقي الإجمالي</div><div class="kpi-v">${formatMoney(multi.totalRemaining)}</div></div>
          <div class="kpi"><div class="kpi-t">صافي الدخل</div><div class="kpi-v">${formatMoney(multi.totalNetIncome)}</div></div>
        </div>
        <div class="sec-bar">تفصيل الأشهر من بداية العقد (${multi.monthsCount} أشهر)</div>
        <table class="tbl">
          <thead><tr><th>الشهر</th><th>تشغيل</th><th>توقف</th><th>المستحق</th><th>المستلم</th><th>المتبقي</th><th>المصاريف</th><th>الصافي</th></tr></thead>
          <tbody>
            ${multi.breakdown
              .map(
                (b) =>
                  `<tr>
                    <td><strong>${escapeHtml(formatPeriodArabic(b.period))}</strong></td>
                    <td>${b.workedDays} يوم</td>
                    <td>${b.stoppedDays} يوم</td>
                    <td>${formatMoney(b.dueAmount)}</td>
                    <td>${formatMoney(b.receivedAmount)}</td>
                    <td>${formatMoney(b.remainingAmount)}</td>
                    <td>${formatMoney(b.totalExpenses)}</td>
                    <td><strong>${formatMoney(b.netIncome)}</strong></td>
                  </tr>`
              )
              .join('')}
          </tbody>
        </table>
      `;
    }

    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-12000px;top:0;width:794px;background:#fff;z-index:-1;';
    host.innerHTML = `
      <div dir="rtl" style="box-sizing:border-box;width:794px;min-height:1123px;background:#fff;color:#0b1e36;font-family:Cairo,Tajawal,Tahoma,Arial,sans-serif;display:flex;flex-direction:column;">
        <style>
          .pdf-hd { background:#0d2b49; color:#fff; border-bottom:5px solid #c99b38; padding:22px 30px; display:flex; justify-content:space-between; align-items:center; }
          .pdf-hd h1 { margin:4px 0; font-size:23px; font-weight:900; }
          .pdf-bd { flex:1; padding:18px 28px; }
          .info-box { border:1.5px solid #cbd5e1; border-top:4px solid #c99b38; border-radius:12px; padding:12px 16px; display:grid; grid-template-columns:repeat(2,1fr); gap:8px; font-size:13px; margin-bottom:14px; background:#f8fafc; }
          .kpi-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:14px; }
          .kpi { border:1.5px solid #cbd5e1; border-radius:10px; padding:10px 8px; text-align:center; background:#f8fafc; }
          .kpi-t { font-size:12px; font-weight:800; color:#334155; }
          .kpi-v { font-size:16px; font-weight:900; color:#0b1e36; margin-top:4px; }
          .sec-bar { background:#0d2b49; color:#fff; font-size:14px; font-weight:900; padding:8px 14px; border-radius:8px 8px 0 0; border-left:5px solid #c99b38; }
          .tbl { width:100%; border-collapse:collapse; border:1.5px solid #cbd5e1; border-top:0; font-size:12px; }
          .tbl th { background:#f1f5f9; padding:7px 6px; border:1px solid #cbd5e1; font-weight:900; text-align:center; }
          .tbl td { padding:6px; border:1px solid #cbd5e1; text-align:center; }
          .signs { margin-top:auto; padding-top:16px; display:grid; grid-template-columns:1fr 1fr; gap:20px; }
          .sign-b { border:1.5px solid #cbd5e1; border-radius:10px; padding:12px; text-align:center; background:#f8fafc; font-weight:900; font-size:13px; }
          .sign-l { width:65%; margin:28px auto 4px; border-bottom:1.5px solid #94a3b8; }
          .pdf-ft { background:#0d2b49; color:#e2e8f0; border-top:4px solid #c99b38; padding:9px; text-align:center; font-size:12px; font-weight:700; }
        </style>
        <div class="pdf-hd">
          <div>
            <div style="font-size:22px;font-weight:900;" dir="ltr">BAKR <span style="color:#e2b857;">PRO</span></div>
            <div style="font-size:10px;color:#cbd5e1;" dir="ltr">CONTRACTS &amp; FLEET</div>
          </div>
          <div style="text-align:center;">
            <div style="font-size:10px;color:#e2b857;font-weight:800;" dir="ltr">${meta.en}</div>
            <h1>${meta.ar}</h1>
            <div style="font-size:13px;color:#e2e8f0;">${escapeHtml(meta.sub)}</div>
          </div>
          <div style="text-align:left;font-size:12px;">
            <div>تاريخ الإصدار: <span dir="ltr">${issueDate}</span></div>
          </div>
        </div>
        <div class="pdf-bd">
          <div class="info-box">
            <div>العميل / المؤسسة: <strong>${escapeHtml(activeContract.companyName)}</strong></div>
            <div>المعدة: <strong>${escapeHtml(activeContract.equipmentName)}</strong> ${activeContract.capacity ? `(${escapeHtml(activeContract.capacity)})` : ''}</div>
            <div>المشروع والموقع: <strong>${escapeHtml(activeContract.projectName || '-')}</strong> — ${escapeHtml(activeContract.workLocation || '-')}</div>
            <div>مدة العقد: <strong dir="ltr">${escapeHtml(activeContract.startDate)}</strong> إلى <strong dir="ltr">${escapeHtml(activeContract.endDate || 'مستمر')}</strong></div>
          </div>
          ${sectionBodyHtml}
          <div class="signs">
            <div class="sign-b">توقيع العميل / ممثل المؤسسة<div class="sign-l"></div></div>
            <div class="sign-b">توقيع المسؤول — BAKR PRO<div class="sign-l"></div></div>
          </div>
        </div>
        <div class="pdf-ft">BAKR PRO • نظام العقود والحسابات الشهرية للكرينات والمعدات</div>
      </div>
    `;
    document.body.appendChild(host);
    try {
      await document.fonts.ready;
      const target = host.firstElementChild as HTMLElement;
      const canvas = await html2canvas(target, {
        scale: Capacitor.isNativePlatform() ? 2 : 3,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const imgData = canvas.toDataURL('image/png');
      const imgHeight = (canvas.height * 210) / canvas.width;
      let heightLeft = imgHeight;
      let position = 0;

      pdf.addImage(imgData, 'PNG', 0, position, 210, imgHeight, undefined, 'FAST');
      heightLeft -= 297;
      while (heightLeft > 5) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, 210, imgHeight, undefined, 'FAST');
        heightLeft -= 297;
      }

      const safeCompany = activeContract.companyName.replace(/[^\w\u0600-\u06FF-]+/g, '-');
      const fileName = `BAKR-PRO-${safeCompany}-${selectedPeriod}.pdf`;

      if (Capacitor.isNativePlatform()) {
        const base64 = pdf.output('datauristring').split(',')[1];
        const cached = await Filesystem.writeFile({
          path: fileName,
          data: base64,
          directory: Directory.Cache,
          recursive: true,
        });
        await Share.share({
          title: meta.ar,
          files: [cached.uri],
          dialogTitle: 'حفظ أو مشاركة التقرير PDF',
        });
      } else {
        pdf.save(fileName);
      }
    } catch (err) {
      console.error(err);
      alert('تعذر تصدير ملف PDF. حاول مرة أخرى.');
    } finally {
      host.remove();
      setPdfBusy(false);
    }
  }

  const panelStyle: React.CSSProperties = {
    background: 'linear-gradient(145deg, #0f2742, #071526 88%)',
    border: '1px solid rgba(56, 114, 178, 0.35)',
    borderRadius: 18,
    padding: 15,
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.25)',
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    background: '#061324',
    color: '#f8fafc',
    border: '1px solid #27476b',
    borderRadius: 12,
    padding: '11px 10px',
    fontSize: 14,
    boxSizing: 'border-box',
    outline: 'none',
  };

  const btnStyle: React.CSSProperties = {
    minHeight: 42,
    borderRadius: 12,
    padding: '9px 13px',
    fontSize: 13,
    fontWeight: 800,
    cursor: 'pointer',
    border: '1px solid #385e88',
    background: '#123052',
    color: '#e2e8f0',
  };

  const primaryBtn: React.CSSProperties = {
    ...btnStyle,
    background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
    border: '1px solid #60a5fa',
    color: '#ffffff',
  };

  return (
    <div
      dir="rtl"
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg, #061120, #020813)',
        color: '#f8fafc',
        padding: '16px 12px calc(env(safe-area-inset-bottom, 0px) + 110px)',
        fontFamily: 'Cairo, Tajawal, Tahoma, Arial, sans-serif',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: 1040, margin: '0 auto' }}>
        <header
          style={{
            ...panelStyle,
            background: 'linear-gradient(130deg, #133358, #08182c)',
            border: '1px solid #3b82f6',
            marginBottom: 14,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 900,
                  letterSpacing: 1.8,
                  color: '#60a5fa',
                }}
              >
                BAKR PRO • MONTHLY CONTRACTS
              </div>
              <h1 style={{ fontSize: 22, fontWeight: 900, margin: '6px 0 4px' }}>
                📑 العقود والحسابات الشهرية
              </h1>
              <p style={{ fontSize: 12, color: '#93c5fd', margin: 0 }}>
                إدارة عقود العملاء والمؤسسات، تقويم أيام التشغيل، الفوترة وصافي الدخل
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                style={btnStyle}
                onClick={() => setShowArchived((v) => !v)}
              >
                {showArchived ? '📂 العقود النشطة' : '🗄️ الأرشيف'}
              </button>
              <button
                type="button"
                style={primaryBtn}
                onClick={openNewContractModal}
              >
                + إضافة عقد جديد
              </button>
            </div>
          </div>

          {filteredContracts.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div
                style={{
                  fontSize: 12,
                  color: '#93c5fd',
                  marginBottom: 7,
                  fontWeight: 800,
                }}
              >
                اختر العقد لعرض لوحة التحكم والتقويم ({filteredContracts.length}):
              </div>
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  overflowX: 'auto',
                  paddingBottom: 4,
                }}
              >
                {filteredContracts.map((c) => {
                  const isSelected = activeContract?.id === c.id;
                  const badge = STATUS_BADGE[c.status];
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedContractId(c.id);
                        if (c.startDate) {
                          const startP = c.startDate.slice(0, 7);
                          if (selectedPeriod < startP) setSelectedPeriod(startP);
                        }
                      }}
                      style={{
                        flexShrink: 0,
                        minWidth: 215,
                        textAlign: 'right',
                        padding: '10px 13px',
                        borderRadius: 14,
                        cursor: 'pointer',
                        background: isSelected ? '#173e6b' : '#08182b',
                        border: isSelected
                          ? '2px solid #60a5fa'
                          : '1px solid #264363',
                        color: '#f8fafc',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <strong style={{ fontSize: 14 }}>{c.companyName}</strong>
                        <span
                          style={{
                            fontSize: 10,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                            fontWeight: 800,
                          }}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: '#93c5fd',
                          marginTop: 5,
                        }}
                      >
                        🏗️ {c.equipmentName}{' '}
                        {c.capacity ? `(${c.capacity})` : ''}
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: '#cbd5e1',
                          marginTop: 3,
                        }}
                      >
                        💰 {formatMoney(c.monthlyRent)} / شهر
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </header>

        {!activeContract ? (
          <div style={{ ...panelStyle, textAlign: 'center', padding: 34 }}>
            <div style={{ fontSize: 38, marginBottom: 10 }}>🏗️</div>
            <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>
              {showArchived
                ? 'لا توجد عقود في الأرشيف'
                : 'لا توجد عقود تأجير مسجلة حالياً'}
            </h2>
            <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 16 }}>
              أضف أول عقد لعميل أو مؤسسة وكرين ليتم توليد أيام الشهر وحساب الإيجار
              تلقائياً.
            </p>
            {!showArchived && (
              <button
                type="button"
                style={primaryBtn}
                onClick={openNewContractModal}
              >
                + إضافة عقد تأجير الآن
              </button>
            )}
          </div>
        ) : (
          <>
            <section style={{ ...panelStyle, marginBottom: 14 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <h2 style={{ margin: 0, fontSize: 19, color: '#ffffff' }}>
                      🏢 {activeContract.companyName}
                    </h2>
                    <span
                      style={{
                        fontSize: 11,
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: STATUS_BADGE[activeContract.status].bg,
                        color: STATUS_BADGE[activeContract.status].color,
                        border: `1px solid ${STATUS_BADGE[activeContract.status].border}`,
                        fontWeight: 800,
                      }}
                    >
                      {STATUS_BADGE[activeContract.status].label}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: '#93c5fd',
                      marginTop: 6,
                      lineHeight: 1.7,
                    }}
                  >
                    🏗️ <strong>{activeContract.equipmentName}</strong>
                    {activeContract.equipmentType
                      ? ` • ${activeContract.equipmentType}`
                      : ''}
                    {activeContract.capacity
                      ? ` • حمولة: ${activeContract.capacity}`
                      : ''}
                    {activeContract.driverName
                      ? ` • المشغل: ${activeContract.driverName}`
                      : ''}
                  </div>
                  <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 3 }}>
                    📍 المشروع: {activeContract.projectName || 'غير محدد'} — الموقع:{' '}
                    {activeContract.workLocation || 'غير محدد'}
                  </div>
                  <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
                    📅 البداية: <strong dir="ltr">{activeContract.startDate}</strong>{' '}
                    | النهاية:{' '}
                    <strong dir="ltr">
                      {activeContract.endDate || 'مفتوح / مستمر'}
                    </strong>{' '}
                    | طريقة الحساب:{' '}
                    <strong style={{ color: '#fcd34d' }}>
                      {activeContract.billingMode === 'fixed'
                        ? 'إيجار شهري ثابت'
                        : 'حسب أيام التشغيل الفعلية'}
                    </strong>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    style={{ ...btnStyle, fontSize: 12 }}
                    onClick={() => openEditContractModal(activeContract)}
                  >
                    ✏️ تعديل العقد
                  </button>
                  <button
                    type="button"
                    style={{ ...btnStyle, fontSize: 12 }}
                    onClick={() => {
                      setNewEndDate(activeContract.endDate || '');
                      setExtendModalOpen(true);
                    }}
                  >
                    ⏳ تمديد العقد
                  </button>
                  <button
                    type="button"
                    style={{ ...btnStyle, fontSize: 12 }}
                    onClick={() => handleArchiveToggle(activeContract)}
                  >
                    {activeContract.status === 'archived'
                      ? '♻️ استعادة'
                      : '🗄️ أرشفة'}
                  </button>
                </div>
              </div>

              <div
                style={{
                  marginTop: 14,
                  paddingTop: 12,
                  borderTop: '1px solid #1e3a5f',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    style={{ ...btnStyle, minHeight: 38, padding: '6px 12px' }}
                    onClick={() =>
                      setSelectedPeriod((p) => shiftPeriod(p, -1))
                    }
                  >
                    ◀ الشهر السابق
                  </button>
                  <div
                    style={{
                      background: '#08182c',
                      border: '1px solid #3b82f6',
                      borderRadius: 11,
                      padding: '8px 16px',
                      fontWeight: 900,
                      fontSize: 15,
                      color: '#60a5fa',
                    }}
                  >
                    🗓️ {formatPeriodArabic(selectedPeriod)}
                  </div>
                  <button
                    type="button"
                    style={{ ...btnStyle, minHeight: 38, padding: '6px 12px' }}
                    onClick={() =>
                      setSelectedPeriod((p) => shiftPeriod(p, 1))
                    }
                  >
                    الشهر التالي ▶
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={pdfBusy}
                    style={{
                      ...btnStyle,
                      minHeight: 38,
                      fontSize: 12,
                      background: '#16466d',
                    }}
                    onClick={() => exportContractPdf('company_statement')}
                  >
                    📄 كشف حساب PDF
                  </button>
                  <button
                    type="button"
                    disabled={pdfBusy}
                    style={{
                      ...btnStyle,
                      minHeight: 38,
                      fontSize: 12,
                      background: '#1e3a5f',
                    }}
                    onClick={() => exportContractPdf('operations_log')}
                  >
                    📋 تقرير التشغيل PDF
                  </button>
                  <button
                    type="button"
                    style={{
                      ...btnStyle,
                      minHeight: 38,
                      fontSize: 12,
                      background: '#123d2d',
                      borderColor: '#10b981',
                      color: '#6ee7b7',
                    }}
                    onClick={() => shareContractWhatsApp('monthly')}
                  >
                    🟢 واتساب العميل
                  </button>
                </div>
              </div>
            </section>

            {monthSummary && (
              <section
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
                  gap: 10,
                  marginBottom: 14,
                }}
              >
                <div style={{ ...panelStyle, padding: 13 }}>
                  <div style={{ fontSize: 11, color: '#93c5fd' }}>
                    💼 قيمة الإيجار / المستحق
                  </div>
                  <div
                    style={{
                      fontSize: 18,
                      fontWeight: 900,
                      color: '#ffffff',
                      marginTop: 6,
                    }}
                  >
                    {formatMoney(monthSummary.dueAmount)}
                  </div>
                  <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
                    الأساسي: {formatMoney(monthSummary.monthlyRent)}
                  </div>
                </div>

                <div style={{ ...panelStyle, padding: 13 }}>
                  <div style={{ fontSize: 11, color: '#6ee7b7' }}>
                    💵 المبلغ المستلم
                  </div>
                  <div
                    style={{
                      fontSize: 18,
                      fontWeight: 900,
                      color: '#6ee7b7',
                      marginTop: 6,
                    }}
                  >
                    {formatMoney(monthSummary.receivedAmount)}
                  </div>
                  <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
                    دفعات {formatPeriodArabic(selectedPeriod)}
                  </div>
                </div>

                <div style={{ ...panelStyle, padding: 13 }}>
                  <div style={{ fontSize: 11, color: '#fcd34d' }}>
                    ⏳ المتبقي
                  </div>
                  <div
                    style={{
                      fontSize: 18,
                      fontWeight: 900,
                      color:
                        monthSummary.remainingAmount > 0 ? '#fcd34d' : '#6ee7b7',
                      marginTop: 6,
                    }}
                  >
                    {formatMoney(monthSummary.remainingAmount)}
                  </div>
                  <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
                    رصيد الشهر المستحق
                  </div>
                </div>

                <div style={{ ...panelStyle, padding: 13 }}>
                  <div style={{ fontSize: 11, color: '#fda4af' }}>
                    🔧 المصاريف والسحوبات
                  </div>
                  <div
                    style={{
                      fontSize: 18,
                      fontWeight: 900,
                      color: '#fda4af',
                      marginTop: 6,
                    }}
                  >
                    {formatMoney(monthSummary.totalExpenses)}
                  </div>
                  <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
                    مصاريف {formatMoney(monthSummary.craneExpenses)} + سحوبات{' '}
                    {formatMoney(monthSummary.driverWithdrawals)}
                  </div>
                </div>

                <div style={{ ...panelStyle, padding: 13 }}>
                  <div style={{ fontSize: 11, color: '#60a5fa' }}>
                    📈 صافي الدخل
                  </div>
                  <div
                    style={{
                      fontSize: 18,
                      fontWeight: 900,
                      color: monthSummary.netIncome >= 0 ? '#60a5fa' : '#f87171',
                      marginTop: 6,
                    }}
                  >
                    {formatMoney(monthSummary.netIncome)}
                  </div>
                  <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
                    بعد خصم المصاريف والسحوبات
                  </div>
                </div>

                <div style={{ ...panelStyle, padding: 13 }}>
                  <div style={{ fontSize: 11, color: '#cbd5e1' }}>
                    ⚙️ أيام التشغيل والتوقف
                  </div>
                  <div
                    style={{
                      fontSize: 16,
                      fontWeight: 900,
                      marginTop: 6,
                      display: 'flex',
                      gap: 8,
                    }}
                  >
                    <span style={{ color: '#4ade80' }}>
                      ✅ {monthSummary.workedDays}
                    </span>
                    <span style={{ color: '#f87171' }}>
                      🛑 {monthSummary.stoppedDays}
                    </span>
                  </div>
                  <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>
                    من أصل {monthSummary.activeRangeDays} يوم في العقد
                  </div>
                </div>
              </section>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 7,
                marginBottom: 14,
              }}
            >
              {(
                [
                  ['calendar', '🗓️ تقويم التشغيل'],
                  ['payments', '💵 الدفعات'],
                  ['expenses', '🔧 المصاريف'],
                  ['multimonth', '📊 إجمالي الأشهر'],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  style={{
                    ...btnStyle,
                    fontSize: 12,
                    background: activeTab === tabKey ? '#2563eb' : '#0b2038',
                    borderColor: activeTab === tabKey ? '#93c5fd' : '#264363',
                    color: activeTab === tabKey ? '#ffffff' : '#cbd5e1',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeTab === 'calendar' && (
              <section style={panelStyle}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBottom: 12,
                  }}
                >
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16, color: '#93c5fd' }}>
                      سجل أيام التشغيل — {formatPeriodArabic(selectedPeriod)}
                    </h3>
                    <p style={{ margin: '4px 0 0', fontSize: 11, color: '#94a3b8' }}>
                      اضغط على أي يوم للتبديل السريع بين (اشتغل / متوقف)، أو اضغط
                      على «📝 السبب» لإضافة سبب التوقف وملاحظات.
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 10, fontSize: 12 }}>
                    <span style={{ color: '#4ade80', fontWeight: 800 }}>
                      ● اشتغل
                    </span>
                    <span style={{ color: '#f87171', fontWeight: 800 }}>
                      ● متوقف
                    </span>
                    <span style={{ color: '#64748b', fontWeight: 800 }}>
                      ● خارج العقد
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))',
                    gap: 8,
                  }}
                >
                  {calendarDays.map((day) => {
                    if (!day.inContractRange) {
                      return (
                        <div
                          key={day.dateStr}
                          style={{
                            padding: '10px 11px',
                            borderRadius: 12,
                            background: 'rgba(15, 23, 42, 0.45)',
                            border: '1px dashed #334155',
                            color: '#64748b',
                            fontSize: 12,
                          }}
                        >
                          <div style={{ fontWeight: 800 }}>
                            {day.fullArabicLabel}
                          </div>
                          <div style={{ fontSize: 10, marginTop: 4 }}>
                            خارج نطاق العقد
                          </div>
                        </div>
                      );
                    }

                    const isWorked = day.status === 'worked';
                    return (
                      <div
                        key={day.dateStr}
                        onClick={() => handleQuickToggleDay(day)}
                        style={{
                          padding: '10px 11px',
                          borderRadius: 12,
                          cursor: 'pointer',
                          background: isWorked
                            ? 'linear-gradient(145deg, rgba(20, 83, 45, 0.55), rgba(6, 46, 26, 0.7))'
                            : 'linear-gradient(145deg, rgba(127, 29, 29, 0.65), rgba(69, 10, 10, 0.78))',
                          border: isWorked
                            ? '1.5px solid #22c55e'
                            : '1.5px solid #ef4444',
                          transition: 'transform 0.12s ease',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <strong style={{ fontSize: 13, color: '#ffffff' }}>
                            {day.fullArabicLabel}
                          </strong>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 900,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: isWorked ? '#15803d' : '#b91c1c',
                              color: '#ffffff',
                            }}
                          >
                            {isWorked ? 'اشتغل' : 'متوقف'}
                          </span>
                        </div>

                        {day.reason && (
                          <div
                            style={{
                              fontSize: 11,
                              color: '#fecaca',
                              marginTop: 6,
                              fontWeight: 700,
                            }}
                          >
                            ⚠️ {day.reason}
                          </div>
                        )}
                        {day.note && (
                          <div
                            style={{
                              fontSize: 10,
                              color: '#e2e8f0',
                              marginTop: 2,
                            }}
                          >
                            {day.note}
                          </div>
                        )}

                        <div
                          style={{
                            marginTop: 8,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <span style={{ fontSize: 10, color: '#cbd5e1' }} dir="ltr">
                            {day.dateStr}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => openDayDetailsModal(day, e)}
                            style={{
                              background: 'rgba(15, 23, 42, 0.65)',
                              border: '1px solid rgba(255,255,255,0.25)',
                              color: '#f8fafc',
                              borderRadius: 8,
                              padding: '2px 7px',
                              fontSize: 10,
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            📝 السبب
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {activeTab === 'payments' && (
              <section style={panelStyle}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 16, color: '#6ee7b7' }}>
                    💵 الدفعات المستلمة
                  </h3>
                  <button
                    type="button"
                    disabled={pdfBusy}
                    style={{ ...btnStyle, minHeight: 36, fontSize: 12 }}
                    onClick={() => exportContractPdf('payments_expenses')}
                  >
                    📄 تصدير تقرير الدفعات PDF
                  </button>
                </div>

                <form
                  onSubmit={handleSavePayment}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                    gap: 9,
                    background: '#071525',
                    padding: 12,
                    borderRadius: 14,
                    border: '1px solid #1e3a5f',
                    marginBottom: 14,
                  }}
                >
                  <label style={{ fontSize: 12 }}>
                    تاريخ الدفعة
                    <input
                      type="date"
                      style={{ ...inputStyle, marginTop: 4, colorScheme: 'dark' }}
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    المبلغ (ر.س)
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      placeholder="0"
                      style={{ ...inputStyle, marginTop: 4 }}
                      value={payAmount}
                      onChange={(e) =>
                        setPayAmount(toEnglishDigits(e.target.value))
                      }
                    />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    طريقة الدفع
                    <select
                      style={{ ...inputStyle, marginTop: 4 }}
                      value={payMethod}
                      onChange={(e) =>
                        setPayMethod(e.target.value as 'cash' | 'transfer')
                      }
                    >
                      <option value="transfer">تحويل بنكي</option>
                      <option value="cash">نقدي</option>
                    </select>
                  </label>
                  <label style={{ fontSize: 12 }}>
                    رقم مرجع التحويل
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="اختياري"
                      style={{ ...inputStyle, marginTop: 4 }}
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: 12, gridColumn: '1 / -1' }}>
                    ملاحظات
                    <input
                      type="text"
                      placeholder="دفعة من إيجار الشهر..."
                      style={{ ...inputStyle, marginTop: 4 }}
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                    />
                  </label>
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      display: 'flex',
                      gap: 8,
                    }}
                  >
                    <button type="submit" style={{ ...primaryBtn, flex: 1 }}>
                      {editingPaymentId
                        ? '💾 حفظ تعديل الدفعة'
                        : '+ تسجيل دفعة مستلمة'}
                    </button>
                    {editingPaymentId && (
                      <button
                        type="button"
                        style={btnStyle}
                        onClick={() => {
                          setEditingPaymentId(null);
                          setPayAmount('');
                          setPayRef('');
                          setPayNotes('');
                        }}
                      >
                        إلغاء
                      </button>
                    )}
                  </div>
                </form>

                <div style={{ display: 'grid', gap: 8 }}>
                  {(activeContract.payments || []).length === 0 ? (
                    <p style={{ fontSize: 13, color: '#94a3b8' }}>
                      لا توجد دفعات مسجلة لهذا العقد بعد.
                    </p>
                  ) : (
                    activeContract.payments.map((p) => (
                      <div
                        key={p.id}
                        style={{
                          background: '#08182b',
                          border: '1px solid #234263',
                          borderRadius: 12,
                          padding: 12,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div>
                          <strong style={{ fontSize: 15, color: '#6ee7b7' }}>
                            {formatMoney(p.amount)}
                          </strong>{' '}
                          <span style={{ fontSize: 12, color: '#93c5fd' }}>
                            ({p.method === 'transfer' ? 'تحويل بنكي' : 'نقدي'})
                          </span>
                          <div
                            style={{
                              fontSize: 12,
                              color: '#cbd5e1',
                              marginTop: 4,
                            }}
                          >
                            📅 <span dir="ltr">{p.date}</span> (
                            {formatPeriodArabic(p.period)})
                            {p.reference ? ` • مرجع: ${p.reference}` : ''}
                          </div>
                          {p.notes && (
                            <div
                              style={{
                                fontSize: 11,
                                color: '#94a3b8',
                                marginTop: 2,
                              }}
                            >
                              {p.notes}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            style={{
                              ...btnStyle,
                              minHeight: 34,
                              padding: '5px 10px',
                              fontSize: 11,
                            }}
                            onClick={() => {
                              setEditingPaymentId(p.id);
                              setPayDate(p.date);
                              setPayAmount(String(p.amount));
                              setPayMethod(p.method);
                              setPayRef(p.reference || '');
                              setPayNotes(p.notes || '');
                            }}
                          >
                            ✏️ تعديل
                          </button>
                          <button
                            type="button"
                            style={{
                              ...btnStyle,
                              minHeight: 34,
                              padding: '5px 10px',
                              fontSize: 11,
                              borderColor: '#b91c1c',
                              color: '#fca5a5',
                            }}
                            onClick={() => handleDeletePayment(p.id)}
                          >
                            🗑️ حذف
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}

            {activeTab === 'expenses' && (
              <section style={panelStyle}>
                <h3 style={{ margin: '0 0 12px', fontSize: 16, color: '#fda4af' }}>
                  🔧 مصاريف الكرين وسحوبات السائق
                </h3>

                <form
                  onSubmit={handleSaveExpense}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                    gap: 9,
                    background: '#071525',
                    padding: 12,
                    borderRadius: 14,
                    border: '1px solid #1e3a5f',
                    marginBottom: 14,
                  }}
                >
                  <label style={{ fontSize: 12 }}>
                    التاريخ
                    <input
                      type="date"
                      style={{ ...inputStyle, marginTop: 4, colorScheme: 'dark' }}
                      value={expDate}
                      onChange={(e) => setExpDate(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    النوع
                    <select
                      style={{ ...inputStyle, marginTop: 4 }}
                      value={expKind}
                      onChange={(e) =>
                        setExpKind(
                          e.target.value as 'crane_expense' | 'driver_withdrawal'
                        )
                      }
                    >
                      <option value="crane_expense">مصروف خاص بالكرين</option>
                      <option value="driver_withdrawal">سحب / سلفة سائق</option>
                    </select>
                  </label>
                  <label style={{ fontSize: 12 }}>
                    البيان
                    <input
                      type="text"
                      placeholder="ديزل / صيانة / سلفة سائق"
                      style={{ ...inputStyle, marginTop: 4 }}
                      value={expTitle}
                      onChange={(e) => setExpTitle(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    المبلغ (ر.س)
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      placeholder="0"
                      style={{ ...inputStyle, marginTop: 4 }}
                      value={expAmount}
                      onChange={(e) =>
                        setExpAmount(toEnglishDigits(e.target.value))
                      }
                    />
                  </label>
                  <label style={{ fontSize: 12, gridColumn: '1 / -1' }}>
                    ملاحظات
                    <input
                      type="text"
                      placeholder="اختياري"
                      style={{ ...inputStyle, marginTop: 4 }}
                      value={expNotes}
                      onChange={(e) => setExpNotes(e.target.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    style={{ ...primaryBtn, gridColumn: '1 / -1' }}
                  >
                    + إضافة إلى سجل المصاريف والسحوبات
                  </button>
                </form>

                <div style={{ display: 'grid', gap: 8 }}>
                  {(activeContract.expenses || []).length === 0 ? (
                    <p style={{ fontSize: 13, color: '#94a3b8' }}>
                      لا توجد مصاريف أو سحوبات مسجلة لهذا العقد.
                    </p>
                  ) : (
                    activeContract.expenses.map((ex) => (
                      <div
                        key={ex.id}
                        style={{
                          background: '#08182b',
                          border: '1px solid #234263',
                          borderRadius: 12,
                          padding: 12,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                        }}
                      >
                        <div>
                          <strong style={{ fontSize: 14, color: '#fda4af' }}>
                            {ex.title}
                          </strong>{' '}
                          <span style={{ fontSize: 11, color: '#93c5fd' }}>
                            (
                            {ex.kind === 'crane_expense'
                              ? 'مصروف كرين'
                              : 'سحب سائق'}
                            )
                          </span>
                          <div
                            style={{
                              fontSize: 12,
                              color: '#cbd5e1',
                              marginTop: 4,
                            }}
                          >
                            📅 <span dir="ltr">{ex.date}</span> •{' '}
                            <strong>{formatMoney(ex.amount)}</strong>
                          </div>
                          {ex.notes && (
                            <div style={{ fontSize: 11, color: '#94a3b8' }}>
                              {ex.notes}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          style={{
                            ...btnStyle,
                            minHeight: 34,
                            padding: '5px 10px',
                            fontSize: 11,
                            borderColor: '#b91c1c',
                            color: '#fca5a5',
                          }}
                          onClick={() => handleDeleteExpense(ex.id)}
                        >
                          🗑️ حذف
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}

            {activeTab === 'multimonth' && multiMonthSummary && (
              <section style={panelStyle}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16, color: '#60a5fa' }}>
                      📊 إجمالي العقد لعدة أشهر ({multiMonthSummary.monthsCount}{' '}
                      أشهر)
                    </h3>
                    <p style={{ margin: '4px 0 0', fontSize: 11, color: '#94a3b8' }}>
                      تجميع تلقائي لكل شهر من بداية العقد وحتى نهايته
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={pdfBusy}
                      style={{ ...btnStyle, minHeight: 36, fontSize: 12 }}
                      onClick={() => exportContractPdf('multi_month')}
                    >
                      📄 تصدير PDF شامل
                    </button>
                    <button
                      type="button"
                      style={{
                        ...btnStyle,
                        minHeight: 36,
                        fontSize: 12,
                        background: '#123d2d',
                        color: '#6ee7b7',
                      }}
                      onClick={() => shareContractWhatsApp('multimonth')}
                    >
                      🟢 مشاركة واتساب
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                    gap: 9,
                    marginBottom: 14,
                  }}
                >
                  <div style={{ background: '#08182b', padding: 11, borderRadius: 12 }}>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>إجمالي المستحق</div>
                    <strong style={{ fontSize: 16 }}>{formatMoney(multiMonthSummary.totalDue)}</strong>
                  </div>
                  <div style={{ background: '#08182b', padding: 11, borderRadius: 12 }}>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>إجمالي المستلم</div>
                    <strong style={{ fontSize: 16, color: '#6ee7b7' }}>{formatMoney(multiMonthSummary.totalReceived)}</strong>
                  </div>
                  <div style={{ background: '#08182b', padding: 11, borderRadius: 12 }}>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>المتبقي الإجمالي</div>
                    <strong style={{ fontSize: 16, color: '#fcd34d' }}>{formatMoney(multiMonthSummary.totalRemaining)}</strong>
                  </div>
                  <div style={{ background: '#08182b', padding: 11, borderRadius: 12 }}>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>صافي الدخل الكلي</div>
                    <strong style={{ fontSize: 16, color: '#60a5fa' }}>{formatMoney(multiMonthSummary.totalNetIncome)}</strong>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: 12,
                      textAlign: 'center',
                    }}
                  >
                    <thead>
                      <tr style={{ background: '#08182c', color: '#93c5fd' }}>
                        <th style={{ padding: 9, border: '1px solid #234263' }}>الشهر</th>
                        <th style={{ padding: 9, border: '1px solid #234263' }}>تشغيل</th>
                        <th style={{ padding: 9, border: '1px solid #234263' }}>توقف</th>
                        <th style={{ padding: 9, border: '1px solid #234263' }}>المستحق</th>
                        <th style={{ padding: 9, border: '1px solid #234263' }}>المستلم</th>
                        <th style={{ padding: 9, border: '1px solid #234263' }}>المتبقي</th>
                        <th style={{ padding: 9, border: '1px solid #234263' }}>المصاريف</th>
                        <th style={{ padding: 9, border: '1px solid #234263' }}>الصافي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {multiMonthSummary.breakdown.map((b) => (
                        <tr key={b.period}>
                          <td style={{ padding: 8, border: '1px solid #1e3a5f', fontWeight: 800 }}>
                            {formatPeriodArabic(b.period)}
                          </td>
                          <td style={{ padding: 8, border: '1px solid #1e3a5f', color: '#4ade80' }}>
                            {b.workedDays}
                          </td>
                          <td style={{ padding: 8, border: '1px solid #1e3a5f', color: '#f87171' }}>
                            {b.stoppedDays}
                          </td>
                          <td style={{ padding: 8, border: '1px solid #1e3a5f' }}>
                            {formatMoney(b.dueAmount)}
                          </td>
                          <td style={{ padding: 8, border: '1px solid #1e3a5f', color: '#6ee7b7' }}>
                            {formatMoney(b.receivedAmount)}
                          </td>
                          <td style={{ padding: 8, border: '1px solid #1e3a5f', color: '#fcd34d' }}>
                            {formatMoney(b.remainingAmount)}
                          </td>
                          <td style={{ padding: 8, border: '1px solid #1e3a5f', color: '#fda4af' }}>
                            {formatMoney(b.totalExpenses)}
                          </td>
                          <td style={{ padding: 8, border: '1px solid #1e3a5f', fontWeight: 900, color: '#60a5fa' }}>
                            {formatMoney(b.netIncome)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {/* نافذة إضافة / تعديل عقد */}
      {contractModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10030,
            background: 'rgba(2, 8, 18, 0.88)',
            overflowY: 'auto',
            padding: '18px 10px',
          }}
        >
          <form
            onSubmit={handleSaveContract}
            style={{
              ...panelStyle,
              maxWidth: 620,
              margin: '0 auto',
              border: '2px solid #3b82f6',
              background: '#0a1d33',
              paddingBottom: 95,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 14,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 19, color: '#60a5fa' }}>
                {editingContractId ? '✏️ تعديل عقد تأجير' : '+ إضافة عقد تأجير جديد'}
              </h2>
              <button
                type="button"
                style={{ ...btnStyle, minHeight: 36 }}
                onClick={() => setContractModalOpen(false)}
              >
                ✕
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 10,
              }}
            >
              {/* زر استيراد العميل أو المؤسسة ورقم الجوال من جهات الاتصال */}
              <div style={{ gridColumn: '1 / -1' }}>
                <button
                  type="button"
                  disabled={pickingContact}
                  onClick={() => void handlePickCompanyContact()}
                  style={{
                    ...btnStyle,
                    width: '100%',
                    background: 'linear-gradient(135deg, #163d63, #0f2944)',
                    borderColor: '#60a5fa',
                    color: '#93c5fd',
                    fontSize: 13,
                  }}
                >
                  {pickingContact
                    ? 'جاري فتح جهات الاتصال...'
                    : '📱 اختيار اسم العميل / المؤسسة ورقم الجوال من جهات الاتصال'}
                </button>
              </div>

              <label style={{ fontSize: 12 }}>
                اسم العميل أو المؤسسة *
                <input
                  list="bakr-clients-list"
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={companyName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCompanyName(val);
                    const found = registeredClients.find((c) => c.name === val);
                    if (found?.phone && !companyPhone) setCompanyPhone(found.phone);
                  }}
                  placeholder="اسم العميل أو المؤسسة"
                />
                <datalist id="bakr-clients-list">
                  {registeredClients.map((c) => (
                    <option key={c.name} value={c.name} />
                  ))}
                </datalist>
              </label>

              <label style={{ fontSize: 12 }}>
                رقم الجوال (لواتساب)
                <input
                  type="tel"
                  dir="ltr"
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={companyPhone}
                  onChange={(e) => setCompanyPhone(e.target.value)}
                  placeholder="05xxxxxxxx"
                />
              </label>

              {/* اختيار الكرين تلقائياً من المعدات المسجلة */}
              {registeredEquipments.length > 0 && (
                <label style={{ fontSize: 12, gridColumn: '1 / -1' }}>
                  اختر الكرين (يتعبأ الاسم والنوع والحمولة تلقائياً) *
                  <select
                    style={{ ...inputStyle, marginTop: 4, borderColor: '#3b82f6' }}
                    value={equipmentId}
                    onChange={(e) => handleSelectEquipment(e.target.value)}
                  >
                    {registeredEquipments.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.name} {eq.capacity ? `(${eq.capacity})` : ''}
                      </option>
                    ))}
                    <option value="">+ إدخال اسم كرين جديد يدوياً</option>
                  </select>
                </label>
              )}

              <label style={{ fontSize: 12 }}>
                اسم الكرين / المعدة *
                <input
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={equipmentName}
                  onChange={(e) => setEquipmentName(e.target.value)}
                  placeholder="يتعبأ تلقائياً أو اكتب اسم الكرين"
                />
              </label>

              <label style={{ fontSize: 12 }}>
                نوع الكرين
                <input
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={equipmentType}
                  onChange={(e) => setEquipmentType(e.target.value)}
                  placeholder="كرين متحرك / بوم ترك"
                />
              </label>

              <label style={{ fontSize: 12 }}>
                الحمولة
                <input
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  placeholder="25 طن / 50 طن"
                />
              </label>

              <label style={{ fontSize: 12 }}>
                المشغل / السائق
                <select
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={driverId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setDriverId(id);
                    const found = driversList.find((d) => String(d.id) === id);
                    setDriverName(found ? found.name : '');
                  }}
                >
                  <option value="">-- اختر السائق (اختياري) --</option>
                  {driversList.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {d.name} {d.equipment ? `(${d.equipment})` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ fontSize: 12 }}>
                اسم المشروع
                <input
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="اسم المشروع"
                />
              </label>

              <label style={{ fontSize: 12 }}>
                موقع العمل
                <input
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={workLocation}
                  onChange={(e) => setWorkLocation(e.target.value)}
                  placeholder="خميس مشيط / أبها"
                />
              </label>

              <label style={{ fontSize: 12 }}>
                تاريخ بداية تشغيل الكرين *
                <input
                  type="date"
                  style={{ ...inputStyle, marginTop: 4, colorScheme: 'dark' }}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </label>

              <label style={{ fontSize: 12 }}>
                تاريخ نهاية العقد (اتركه فارغاً للمستمر)
                <input
                  type="date"
                  style={{ ...inputStyle, marginTop: 4, colorScheme: 'dark' }}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </label>

              <label style={{ fontSize: 12 }}>
                قيمة الإيجار الشهري (ر.س) *
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={monthlyRent}
                  onChange={(e) =>
                    setMonthlyRent(toEnglishDigits(e.target.value))
                  }
                  placeholder="15000"
                />
              </label>

              <label style={{ fontSize: 12 }}>
                طريقة احتساب الإيجار *
                <select
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={billingMode}
                  onChange={(e) =>
                    setBillingMode(e.target.value as BillingMode)
                  }
                >
                  <option value="fixed">
                    1. إيجار شهري ثابت (لا يتأثر بأيام التوقف)
                  </option>
                  <option value="prorated">
                    2. إيجار يحسب حسب أيام التشغيل الفعلية
                  </option>
                </select>
              </label>

              <label style={{ fontSize: 12 }}>
                حالة العقد
                <select
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ContractStatus)}
                >
                  <option value="active">نشط</option>
                  <option value="paused">متوقف</option>
                  <option value="completed">مكتمل</option>
                </select>
              </label>

              <label style={{ fontSize: 12, gridColumn: '1 / -1' }}>
                ملاحظات العقد
                <textarea
                  rows={2}
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={contractNotes}
                  onChange={(e) => setContractNotes(e.target.value)}
                />
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button type="submit" style={{ ...primaryBtn, flex: 1 }}>
                💾 حفظ العقد وتوليد أيام التشغيل
              </button>
              <button
                type="button"
                style={btnStyle}
                onClick={() => setContractModalOpen(false)}
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {editingDay && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10040,
            background: 'rgba(2, 8, 18, 0.88)',
            display: 'grid',
            placeItems: 'center',
            padding: 14,
          }}
        >
          <div
            style={{
              ...panelStyle,
              width: '100%',
              maxWidth: 420,
              border: '2px solid #3b82f6',
              background: '#0a1d33',
            }}
          >
            <h3 style={{ margin: '0 0 6px', fontSize: 17, color: '#60a5fa' }}>
              📅 {editingDay.fullArabicLabel}
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: '#94a3b8' }} dir="ltr">
              {editingDay.dateStr}
            </p>

            <label style={{ display: 'block', fontSize: 12, marginBottom: 10 }}>
              سبب التوقف (في حال التوقف)
              <input
                style={{ ...inputStyle, marginTop: 4 }}
                value={dayReason}
                onChange={(e) => setDayReason(e.target.value)}
                placeholder="مثال: صيانة دورية / أحوال جوية / إجازة موقع"
              />
            </label>

            <label style={{ display: 'block', fontSize: 12, marginBottom: 14 }}>
              ملاحظات إضافية
              <textarea
                rows={2}
                style={{ ...inputStyle, marginTop: 4 }}
                value={dayNote}
                onChange={(e) => setDayNote(e.target.value)}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                style={{
                  ...btnStyle,
                  background: '#15803d',
                  borderColor: '#22c55e',
                  color: '#ffffff',
                }}
                onClick={() => saveDayDetails('worked')}
              >
                ✅ اعتماد: اشتغل
              </button>
              <button
                type="button"
                style={{
                  ...btnStyle,
                  background: '#b91c1c',
                  borderColor: '#ef4444',
                  color: '#ffffff',
                }}
                onClick={() => saveDayDetails('stopped')}
              >
                🛑 اعتماد: متوقف
              </button>
            </div>
            <button
              type="button"
              style={{ ...btnStyle, width: '100%', marginTop: 8 }}
              onClick={() => setEditingDay(null)}
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {extendModalOpen && activeContract && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10040,
            background: 'rgba(2, 8, 18, 0.88)',
            display: 'grid',
            placeItems: 'center',
            padding: 14,
          }}
        >
          <form
            onSubmit={handleExtendContract}
            style={{
              ...panelStyle,
              width: '100%',
              maxWidth: 400,
              border: '2px solid #3b82f6',
              background: '#0a1d33',
            }}
          >
            <h3 style={{ margin: '0 0 10px', fontSize: 17, color: '#60a5fa' }}>
              ⏳ تمديد مدة العقد
            </h3>
            <label style={{ display: 'block', fontSize: 12, marginBottom: 14 }}>
              تاريخ نهاية العقد الجديد
              <input
                type="date"
                style={{ ...inputStyle, marginTop: 6, colorScheme: 'dark' }}
                value={newEndDate}
                onChange={(e) => setNewEndDate(e.target.value)}
              />
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" style={{ ...primaryBtn, flex: 1 }}>
                حفظ التمديد
              </button>
              <button
                type="button"
                style={btnStyle}
                onClick={() => setExtendModalOpen(false)}
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      <BakrBottomNav />
    </div>
  );
}
