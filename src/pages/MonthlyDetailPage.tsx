import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Download,
  Share2,
  MessageCircle,
  Lock,
  Unlock,
  Camera,
  ImagePlus,
  FileText,
  X,
  Check,
  Trash2,
  Plus,
  Loader2,
} from 'lucide-react';
import jsPDF from 'jspdf';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AppLayout } from '@/components/layout/AppLayout';
import { fetchEquipment, type Equipment } from '@/lib/equipment';
import { loadExpenseRecords } from '@/lib/driverExpenseStore';
import { deleteAppState, readAppState, writeAppState } from '@/lib/appStateStore';

type DayRow = {
  day: number;
  workType: string;
  tripType: string;
  tripPrice: number;
  expenseType: string;
  expenseAmount: number;
  notes: string;
};

type ExternalExpenseRecord = {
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

type LinkedTripRecord = {
  id: string;
  mode: 'trip' | 'daily';
  equipmentId: string;
  equipmentName: string;
  client: string;
  date: string;
  site: string;
  description: string;
  price: number;
  paid: number;
  expenseType: string;
  expenseAmount: number;
  notes: string;
  createdAt: string;
};

const TRIPS_STORAGE_KEY = 'bakr_pro_trips_daily_entries_v1';

function readLinkedTrips(): LinkedTripRecord[] {
  try {
    const source = JSON.parse(localStorage.getItem(TRIPS_STORAGE_KEY) || '[]');
    return Array.isArray(source) ? source : [];
  } catch (error) {
    console.warn('MONTHLY TRIPS READ ERROR:', error);
    return [];
  }
}

function alreadyInMonthlyRow(row: DayRow | undefined, trip: LinkedTripRecord): boolean {
  return Boolean(row?.notes?.includes(`[BAKR:${trip.id}]`));
}

type MonthLockRecord = {
  locked: boolean;
  lockedAt: string;
  rows: DayRow[];
  externalExpenses: ExternalExpenseRecord[];
  linkedTrips?: LinkedTripRecord[];
};

const HACEN_FONT_NAME = 'HacenEgypt';
const PUBLIC_BASE = import.meta.env.BASE_URL || '/';
const HACEN_FONT_URL = `${PUBLIC_BASE}hacen-egypt.ttf`;
const MONTHLY_HEADER_URL = `${PUBLIC_BASE}monthly-header.png`;

const PDF_WIDTH = 794;
const PDF_HEIGHT = 1123;
const PDF_SCALE = 4;

const monthNames = [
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

function normalizeArabicNumbers(value: string) {
  return value
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/٬/g, '')
    .replace(/,/g, '');
}

function formatEquipmentName(value: string) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/كرين\s*(\d+)/g, 'كرين $1')
    .replace(/(\d+)\s*طن/g, '$1 طن')
    .replace(/طن([^\s])/g, 'طن $1')
    .trim();
}

function getDateParts(value: string) {
  const p = String(value || '').split('-');
  if (p.length < 3) return null;
  const year = Number(p[0]);
  const month = Number(p[1]);
  const day = Number(p[2]);
  if (![year, month, day].every(Number.isFinite)) return null;
  return { year, month, day };
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`تعذر تحميل الصورة: ${src}`));
    img.src = src;
  });
}

