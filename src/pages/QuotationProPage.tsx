import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent,
} from 'react';

import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

import { Capacitor } from '@capacitor/core';
import {
  Directory,
  Filesystem,
} from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

import {
  BookmarkCheck,
  Building2,
  Eraser,
  Eye,
  FileDown,
  FileImage,
  FileText,
  PenTool,
  Plus,
  RotateCcw,
  Share2,
  Stamp,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

import { AppLayout } from '@/components/layout/AppLayout';
import {
  QuotationDocumentModern,
  type QuotationForm,
  type QuotationItem,
} from './QuotationDocumentModern';

export type { QuotationForm, QuotationItem };

type CompanyPreset = {
  id: string;
  companyName: string;
  companyNameEn: string;
  companyActivity: string;
  companyActivityEn: string;
  crNumber: string;
  region: string;
  stampMode: 'auto' | 'image' | 'none';
  stampImage?: string;
  signatureMode: 'auto' | 'draw' | 'image' | 'none';
  signatureImage?: string;
};

type AiQuotationPayload = {
  companyName?: unknown;
  companyNameEn?: unknown;
  companyActivity?: unknown;
  companyActivityEn?: unknown;
  crNumber?: unknown;
  customer?: unknown;
  region?: unknown;
  workDays?: unknown;
  workHours?: unknown;
  housingDiesel?: unknown;
  vatNote?: unknown;
  extraNote?: unknown;
  customTerms?: unknown;
  items?: unknown;
};

const STORAGE_KEY = 'bakr_pro_professional_quotation_v4';
const OLD_STORAGE_KEY = 'bakr_pro_professional_quotation_v3';
const PRESETS_STORAGE_KEY = 'bakr_pro_company_presets_v2';
const PAPER_WIDTH = 794;
const PAPER_HEIGHT = 1123;

const DEFAULT_TERMS = [
  'مدة العمل: عشرة أيام (10) أيام.',
  'موقع العمل: سراة عبيدة.',
  'طبيعة العمل : تحميل أعمدة الكهرباء الخشبية.',
  'يتم سداد قيمة الإيجار في نهاية كل يوم عمل.',
  'تُحتسب الأيام الإضافية بالسعر اليومي المتفق عليه.',
  'أي أعمال أو تكاليف إضافية يتم الاتفاق عليها مسبقاً بين الطرفين.',
  'شامل توفير سائق مؤهل وتشغيل آمن للمعدة.',
];

function uid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function todayIso() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function makeQuoteNo(value: string) {
  const year = (value || todayIso()).slice(0, 4);
  return `Q-${year}-145`;
}

function aiText(value: unknown) {
  return String(value ?? '').trim();
}

function aiNumberText(value: unknown) {
  return aiText(value)
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٬,]/g, '')
    .replace(/[^0-9.]/g, '');
}

function parseAiQuotation(rawText: string): AiQuotationPayload {
  const cleaned = String(rawText || '')
    .replace(/^\s*BAKRQUOTE(?:_V1)?\s*:?/i, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const jsonText =
    firstBrace >= 0 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned;

  const parsed = JSON.parse(jsonText);

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('صيغة بيانات العرض غير صحيحة');
  }

  return parsed as AiQuotationPayload;
}

function makeItemsFromAi(value: unknown): QuotationItem[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, 6)
    .map((raw, index) => {
      const item =
        raw && typeof raw === 'object'
          ? (raw as Record<string, unknown>)
          : {};

      const quantity = aiNumberText(item.quantity || item.qty || 1) || '1';

      return {
        id: `${uid()}-ai-${index}`,
        equipment: aiText(item.equipment || item.machine || item.type),
        description: aiText(item.description || item.capacity || item.details),
        quantity,
        monthly: aiNumberText(item.monthly || item.monthlyRent || item.monthlyPrice),
        daily: aiNumberText(item.daily || item.dailyRent || item.dailyPrice),
      };
    })
    .filter(
      (item) =>
        item.equipment ||
        item.description ||
        item.monthly ||
        item.daily
    );
}

function defaultForm(): QuotationForm {
  const date = todayIso();

  return {
    quoteNo: makeQuoteNo(date),
    date,
    companyName: 'مؤسسة صقر الجنوب',
    companyNameEn: 'SAQR AL-JANOUB EST.',
    companyActivity: 'لتأجير المعدات والرافعات',
    companyActivityEn: 'For Equipment & Cranes Rental',
    crNumber: '702529684',
    customer: 'شركة بلت',
    region: 'خميس مشيط • أبها • المنطقة الجنوبية',
    workDays: 'مدة العمل: عشرة أيام (10) أيام.',
    workHours: 'ساعات العمل: 8 ساعات يوميًا.',
    housingDiesel: 'شامل توفير سائق مؤهل وتشغيل آمن للمعدة.',
    vatNote: 'الأسعار غير شاملة ضريبة القيمة المضافة.',
    extraNote: '',
    customTerms: [...DEFAULT_TERMS],
    stampMode: 'auto',
    stampImage: '',
    signatureMode: 'auto',
    signatureImage: '',
    items: [
      {
        id: uid(),
        equipment: 'كرين 25 طن',
        description: '',
        quantity: '1',
        monthly: '17000',
        daily: '',
      },
      {
        id: uid(),
        equipment: 'بوم ترك 5 طن',
        description: '',
        quantity: '1',
        monthly: '14000',
        daily: '',
      },
    ],
  };
}

