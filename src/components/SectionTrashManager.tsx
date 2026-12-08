import React, { useEffect, useState } from 'react';

export type TrashedSection = { id: string; deletedAt: string };
const DB = 'bakr_pro_section_management_v1';
const STORE = 'settings';
const KEY = 'trashed_sections';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function readTrashedSections(): Promise<TrashedSection[]> {
  const db = await openDb();
  try { return await new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error);
  }); } finally { db.close(); }
}
export async function writeTrashedSections(items: TrashedSection[]): Promise<void> {
  const db = await openDb();
  try { await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(items, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }); } finally { db.close(); }
}

type Props = {
  sections: { id: string; label: string }[];
  trashed: TrashedSection[];
  onChange: (items: TrashedSection[]) => void;
};
export function SectionTrashManager({ sections, trashed, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const protectedIds = new Set(['backup', 'recycle', 'settings']);
  async function commit(items: TrashedSection[]) {
    setBusy(true); setError('');
    try { await writeTrashedSections(items); onChange(items); }
    catch { setError('تعذر حفظ التعديل. لم نغيّر الأقسام. تحقق من مساحة تخزين التطبيق.'); }
    finally { setBusy(false); }
  }
  const style: React.CSSProperties = { background: '#102c46', color: '#fff', border: '1px solid #a98b54', borderRadius: 12, padding: '9px 12px', cursor: 'pointer', fontFamily: 'inherit' };
  return <section dir="rtl" style={{ marginTop: 15, padding: 14, border: '1px solid #b9995e', borderRadius: 17, background: '#071c30', color: '#fff' }}>
    <button type="button" style={{ ...style, width: '100%', fontWeight: 800 }} onClick={() => setOpen(v => !v)}>🗑️ إدارة الأقسام وسلة الأقسام ({trashed.length}) {open ? '▲' : '▼'}</button>
    {open && <div style={{ marginTop: 12 }}>
      <p style={{ fontSize: 12, lineHeight: 1.9, color: '#cbd5e1' }}>نقل القسم للسلة يخفي اختصاره من الرئيسية، ولا يمس سجلاته أو فواتيره. الاسترجاع والحذف من السلة يدويان فقط. حذف القسم نهائيًا هنا يحذف اختصاره من السلة، وليس البيانات المالية.</p>
      {sections.filter(s => !protectedIds.has(s.id) && !trashed.some(t => t.id === s.id)).map(s => <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '7px 0', borderBottom: '1px solid #24425b' }}><span style={{ fontSize: 12 }}>{s.label}</span><button disabled={busy} type="button" style={style} onClick={() => { if (window.confirm(`نقل «${s.label}» لسلة الأقسام؟\nلن تُحذف أي سجلات.`)) void commit([...trashed, { id: s.id, deletedAt: new Date().toISOString() }]); }}>نقل للسلة</button></div>)}
      <h3 style={{ fontSize: 14, color: '#e9c77d' }}>سلة الأقسام</h3>
      {!trashed.length && <p style={{ fontSize: 12 }}>السلة فارغة.</p>}
      {trashed.map(t => { const s = sections.find(x => x.id === t.id); return <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '8px 0', borderBottom: '1px solid #24425b' }}><span style={{ flex: 1, fontSize: 12 }}>{s?.label || t.id}</span><button disabled={busy} type="button" style={style} onClick={() => void commit(trashed.filter(x => x.id !== t.id))}>استرجاع</button><button disabled={busy} type="button" style={{ ...style, borderColor: '#ef7777' }} onClick={() => { if (window.confirm('إزالة هذا الاختصار من سلة الأقسام؟\nلا تُحذف بيانات القسم أو سجلاته.')) void commit(trashed.filter(x => x.id !== t.id)); }}>إزالة من السلة</button></div>; })}
      {error && <p role="alert" style={{ color: '#ffb4b4' }}>{error}</p>}
    </div>}
  </section>;
}
