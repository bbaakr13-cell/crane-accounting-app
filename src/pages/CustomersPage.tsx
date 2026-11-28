import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users, Plus, Search, UserPlus, ContactRound, ShieldCheck, Loader2, X, ChevronLeft, BriefcaseBusiness } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { CapacitorContacts, ContactProperty } from '@capgo/capacitor-contacts';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { fetchAllCustomersWithTotals, createCustomer, type CustomerWithTotals } from '@/lib/customers';
import { formatSAR } from '@/lib/format';

type PhoneContact = { name: string; phone: string };

function digits(value: string) {
  return String(value || '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\D/g, '');
}

function comparePhone(value: string): string {
  let n = digits(value);
  if (n.startsWith('00966')) n = n.slice(5);
  else if (n.startsWith('966')) n = n.slice(3);
  if (n.startsWith('0') && n.length === 10) n = n.slice(1);
  return n;
}

export function CustomersPage() {
  const navigate = useNavigate();
  const [customers, setCustomers] = useState<CustomerWithTotals[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [contactBusy, setContactBusy] = useState(false);
  const [contactsEnabled, setContactsEnabled] = useState(false);
  const [phoneContacts, setPhoneContacts] = useState<PhoneContact[]>([]);
  const [matches, setMatches] = useState<PhoneContact[]>([]);
  const [foundExisting, setFoundExisting] = useState<CustomerWithTotals | null>(null);
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const list = await fetchAllCustomersWithTotals();
      setCustomers(Array.isArray(list) ? list : []);
    } catch (e) {
      console.error('CUSTOMERS LOAD ERROR', e);
      // Never erase already-loaded customers on a transient error.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => { alive.current = false; };
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter(c => String(c.name).toLowerCase().includes(q) || String(c.phone || '').includes(q));
  }, [customers, query]);

  useEffect(() => {
    const key = comparePhone(newPhone);
    setFoundExisting(key.length >= 8 ? customers.find(c => comparePhone(c.phone || '') === key) || null : null);
    if (!contactsEnabled || key.length < 7) {
      setMatches([]);
      return;
    }
    const timer = window.setTimeout(() => {
      const found = phoneContacts.filter(c => comparePhone(c.phone).includes(key)).slice(0, 5);
      setMatches(found);
      const exact = found.filter(c => comparePhone(c.phone) === key);
      if (exact.length === 1 && !newName.trim()) setNewName(exact[0].name);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [newPhone, newName, customers, phoneContacts, contactsEnabled]);

  const reset = () => {
    setNewName('');
    setNewPhone('');
    setError('');
    setMatches([]);
    setFoundExisting(null);
    setShowAdd(false);
    // Do not retain address-book contents after closing the form.
    setPhoneContacts([]);
    setContactsEnabled(false);
  };

  const useSelectedContact = (contact: PhoneContact) => {
    setNewName(contact.name);
    setNewPhone(contact.phone);
    setMatches([]);
    setError('');
  };

  async function chooseFromPhone() {
    if (!Capacitor.isNativePlatform()) {
      setError('اختيار جهات الاتصال متاح داخل تطبيق أندرويد فقط.');
      return;
    }
    setContactBusy(true);
    setError('');
    try {
      // Native picker; reads only the contact explicitly selected, no address-book permission needed.
      const result = await CapacitorContacts.pickContact({ property: ContactProperty.PhoneNumber });
      const item = result.contacts?.[0];
      if (!item) return;
      const phone = item.phoneNumbers?.[0]?.value || '';
      const name = item.fullName || [item.givenName, item.familyName].filter(Boolean).join(' ') || item.organizationName || '';
      if (!phone) { setError('جهة الاتصال المختارة لا تحتوي على رقم جوال.'); return; }
      useSelectedContact({ name, phone });
    } catch (e) {
      console.warn('CONTACT PICK ERROR', e);
      setError('تعذر فتح جهات الاتصال. تأكد من تثبيت نسخة APK الجديدة.');
    } finally {
      setContactBusy(false);
    }
  }

  async function enablePhoneLookup() {
    if (!Capacitor.isNativePlatform()) {
      setError('البحث التلقائي بجهات اتصال الجوال يعمل داخل APK فقط.');
      return;
    }
    setContactBusy(true);
    setError('');
    try {
      // Requires READ_CONTACTS in AndroidManifest.xml, and explicit user consent.
      const permission = await CapacitorContacts.requestPermissions({ permissions: ['readContacts'] });
      if (permission.readContacts !== 'granted' && permission.readContacts !== 'limited') {
        setError('للبحث بالرقم، اسمح بقراءة جهات الاتصال من إعدادات التطبيق. ويمكنك اختيار جهة اتصال بدون هذا الإذن.');
        return;
      }
      const result = await CapacitorContacts.getContacts({ fields: ['fullName', 'givenName', 'familyName', 'organizationName', 'phoneNumbers'] });
      if (!alive.current) return;
      const list: PhoneContact[] = [];
      for (const contact of result.contacts || []) {
        const name = contact.fullName || [contact.givenName, contact.familyName].filter(Boolean).join(' ') || contact.organizationName || '';
        for (const item of contact.phoneNumbers || []) {
          if (name && item.value) list.push({ name, phone: item.value });
        }
      }
      setPhoneContacts(list);
      setContactsEnabled(true);
      const key = comparePhone(newPhone);
      if (key.length >= 7) {
        const next = list.filter(c => comparePhone(c.phone).includes(key)).slice(0, 5);
        setMatches(next);
        if (next.length === 1 && !newName.trim()) setNewName(next[0].name);
      }
    } catch (e) {
      console.error('CONTACT LOOKUP ERROR', e);
      setError('تعذر قراءة جهات الاتصال. قد يلزم إضافة إذن READ_CONTACTS في إعداد بناء أندرويد.');
    } finally {
      setContactBusy(false);
    }
  }

  async function handleAdd() {
    if (!newName.trim()) { setError('الرجاء إدخال اسم العميل أو اختياره من جهات الاتصال'); return; }
    const normalized = comparePhone(newPhone);
    if (normalized.length > 0 && normalized.length < 8) { setError('رقم الجوال غير مكتمل'); return; }
    if (foundExisting) { setError('هذا الرقم مسجل بالفعل. افتح ملف العميل الموجود بدلاً من إضافته مرتين.'); return; }
    setSaving(true);
    setError('');
    try {
      // Re-check existing numbers against latest saved customer data before creating.
      const latest = await fetchAllCustomersWithTotals();
      const duplicate = normalized.length >= 8 ? latest.find(c => comparePhone(c.phone || '') === normalized) : null;
      if (duplicate) {
        setCustomers(latest);
        setFoundExisting(duplicate);
        setError('هذا العميل موجود بالفعل؛ لا يمكن إنشاء سجل مكرر لنفس الرقم.');
        return;
      }
      await createCustomer(newName.trim(), newPhone.trim(), '');
      reset();
      await load();
    } catch (e) {
      console.error('CUSTOMER SAVE ERROR', e);
      setError('حدث خطأ أثناء الحفظ، تحقق من اتصال التطبيق بالبيانات');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppLayout showHeader={false} showBottomNav={false}>
      <div className="pt-4">
        {/* The header contains navigation only; the add action is kept away from the back arrow. */}
        <PageHeader title="العملاء" subtitle="إدارة حسابات العملاء" icon={Users} onBack={() => navigate('/')} />

        <div className="mb-4 rounded-2xl border border-gold-500/20 bg-gradient-to-bl from-[#13283f] via-[#0e1d32] to-[#0a1424] p-4 shadow-lg shadow-black/10" dir="rtl">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="min-w-0">
              <p className="text-[10px] font-bold tracking-widest text-gold-400">BAKR PRO • CUSTOMERS</p>
              <h2 className="text-lg font-extrabold text-white mt-1">ملفات العملاء</h2>
              <p className="text-xs text-slate-400 mt-1">عملاؤك وحساباتهم وبطاقات الولاء في مكان واحد</p>
            </div>
            <div className="h-12 w-12 flex-shrink-0 rounded-2xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center">
              <Users className="w-6 h-6 text-gold-400" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 mb-4">
            <div className="rounded-xl border border-white/10 bg-white/[0.04] py-3 px-3">
              <p className="text-[11px] text-slate-400">إجمالي العملاء</p>
              <p className="text-xl font-extrabold text-white tabular-nums mt-1">{customers.length}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] py-3 px-3">
              <p className="text-[11px] text-slate-400">إجمالي المستحقات</p>
              <p className="text-base font-extrabold text-amber-300 tabular-nums mt-1">{formatSAR(customers.reduce((sum, c) => sum + (Number(c.totalRemaining) || 0), 0))}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setError(''); setShowAdd(true); }}
            className="w-full min-h-12 rounded-xl bg-gradient-to-l from-gold-400 to-amber-500 text-ink-950 font-extrabold text-sm shadow-glow-gold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <UserPlus className="w-5 h-5" strokeWidth={2.4} />
            إضافة عميل جديد
            <Plus className="w-4 h-4 opacity-75" />
          </button>
        </div>

        <div className="relative mb-3" dir="rtl">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="بحث بالاسم أو رقم الجوال..." className="w-full bg-ink-850/80 border border-white/10 rounded-xl py-3 pr-10 pl-4 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-gold-500/40 transition-colors" />
        </div>
        <p className="text-xs text-slate-500 mb-3">{loading ? 'جاري التحميل...' : `${filtered.length} عميل`}</p>
        {loading ? <Card className="p-8 text-center"><p className="text-sm text-slate-400">جاري التحميل...</p></Card> : filtered.length === 0 ? (
          <Card className="p-8 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center mb-4"><Users className="w-8 h-8 text-slate-600" strokeWidth={1.5} /></div>
            <p className="text-sm text-slate-400 mb-4">{query ? 'لا توجد نتائج مطابقة' : 'لا يوجد عملاء بعد'}</p>
            <button onClick={() => { setError(''); setShowAdd(true); }} className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-br from-gold-400 to-gold-600 text-ink-950 font-semibold text-sm shadow-glow-gold active:scale-95 transition-transform"><UserPlus className="w-4 h-4" /> إضافة عميل</button>
          </Card>
        ) : <div className="space-y-3">{filtered.map((c, i) => (
          <Card key={c.id} onClick={() => navigate(`/customers/${c.id}`)} className="p-4 animate-slide-up border border-white/10 hover:border-gold-500/25 transition-colors">
            <div className="flex items-start gap-3" style={{ animationDelay: `${i * 50}ms` }}>
              <div className="w-11 h-11 rounded-xl bg-gold-500/10 flex items-center justify-center flex-shrink-0"><Users className="w-5 h-5 text-gold-400" /></div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-slate-100 truncate">{c.name}</p>{c.totalRemaining > 0 && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-receivable/10 text-receivable flex-shrink-0">مستحق</span>}</div>
                {c.phone && <p className="text-xs text-slate-500 mt-0.5" dir="ltr">{c.phone}</p>}
                <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                  <div className="rounded-lg bg-income/5 py-1.5"><p className="text-[10px] text-slate-500">قيمة الأعمال</p><p className="text-xs font-bold text-income tabular-nums">{formatSAR(c.totalJobValue)}</p></div>
                  <div className="rounded-lg bg-white/5 py-1.5"><p className="text-[10px] text-slate-500">المدفوع</p><p className="text-xs font-bold text-slate-200 tabular-nums">{formatSAR(c.totalPaid)}</p></div>
                  <div className="rounded-lg bg-receivable/5 py-1.5"><p className="text-[10px] text-slate-500">المتبقي</p><p className="text-xs font-bold text-receivable tabular-nums">{formatSAR(c.totalRemaining)}</p></div>
                </div>
                <div className="flex items-center justify-between gap-2 mt-3 pt-2 border-t border-white/5 text-xs text-slate-400"><span className="flex items-center gap-1"><BriefcaseBusiness className="w-3.5 h-3.5" /> {c.jobsCount} عمل</span><span className="flex items-center gap-1 text-gold-300 font-semibold">عرض ملف العميل <ChevronLeft className="w-4 h-4" /></span></div>
              </div>
            </div>
          </Card>
        ))}</div>}
      </div>

      {showAdd && <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink-950/85 backdrop-blur-sm animate-fade-in" dir="rtl">
        <Card className="p-5 max-w-sm w-full max-h-[90vh] overflow-y-auto">
          <div className="flex justify-between items-center mb-4"><h3 className="text-base font-bold text-white font-display">إضافة عميل جديد</h3><button onClick={reset} aria-label="إغلاق"><X className="w-5 h-5 text-slate-300" /></button></div>
          <button onClick={chooseFromPhone} disabled={contactBusy || saving} className="w-full py-3 rounded-xl bg-gold-500/10 border border-gold-500/30 text-gold-300 text-sm font-bold flex items-center justify-center gap-2 mb-3 disabled:opacity-50"><ContactRound className="w-5 h-5" /> اختيار اسم ورقم من جهات الاتصال {contactBusy && <Loader2 className="w-4 h-4 animate-spin" />}</button>
          <div className="space-y-3">
            <div><label className="text-xs font-medium text-slate-400 mb-1.5 block">رقم الجوال</label><input value={newPhone} onChange={e => setNewPhone(e.target.value)} inputMode="tel" placeholder="05xxxxxxxx" dir="ltr" className="w-full bg-ink-850/80 border border-white/10 rounded-xl py-3 px-4 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-gold-500/40" /></div>
            <div><label className="text-xs font-medium text-slate-400 mb-1.5 block">اسم العميل</label><input value={newName} onChange={e => setNewName(e.target.value)} placeholder="يتعبأ تلقائياً عند اختيار جهة الاتصال" className="w-full bg-ink-850/80 border border-white/10 rounded-xl py-3 px-4 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-gold-500/40" /></div>
            {!contactsEnabled && <button onClick={enablePhoneLookup} disabled={contactBusy || saving} className="w-full py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"><ShieldCheck className="w-4 h-4" /> تفعيل البحث بالرقم من جهات اتصالي (بإذني)</button>}
            {contactsEnabled && <p className="text-xs text-emerald-300">✓ البحث بالرقم مفعّل لهذه النافذة. اكتب الرقم وسيظهر الاسم إذا كان محفوظاً.</p>}
            {matches.length > 0 && <div className="rounded-xl border border-white/10 overflow-hidden">{matches.map((c, i) => <button key={`${c.phone}-${i}`} onClick={() => useSelectedContact(c)} className="w-full px-3 py-2 text-right bg-ink-850/90 hover:bg-white/10 border-b border-white/5 flex flex-col"><span className="text-sm text-white">{c.name}</span><span className="text-xs text-slate-400" dir="ltr">{c.phone}</span></button>)}</div>}
            {foundExisting && <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20"><p className="text-sm text-amber-200">هذا الرقم مسجل مسبقاً باسم: {foundExisting.name}</p><button onClick={() => { const cid = foundExisting.id; reset(); navigate(`/customers/${cid}`); }} className="text-xs text-gold-300 font-bold mt-2">فتح ملف العميل الموجود</button></div>}
            {error && <p className="text-xs text-expense text-center">{error}</p>}
            <div className="flex gap-3"><button onClick={reset} className="flex-1 py-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-200 font-medium text-sm">إلغاء</button><button onClick={handleAdd} disabled={saving || !!foundExisting} className="flex-1 py-2.5 rounded-xl bg-gradient-to-br from-gold-400 to-gold-600 text-ink-950 font-bold text-sm disabled:opacity-50">{saving ? 'جاري الحفظ...' : 'حفظ العميل'}</button></div>
          </div>
        </Card>
      </div>}
    </AppLayout>
  );
}