function migrateSaved(saved: unknown): QuotationForm {
  const base = defaultForm();
  if (!saved || typeof saved !== 'object') return base;

  const parsed = saved as Record<string, unknown>;
  const oldItems = Array.isArray(parsed.items) ? parsed.items : [];

  const items: QuotationItem[] = oldItems.length
    ? oldItems.slice(0, 6).map((raw, index) => {
        const item = (raw || {}) as Record<string, unknown>;
        return {
          id: String(item.id || `${uid()}-${index}`),
          equipment: String(item.equipment || ''),
          description: String(item.description || ''),
          quantity: String(item.quantity || '1'),
          monthly: String(item.monthly || ''),
          daily: String(item.daily || ''),
        };
      })
    : base.items;

  const savedTerms = Array.isArray(parsed.customTerms)
    ? parsed.customTerms.map((t) => String(t || ''))
    : base.customTerms;

  return {
    ...base,
    quoteNo: String(parsed.quoteNo || base.quoteNo),
    date: String(parsed.date || base.date),
    companyName: String(parsed.companyName || base.companyName),
    companyNameEn: String(parsed.companyNameEn || base.companyNameEn),
    companyActivity: String(parsed.companyActivity || base.companyActivity),
    companyActivityEn: String(parsed.companyActivityEn || base.companyActivityEn),
    crNumber: String(parsed.crNumber || base.crNumber),
    customer: parsed.customer !== undefined ? String(parsed.customer) : base.customer,
    region: String(parsed.region || base.region),
    workDays: String(parsed.workDays || base.workDays),
    workHours: String(parsed.workHours || base.workHours),
    housingDiesel: String(parsed.housingDiesel || base.housingDiesel),
    vatNote: String(parsed.vatNote || base.vatNote),
    extraNote: String(parsed.extraNote || ''),
    customTerms: savedTerms,
    stampMode:
      parsed.stampMode === 'image' || parsed.stampMode === 'none'
        ? parsed.stampMode
        : 'auto',
    stampImage: String(parsed.stampImage || ''),
    signatureMode:
      parsed.signatureMode === 'draw' ||
      parsed.signatureMode === 'image' ||
      parsed.signatureMode === 'none'
        ? parsed.signatureMode
        : 'auto',
    signatureImage: String(parsed.signatureImage || ''),
    items,
  };
}

function safeFilePart(value: string) {
  return value
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[\\/:*?"<>|]/g, '')
    .slice(0, 55);
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  inputMode,
  dir = 'rtl',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  inputMode?: 'text' | 'numeric' | 'decimal';
  dir?: 'rtl' | 'ltr';
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-black text-slate-300">
        {label}
      </span>
      <input
        type={type}
        dir={dir}
        value={value}
        inputMode={inputMode}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={`h-12 w-full rounded-2xl border border-white/10 bg-slate-950/55 px-4 text-sm font-bold text-white outline-none transition focus:border-amber-400/60 focus:ring-2 focus:ring-amber-400/10 ${
          dir === 'ltr' ? 'text-left' : 'text-right'
        }`}
      />
    </label>
  );
}

