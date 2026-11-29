import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Plus, Minus, Share2, ShieldCheck, Save, Check } from 'lucide-react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

type Stamp = { id: string; kind: 'manual' | 'job'; jobId?: string; date: string; note?: string };
type CardData = {
  target: number;
  rewardType: 'percentage' | 'amount' | 'gift' | 'none';
  rewardValue: string;
  rewardNote: string;
  stamps: Stamp[];
};
type CustomerJob = { id: string; date?: string; jobType?: string; workAmount?: number };
const blank: CardData = { target: 4, rewardType: 'none', rewardValue: '', rewardNote: '', stamps: [] };
const storageKey = (id: string) => `bakr-pro-vip-customer-v1-${id}`;
const iconImage = `${import.meta.env.BASE_URL || '/'}vip-sany-crane.webp`;
const makeStampId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function readCard(id: string): CardData {
  try {
    const raw = localStorage.getItem(storageKey(id));
    if (!raw) return { ...blank, stamps: [] };
    const stored = JSON.parse(raw) as Partial<CardData>;
    return {
      target: Math.max(1, Math.min(30, Number(stored.target) || 4)),
      rewardType: ['percentage', 'amount', 'gift', 'none'].includes(String(stored.rewardType)) ? stored.rewardType! : 'none',
      rewardValue: String(stored.rewardValue ?? ''),
      rewardNote: String(stored.rewardNote ?? ''),
      stamps: Array.isArray(stored.stamps) ? stored.stamps.filter(s => !!s?.id) : [],
    };
  } catch { return { ...blank, stamps: [] }; }
}
const cleanFilename = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-').slice(0, 75);

