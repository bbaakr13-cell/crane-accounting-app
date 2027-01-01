import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { fetchEquipment, type Equipment } from '@/lib/equipment';
import { readAppState, writeAppState } from '@/lib/appStateStore';
import { mutateExpenseRecords, type ExpenseRow } from '@/lib/driverExpenseStore';
import { CalendarDays, Truck, Save, FileText, Send, Wallet, ExternalLink, Trash2, CheckCircle2, Wrench } from 'lucide-react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

type Mode = 'trip' | 'daily' | 'expense';
type Entry = {
  id: string; mode: 'trip' | 'daily'; equipmentId: string; equipmentName: string;
  client: string; date: string; site: string; description: string;
  price: number; paid: number; expenseType: string; expenseAmount: number;
  notes: string; createdAt: string;
};
type OldDayRow = { day: number; workType?: string; tripType?: string; tripPrice?: number; expenseType?: string; expenseAmount?: number; notes?: string };
type ExternalExpenseRecord = ExpenseRow & {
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

const KEY = 'bakr_pro_trips_daily_entries_v1';
const QUICK_CATEGORIES = ['ديزل', 'كفرات', 'بنشر', 'زيت مكينة', 'قطع غيار'];
const cleanNumber = (value: string) => value.replace(/[٠-٩]/g, x => String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[۰-۹]/g, x => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x))).replace(/[,،\s]/g, '');
const num = (v: string) => Number(cleanNumber(v));
const valid = (v: string) => cleanNumber(v) !== '' && Number.isFinite(num(v)) && num(v) >= 0;
const fmt = (v: number) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const currentDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const readLegacyEntries = (): Entry[] => { try { const value = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(value) ? value : []; } catch { return []; } };
const monthKey = (id: string, date: string) => { const [y,m] = date.split('-').map(Number); return `monthly-ledger-v3-${id}-${y}-${m-1}`; };
const safeName = (name: string) => name.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').replace(/\s+/g,' ').slice(0,70) || 'عميل';
const field = 'w-full min-h-[49px] rounded-[13px] px-3 bg-[#091525] border border-white/10 text-white text-[13px] outline-none placeholder:text-slate-500';
const section = 'rounded-[21px] border border-white/10 p-4 mb-4 bg-[#0e1d30]';
const label = 'block text-[12px] font-bold text-slate-300 mb-2';

async function addToMonthlyLedger(entry: Entry) {
  const key = monthKey(entry.equipmentId, entry.date);
  let rows = await readAppState<OldDayRow[]>(key, []);
  if (!Array.isArray(rows) || rows.length === 0) {
    try {
      const legacy = localStorage.getItem(key);
      if (legacy) {
        const parsed = JSON.parse(legacy);
        if (Array.isArray(parsed)) rows = parsed;
      }
    } catch { /* ignore */ }
  }
  const safeRows: OldDayRow[] = Array.isArray(rows) ? [...rows] : [];
  const day = Number(entry.date.slice(-2));
  const marker = `[BAKR:${entry.id}]`;
  const at = safeRows.findIndex(row => Number(row.day) === day);
  const old = at >= 0 ? safeRows[at] : { day };
  if ((old.notes || '').includes(marker)) return;
  const info = `${marker} ${entry.mode === 'trip' ? 'مشوار' : 'يومية'}: ${entry.client} - ${entry.description || entry.site}`;
  const next: OldDayRow = {
    ...old, day,
    workType: old.workType || (entry.mode === 'trip' ? 'مشاوير' : 'يوميات'),
    tripType: old.tripType || entry.site,
    tripPrice: Number(old.tripPrice || 0) + entry.price,
    expenseType: old.expenseType || entry.expenseType,
    expenseAmount: Number(old.expenseAmount || 0) + entry.expenseAmount,
    notes: [old.notes || '', info].filter(Boolean).join(' | '),
  };
  if (at < 0) safeRows.push(next); else safeRows[at] = next;
  safeRows.sort((a,b) => Number(a.day) - Number(b.day));
  await writeAppState(key, safeRows);
}

