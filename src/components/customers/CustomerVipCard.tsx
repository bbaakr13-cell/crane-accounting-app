import React, { useEffect, useState } from 'react';
import { Crown, Save, RotateCcw } from 'lucide-react';

type Props = {
  customerId: string | number;
  customerName: string;
  customerPhone?: string;
  jobs?: readonly unknown[];
};
type VipSettings = { enabled: boolean; discount: number; note: string };
const KEY = 'bakr_pro_customer_vip_settings_v1';
const initial: VipSettings = { enabled: false, discount: 0, note: '' };

function readSettings(customerId: string | number): VipSettings {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Partial<VipSettings>>;
    const saved = all[String(customerId)];
    if (!saved || typeof saved !== 'object') return { ...initial };
    return {
      enabled: saved.enabled === true,
      discount: Math.max(0, Math.min(100, Number(saved.discount) || 0)),
      note: typeof saved.note === 'string' ? saved.note : '',
    };
  } catch { return { ...initial }; }
}

/** Loyalty settings are UI-only and never modify jobs, payments or invoices. */
export function CustomerVipCard({ customerId, customerName, customerPhone = '', jobs = [] }: Props) {
  const [settings, setSettings] = useState<VipSettings>(() => readSettings(customerId));
  const [message, setMessage] = useState('');
  useEffect(() => { setSettings(readSettings(customerId)); setMessage(''); }, [customerId]);
  const save = () => {
    try {
      const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, VipSettings>;
      all[String(customerId)] = settings;
      localStorage.setItem(KEY, JSON.stringify(all));
      setMessage('تم حفظ إعدادات VIP على هذا الجهاز');
    } catch { setMessage('تعذر حفظ الإعدادات على هذا الجهاز'); }
  };
  const reset = () => {
    setSettings({ ...initial });
    try {
      const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, VipSettings>;
      delete all[String(customerId)];
      localStorage.setItem(KEY, JSON.stringify(all));
      setMessage('تمت استعادة إعدادات VIP الافتراضية');
    } catch { setMessage('تعذر حفظ التغيير'); }
  };
  return (
    <section dir="rtl" aria-label="بطاقة VIP للعميل" className="mb-4 rounded-2xl border border-amber-500/50 bg-gradient-to-br from-slate-900 to-slate-800 p-4 text-white shadow-lg">
      <div className="mb-3 flex items-center gap-2 text-amber-300"><Crown size={23}/><strong>BAKR PRO VIP</strong></div>
      <p className="text-base font-bold">{customerName}</p>
      {customerPhone && <p className="mt-1 text-xs text-slate-300" dir="ltr">{customerPhone}</p>}
      <p className="mt-2 text-xs text-slate-300">عدد الأعمال المسجلة: {jobs.length}</p>
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={settings.enabled} onChange={e => setSettings(s => ({ ...s, enabled: e.target.checked }))}/>
        تفعيل عضوية VIP
      </label>
      <label className="mt-3 block text-sm">نسبة الخصم المخصصة (%)
        <input className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-white" type="number" min="0" max="100" step="0.5" value={settings.discount} onChange={e => setSettings(s => ({ ...s, discount: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))}/>
      </label>
      <label className="mt-3 block text-sm">ملاحظات العضوية
        <textarea className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-white" rows={2} value={settings.note} onChange={e => setSettings(s => ({ ...s, note: e.target.value }))}/>
      </label>
      <p className="mt-2 text-xs text-amber-200">الخصم هنا إعداد للعميل فقط، ولا يُطبّق تلقائيًا على الفواتير أو السجلات المالية.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={save} className="flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950"><Save size={16}/> حفظ</button>
        <button type="button" onClick={reset} className="flex items-center gap-2 rounded-lg border border-slate-500 px-4 py-2 text-sm"><RotateCcw size={16}/> استعادة</button>
      </div>
      {message && <p role="status" className="mt-2 text-xs text-amber-200">{message}</p>}
    </section>
  );
}
export default CustomerVipCard;