export function CustomerVipCard({ customerId, customerName, customerPhone = '', jobs = [] }: {
  customerId: string; customerName: string; customerPhone?: string; jobs?: CustomerJob[];
}) {
  const [card, setCard] = useState<CardData>(() => readCard(customerId));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [jobToApprove, setJobToApprove] = useState('');
  const previewRef = useRef<HTMLDivElement>(null);
  const [loadedId, setLoadedId] = useState(customerId);

  useEffect(() => {
    setCard(readCard(customerId));
    setLoadedId(customerId);
    setJobToApprove('');
  }, [customerId]);
  useEffect(() => {
    if (loadedId !== customerId) return;
    try { localStorage.setItem(storageKey(customerId), JSON.stringify(card)); }
    catch { setStatus('مساحة التخزين ممتلئة. خذ نسخة احتياطية قبل إضافة أختام أخرى.'); }
  }, [customerId, card, loadedId]);

  const progress = Math.min(card.stamps.length, card.target);
  const approvedJobs = useMemo(() => new Set(card.stamps.map(s => s.jobId).filter(Boolean)), [card.stamps]);
  const eligibleJobs = jobs.filter(j => !!j.id && !approvedJobs.has(j.id));
  const reward = card.rewardType === 'percentage' && card.rewardValue ? `خصم ${card.rewardValue}%`
    : card.rewardType === 'amount' && card.rewardValue ? `خصم ${card.rewardValue} ريال`
    : card.rewardType === 'gift' ? (card.rewardNote.trim() || 'مكافأة يحددها صاحب الخدمة')
    : 'تُحدد المكافأة من الإدارة';

  const message = `🏗️ *BAKR PRO VIP* 👑\n\nعميلنا العزيز *${customerName}*،\nشكراً لثقتك بخدمات تأجير الكرينات والبوم ترك.\n\n🎫 هذه بطاقة الولاء الخاصة بك.\n⭐ أختامك الحالية: *${progress} من ${card.target}*\n🎁 مكافأتك عند اكتمال الأختام: *${reward}*\n\nيُضاف ختم بعد كل عملية تأجير مؤهلة يعتمدها صاحب الخدمة. وتخضع المكافأة لشروط بطاقتك.\n\n📄 أرفقنا لك بطاقة VIP بصيغة PDF للاحتفاظ بها.\n\nBAKR PRO – خميس مشيط وأبها وعسير`;

  function addManualStamp() {
    if (!window.confirm(`إضافة ختم يدوي للعميل ${customerName}؟`)) return;
    setCard(prev => ({ ...prev, stamps: [...prev.stamps, { id: makeStampId(), kind: 'manual', date: new Date().toISOString(), note: 'ختم يدوي معتمد' }] }));
  }
  function approveJob() {
    if (!jobToApprove || approvedJobs.has(jobToApprove)) return;
    const job = jobs.find(j => j.id === jobToApprove);
    if (!job || !window.confirm('تأكد أن العمل مكتمل ومؤهل للختم. هل تريد اعتماده؟')) return;
    setCard(prev => {
      if (prev.stamps.some(s => s.jobId === jobToApprove)) return prev;
      return { ...prev, stamps: [...prev.stamps, { id: makeStampId(), kind: 'job', jobId: jobToApprove, date: new Date().toISOString(), note: job.jobType || 'مشوار معتمد' }] };
    });
    setJobToApprove('');
  }
  function removeLast() {
    if (!card.stamps.length || !window.confirm('إلغاء آخر ختم مسجل لهذا العميل؟')) return;
    setCard(prev => ({ ...prev, stamps: prev.stamps.slice(0, -1) }));
  }

  async function makePdf() {
    if (!previewRef.current) throw new Error('لا توجد بطاقة جاهزة');
    // Render the card at a stable design width, not at the narrow phone width.
    // Its natural height is measured after layout so the last line cannot be cropped.
    const element = previewRef.current;
    const canvas = await html2canvas(element, {
      scale: 2,
      backgroundColor: '#fcfaf5',
      useCORS: true,
      scrollX: 0,
      scrollY: -window.scrollY,
      windowWidth: 720,
      onclone(doc) {
        const clone = doc.getElementById('bakr-vip-export-card');
        if (clone) {
          clone.style.width = '560px';
          clone.style.maxWidth = '560px';
          clone.style.height = 'auto';
          clone.style.maxHeight = 'none';
          clone.style.overflow = 'visible';
          clone.style.boxShadow = 'none';
          clone.style.margin = '0';
        }
      },
    });
    if (!canvas.width || !canvas.height) throw new Error('تعذر تصوير البطاقة');
    const image = canvas.toDataURL('image/png');
    const pdfWidth = 112;
    const padding = 3;
    const imageW = pdfWidth - padding * 2;
    const imageH = imageW * canvas.height / canvas.width;
    const pdfHeight = imageH + padding * 2;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [pdfWidth, pdfHeight], compress: true });
    pdf.addImage(image, 'PNG', padding, padding, imageW, imageH, undefined, 'FAST');
    return pdf;
  }
  // A single user action prepares a PDF and its explanatory caption.
  // Android's native share sheet lets the user select WhatsApp and confirm the recipient.
  // The public Capacitor Share API cannot force a specific WhatsApp conversation.
  async function shareVipCard() {
    if (busy) return;
    setBusy(true);
    setStatus('جاري تجهيز بطاقة PDF ورسالة العميل...');
    try {
      const pdf = await makePdf();
      const name = `BAKR-PRO-VIP-${cleanFilename(customerName)}.pdf`;
      const base64 = pdf.output('datauristring').split(',')[1];
      const file = await Filesystem.writeFile({
        directory: Directory.Cache,
        path: name,
        data: base64,
        recursive: true,
      });
      // Not every share target preserves both caption and attachment; make the text
      // available to copy if WhatsApp drops the caption.
      await Share.share({
        title: `بطاقة VIP - ${customerName}`,
        text: message,
        url: file.uri,
        dialogTitle: `مشاركة بطاقة VIP مع ${customerName}`,
      });
      setStatus('اختر واتساب ثم محادثة العميل، وتأكد أن ملف PDF والرسالة موجودان قبل الإرسال. إن اختفى النص، استخدم «نسخ الرسالة».');
    } catch (error) {
      console.error('BAKR VIP SHARE:', error);
      setStatus('تعذرت المشاركة. تأكد من توفر تطبيق واتساب وصلاحية مشاركة الملفات.');
    } finally {
      setBusy(false);
    }
  }

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message);
      setStatus('تم نسخ رسالة البطاقة. الصقها في محادثة العميل إذا لم تظهر مع PDF.');
    } catch {
      setStatus('تعذر نسخ الرسالة تلقائياً على هذا الجهاز.');
    }
  }

  const fieldClass = 'w-full rounded-xl border border-white/15 bg-[#111f33] text-white px-3 py-2.5 text-sm outline-none focus:border-amber-400';
  return (
    <section dir="rtl" className="my-5 space-y-3">
      <div className="flex items-center gap-2 text-amber-300 text-base font-bold"><Crown size={20} /> بطاقة الولاء الرقمية • BAKR PRO VIP</div>
      {/* The approved navy/cream/gold preview; no forced aspect ratio or fixed height. */}
      <div
        id="bakr-vip-export-card"
        ref={previewRef}
        dir="rtl"
        style={{
          width: '100%', maxWidth: 560, margin: '0 auto', color: '#17263a',
          background: '#fcfaf5', border: '1px solid #d6c29a', borderRadius: 22,
          boxSizing: 'border-box', overflow: 'hidden', fontFamily: 'Arial, sans-serif',
          lineHeight: 1.55, overflowWrap: 'anywhere', boxShadow: '0 8px 25px #00000024',
        }}
      >
        <div style={{ background: '#101f32', color: '#fff', padding: '22px 22px 20px', borderBottom: '4px solid #c8a365' }}>
          <div dir="ltr" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingBottom: 20 }}>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: 24, lineHeight: 1.1, fontWeight: 900, letterSpacing: 1.2 }}>
                BAKR <span style={{ color: '#d9b879' }}>PRO</span>
              </div>
              <div style={{ color: '#b4c2d2', fontSize: 9, letterSpacing: 2.1, marginTop: 5 }}>CUSTOMER PRIVILEGES</div>
            </div>
            <div style={{ color: '#e8cf9c', border: '1px solid #9c8052', borderRadius: 6, padding: '5px 10px', fontSize: 12, fontWeight: 800, letterSpacing: 1.1, whiteSpace: 'nowrap' }}>VIP GOLD</div>
          </div>
          <div style={{ fontSize: 13, color: '#d9b879', fontWeight: 700 }}>بطاقة الولاء الرقمية</div>
          <div style={{ marginTop: 5, color: '#bac8d7', fontSize: 12 }}>العميل المميز</div>
          <div style={{ marginTop: 1, fontSize: 29, fontWeight: 900, lineHeight: 1.35, wordBreak: 'break-word' }}>{customerName}</div>
          <div style={{ color: '#c6d1dd', fontSize: 12, marginTop: 9 }}>تأجير كرينات وبوم ترك</div>
        </div>
        <div style={{ padding: '19px 20px 17px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div>
              <div style={{ fontSize: 17, color: '#17263a', fontWeight: 900 }}>رصيد الأختام</div>
              <div style={{ fontSize: 11, color: '#687383', marginTop: 2 }}>كل خدمة معتمدة تقرّبك من مكافأتك</div>
            </div>
            <div dir="ltr" style={{ fontSize: 16, color: '#657283', whiteSpace: 'nowrap', fontWeight: 700 }}>
              <span style={{ color: '#17263a', fontWeight: 900, fontSize: 29 }}>{progress}</span> / {card.target}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 9, marginTop: 16 }}>
            {Array.from({ length: card.target }, (_, i) => {
              const earned = i < progress;
              return (
                <div key={i} style={{ minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                  <div style={{ width: '100%', maxWidth: 90, aspectRatio: '1 / 1', borderRadius: '50%', background: earned ? '#f3e8cf' : '#f0f1ef', border: earned ? '2px solid #b18a49' : '1px dashed #9da8b0', boxSizing: 'border-box', position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 7 }}>
                    <img src={iconImage} alt="كرين" style={{ display: 'block', width: '100%', height: '75%', objectFit: 'contain', opacity: earned ? 1 : .23, filter: earned ? 'none' : 'grayscale(1)' }} />
                    {earned && <span style={{ position: 'absolute', bottom: 0, left: 0, background: '#1e6451', color: '#fff', border: '2px solid #fcfaf5', borderRadius: '50%', width: 21, height: 21, lineHeight: '17px', textAlign: 'center', fontSize: 12, fontWeight: 900 }}>✓</span>}
                  </div>
                  <span style={{ color: earned ? '#79602f' : '#727e89', fontSize: 10, fontWeight: earned ? 800 : 400 }}>{earned ? 'مكتمل' : `ختم ${i + 1}`}</span>
                </div>
              );
            })}
          </div>
          <div style={{ height: 5, borderRadius: 6, background: '#e2e2df', marginTop: 15 }}>
            <div style={{ height: '100%', width: `${Math.min(100, (progress / card.target) * 100)}%`, background: '#b18a49', borderRadius: 6 }} />
          </div>
          <div style={{ color: '#425368', fontSize: 12, fontWeight: 700, marginTop: 7 }}>
            {progress >= card.target ? 'اكتملت الأختام — المكافأة حسب شروط البطاقة' : `متبقي ${card.target - progress} من الأختام للحصول على المكافأة`}
          </div>
          <div style={{ marginTop: 19, background: '#f1e7d3', border: '1px solid #d1b47b', borderRadius: 12, padding: '15px 15px 13px' }}>
            <div style={{ fontSize: 11, color: '#765b2d', fontWeight: 800 }}>مكافأة العضوية</div>
            <div style={{ fontSize: 28, fontWeight: 900, color: '#17263a', lineHeight: 1.3, marginTop: 4 }}>{reward}</div>
            <div style={{ fontSize: 12, color: '#5f533e', marginTop: 7 }}>عند اكتمال الأختام وفق الشروط المحددة</div>
            {card.rewardNote.trim() && card.rewardType !== 'gift' && <div style={{ fontSize: 11, color: '#5f533e', marginTop: 5 }}>{card.rewardNote.trim()}</div>}
          </div>
          <div style={{ marginTop: 16, fontSize: 11, lineHeight: 1.65, color: '#4f5c6b' }}>
            <div style={{ color: '#24364a', fontWeight: 800, fontSize: 12, marginBottom: 4 }}>شروط الاستفادة</div>
            <div>يُضاف ختم لكل عملية تأجير مؤهلة ومكتملة ومعتمدة. تخضع المكافأة لاعتماد صاحب الخدمة.</div>
          </div>
        </div>
        <div style={{ background: '#101f32', color: '#e8cf9c', padding: '12px 16px', textAlign: 'center', fontSize: 11, lineHeight: 1.6 }}>
          <div style={{ color: '#fff', fontWeight: 700 }}>شكراً لثقتكم بنا</div>
          <div style={{ marginTop: 2 }}>خميس مشيط · أبها · عسير والمناطق المجاورة</div>
        </div>
      </div>
      <div className="p-4 rounded-2xl border border-amber-400/25 bg-[#0a1728] space-y-3">
        <div className="text-sm font-bold text-white flex gap-2 items-center"><ShieldCheck size={17} className="text-amber-300" /> إدارة البطاقة — للمدير فقط</div>
        <label className="block text-xs text-slate-300">عدد الأختام المطلوب
          <input className={fieldClass + ' mt-1'} type="number" min={1} max={30} inputMode="numeric" value={card.target} onChange={e => setCard(c => ({ ...c, target: Math.max(1, Math.min(30, Number(e.target.value) || 1)) }))} />
        </label>
        <label className="block text-xs text-slate-300">نوع المكافأة
          <select className={fieldClass + ' mt-1'} value={card.rewardType} onChange={e => setCard(c => ({ ...c, rewardType: e.target.value as CardData['rewardType'] }))}>
            <option value="none">بدون خصم حتى أحدده</option><option value="percentage">خصم بالنسبة المئوية</option><option value="amount">خصم بمبلغ ريال</option><option value="gift">مكافأة / خدمة خاصة</option>
          </select>
        </label>
        {(card.rewardType === 'percentage' || card.rewardType === 'amount') && <label className="block text-xs text-slate-300">{card.rewardType === 'percentage' ? 'نسبة الخصم %' : 'قيمة الخصم بالريال'}
          <input className={fieldClass + ' mt-1'} type="number" min={0} max={card.rewardType === 'percentage' ? 100 : undefined} inputMode="decimal" value={card.rewardValue} onChange={e => setCard(c => ({ ...c, rewardValue: e.target.value }))} placeholder="أنت تحدد" />
        </label>}
        <label className="block text-xs text-slate-300">المكافأة أو شروطها (اختياري)
          <input className={fieldClass + ' mt-1'} value={card.rewardNote} onChange={e => setCard(c => ({ ...c, rewardNote: e.target.value }))} placeholder="مثال: على التأجير القادم" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={addManualStamp} className="flex items-center justify-center gap-1 rounded-xl bg-amber-400 text-[#071527] text-sm font-bold p-3"><Plus size={17}/> إضافة ختم</button>
          <button type="button" onClick={removeLast} disabled={!card.stamps.length} className="flex items-center justify-center gap-1 rounded-xl bg-white/10 text-white text-sm font-bold p-3 disabled:opacity-40"><Minus size={17}/> إلغاء آخر ختم</button>
        </div>
        <div className="rounded-xl bg-[#14243b] p-3 space-y-2">
          <div className="text-xs font-bold text-slate-200">اعتماد ختم من عمل العميل (بعد اكتماله)</div>
          <select className={fieldClass} value={jobToApprove} onChange={e => setJobToApprove(e.target.value)}>
            <option value="">اختر عملاً لم يعتمد له ختم</option>
            {eligibleJobs.map(j => <option key={j.id} value={j.id}>{j.date || ''} — {j.jobType || 'عمل'} — {j.workAmount ?? 0} ر.س</option>)}
          </select>
          <button type="button" disabled={!jobToApprove} onClick={approveJob} className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-700 text-white text-sm font-bold p-2.5 disabled:opacity-40"><Check size={16}/> اعتماد ختم لهذا العمل</button>
          <p className="text-xs text-slate-400">لا تُحتسب نفس العملية مرتين. لا يعني دفع قيمة العمل اكتماله؛ أنت تعتمد العمل بعد التأكد.</p>
        </div>
        <button type="button" onClick={shareVipCard} disabled={busy} className="rounded-xl w-full bg-gradient-to-l from-emerald-600 to-[#165b49] border border-emerald-300/20 text-white p-4 font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50">
          <Share2 size={19}/>{busy ? 'جاري تجهيز PDF والرسالة...' : 'إرسال بطاقة VIP للعميل (PDF + رسالة)'}
        </button>
        {customerPhone && <p className="text-xs text-emerald-200 text-center">رقم العميل المحفوظ: <b dir="ltr">{customerPhone}</b> — اختر محادثته من واتساب عند المشاركة.</p>}
        <button type="button" onClick={copyMessage} className="w-full text-xs text-slate-300 underline underline-offset-4 py-1">نسخ رسالة البطاقة عند الحاجة</button>
        <div className="text-xs text-slate-400 flex items-center gap-2"><Save size={15}/> يتم حفظ إعدادات البطاقة والأختام محلياً على هذا الجهاز فقط</div>
        {status && <div className="text-xs text-amber-200" role="status">{status}</div>}
      </div>
    </section>
  );
}