export function DailyTripsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedEquipmentId = searchParams.get('equipmentId') || '';
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [equipmentId, setEquipmentId] = useState('');
  const [mode, setMode] = useState<Mode>('trip');
  const [date, setDate] = useState(currentDate());

  // حقول المشوار / اليومية
  const [client, setClient] = useState('');
  const [site, setSite] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'unpaid'>('paid');
  const [paid, setPaid] = useState('');
  const [expenseType, setExpenseType] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('0');
  const [notes, setNotes] = useState('');

  // حقول مصروف المعدة السريع
  const [quickCategory, setQuickCategory] = useState('ديزل');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickNotes, setQuickNotes] = useState('');

  const [entries, setEntries] = useState<Entry[]>(readLegacyEntries);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [showStatement, setShowStatement] = useState(false);
  const [filterClient, setFilterClient] = useState('');
  const [filterEquipment, setFilterEquipment] = useState('');
  const [filterMode, setFilterMode] = useState<'trip' | 'daily'>('trip');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const reportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    fetchEquipment().then(v => {
      if (!active) return;
      setEquipment(v || []);
      setEquipmentId(old => (requestedEquipmentId && v?.some(e => String(e.id) === requestedEquipmentId)) ? requestedEquipmentId : (old || String(v?.[0]?.id || '')));
    }).catch(() => { if(active) setError('تعذر تحميل الكرينات المحفوظة'); })
      .finally(() => { if(active) setLoading(false); });
    return () => { active = false; };
  }, [requestedEquipmentId]);

  // قراءة المشاوير من IndexedDB مع ترحيل تلقائي من localStorage لتفريغ المساحة
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const stored = await readAppState<Entry[]>(KEY, []);
        const legacy = readLegacyEntries();
        const safeStored = Array.isArray(stored) ? stored : [];
        const map = new Map<string, Entry>();
        for (const item of [...legacy, ...safeStored]) {
          if (item?.id) map.set(String(item.id), item);
        }
        const merged = Array.from(map.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        if (merged.length > 0 && (merged.length !== safeStored.length || legacy.length > 0)) {
          await writeAppState(KEY, merged);
          try { localStorage.removeItem(KEY); } catch { /* ignore */ }
        }
        if (active) setEntries(merged);
      } catch (e) {
        console.warn('TRIPS IDB READ ERROR:', e);
      }
    })();
    return () => { active = false; };
  }, []);

  const equip = equipment.find(x => String(x.id) === equipmentId);
  const equipName = String(equip?.name || '');
  const clients = useMemo(() => [...new Set(entries.map(x => x.client))].sort(), [entries]);
  const matching = useMemo(() => entries.filter(x => x.client === filterClient && x.mode === filterMode &&
    (!filterEquipment || x.equipmentId === filterEquipment) && (!from || x.date >= from) && (!to || x.date <= to))
    .sort((a,b) => a.date.localeCompare(b.date)), [entries, filterClient, filterMode, filterEquipment, from, to]);
  const selected = matching.filter(x => selectedIds.includes(x.id));
  const total = selected.reduce((sum,x) => sum + x.price, 0);
  const received = selected.reduce((sum,x) => sum + x.paid, 0);
  const balance = total - received;
  const selectFilter = (c: string, m: 'trip' | 'daily', e: string, a: string, b: string) => {
    const found = entries.filter(x => x.client === c && x.mode === m && (!e || x.equipmentId === e) && (!a || x.date >= a) && (!b || x.date <= b));
    setSelectedIds(found.map(x => x.id));
  };

  // حفظ مصروف معدة مباشرة في نفس سجل المصروفات الموحد (driverExpenseStore)
  const saveQuickExpense = async () => {
    setError(''); setNotice('');
    if (!equipmentId || !equip) return setError('اختر الكرين أولاً');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError('حدد تاريخاً صحيحاً');
    if (!quickCategory.trim()) return setError('اكتب أو اختر وصف المصروف');
    if (!valid(quickAmount) || num(quickAmount) <= 0) return setError('أدخل مبلغ المصروف بشكل صحيح');

    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const amountVal = num(quickAmount);
      const record: ExternalExpenseRecord = {
        id: Date.now(),
        date,
        driverId: '',
        driverName: '',
        equipmentId: String(equipmentId),
        equipmentName: equipName,
        category: quickCategory.trim(),
        amount: amountVal,
        location: '',
        notes: quickNotes.trim(),
        affectsDriverBalance: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await mutateExpenseRecords<ExternalExpenseRecord>(
        (currentRows) => [record, ...currentRows],
        {
          action: 'create',
          recordId: record.id,
          equipmentId: record.equipmentId,
          newAmount: record.amount,
          newDate: record.date,
          details: `مصروف معدة سريع: ${record.category}`,
        }
      );

      setNotice(`تم حفظ مصروف (${record.category}) بمبلغ ${fmt(amountVal)} ر.س وربطه بالحساب الشهري وإدارة المصروفات`);
      setQuickAmount('');
      setQuickNotes('');
    } catch (err) {
      setError(err instanceof Error ? `تعذر الحفظ: ${err.message}` : 'تعذر حفظ المصروف');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (mode === 'expense') return saveQuickExpense();
    setError(''); setNotice('');
    if (!equipmentId || !equip) return setError('اختر الكرين أولاً');
    if (!client.trim()) return setError('أدخل اسم العميل');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date+'T12:00:00').getTime())) return setError('حدد تاريخاً صحيحاً');
    if (!valid(price) || num(price) <= 0) return setError('أدخل سعر العمل بشكل صحيح');
    if (!valid(expenseAmount)) return setError('تأكد من مبلغ المصروف');

    const priceVal = num(price);
    const paidVal = paymentStatus === 'unpaid' ? 0 : (paid.trim() === '' ? priceVal : num(paid));

    const entry: Entry = {
      id: `bt-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
      mode, equipmentId, equipmentName: equipName, client: client.trim(), date, site: site.trim(),
      description: description.trim(), price: priceVal, paid: paidVal, expenseType: expenseType.trim(),
      expenseAmount: num(expenseAmount), notes: notes.trim(), createdAt: new Date().toISOString(),
    };
    setBusy(true);
    try {
      const next = [entry, ...entries];
      await writeAppState(KEY, next);
      await addToMonthlyLedger(entry);
      try { localStorage.removeItem(KEY); } catch { /* free quota */ }
      setEntries(next);
      window.dispatchEvent(new Event('bakr-trips-updated'));
      setNotice(`تم حفظ ${mode === 'trip' ? 'المشوار' : 'اليومية'} للعميل ${entry.client} (${paidVal >= priceVal ? 'مدفوع' : 'آجل'}) وربطه بالحساب الشهري`);
      setPrice(''); setPaid(''); setPaymentStatus('paid'); setDescription(''); setExpenseType(''); setExpenseAmount('0'); setNotes('');
    } catch (err) {
      setError(err instanceof Error ? `تعذر الحفظ: ${err.message}` : 'تعذر الحفظ؛ راجع مساحة التخزين');
    } finally { setBusy(false); }
  };

  const markAsPaid = async (entryId: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = entries.map(x => x.id === entryId ? { ...x, paid: x.price } : x);
      await writeAppState(KEY, next);
      setEntries(next);
      window.dispatchEvent(new Event('bakr-trips-updated'));
      setNotice('تم تسجيل استلام المبلغ وتحويل الحركة إلى مدفوعة');
    } catch {
      setError('تعذر تحديث حالة الدفع');
    } finally {
      setBusy(false);
    }
  };

  const deleteEntry = async (entryId: string) => {
    const ok = window.confirm('هل تريد حذف هذه الحركة نهائياً؟');
    if (!ok) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = entries.filter(x => x.id !== entryId);
      await writeAppState(KEY, next);
      setEntries(next);
      setSelectedIds(old => old.filter(id => id !== entryId));
      window.dispatchEvent(new Event('bakr-trips-updated'));
      setNotice('تم حذف الحركة بنجاح وتحديث الحساب الشهري');
    } catch {
      setError('تعذر حذف الحركة');
    } finally {
      setBusy(false);
    }
  };

  const makePdf = async (action: 'save' | 'share') => {
    setError(''); setNotice('');
    if (selected.length === 0) return setError('حدد حركة واحدة على الأقل لإصدار الكشف');
    if (!reportRef.current || busy) return;
    setBusy(true);
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const pages = Array.from(reportRef.current.querySelectorAll<HTMLElement>('[data-statement-page]'));
      const pdf = new jsPDF({ orientation:'portrait', unit:'mm', format:'a4', compress:true });
      for (let i=0; i<pages.length; i++) {
        const canvas = await html2canvas(pages[i], { scale: 2.2, backgroundColor:'#ffffff', useCORS:true, logging:false, windowWidth:1200 });
        if(i) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/jpeg',0.9),'JPEG',0,0,210,297);
        canvas.width=0; canvas.height=0;
      }
      const filename = `كشف ${filterMode === 'trip' ? 'مشاوير' : 'يوميات'} - ${safeName(filterClient)} - ${Date.now()}.pdf`;
      const base64 = pdf.output('datauristring').split(',')[1];
      if(action === 'share') {
        const saved = await Filesystem.writeFile({ path:`BAKR-Statements/${filename}`, data:base64, directory:Directory.Cache, recursive:true });
        await Share.share({ title:'كشف حساب العميل - BAKR PRO', url:saved.uri, dialogTitle:'إرسال كشف PDF' });
        setNotice('اختر واتساب لإرسال كشف الحساب');
      } else {
        try { await Filesystem.writeFile({ path:filename, data:base64, directory:Directory.Documents, recursive:true }); setNotice(`تم حفظ ${filename}`); }
        catch { const a=document.createElement('a'); a.href=`data:application/pdf;base64,${base64}`; a.download=filename; document.body.appendChild(a); a.click(); a.remove(); setNotice('تم طلب تنزيل الكشف؛ راجع التنزيلات'); }
      }
    } catch(err) { console.error(err); setError('تعذر إنشاء أو مشاركة كشف PDF؛ تأكد من أذونات الملفات وحاول مجدداً'); }
    finally { setBusy(false); }
  };

  const input = (caption:string, value:string, onChange:(v:string)=>void, type='text', placeholder='') =>
    <label className="block"><span className={label}>{caption}</span><input className={field} type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/></label>;

  return <AppLayout><div dir="rtl" className="w-full pb-8 text-white">
    <header className="rounded-[23px] p-5 mb-4 bg-gradient-to-br from-[#172d48] to-[#071321] border border-amber-500/20">
      <div className="text-amber-400 text-[10px] font-black tracking-widest">BAKR PRO</div>
      <h1 className="text-[21px] font-black mt-1">مشاوير يومية</h1>
      <p className="text-slate-300 text-[12px] mt-1">تسجيل سريع • مصاريف معدات • حسابات العملاء</p>
    </header>
    {error && <p role="alert" className="rounded-xl p-3 bg-red-950 text-red-200 mb-3 text-sm">{error}</p>}
    {notice && <p role="status" className="rounded-xl p-3 bg-green-950 text-green-200 mb-3 text-sm">{notice}</p>}
    <section className={section}>
      <h2 className="text-[15px] font-black mb-3">نوع التسجيل</h2>
      <div className="grid grid-cols-3 gap-2 mb-4">
        {([['trip','مشوار'],['daily','يومية'],['expense','مصروف معدة']] as const).map(([v,n])=>(
          <button key={v} type="button" onClick={()=>{setMode(v);setError('');setNotice('');}} className={`rounded-xl py-3 font-black text-[13px] ${mode===v?(v==='expense'?'bg-red-600 text-white':'bg-amber-500 text-[#101b2c]'):'bg-[#091525] text-slate-200 border border-white/10'}`}>{n}</button>
        ))}
      </div>

      {mode === 'expense' ? (
        <div className="space-y-3">
          {input('التاريخ',date,setDate,'date')}
          <label className="block"><span className={label}>الكرين / المعدة</span><select className={field} value={equipmentId} onChange={e=>setEquipmentId(e.target.value)} disabled={loading}>
            <option value="">{loading?'جاري تحميل الكرينات':'اختر الكرين'}</option>
            {equipment.map(e=><option key={e.id} value={String(e.id)}>{e.name}</option>)}
          </select></label>
          <div>
            <span className={label}>اختيار سريع</span>
            <div className="flex flex-wrap gap-2">
              {QUICK_CATEGORIES.map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setQuickCategory(cat)}
                  className={`px-3 py-2 rounded-xl text-[12px] font-bold border ${quickCategory===cat?'bg-amber-500 text-[#101b2c] border-amber-400':'bg-[#091525] text-slate-200 border-white/10'}`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
          {input('وصف المصروف',quickCategory,setQuickCategory,'text','مثال: ديزل أو قطع غيار')}
          {input('مبلغ المصروف (ريال)',quickAmount,setQuickAmount,'text','0')}
          {input('ملاحظات (اختياري)',quickNotes,setQuickNotes,'text','أي تفاصيل إضافية')}
          <button type="button" disabled={busy||loading} onClick={() => void saveQuickExpense()} className="w-full rounded-2xl py-4 bg-red-600 text-white font-black mt-2 flex justify-center items-center gap-2 disabled:opacity-50"><Wrench size={18}/> حفظ مصروف المعدة</button>
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {input('التاريخ',date,setDate,'date')}
            <label className="block"><span className={label}>الكرين / المعدة</span><select className={field} value={equipmentId} onChange={e=>setEquipmentId(e.target.value)} disabled={loading}>
              <option value="">{loading?'جاري تحميل الكرينات':'اختر الكرين'}</option>
              {equipment.map(e=><option key={e.id} value={String(e.id)}>{e.name}</option>)}
            </select></label>
            {input('اسم العميل',client,setClient,'text','اسم الشركة أو الزبون')}
            {input('موقع العمل',site,setSite,'text','مثال: خميس مشيط')}
            {input(mode==='trip'?'وصف المشوار (اختياري)':'وصف اليومية (اختياري)',description,setDescription,'text','مثال: رفع كونتينر')}
            {input(mode==='trip'?'سعر المشوار (ريال)':'سعر اليومية (ريال)',price,setPrice,'text','0')}
            <div>
              <span className={label}>حالة الدفع</span>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => { setPaymentStatus('paid'); setPaid(price); }} className={`rounded-xl py-2.5 font-black text-[13px] ${paymentStatus==='paid'?'bg-green-700 text-white':'bg-[#091525] text-slate-300 border border-white/10'}`}>مدفوع (كاش)</button>
                <button type="button" onClick={() => { setPaymentStatus('unpaid'); setPaid('0'); }} className={`rounded-xl py-2.5 font-black text-[13px] ${paymentStatus==='unpaid'?'bg-amber-600 text-white':'bg-[#091525] text-slate-300 border border-white/10'}`}>آجل (لم يُدفع)</button>
              </div>
            </div>
            {paymentStatus === 'paid' && input('المبلغ المستلم (اتركه فارغاً إذا مدفوع كامل)',paid,setPaid,'text',price || '0')}
          </div>
          <details className="mt-4 text-[12px] text-slate-300"><summary className="cursor-pointer font-bold">مصروف وملاحظات (اختياري)</summary>
            <div className="space-y-3 pt-3">
              {input('بيان المصروف',expenseType,setExpenseType,'text','ديزل أو غيره')}
              {input('مبلغ المصروف',expenseAmount,setExpenseAmount,'text','0')}
              {input('ملاحظات',notes,setNotes)}
            </div>
          </details>
          <button type="button" disabled={busy||loading} onClick={() => void save()} className="w-full rounded-2xl py-4 bg-green-700 text-white font-black mt-4 flex justify-center items-center gap-2 disabled:opacity-50"><Save size={19}/> حفظ {mode==='trip'?'المشوار':'اليومية'}</button>
        </>
      )}
    </section>

    <button type="button" onClick={()=>{setShowStatement(x=>!x);setError('');}} className="w-full rounded-2xl py-4 mb-4 bg-amber-500 text-[#101b2c] font-black flex justify-center items-center gap-2"><FileText size={19}/> استخراج كشف حساب العميل</button>
    {showStatement && <section className={section}>
      <h2 className="font-black mb-3">استخراج كشف حساب العميل</h2>
      <div className="grid grid-cols-2 gap-2 mb-4">{([['trip','مشاوير'],['daily','يوميات']] as const).map(([m,t])=><button type="button" key={m} onClick={()=>{setFilterMode(m);selectFilter(filterClient,m,filterEquipment,from,to);}} className={`py-3 rounded-xl font-black ${filterMode===m?'bg-amber-500 text-[#101b2c]':'bg-[#091525] border border-white/10'}`}>{t}</button>)}</div>
      <div className="space-y-3">
        <label className="block"><span className={label}>العميل</span><select className={field} value={filterClient} onChange={e=>{setFilterClient(e.target.value);selectFilter(e.target.value,filterMode,filterEquipment,from,to);}}><option value="">اختر العميل</option>{clients.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
        <label className="block"><span className={label}>الكرين (اختياري: جميع الكرينات)</span><select className={field} value={filterEquipment} onChange={e=>{setFilterEquipment(e.target.value);selectFilter(filterClient,filterMode,e.target.value,from,to);}}><option value="">جميع الكرينات</option>{equipment.map(e=><option key={e.id} value={String(e.id)}>{e.name}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-2">{input('من تاريخ',from,v=>{setFrom(v);selectFilter(filterClient,filterMode,filterEquipment,v,to);},'date')}{input('إلى تاريخ',to,v=>{setTo(v);selectFilter(filterClient,filterMode,filterEquipment,from,v);},'date')}</div>
      </div>
      <div className="flex justify-between items-center mt-4 mb-2"><b className="text-[13px]">{filterMode==='trip'?'المشاوير':'اليوميات'} المسجلة ({matching.length})</b><button type="button" className="text-amber-400 text-[12px]" onClick={()=>setSelectedIds(matching.map(x=>x.id))}>تحديد الكل</button></div>
      <div className="max-h-64 overflow-y-auto space-y-2">{matching.map(x=><label key={x.id} className="flex gap-2 items-center rounded-xl p-3 bg-[#091525] border border-white/10 text-[12px]"><input type="checkbox" checked={selectedIds.includes(x.id)} onChange={e=>setSelectedIds(old=>e.target.checked?[...old,x.id]:old.filter(id=>id!==x.id))}/><span className="flex-1">{x.date} • {x.equipmentName}<br/><span className="text-slate-400">{x.description || x.site || 'شغل كرين'}</span></span><b>{fmt(x.price)} ر.س</b></label>)}</div>
      {filterClient && matching.length===0 && <p className="text-slate-400 text-xs py-3">لا توجد حركات ضمن الاختيارات. السجلات القديمة التي لم يُسجل فيها اسم عميل لا يمكن تصنيفها تلقائياً.</p>}
      <div className="bg-[#091525] border border-white/10 rounded-xl p-3 mt-3 text-[13px] leading-8"><div>الحركات المحددة: <b>{selected.length}</b></div><div>الإجمالي: <b>{fmt(total)} ر.س</b></div><div>المستلم: <b>{fmt(received)} ر.س</b></div><div className="text-amber-400 font-black">المتبقي: {fmt(balance)} ر.س</div></div>
      <div className="grid grid-cols-2 gap-2 mt-4"><button disabled={!selected.length||busy} type="button" className="bg-slate-700 rounded-xl py-3 font-black disabled:opacity-40" onClick={()=>void makePdf('save')}><FileText className="inline" size={16}/> حفظ PDF</button><button disabled={!selected.length||busy} type="button" className="bg-green-700 rounded-xl py-3 font-black disabled:opacity-40" onClick={()=>void makePdf('share')}><Send className="inline" size={16}/> إرسال واتساب</button></div>
    </section>}
    <section className={section}>
      <h2 className="font-black text-[14px] mb-3">آخر الحركات المحفوظة</h2>
      {entries.length === 0 ? (
        <p className="text-slate-400 text-xs">لم تُسجل حركات جديدة بعد.</p>
      ) : (
        entries.slice(0, 15).map(x => {
          const isUnpaid = x.paid < x.price;
          return (
            <div key={x.id} className="py-2.5 border-b border-white/10 text-[12px] flex justify-between items-center gap-2">
              <span className="flex-1">
                <b>{x.client}</b> • {x.mode === 'trip' ? 'مشوار' : 'يومية'}{' '}
                {isUnpaid && <span className="px-1.5 py-0.5 rounded bg-amber-900/70 text-amber-300 text-[10px] font-bold">آجل</span>}
                <br />
                <span className="text-slate-400">{x.date} • {x.equipmentName} {x.description ? `• ${x.description}` : ''}</span>
              </span>
              <b className={`${isUnpaid ? 'text-amber-400' : 'text-green-400'} whitespace-nowrap`}>{fmt(x.price)} ر.س</b>
              {isUnpaid && (
                <button
                  type="button"
                  onClick={() => void markAsPaid(x.id)}
                  disabled={busy}
                  className="p-2 rounded-lg bg-green-900/60 text-green-200 hover:bg-green-800"
                  title="تم الاستلام"
                >
                  <CheckCircle2 size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void deleteEntry(x.id)}
                disabled={busy}
                className="p-2 rounded-lg bg-red-900/60 text-red-200 hover:bg-red-800"
                title="حذف الحركة"
              >
                <Trash2 size={15} />
              </button>
            </div>
          );
        })
      )}
    </section>
    <button type="button" onClick={()=>equipmentId && navigate(`/monthly/${equipmentId}`)} className="w-full rounded-2xl py-3 bg-[#12243a] border border-amber-500/20 text-amber-400 text-[12px] font-bold"><ExternalLink className="inline me-2" size={15}/> فتح الحساب الشهري للكرين</button>
    <div aria-hidden="true" style={{position:'fixed',left:-12000,top:0,width:794,pointerEvents:'none'}} ref={reportRef}>
      {Array.from({length:Math.max(1,Math.ceil(selected.length/12))},(_,page)=>{
        const rows=selected.slice(page*12,(page+1)*12); const last=page===Math.max(1,Math.ceil(selected.length/12))-1;
        return <div data-statement-page="true" key={page} dir="rtl" style={{height:1123,width:794,boxSizing:'border-box',padding:48,background:'#fff',color:'#12233d',fontFamily:'Tahoma, Arial, sans-serif',position:'relative'}}>
          <div style={{background:'#132b46',color:'white',padding:25,borderRadius:12,display:'flex',justifyContent:'space-between'}}><div><b style={{fontSize:26}}>BAKR <span style={{color:'#d5aa58'}}>PRO</span></b><h2 style={{fontSize:23,margin:'6px 0'}}>كشف حساب {filterMode==='trip'?'المشاوير':'اليوميات'}</h2></div><div style={{fontSize:13,textAlign:'left'}}>0558995962<br/>{currentDate()}</div></div>
          <div style={{margin:'25px 0',fontSize:16,lineHeight:2}}><strong>العميل:</strong> {filterClient}<br/><strong>نوع الكشف:</strong> {filterMode==='trip'?'مشاوير':'يوميات'}<br/><strong>الكرين:</strong> {filterEquipment?equipment.find(x=>String(x.id)===filterEquipment)?.name:'جميع الكرينات'}</div>
          <table style={{borderCollapse:'collapse',width:'100%',fontSize:12,tableLayout:'fixed'}}><thead><tr style={{background:'#132b46',color:'#fff'}}>{['م','التاريخ','الكرين','البيان / الموقع','المبلغ'].map(h=><th key={h} style={{padding:12,border:'1px solid #e0e4e9'}}>{h}</th>)}</tr></thead><tbody>{rows.map((x,i)=><tr key={x.id} style={{background:i%2?'#f4f6f8':'white'}}><td style={{padding:11,border:'1px solid #e0e4e9'}}>{page*12+i+1}</td><td style={{padding:11,border:'1px solid #e0e4e9'}}>{x.date}</td><td style={{padding:11,border:'1px solid #e0e4e9',overflowWrap:'anywhere'}}>{x.equipmentName}</td><td style={{padding:11,border:'1px solid #e0e4e9',overflowWrap:'anywhere'}}>{x.description || x.site || 'شغل كرين'}</td><td style={{padding:11,border:'1px solid #e0e4e9',whiteSpace:'nowrap'}}>{fmt(x.price)}</td></tr>)}</tbody></table>
          {last&&<div style={{marginTop:24,background:'#f2f5f8',padding:18,borderRadius:8,fontSize:17,lineHeight:2}}><div>عدد الحركات: <b>{selected.length}</b></div><div>إجمالي الأعمال: <b>{fmt(total)} ر.س</b></div><div>المستلم المسجل لهذه الحركات: <b>{fmt(received)} ر.س</b></div><div style={{fontWeight:900,fontSize:20}}>المتبقي: {fmt(balance)} ر.س</div></div>}
          <div style={{position:'absolute',bottom:35,right:48,left:48,borderTop:'1px solid #ddd',paddingTop:10,display:'flex',justifyContent:'space-between',fontSize:11,color:'#64748b'}}><span>BAKR PRO • كشف حساب العميل</span><span>صفحة {page+1} / {Math.max(1,Math.ceil(selected.length/12))}</span></div>
        </div>;
      })}
    </div>
  </div></AppLayout>;
}
export default DailyTripsPage;
