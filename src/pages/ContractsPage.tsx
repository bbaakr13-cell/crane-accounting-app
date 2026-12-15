import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import { BakrBottomNav } from '@/components/layout/BakrBottomNav';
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
  saveContracts,
  saveContractsAsync,
  shiftPeriod,
} from '@/lib/contractsStore';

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
  const [plateNumber, setPlateNumber] = useState('');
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

  const registeredEquipments = useMemo(() => readRegisteredEquipments(), []);
  const registeredClients = useMemo(() => readRegisteredClients(), []);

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