export function QuotationProPage() {
  const [form, setForm] = useState<QuotationForm>(() => {
    try {
      const savedV4 = localStorage.getItem(STORAGE_KEY);
      if (savedV4) return migrateSaved(JSON.parse(savedV4));

      const oldV3 = localStorage.getItem(OLD_STORAGE_KEY);
      if (oldV3) return migrateSaved(JSON.parse(oldV3));
    } catch (error) {
      console.error('Quotation load error:', error);
    }
    return defaultForm();
  });

  const [presets, setPresets] = useState<CompanyPreset[]>(() => {
    try {
      const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [
      {
        id: 'preset-saqr',
        companyName: 'مؤسسة صقر الجنوب',
        companyNameEn: 'SAQR AL-JANOUB EST.',
        companyActivity: 'لتأجير المعدات والرافعات',
        companyActivityEn: 'For Equipment & Cranes Rental',
        crNumber: '702529684',
        region: 'خميس مشيط • أبها • المنطقة الجنوبية',
        stampMode: 'auto',
        signatureMode: 'auto',
      },
      {
        id: 'preset-janoob',
        companyName: 'كرينات ورافعات الجنوب',
        companyNameEn: 'AL-JANOUB CRANES & LIFTS',
        companyActivity: 'لتأجير الكرينات والمعدات الثقيلة',
        companyActivityEn: 'Heavy Equipment & Cranes Rental',
        crNumber: '702529684',
        region: 'خميس مشيط • أبها • المنطقة الجنوبية',
        stampMode: 'auto',
        signatureMode: 'auto',
      },
    ];
  });

  const [previewOpen, setPreviewOpen] = useState(false);
  const [drawSignOpen, setDrawSignOpen] = useState(false);
  const [busy, setBusy] = useState<'pdf' | 'image' | 'share' | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const stampInputRef = useRef<HTMLInputElement | null>(null);
  const signInputRef = useRef<HTMLInputElement | null>(null);
  const signCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [aiImportText, setAiImportText] = useState('');
  const [aiImportError, setAiImportError] = useState('');

  const previewScale = useMemo(() => {
    if (typeof window === 'undefined') return 0.42;
    return Math.min(0.92, Math.max(0.34, (window.innerWidth - 34) / PAPER_WIDTH));
  }, [previewOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(form));
    } catch (error) {
      console.error('Quotation save error:', error);
    }
  }, [form]);

  useEffect(() => {
    try {
      localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
    } catch {
      // ignore
    }
  }, [presets]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const encoded = params.get('bakrQuote') || params.get('quoteData');
      if (!encoded) return;

      const payload = parseAiQuotation(decodeURIComponent(encoded));
      applyAiPayload(payload);

      params.delete('bakrQuote');
      params.delete('quoteData');
      const next = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${next ? `?${next}` : ''}`
      );
    } catch (error) {
      console.error('AI quotation URL import error:', error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function update<K extends keyof QuotationForm>(
    key: K,
    value: QuotationForm[K]
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateDate(value: string) {
    setForm((current) => ({
      ...current,
      date: value,
      quoteNo:
        current.quoteNo === makeQuoteNo(current.date) || !current.quoteNo
          ? makeQuoteNo(value)
          : current.quoteNo,
    }));
  }

  function updateItem(
    id: string,
    key: keyof Omit<QuotationItem, 'id'>,
    value: string
  ) {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === id ? { ...item, [key]: value } : item
      ),
    }));
  }

  function addItem() {
    setForm((current) => {
      if (current.items.length >= 6) {
        window.alert('الحد الأقصى 6 معدات في عرض السعر الواحد.');
        return current;
      }

      return {
        ...current,
        items: [
          ...current.items,
          {
            id: uid(),
            equipment: '',
            description: '',
            quantity: '1',
            monthly: '',
            daily: '',
          },
        ],
      };
    });
  }

  function removeItem(id: string) {
    setForm((current) => {
      if (current.items.length <= 1) return current;
      return {
        ...current,
        items: current.items.filter((item) => item.id !== id),
      };
    });
  }

  const termsList = form.customTerms || DEFAULT_TERMS;

  function updateTerm(index: number, value: string) {
    const next = [...termsList];
    next[index] = value;
    update('customTerms', next);
  }

  function addTerm() {
    if (termsList.length >= 10) {
      window.alert('الحد الأقصى 10 شروط في الصفحة الواحدة.');
      return;
    }
    update('customTerms', [...termsList, '']);
  }

  function removeTerm(index: number) {
    if (termsList.length <= 1) return;
    update(
      'customTerms',
      termsList.filter((_, i) => i !== index)
    );
  }

  function saveCurrentAsPreset() {
    const name = form.companyName.trim();
    if (!name) {
      window.alert('اكتب اسم المؤسسة أو الشركة أولاً.');
      return;
    }
    const newPreset: CompanyPreset = {
      id: uid(),
      companyName: name,
      companyNameEn: form.companyNameEn?.trim() || 'SAQR AL-JANOUB EST.',
      companyActivity: form.companyActivity.trim() || 'لتأجير المعدات والرافعات',
      companyActivityEn: form.companyActivityEn?.trim() || 'For Equipment & Cranes Rental',
      crNumber: form.crNumber.trim() || '702529684',
      region: form.region.trim() || 'خميس مشيط • أبها • المنطقة الجنوبية',
      stampMode: form.stampMode || 'auto',
      stampImage: form.stampImage || '',
      signatureMode: form.signatureMode || 'auto',
      signatureImage: form.signatureImage || '',
    };
    setPresets((prev) => [
      newPreset,
      ...prev.filter((p) => p.companyName !== name),
    ]);
    window.alert(`تم حفظ قالب "${name}" بنجاح للتبديل السريع لاحقاً.`);
  }

  function applyPreset(preset: CompanyPreset) {
    setForm((prev) => ({
      ...prev,
      companyName: preset.companyName,
      companyNameEn: preset.companyNameEn,
      companyActivity: preset.companyActivity,
      companyActivityEn: preset.companyActivityEn,
      crNumber: preset.crNumber,
      region: preset.region || prev.region,
      stampMode: preset.stampMode,
      stampImage: preset.stampImage || prev.stampImage,
      signatureMode: preset.signatureMode,
      signatureImage: preset.signatureImage || prev.signatureImage,
    }));
  }

  function handleStampUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result) {
        setForm((prev) => ({
          ...prev,
          stampMode: 'image',
          stampImage: result,
        }));
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  }

  function handleSignatureUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result) {
        setForm((prev) => ({
          ...prev,
          signatureMode: 'image',
          signatureImage: result,
        }));
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  }

  function clearSignCanvas() {
    const canvas = signCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function getCanvasCoords(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = signCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  function startDraw(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = signCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    isDrawingRef.current = true;
    const { x, y } = getCanvasCoords(event);
    ctx.strokeStyle = '#163c8c';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function moveDraw(event: PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current) return;
    const canvas = signCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasCoords(event);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function endDraw() {
    isDrawingRef.current = false;
  }

  function saveDrawnSignature() {
    const canvas = signCanvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    setForm((prev) => ({
      ...prev,
      signatureMode: 'draw',
      signatureImage: dataUrl,
    }));
    setDrawSignOpen(false);
  }

  async function capturePaper() {
    if (!paperRef.current) throw new Error('تعذر تجهيز عرض السعر');
    if (document.fonts?.ready) await document.fonts.ready;

    return html2canvas(paperRef.current, {
      scale: 3,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: PAPER_WIDTH,
      height: PAPER_HEIGHT,
      windowWidth: PAPER_WIDTH,
      windowHeight: PAPER_HEIGHT,
    });
  }

  async function createPdf() {
    const canvas = await capturePaper();
    const image = canvas.toDataURL('image/jpeg', 0.98);
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    pdf.addImage(image, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    return pdf;
  }

  function fileBase() {
    const customer = safeFilePart(form.customer) || 'عميل';
    return `عرض-سعر-${customer}-${form.date}`;
  }

  async function savePdf() {
    try {
      setBusy('pdf');
      const pdf = await createPdf();
      const name = `${fileBase()}.pdf`;

      if (!Capacitor.isNativePlatform()) {
        pdf.save(name);
        return;
      }

      const base64 = pdf.output('datauristring').split(',')[1];
      const result = await Filesystem.writeFile({
        path: name,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });
      window.alert(`تم حفظ ملف PDF بنجاح\n${result.uri}`);
    } catch (error) {
      console.error(error);
      window.alert('تعذر حفظ ملف PDF. حاول مرة أخرى.');
    } finally {
      setBusy(null);
    }
  }

  async function saveImage() {
    try {
      setBusy('image');
      const canvas = await capturePaper();
      const name = `${fileBase()}.png`;
      const dataUrl = canvas.toDataURL('image/png');

      if (!Capacitor.isNativePlatform()) {
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = name;
        link.click();
        return;
      }

      const result = await Filesystem.writeFile({
        path: name,
        data: dataUrl.split(',')[1],
        directory: Directory.Documents,
        recursive: true,
      });
      window.alert(`تم حفظ الصورة بنجاح\n${result.uri}`);
    } catch (error) {
      console.error(error);
      window.alert('تعذر حفظ الصورة. حاول مرة أخرى.');
    } finally {
      setBusy(null);
    }
  }

  async function sharePdf() {
    try {
      setBusy('share');
      const pdf = await createPdf();
      const name = `${fileBase()}.pdf`;

      if (!Capacitor.isNativePlatform()) {
        pdf.save(name);
        window.alert('تم تنزيل الملف. يمكنك مشاركته الآن عبر واتساب.');
        return;
      }

      const base64 = pdf.output('datauristring').split(',')[1];
      const file = await Filesystem.writeFile({
        path: name,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });

      await Share.share({
        title: 'عرض سعر',
        text: `عرض سعر من ${form.companyName} ${form.customer ? `إلى ${form.customer}` : ''}`.trim(),
        url: file.uri,
        dialogTitle: 'مشاركة عرض السعر',
      });
    } catch (error) {
      console.error(error);
      window.alert('تعذرت المشاركة. حاول مرة أخرى.');
    } finally {
      setBusy(null);
    }
  }

  function applyAiPayload(payload: AiQuotationPayload) {
    const importedItems = makeItemsFromAi(payload.items);
    const aiTerms = Array.isArray(payload.customTerms)
      ? payload.customTerms.map((t) => aiText(t)).filter(Boolean)
      : [
          aiText(payload.workDays),
          aiText(payload.workHours),
          aiText(payload.housingDiesel),
          aiText(payload.vatNote),
          aiText(payload.extraNote),
        ].filter(Boolean);

    setForm((current) => ({
      ...current,
      quoteNo: makeQuoteNo(todayIso()),
      date: todayIso(),
      companyName: aiText(payload.companyName) || current.companyName,
      companyNameEn: aiText(payload.companyNameEn) || current.companyNameEn,
      companyActivity: aiText(payload.companyActivity) || current.companyActivity,
      companyActivityEn: aiText(payload.companyActivityEn) || current.companyActivityEn,
      crNumber: aiText(payload.crNumber) || current.crNumber,
      customer: aiText(payload.customer) || current.customer,
      region: aiText(payload.region) || current.region,
      customTerms: aiTerms.length ? aiTerms : current.customTerms,
      items: importedItems.length ? importedItems : current.items,
    }));
  }

  async function openAiImport() {
    setAiImportError('');
    setAiImportOpen(true);

    try {
      const clipboardText = await navigator.clipboard?.readText?.();
      if (clipboardText && (clipboardText.includes('{') || /BAKRQUOTE/i.test(clipboardText))) {
        setAiImportText(clipboardText);
      }
    } catch {
      // manual paste fallback
    }
  }

  function confirmAiImport() {
    try {
      const payload = parseAiQuotation(aiImportText);
      applyAiPayload(payload);
      setAiImportError('');
      setAiImportOpen(false);
      setAiImportText('');
      window.setTimeout(() => {
        window.alert('تم استيراد طلب واتساب. راجع الأسعار ثم احفظ أو شارك PDF.');
      }, 50);
    } catch (error) {
      console.error('AI quotation import error:', error);
      setAiImportError(
        'تعذر قراءة الطلب. تأكد أن رسالة الذكاء الاصطناعي تبدأ بـ BAKRQUOTE وتحتوي بيانات JSON.'
      );
    }
  }

  function resetNewQuotation() {
    if (!window.confirm('بدء عرض سعر جديد؟ سيتم إعادة تعبئة النموذج مع الحفاظ على بيانات مؤسستك.')) {
      return;
    }
    setForm((prev) => ({
      ...defaultForm(),
      companyName: prev.companyName,
      companyNameEn: prev.companyNameEn,
      companyActivity: prev.companyActivity,
      companyActivityEn: prev.companyActivityEn,
      crNumber: prev.crNumber,
      region: prev.region,
      stampMode: prev.stampMode,
      stampImage: prev.stampImage,
      signatureMode: prev.signatureMode,
      signatureImage: prev.signatureImage,
    }));
  }

  return (
    <AppLayout showBottomNav={false}>
      <div dir="rtl" className="w-full pb-32 text-white">
        <section
          className="relative mb-4 overflow-hidden rounded-[26px] border border-amber-400/20 p-5"
          style={{
            background:
              'linear-gradient(135deg,rgba(8,22,40,0.98),rgba(15,50,82,0.96))',
            boxShadow: '0 18px 45px rgba(0,0,0,0.24)',
          }}
        >
          <div className="absolute -left-10 -top-12 h-36 w-36 rounded-full bg-amber-400/10 blur-2xl" />
          <div className="relative flex items-start justify-between gap-4">
            <div>
              <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-amber-300/20 bg-amber-400/10 px-3 py-1.5 text-[10px] font-black text-amber-300">
                <Building2 size={14} />
                ترويسة ملكية عربي/إنجليزي + ختم وتوقيع
              </div>
              <h1 className="text-[24px] font-black text-white">عرض سعر احترافي</h1>
              <p className="mt-2 max-w-[310px] text-[11px] leading-5 text-slate-300">
                عدّل اسم المؤسسة بالعربي والإنجليزي والختم والتوقيع والجدول والشروط، ثم احفظ PDF أو صورة.
              </p>
            </div>
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-amber-300/25 bg-amber-400/10 text-amber-300">
              <FileText size={28} />
            </div>
          </div>
        </section>

        {/* بيانات المؤسسة والعرض */}
        <section className="mb-4 rounded-[24px] border border-white/8 bg-slate-900/70 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-black text-white">بيانات المؤسسة والعرض</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openAiImport}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/20 bg-emerald-400/10 px-3 py-2 text-[10px] font-black text-emerald-200"
              >
                <FileText size={14} />
                استيراد من واتساب AI
              </button>
              <button
                type="button"
                onClick={resetNewQuotation}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/7 px-3 py-2 text-[10px] font-black text-slate-300"
              >
                <RotateCcw size={14} />
                عرض جديد
              </button>
            </div>
          </div>

          {/* التبديل السريع بين المؤسسات المحفوظة */}
          <div className="mb-4 rounded-2xl border border-white/8 bg-slate-950/45 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-black text-amber-300">
                مؤسساتي المحفوظة (اضغط للتبديل الفوري):
              </span>
              <button
                type="button"
                onClick={saveCurrentAsPreset}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-400/15 px-2.5 py-1 text-[10px] font-black text-amber-300"
              >
                <BookmarkCheck size={13} />
                حفظ المؤسسة الحالية
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {presets.map((preset) => {
                const active = preset.companyName === form.companyName;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`rounded-xl px-3 py-1.5 text-[11px] font-black transition ${
                      active
                        ? 'bg-amber-400 text-slate-950'
                        : 'border border-white/10 bg-white/5 text-slate-200'
                    }`}
                  >
                    {preset.companyName}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="اسم المؤسسة / الشركة (بالعربي)"
              value={form.companyName}
              placeholder="مثال: مؤسسة صقر الجنوب"
              onChange={(value) => update('companyName', value)}
            />
            <Field
              label="اسم المؤسسة / الشركة (بالإنجليزية)"
              dir="ltr"
              value={form.companyNameEn || ''}
              placeholder="SAQR AL-JANOUB EST."
              onChange={(value) => update('companyNameEn', value)}
            />
            <Field
              label="النشاط التجاري (بالعربي)"
              value={form.companyActivity}
              placeholder="مثال: لتأجير المعدات والرافعات"
              onChange={(value) => update('companyActivity', value)}
            />
            <Field
              label="النشاط التجاري (بالإنجليزية)"
              dir="ltr"
              value={form.companyActivityEn || ''}
              placeholder="For Equipment & Cranes Rental"
              onChange={(value) => update('companyActivityEn', value)}
            />
            <Field
              label="رقم السجل التجاري (س.ت داخل الختم)"
              value={form.crNumber}
              placeholder="702529684"
              inputMode="numeric"
              onChange={(value) => update('crNumber', value)}
            />
            <Field
              label="اسم الجهة المستلمة للعرض (اتركه فارغاً لـ السادة / المحترمين)"
              value={form.customer}
              placeholder="مثال: شركة بلت"
              onChange={(value) => update('customer', value)}
            />
            <Field
              label="رقم عرض السعر"
              value={form.quoteNo}
              placeholder="Q-2026-145"
              onChange={(value) => update('quoteNo', value)}
            />
            <Field
              label="التاريخ"
              type="date"
              value={form.date}
              onChange={updateDate}
            />
            <div className="sm:col-span-2">
              <Field
                label="الشريط السفلي (المنطقة أو رقم التواصل)"
                value={form.region}
                placeholder="خميس مشيط • أبها • المنطقة الجنوبية"
                onChange={(value) => update('region', value)}
              />
            </div>
          </div>

          {/* خيارات الختم */}
          <div className="mt-4 rounded-2xl border border-white/8 bg-slate-950/45 p-3">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-black text-slate-200">
              <Stamp size={15} className="text-amber-300" />
              خيارات الختم
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => update('stampMode', 'auto')}
                className={`rounded-xl py-2.5 text-[11px] font-black transition ${
                  (form.stampMode || 'auto') === 'auto'
                    ? 'bg-sky-500 text-white'
                    : 'bg-white/6 text-slate-300'
                }`}
              >
                ختم بيضاوي تلقائي
              </button>
              <button
                type="button"
                onClick={() => stampInputRef.current?.click()}
                className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 text-[11px] font-black transition ${
                  form.stampMode === 'image'
                    ? 'bg-sky-500 text-white'
                    : 'bg-white/6 text-slate-300'
                }`}
              >
                <Upload size={13} />
                رفع صورة ختم
              </button>
              <button
                type="button"
                onClick={() => update('stampMode', 'none')}
                className={`rounded-xl py-2.5 text-[11px] font-black transition ${
                  form.stampMode === 'none'
                    ? 'bg-rose-500 text-white'
                    : 'bg-white/6 text-slate-300'
                }`}
              >
                بدون ختم
              </button>
            </div>
            <input
              ref={stampInputRef}
              type="file"
              accept="image/*"
              onChange={handleStampUpload}
              className="hidden"
            />
          </div>

          {/* خيارات التوقيع */}
          <div className="mt-3 rounded-2xl border border-white/8 bg-slate-950/45 p-3">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-black text-slate-200">
              <PenTool size={15} className="text-amber-300" />
              خيارات التوقيع
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => update('signatureMode', 'auto')}
                className={`rounded-xl py-2.5 text-[11px] font-black transition ${
                  (form.signatureMode || 'auto') === 'auto'
                    ? 'bg-sky-500 text-white'
                    : 'bg-white/6 text-slate-300'
                }`}
              >
                توقيع رسمي جاهز
              </button>
              <button
                type="button"
                onClick={() => setDrawSignOpen(true)}
                className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 text-[11px] font-black transition ${
                  form.signatureMode === 'draw'
                    ? 'bg-sky-500 text-white'
                    : 'bg-white/6 text-slate-300'
                }`}
              >
                <PenTool size={13} />
                توقيع باليد
              </button>
              <button
                type="button"
                onClick={() => signInputRef.current?.click()}
                className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 text-[11px] font-black transition ${
                  form.signatureMode === 'image'
                    ? 'bg-sky-500 text-white'
                    : 'bg-white/6 text-slate-300'
                }`}
              >
                <Upload size={13} />
                رفع توقيع
              </button>
              <button
                type="button"
                onClick={() => update('signatureMode', 'none')}
                className={`rounded-xl py-2.5 text-[11px] font-black transition ${
                  form.signatureMode === 'none'
                    ? 'bg-rose-500 text-white'
                    : 'bg-white/6 text-slate-300'
                }`}
              >
                بدون توقيع
              </button>
            </div>
            <input
              ref={signInputRef}
              type="file"
              accept="image/*"
              onChange={handleSignatureUpload}
              className="hidden"
            />
          </div>
        </section>

        {/* جدول المعدات والأسعار */}
        <section className="mb-4 rounded-[24px] border border-white/8 bg-slate-900/70 p-4">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-black text-white">جدول المعدات والأسعار</h2>
              <p className="mt-1 text-[10px] text-slate-400">
                يُحسب الإجمالي تلقائياً في أسفل الجدول، والصفوف الفارغة تُخفى تلقائياً
              </p>
            </div>
            <button
              type="button"
              onClick={addItem}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-amber-400 px-3 text-[11px] font-black text-slate-950 active:scale-95"
            >
              <Plus size={16} />
              إضافة معدة
            </button>
          </div>

          <div className="space-y-3">
            {form.items.map((item, index) => (
              <div
                key={item.id}
                className="rounded-2xl border border-white/8 bg-slate-950/40 p-3"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-amber-400/15 px-2 text-[11px] font-black text-amber-300">
                    م {index + 1}
                  </span>
                  <button
                    type="button"
                    disabled={form.items.length <= 1}
                    onClick={() => removeItem(item.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-rose-400/10 text-rose-300 disabled:cursor-not-allowed disabled:opacity-25"
                    aria-label="حذف المعدة"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field
                    label="نوع المعدة"
                    value={item.equipment}
                    placeholder="مثال: كرين 25 طن"
                    onChange={(value) => updateItem(item.id, 'equipment', value)}
                  />
                  <Field
                    label="الإيجار الشهري (ريال سعودي)"
                    value={item.monthly}
                    placeholder="مثال: 17000"
                    inputMode="decimal"
                    onChange={(value) => updateItem(item.id, 'monthly', value)}
                  />
                  <Field
                    label="الإيجار اليومي (اختياري)"
                    value={item.daily}
                    placeholder="مثال: 1300"
                    inputMode="decimal"
                    onChange={(value) => updateItem(item.id, 'daily', value)}
                  />
                  <Field
                    label="العدد"
                    value={item.quantity}
                    placeholder="1"
                    inputMode="numeric"
                    onChange={(value) => updateItem(item.id, 'quantity', value)}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* شروط التشغيل والخدمات */}
        <section className="mb-4 rounded-[24px] border border-white/8 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-white">شروط التشغيل والخدمات</h2>
              <p className="mt-1 text-[10px] text-slate-400">
                عدّل أي شرط أو احذفه أو أضف شرطاً جديداً ليظهر داخل الصندوق
              </p>
            </div>
            <button
              type="button"
              onClick={addTerm}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-[11px] font-black text-amber-300"
            >
              <Plus size={15} />
              إضافة شرط
            </button>
          </div>

          <div className="space-y-2.5">
            {termsList.map((term, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  type="text"
                  value={term}
                  onChange={(e) => updateTerm(index, e.target.value)}
                  placeholder={`الشرط رقم ${index + 1}`}
                  className="h-11 flex-1 rounded-xl border border-white/10 bg-slate-950/55 px-3.5 text-right text-xs font-bold text-white outline-none focus:border-amber-400/60"
                />
                <button
                  type="button"
                  disabled={termsList.length <= 1}
                  onClick={() => removeTerm(index)}
                  className="inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-400/10 text-rose-300 disabled:opacity-25"
                  aria-label="حذف الشرط"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* أزرار المعاينة والحفظ والمشاركة */}
        <section className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-2xl border border-cyan-300/20 bg-cyan-400/10 px-3 py-3.5 text-xs font-black text-cyan-200 active:scale-[0.98]"
          >
            <Eye size={18} />
            معاينة
          </button>
          <button
            type="button"
            onClick={savePdf}
            disabled={busy !== null}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-amber-400 px-3 py-3.5 text-xs font-black text-slate-950 active:scale-[0.98] disabled:opacity-60"
          >
            <FileDown size={18} />
            {busy === 'pdf' ? 'جاري الحفظ...' : 'حفظ PDF'}
          </button>
          <button
            type="button"
            onClick={saveImage}
            disabled={busy !== null}
            className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-3.5 text-xs font-black text-white active:scale-[0.98] disabled:opacity-60"
          >
            <FileImage size={18} />
            {busy === 'image' ? 'جاري الحفظ...' : 'حفظ صورة'}
          </button>
          <button
            type="button"
            onClick={sharePdf}
            disabled={busy !== null}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-3 py-3.5 text-xs font-black text-white active:scale-[0.98] disabled:opacity-60"
          >
            <Share2 size={18} />
            {busy === 'share' ? 'جاري التجهيز...' : 'مشاركة'}
          </button>
        </section>

        {/* الورقة المخفية للتصدير عالي الدقة */}
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-10000px',
            top: 0,
            width: PAPER_WIDTH,
            height: PAPER_HEIGHT,
          }}
        >
          <div ref={paperRef}>
            <QuotationDocumentModern data={form} />
          </div>
        </div>

        {/* نافذة رسم التوقيع باليد */}
        {drawSignOpen ? (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/90 p-3 backdrop-blur-md">
            <div className="w-full max-w-md rounded-[26px] border border-amber-400/20 bg-slate-900 p-4 shadow-2xl">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="text-sm font-black text-white">ارسم توقيعك هنا</div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    وقّع بإصبعك داخل المربع الأبيض ثم اضغط اعتماد التوقيع
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawSignOpen(false)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="overflow-hidden rounded-2xl border-2 border-amber-400/40 bg-white">
                <canvas
                  ref={signCanvasRef}
                  width={420}
                  height={190}
                  onPointerDown={startDraw}
                  onPointerMove={moveDraw}
                  onPointerUp={endDraw}
                  onPointerCancel={endDraw}
                  className="h-44 w-full touch-none cursor-crosshair"
                />
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={clearSignCanvas}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-xs font-black text-slate-200"
                >
                  <Eraser size={15} />
                  مسح
                </button>
                <button
                  type="button"
                  onClick={saveDrawnSignature}
                  className="rounded-2xl bg-amber-400 px-3 py-3 text-xs font-black text-slate-950"
                >
                  اعتماد التوقيع
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* نافذة استيراد واتساب AI */}
        {aiImportOpen ? (
          <div className="fixed inset-0 z-[110] flex items-end justify-center bg-slate-950/90 p-3 backdrop-blur-md sm:items-center">
            <div className="w-full max-w-xl rounded-[26px] border border-emerald-300/15 bg-slate-900 p-4 shadow-2xl">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-black text-white">استيراد طلب من ذكاء واتساب</div>
                  <div className="mt-1 text-[10px] leading-5 text-slate-400">
                    الصق رسالة BAKRQUOTE التي جهزها الذكاء الاصطناعي، وسيتم تعبئة البيانات تلقائياً.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAiImportOpen(false)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/8 text-white"
                >
                  <X size={18} />
                </button>
              </div>

              <textarea
                value={aiImportText}
                onChange={(event) => {
                  setAiImportText(event.target.value);
                  setAiImportError('');
                }}
                rows={11}
                dir="ltr"
                placeholder={'BAKRQUOTE\n{\n  "customer": "شركة بلت",\n  "items": [{"equipment":"كرين 25 طن","quantity":1,"monthly":17000}]\n}'}
                className="w-full resize-none rounded-2xl border border-white/10 bg-slate-950/70 p-4 text-left font-mono text-[11px] leading-5 text-white outline-none focus:border-emerald-300/40"
              />

              {aiImportError ? (
                <div className="mt-2 rounded-xl border border-rose-300/15 bg-rose-400/10 px-3 py-2 text-[10px] font-bold leading-5 text-rose-200">
                  {aiImportError}
                </div>
              ) : null}

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAiImportOpen(false)}
                  className="rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-xs font-black text-white"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={confirmAiImport}
                  disabled={!aiImportText.trim()}
                  className="rounded-2xl bg-emerald-500 px-3 py-3 text-xs font-black text-white disabled:opacity-40"
                >
                  تعبئة عرض السعر
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* نافذة المعاينة الحية */}
        {previewOpen ? (
          <div className="fixed inset-0 z-[100] flex flex-col bg-slate-950/95 p-3 backdrop-blur-md">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-sm font-black text-white">معاينة عرض السعر</div>
                <div className="mt-1 text-[9px] font-bold text-slate-400">
                  نفس الشكل الذي سيحفظ داخل PDF والصورة
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white"
              >
                <X size={20} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto rounded-2xl bg-slate-900/80 p-3">
              <div
                style={{
                  width: PAPER_WIDTH * previewScale,
                  height: PAPER_HEIGHT * previewScale,
                  margin: '0 auto',
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    width: PAPER_WIDTH,
                    height: PAPER_HEIGHT,
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top left',
                    boxShadow: '0 22px 60px rgba(0,0,0,.35)',
                  }}
                >
                  <QuotationDocumentModern data={form} />
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AppLayout>
  );
}