async function compressImage(
  file: File,
  maxSize = 1800,
  quality = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('تعذر فتح الصورة'));
      image.onload = () => {
        let width = image.width;
        let height = image.height;
        if (width > maxSize || height > maxSize) {
          const ratio = Math.min(maxSize / width, maxSize / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة'));
          return;
        }
        ctx.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

export function MonthlyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const now = new Date();

  const [equipmentList, setEquipmentList] = useState<Equipment[]>([]);
  const [equipmentId, setEquipmentId] = useState(id || '');
  const [equipmentLoading, setEquipmentLoading] = useState(true);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [creatingPdf, setCreatingPdf] = useState(false);
  const [externalExpenses, setExternalExpenses] = useState<ExternalExpenseRecord[]>([]);
  const [linkedTrips, setLinkedTrips] = useState<LinkedTripRecord[]>(readLinkedTrips);
  const [rowsLoaded, setRowsLoaded] = useState(false);
  const [monthLock, setMonthLock] = useState<MonthLockRecord | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  const [importFileType, setImportFileType] = useState<'image' | 'pdf' | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState('');
  const [importing, setImporting] = useState(false);
  const [importRows, setImportRows] = useState<DayRow[]>([]);
  const [importError, setImportError] = useState('');

  useEffect(() => {
    let alive = true;
    setEquipmentLoading(true);
    const equipmentTimeout = new Promise<Equipment[]>(resolve => {
      window.setTimeout(() => resolve([]), 5000);
    });

    Promise.race([fetchEquipment(), equipmentTimeout])
      .then(list => {
        if (!alive) return;
        const safe = Array.isArray(list) ? list : [];
        setEquipmentList(safe);
        setEquipmentId(current => {
          if (id && safe.some(x => String(x.id) === String(id))) return String(id);
          if (safe.some(x => String(x.id) === String(current))) return current;
          return safe.length ? String(safe[0].id) : (id || current || '');
        });
      })
      .catch(error => {
        console.error('EQUIPMENT LOAD ERROR:', error);
        if (alive) setEquipmentList([]);
      })
      .finally(() => {
        if (alive) setEquipmentLoading(false);
      });

    return () => { alive = false; };
  }, [id]);

  const selectedEquipment = useMemo(
    () => equipmentList.find(x => String(x.id) === String(equipmentId)) || null,
    [equipmentList, equipmentId]
  );

  const displayEquipmentName = formatEquipmentName(
    selectedEquipment?.name || 'لا توجد معدة محددة'
  );

  const daysInMonth = useMemo(
    () => new Date(year, month + 1, 0).getDate(),
    [year, month]
  );

  const storageKey = equipmentId
    ? `monthly-ledger-v3-${equipmentId}-${year}-${month}`
    : `monthly-ledger-v3-no-equipment-${year}-${month}`;

  const monthLockKey = equipmentId
    ? `monthly-ledger-lock-v1-${equipmentId}-${year}-${month}`
    : `monthly-ledger-lock-v1-no-equipment-${year}-${month}`;

  const isMonthLocked = Boolean(monthLock?.locked);

  const emptyRows = () =>
    Array.from({ length: daysInMonth }, (_, i): DayRow => ({
      day: i + 1,
      workType: '',
      tripType: '',
      tripPrice: 0,
      expenseType: '',
      expenseAmount: 0,
      notes: '',
    }));

  const [rows, setRows] = useState<DayRow[]>(emptyRows());

  // قراءة الشهر وحالة التقفيل من IndexedDB (مع ترحيل تلقائي من localStorage)
  useEffect(() => {
    let alive = true;
    setRowsLoaded(false);

    void (async () => {
      try {
        if (!equipmentId) {
          if (alive) {
            setMonthLock(null);
            setRows(emptyRows());
            setRowsLoaded(true);
          }
          return;
        }

        const frozen = await readAppState<MonthLockRecord | null>(monthLockKey, null);
        const activeLock = frozen?.locked ? frozen : null;

        let saved: DayRow[] = [];
        if (activeLock && Array.isArray(activeLock.rows)) {
          saved = activeLock.rows;
        } else {
          const loadedRows = await readAppState<DayRow[]>(storageKey, []);
          saved = Array.isArray(loadedRows) ? loadedRows : [];
        }

        if (!alive) return;
        setMonthLock(activeLock);
        setRows(
          emptyRows().map(r => ({
            ...r,
            ...(saved.find(x => x.day === r.day) || {}),
          }))
        );
      } catch (e) {
        console.error('MONTHLY READ ERROR:', e);
        if (alive) {
          setMonthLock(null);
          setRows(emptyRows());
        }
      } finally {
        if (alive) setRowsLoaded(true);
      }
    })();

    return () => { alive = false; };
  }, [equipmentId, year, month, daysInMonth, storageKey, monthLockKey]);

  // حفظ الشهر في IndexedDB
  useEffect(() => {
    if (!equipmentId || !rowsLoaded || isMonthLocked) {
      return;
    }

    const timer = window.setTimeout(() => {
      void writeAppState(storageKey, rows).catch(e => {
        console.error('MONTHLY SAVE ERROR:', e);
      });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [rows, storageKey, equipmentId, rowsLoaded, isMonthLocked]);

  // قراءة المصروفات المرتبطة من قاعدة IndexedDB الموحدة
  const loadExternalExpenses = () => {
    void loadExpenseRecords<ExternalExpenseRecord>(false)
      .then(snap => {
        setExternalExpenses(Array.isArray(snap.rows) ? snap.rows : []);
      })
      .catch(() => {
        setExternalExpenses([]);
      });
  };

  useEffect(() => {
    const reloadLinked = () => {
      loadExternalExpenses();
      setLinkedTrips(readLinkedTrips());
    };
    reloadLinked();

    const focus = () => reloadLinked();
    const updated = () => reloadLinked();
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === TRIPS_STORAGE_KEY) {
        reloadLinked();
      }
    };

    window.addEventListener('focus', focus);
    window.addEventListener('storage', storage);
    window.addEventListener('driver-equipment-expenses-updated', updated);
    window.addEventListener('bakr-trips-updated', updated);

    return () => {
      window.removeEventListener('focus', focus);
      window.removeEventListener('storage', storage);
      window.removeEventListener('driver-equipment-expenses-updated', updated);
      window.removeEventListener('bakr-trips-updated', updated);
    };
  }, []);

  const linkedTripsByDay = useMemo(() => {
    const byDay = new Map<number, LinkedTripRecord[]>();
    const source = isMonthLocked ? (monthLock?.linkedTrips || []) : linkedTrips;
    if (!equipmentId) return byDay;
    for (const trip of source) {
      if (String(trip.equipmentId) !== String(equipmentId)) continue;
      const date = getDateParts(trip.date);
      if (!date || date.year !== year || date.month !== month + 1 || date.day < 1 || date.day > daysInMonth) continue;
      const list = byDay.get(date.day) || [];
      if (!list.some(existing => String(existing.id) === String(trip.id))) list.push(trip);
      byDay.set(date.day, list);
    }
    return byDay;
  }, [linkedTrips, equipmentId, year, month, daysInMonth, isMonthLocked, monthLock]);

  const missingTripByDay = useMemo(() => {
    const byDay = new Map<number, LinkedTripRecord[]>();
    linkedTripsByDay.forEach((list, day) => {
      const row = rows.find(item => item.day === day);
      byDay.set(day, list.filter(trip => !alreadyInMonthlyRow(row, trip)));
    });
    return byDay;
  }, [linkedTripsByDay, rows]);

  const extraTripIncome = (day: number) => (missingTripByDay.get(day) || [])
    .reduce((sum, trip) => sum + (Number(trip.price) || 0), 0);
  const extraTripExpense = (day: number) => (missingTripByDay.get(day) || [])
    .reduce((sum, trip) => sum + (Number(trip.expenseAmount) || 0), 0);

  const externalByDay = useMemo(() => {
    const map = new Map<number, ExternalExpenseRecord[]>();
    if (!equipmentId) return map;

    const sourceExpenses =
      isMonthLocked && monthLock
        ? monthLock.externalExpenses
        : externalExpenses;

    sourceExpenses.forEach(expense => {
      if (String(expense.equipmentId || '') !== String(equipmentId)) return;
      if (expense.affectsDriverBalance === true || expense.category === 'سلفة / سحب') return;

      const d = getDateParts(expense.date);
      if (!d || d.year !== year || d.month !== month + 1) return;

      const arr = map.get(d.day) || [];
      arr.push(expense);
      map.set(d.day, arr);
    });

    return map;
  }, [externalExpenses, equipmentId, year, month, isMonthLocked, monthLock]);

  const linkedTotal = (day: number) =>
    (externalByDay.get(day) || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);

  const linkedCategories = (day: number) =>
    Array.from(
      new Set(
        (externalByDay.get(day) || [])
          .map(x => x.category)
          .filter(Boolean)
      )
    ).join(' + ');

  const updateText = (
    day: number,
    field: 'workType' | 'tripType' | 'expenseType' | 'notes',
    value: string
  ) => {
    if (isMonthLocked) return;
    setRows(old =>
      old.map(r => (r.day === day ? { ...r, [field]: value } : r))
    );
  };

  const updateNumber = (
    day: number,
    field: 'tripPrice' | 'expenseAmount',
    value: string
  ) => {
    if (isMonthLocked) return;
    const valueNumber = Number(normalizeArabicNumbers(value));
    setRows(old =>
      old.map(r =>
        r.day === day
          ? { ...r, [field]: Number.isFinite(valueNumber) ? valueNumber : 0 }
          : r
      )
    );
  };

  const totals = useMemo(
    () =>
      rows.reduce(
        (s, r) => {
          const linked = linkedTotal(r.day);
          const hasWork =
            r.workType.trim() ||
            r.tripType.trim() ||
            r.tripPrice > 0 ||
            r.expenseType.trim() ||
            r.expenseAmount > 0 ||
            r.notes.trim() ||
            linked > 0 ||
            (linkedTripsByDay.get(r.day) || []).length > 0;

          if (hasWork) s.registeredDays++;

          const dayTrips = linkedTripsByDay.get(r.day) || [];
          const unlinkedTrips = missingTripByDay.get(r.day) || [];
          s.trips += dayTrips.length > 0
            ? dayTrips.length
            : (r.tripType.trim() || r.tripPrice > 0 ? 1 : 0);

          s.income += unlinkedTrips.reduce((sum, trip) => sum + (Number(trip.price) || 0), 0);
          s.manualExpense += unlinkedTrips.reduce((sum, trip) => sum + (Number(trip.expenseAmount) || 0), 0);

          s.income += Number(r.tripPrice) || 0;
          s.manualExpense += Number(r.expenseAmount) || 0;
          s.linkedExpense += linked;

          return s;
        },
        {
          trips: 0,
          income: 0,
          manualExpense: 0,
          linkedExpense: 0,
          registeredDays: 0,
        }
      ),
    [rows, externalByDay, linkedTripsByDay, missingTripByDay]
  );

  const totalExpense = totals.manualExpense + totals.linkedExpense;
  const net = totals.income - totalExpense;

  function clearImport() {
    if (importPreview) URL.revokeObjectURL(importPreview);
    setImportFile(null);
    setImportFileType(null);
    setImportPreview('');
    setImportRows([]);
    setImportError('');
    setImportOpen(false);
  }

  function handleImportFile(file?: File) {
    if (!file) return;
    if (isMonthLocked) {
      alert('الشهر مقفل. افتح الشهر للتعديل أولاً.');
      return;
    }
    const isImage = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isImage && !isPdf) {
      alert('اختر صورة أو ملف PDF فقط');
      return;
    }
    if (importPreview) URL.revokeObjectURL(importPreview);
    setImportFile(file);
    setImportFileType(isPdf ? 'pdf' : 'image');
    setImportPreview(isImage ? URL.createObjectURL(file) : '');
    setImportRows([]);
    setImportError('');
    setImportOpen(true);
  }

  async function analyzeMonthlyImage() {
    if (!importFile) {
      setImportError('اختر صورة أو ملف PDF أولاً');
      return;
    }
    if (isMonthLocked) {
      alert('افتح الشهر للتعديل أولاً');
      return;
    }

    try {
      setImporting(true);
      setImportError('');

      const isPdf = importFileType === 'pdf';
      const fileDataUrl = isPdf
        ? await fileToDataUrl(importFile)
        : await compressImage(importFile);

      const response = await fetch(
        'https://crane-accounting-app.onrender.com/api/monthly-image-import',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: isPdf ? undefined : fileDataUrl,
            pdfDataUrl: isPdf ? fileDataUrl : undefined,
            fileName: importFile.name,
            year,
            month: month + 1,
            daysInMonth,
            equipmentName: displayEquipmentName,
          }),
        }
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.error || (isPdf ? 'تعذر تحليل ملف PDF' : 'تعذر تحليل الصورة')
        );
      }

      const source = Array.isArray(data?.rows)
        ? data.rows
        : Array.isArray(data?.data?.rows)
          ? data.data.rows
          : Array.isArray(data?.data)
            ? data.data
            : [];

      const parsedRows: DayRow[] = source
        .map((r: any): DayRow | null => {
          const parsedDay = Number(
            normalizeArabicNumbers(String(r.day ?? r['اليوم'] ?? ''))
          );
          if (!Number.isFinite(parsedDay) || parsedDay < 1 || parsedDay > daysInMonth) {
            return null;
          }
          const parsedTripPrice = Number(
            normalizeArabicNumbers(
              String(r.tripPrice ?? r.income ?? r.amount ?? r['الدخل'] ?? r['المبلغ'] ?? 0)
            )
          );
          const parsedExpense = Number(
            normalizeArabicNumbers(
              String(r.expenseAmount ?? r.outgoing ?? r['الخرج'] ?? 0)
            )
          );

          return {
            day: parsedDay,
            workType: String(
              r.workType ?? r.details ?? r.work ?? r['تفاصيل'] ?? r['نوع العمل'] ?? ''
            ).trim(),
            tripType: String(
              
