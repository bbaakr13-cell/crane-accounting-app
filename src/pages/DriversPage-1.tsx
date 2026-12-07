import React, { useMemo, useState } from 'react';

type ExpenseRecord = {
  id: number; date: string; driverId: string; driverName: string;
  equipmentId: string; equipmentName: string; category: string;
  amount: number; location: string; notes: string;
  affectsDriverBalance: boolean; createdAt: string; updatedAt: string;
};

type Driver = { id: number; name: string };
const KEY = 'crane_accounting_driver_equipment_expenses_v1';
const AUDIT_KEY = 'bakr_pro_driver_expense_edit_audit_v1';
const isDebit = (r: ExpenseRecord) => r.affectsDriverBalance === true || r.category === 'سلفة / سحب';
const formatMoney = (n: number) => `${(Number(n) || 0).toLocaleString('en-US')} ر.س`;
const cleanDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T12:00:00`).getTime());

export function DriverMovementsPanel({ driver, records, onUpdated }: {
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

  const all = useMemo(() => records.slice().sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) ||
    String(b.createdAt || '').localeCompare(String(a.createdAt || '')) ||
    Number(b.id) - Number(a.id)), [records]);
  const filtered = useMemo(() => all.filter(r => {
    if (kind === 'advances' && !isDebit(r)) return false;
    if (kind === 'other' && isDebit(r)) return false;
    const needle = search.trim().toLowerCase();
    return !needle || [r.date, r.category, r.notes, r.location, r.amount].some(v => String(v ?? '').toLowerCase().includes(needle));
  }), [all, kind, search]);
  const shown = expanded ? filtered : filtered.slice(0, 12);
  const advanceTotal = all.filter(isDebit).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const advanceCount = all.filter(isDebit).length;

  const field: React.CSSProperties = {
    boxSizing: 'border-box', width: '100%', minHeight: 45, padding: '10px 12px',
    background: '#0a1c30', border: '1px solid #36506b', borderRadius: 12,
    color: '#f8fafc', fontFamily: 'inherit', fontSize: 14,
  };
  const btn: React.CSSProperties = {
    border: '1px solid #425c75', background: '#142b44', color: '#e4edf8',
    borderRadius: 11, minHeight: 40, padding: '9px 12px', fontWeight: 800,
    fontFamily: 'inherit', cursor: 'pointer',
  };
  function begin(r: ExpenseRecord) {
    setEditing(r); setAmount(String(r.amount)); setDate(String(r.date || ''));
    setNotes(r.notes || ''); setError('');
  }
  function close() { if (!busy) { setEditing(null); setError(''); } }
  function save() {
    if (!editing || busy) return;
    const amountNum = Number(amount);
    if (!amount.trim() || !Number.isFinite(amountNum) || amountNum < 0) {
      setError('اكتب مبلغاً صحيحاً لا يقل عن صفر.'); return;
    }
    if (!cleanDate(date)) { setError('اختر تاريخاً صحيحاً.'); return; }
    const target = editing;
    // An unlinked or duplicate record is never edited on a best-effort basis.
    let latest: ExpenseRecord[];
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(value)) throw new Error('Invalid data');
      latest = value;
    } catch { setError('تعذر قراءة السجل الأصلي. لم يتم تعديل أي بيانات.'); return; }
    const matches = latest.filter(r => String(r.id) === String(target.id));
    if (matches.length !== 1) { setError('لا يمكن تحديد الحركة بأمان؛ رقم الحركة غير فريد أو غير موجود.'); return; }
    const current = matches[0];
    const linked = String(current.driverId || '') === String(driver.id) ||
      (!current.driverId && String(current.driverName || '').trim() === driver.name.trim());
    if (!linked) { setError('هذه الحركة لم تعد مرتبطة بهذا السائق. أعد فتح الصفحة.'); return; }
    if (current.updatedAt !== target.updatedAt || current.amount !== target.amount || current.date !== target.date) {
      setError('تم تغيير الحركة من مكان آخر؛ أغلق النافذة وأعد تحميل البيانات.'); return;
    }
    if (amountNum === Number(current.amount) && date === current.date && notes.trim() === String(current.notes || '').trim()) {
      close(); return;
    }
    const confirmed = window.confirm(
      `تأكيد تعديل الحركة القديمة؟\nالسائق: ${driver.name}\nالمبلغ: ${formatMoney(current.amount)} ← ${formatMoney(amountNum)}\nالتاريخ: ${current.date} ← ${date}\n\nسيتم تحديث نفس الحركة، وليس إضافة حركة جديدة.`
    );
    if (!confirmed) return;
    setBusy(true); setError('');
    try {
      const updated = { ...current, amount: amountNum, date, notes: notes.trim(), updatedAt: new Date().toISOString() };
      const next = latest.map(r => String(r.id) === String(current.id) ? updated : r);
      const oldAudit = JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]');
      const audit = Array.isArray(oldAudit) ? oldAudit : [];
      const entry = { id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, recordId: current.id,
        driverId: driver.id, driverName: driver.name, editedAt: updated.updatedAt,
        before: { amount: current.amount, date: current.date, notes: current.notes },
        after: { amount: amountNum, date, notes: notes.trim() } };
      // First preserve the prior state for manual recovery; never silently overwrite its only copy.
      localStorage.setItem(`${KEY}_backup_before_edit`, JSON.stringify(latest));
      localStorage.setItem(AUDIT_KEY, JSON.stringify([entry, ...audit].slice(0, 1000)));
      localStorage.setItem(KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('driver-equipment-expenses-updated'));
      onUpdated(); setEditing(null);
      alert('تم تعديل الحركة الأصلية وتحديث الحساب.');
    } catch (err) {
      console.error('Advance edit failed', err);
      setError('تعذر الحفظ. تأكد من مساحة التخزين وخذ نسخة احتياطية.');
    } finally { setBusy(false); }
  }

  return <section dir="rtl" style={{border:'1px solid #36506b',background:'linear-gradient(145deg,#122d48,#08182b)',borderRadius:19,padding:14,marginTop:14,fontFamily:'Tahoma,Arial,sans-serif'}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:10,alignItems:'center',flexWrap:'wrap'}}>
      <div><div style={{fontSize:17,fontWeight:900,color:'#f4d187'}}>📋 سجل الحركات والسلف</div>
        <div style={{color:'#afc2d7',fontSize:11,marginTop:5}}>كل الحركات القديمة • تعديل آمن • كشف PDF يتحدث من السجل الأصلي</div></div>
      <span style={{background:'#2b3c43',color:'#f4d187',borderRadius:10,padding:'8px 11px',fontSize:12,fontWeight:900}}>{all.length} حركة</span>
    </div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:9,margin:'14px 0'}}>
      <div style={{background:'#091c2e',border:'1px solid #284b67',padding:12,borderRadius:13}}><div style={{color:'#a8bfd4',fontSize:11}}>السلف المحتسبة</div><strong style={{color:'#f7c677',fontSize:17}}>{formatMoney(advanceTotal)}</strong></div>
      <div style={{background:'#091c2e',border:'1px solid #284b67',padding:12,borderRadius:13}}><div style={{color:'#a8bfd4',fontSize:11}}>عدد السلف</div><strong style={{color:'#fff',fontSize:17}}>{advanceCount}</strong></div>
    </div>
    <input aria-label="البحث عن حركة" value={search} onChange={e=>setSearch(e.target.value)} placeholder="🔎 ابحث بالتاريخ أو المبلغ أو الوصف..." style={field}/>
    <div style={{display:'flex',gap:7,margin:'10px 0 14px',flexWrap:'wrap'}}>
      {([['all','كل الحركات'],['advances','السلف فقط'],['other','مصاريف أخرى']] as const).map(([k,label])=><button key={k} type="button" onClick={()=>{setKind(k);setExpanded(false)}} style={{...btn,background:kind===k?'#dfb55b':'#102842',color:kind===k?'#17233a':'#e7edf5',borderColor:kind===k?'#dfb55b':'#36516c',fontSize:12}}>{label}</button>)}
    </div>
    {shown.length===0?<p style={{textAlign:'center',color:'#9eb1c5',fontSize:13}}>لا توجد حركات مطابقة.</p>:
      <div style={{display:'grid',gap:9}}>{shown.map(r=><div key={String(r.id)} style={{background:'#07192d',border:'1px solid #304b68',borderRadius:13,padding:12,display:'flex',gap:10,justifyContent:'space-between',alignItems:'center'}}>
        <div style={{minWidth:0,flex:1}}><div style={{fontWeight:900,fontSize:13,color:'#f4d18d'}}>{r.category||'حركة'}</div><div style={{fontSize:11,color:'#a9bed2',marginTop:5}}>{r.date||'بدون تاريخ'} • {r.notes||r.location||'بدون ملاحظات'}</div><div style={{color:'#cad9e9',fontSize:11,marginTop:5}}>{isDebit(r)?'تُحتسب على السائق':'للعرض فقط'}</div></div>
        <div style={{display:'grid',gap:7,textAlign:'center'}}><strong style={{fontSize:14,color:'#f7cb80',whiteSpace:'nowrap'}}>{formatMoney(r.amount)}</strong><button type="button" onClick={()=>begin(r)} style={{...btn,background:'#213d5a',borderColor:'#caa15e',color:'#f5d38e',fontSize:12}}>✏️ تعديل</button></div>
      </div>)}</div>}
    {filtered.length>12 && <button type="button" style={{...btn,width:'100%',marginTop:12}} onClick={()=>setExpanded(v=>!v)}>{expanded?'عرض عدد أقل':`عرض كل الحركات (${filtered.length})`}</button>}
    <p style={{fontSize:11,color:'#a8bbcf',margin:'13px 0 0',lineHeight:1.8}}>تنبيه: تصفيات الراتب المحفوظة سابقاً هي لقطات تاريخية؛ تعديل السلفة يحدث الرصيد الحالي والكشوف الجديدة، لكنه لا يعيد حساب التصفية القديمة تلقائياً.</p>
    {editing && <div role="dialog" aria-modal="true" aria-label="تعديل حركة قديمة" style={{position:'fixed',inset:0,zIndex:10050,background:'rgba(0,0,0,.78)',overflowY:'auto',padding:'16px 10px',display:'grid',placeItems:'center'}}>
      <div style={{width:'100%',maxWidth:500,background:'#102941',border:'2px solid #d7ac58',padding:18,borderRadius:20,boxSizing:'border-box'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><h3 style={{color:'#f5d38c',fontSize:19,margin:0}}>✏️ تعديل الحركة القديمة</h3><button type="button" onClick={close} style={btn}>✕</button></div>
        <p style={{color:'#c7d6e8',fontSize:12}}>السائق: {driver.name} • {editing.category}</p>
        <p style={{fontSize:12,color:'#f6d99c',background:'#092036',padding:11,borderRadius:10}}>المبلغ القديم: {formatMoney(editing.amount)} — التاريخ القديم: {editing.date}</p>
        <label style={{display:'block',fontSize:12,color:'#dfebf8',marginTop:12}}>المبلغ الصحيح<input inputMode="decimal" type="number" min="0" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} style={{...field,marginTop:6}}/></label>
        <label style={{display:'block',fontSize:12,color:'#dfebf8',marginTop:12}}>تاريخ الحركة<input type="date" value={date} onChange={e=>setDate(e.target.value)} style={{...field,colorScheme:'dark',marginTop:6}}/></label>
        <label style={{display:'block',fontSize:12,color:'#dfebf8',marginTop:12}}>الملاحظات<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={3} style={{...field,marginTop:6,resize:'vertical'}}/></label>
        {error && <p role="alert" style={{color:'#ff9c9c',fontSize:12}}>{error}</p>}
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginTop:17}}><button type="button" disabled={busy} onClick={close} style={btn}>إلغاء</button><button type="button" disabled={busy} onClick={save} style={{...btn,background:'#e6bd64',color:'#0a1d32',borderColor:'#e6bd64'}}>{busy?'جارٍ الحفظ...':'حفظ التعديل'}</button></div>
      </div>
    </div>}
  </section>;
}
