import { useEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { fetchEquipment, type Equipment } from '@/lib/equipment';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

type WorkDay = { date: string; worked: boolean; notes: string };
type Trip = { id: string; date: string; price: number; notes: string };
type WorkMode = 'daily' | 'trips';
type WorkRecord = {
  id: string;
  equipmentId: string;
  equipmentName: string;
  client: string;
  driver: string;
  site: string;
  rate: number;
  paid: number;
  days: WorkDay[];
  createdAt: string;
};

type TripRecord = {
  id: string;
  equipmentId: string;
  equipmentName: string;
  client: string;
  driver: string;
  site: string;
  paid: number;
  trips: Trip[];
  createdAt: string;
};

type ReportData = {
  client: string;
  equipmentName: string;
  driver: string;
  site: string;
  dailyRate: number;
  paid: number;
  workedDays: WorkDay[];
  mode: WorkMode;
  trips: Trip[];
};

type MonthlyWorkRow = {
  day: number;
  workType?: string;
  location?: string;
  tripPrice?: number;
  otherExpenses?: number;
  amount?: number;
};

// مهم: لا تغيّر المفتاح. الكشوف المسجلة سابقاً ستظل متاحة.
const KEY = 'bakr_pro_daily_crane_work_v1';
const TRIPS_KEY = 'bakr_pro_crane_trips_v1';
const CONTACT_PHONE = '0558995962';

const pdfFileName = (name: string, mode: WorkMode): string => {
  const safe = name.normalize('NFC').trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ').replace(/[. ]+$/g, '').slice(0, 100).trim();
  return mode === 'trips' ? `${safe || 'عميل'} - كشف شغل مشاوير.pdf` : `${safe || 'كشف شغل اليوميات'}.pdf`;
};

const NAVY = '#071c35';
const GOLD = '#d4a94b';
const INK = '#17263c';
const SOFT = '#f5f7fa';

const inputStyle: CSSProperties = {
  display: 'block', width: '100%', minWidth: 0, boxSizing: 'border-box', height: 48,
  borderRadius: 12, padding: '0 12px', background: '#f8fafc', color: INK,
  border: '1px solid #cbd5e1', fontSize: 16, outline: 'none',
};
const card: CSSProperties = {
  background: '#fff', borderRadius: 17, padding: 15, marginBottom: 14,
  border: '1px solid #e2e8f0', boxShadow: '0 3px 14px #0000000a', minWidth: 0,
};
const btn: CSSProperties = {
  minHeight: 48, border: 0, borderRadius: 12, background: NAVY,
  color: '#fff', fontSize: 14, fontWeight: 800, padding: '10px 14px', cursor: 'pointer',
};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const money = (n: number) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const amount = (n: number) => `${money(n)} ر.س`;
const dayName = (s: string) => new Intl.DateTimeFormat('ar-SA', { weekday: 'long' }).format(new Date(`${s}T12:00:00`));
const clean = (s: string) => s.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const validNumber = (s: string) => s.trim() !== '' && Number.isFinite(Number(clean(s))) && Number(clean(s)) >= 0;
const parseTrips = (): TripRecord[] => {
  try { const value = JSON.parse(localStorage.getItem(TRIPS_KEY) || '[]'); return Array.isArray(value) ? value : []; }
  catch { return []; }
};
const parseRecords = (): WorkRecord[] => {
  try { const value = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(value) ? value : []; }
  catch { return []; }
};

function monthParts(isoDate?: string) {
  const d = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? new Date(`${isoDate}T12:00:00`) : new Date();
  const monthName = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { month: 'long' }).format(d);
  return { monthName, year: d.getFullYear() };
}

// ===== التصميم المعتمد: ملف الحساب الشهري BAKR PRO (A4) =====
function MonthlyStatementA4({
  equipmentName,
  monthName,
  year,
  rows,
  phone = CONTACT_PHONE,
}: {
  equipmentName: string;
  monthName: string;
  year: string | number;
  rows: MonthlyWorkRow[];
  phone?: string;
}) {
  const rowMap = new Map<number, MonthlyWorkRow>();
  rows.forEach((r) => {
    if (r.day >= 1 && r.day <= 31) rowMap.set(r.day, r);
  });

  let totalTrips = 0;
  let totalIncome = 0;
  let totalExpenses = 0;

  const computedDays = Array.from({ length: 31 }, (_, i) => {
    const day = i + 1;
    const item = rowMap.get(day);
    const price = Number(item?.tripPrice) || 0;
    const exp = Number(item?.otherExpenses) || 0;
    const hasActivity = Boolean(item && (price > 0 || exp > 0 || item.workType?.trim()));
    const net = item?.amount !== undefined ? Number(item.amount) || 0 : price - exp;

    if (price > 0) {
      totalTrips += 1;
      totalIncome += price;
    }
    totalExpenses += exp;
    return { day, item, price, exp, hasActivity, net };
  });

  const netMonth = totalIncome - totalExpenses;

  return (
    <div
      dir="rtl"
      data-report-page="true"
      style={{
        boxSizing: 'border-box',
        width: 794,
        height: 1123,
        background: '#ffffff',
        color: NAVY,
        fontFamily: 'Cairo, Tajawal, Tahoma, Arial, sans-serif',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* الترويسة العلوية مع الشعار والكرين والخطوط الذهبية */}
      <div
        style={{
          position: 'relative',
          height: 150,
          background: 'linear-gradient(125deg,#071c35 54%,#102e52)',
          borderBottom: `5px solid ${GOLD}`,
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(112deg,transparent 48%,rgba(212,169,75,0.22) 48.5%,rgba(212,169,75,0.06) 52%,transparent 52.5%)',
            pointerEvents: 'none',
          }}
        />
        <img
          src="/vip-sany-crane.webp"
          alt="SANY Crane"
          style={{
            position: 'absolute',
            left: 12,
            bottom: 4,
            height: '94%',
            width: '48%',
            objectFit: 'contain',
            objectPosition: 'left bottom',
            opacity: 0.98,
          }}
        />
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            padding: '16px 26px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'flex-start',
            textAlign: 'right',
            height: '100%',
            width: '54%',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ fontSize: 32, fontWeight: 900, color: '#ffffff', letterSpacing: 1, lineHeight: 1 }} dir="ltr">
            BAKR <span style={{ color: '#e8ba61' }}>PRO</span>
          </div>
          <div style={{ fontSize: 12, color: '#e8ba61', letterSpacing: 2, marginTop: 4, fontWeight: 800 }} dir="ltr">
            BAKR ALMASBHI
          </div>
          <div style={{ fontSize: 11.5, color: '#e2e8f0', marginTop: 5, fontWeight: 700 }}>
            إدارة معداتك .. نحو نجاح أكبر • HEAVY EQUIPMENT MANAGEMENT
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 9.5, color: '#cbd5e1', fontWeight: 700 }}>
            <span style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(212,169,75,0.35)', padding: '2px 8px', borderRadius: 999 }}>تنظيم أفضل</span>
            <span style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(212,169,75,0.35)', padding: '2px 8px', borderRadius: 999 }}>إدارة سهلة</span>
            <span style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(212,169,75,0.35)', padding: '2px 8px', borderRadius: 999 }}>حسابات دقيقة</span>
          </div>
          <div style={{ marginTop: 7, fontSize: 11, color: '#f8fafc', fontWeight: 800 }} dir="ltr">
            📞 {phone} &nbsp;|&nbsp; <span style={{ color: '#e8ba61' }}>BAKR ALMASBHI</span>
          </div>
        </div>
      </div>

      {/* شريط العنوان */}
      <div style={{ textAlign: 'center', padding: '8px 20px 6px' }}>
        <div
          style={{
            display: 'inline-block',
            background: NAVY,
            color: '#ffffff',
            borderBottom: `3px solid ${GOLD}`,
            borderRadius: 10,
            padding: '5px 38px',
          }}
        >
          <div style={{ fontSize: 19, fontWeight: 900, lineHeight: 1.2 }}>ملف الحساب الشهري</div>
          <div style={{ fontSize: 9.5, color: '#e8ba61', fontWeight: 700, letterSpacing: 1.2, marginTop: 1 }} dir="ltr">
            MONTHLY ACCOUNT STATEMENT
          </div>
        </div>
      </div>

      {/* شريط البيانات (المعدة | الشهر | السنة) */}
      <div style={{ padding: '0 24px 7px' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.25fr 1fr 0.85fr',
            background: '#f8fafc',
            border: '1.5px solid #cbd5e1',
            borderRadius: 10,
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: '7px 12px', borderLeft: '1px solid #cbd5e1', textAlign: 'center', fontSize: 13.5, fontWeight: 900, color: NAVY }}>
            🏗️ المعدة: <span style={{ fontWeight: 800, color: '#1e293b' }}>{equipmentName || 'غير محددة'}</span>
          </div>
          <div style={{ padding: '7px 12px', borderLeft: '1px solid #cbd5e1', textAlign: 'center', fontSize: 13.5, fontWeight: 900, color: NAVY }}>
            📅 الشهر: <span style={{ fontWeight: 800, color: '#1e293b' }}>{monthName}</span>
          </div>
          <div style={{ padding: '7px 12px', textAlign: 'center', fontSize: 13.5, fontWeight: 900, color: NAVY }}>
            📆 السنة: <span style={{ fontWeight: 800, color: '#1e293b' }}>{year}</span>
          </div>
        </div>
      </div>

      {/* الجدول اليومي 1 إلى 31 */}
      <div style={{ flex: 1, padding: '0 24px', overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', border: `1.5px solid ${NAVY}` }}>
          <thead>
            <tr style={{ background: NAVY, color: '#ffffff', height: 29 }}>
              <th style={{ width: 44, border: '1px solid #1e3a5f', fontSize: 11.5, fontWeight: 900, color: '#e8ba61' }}>اليوم</th>
              <th style={{ border: '1px solid #1e3a5f', fontSize: 11.5, fontWeight: 800 }}>نوع العمل</th>
              <th style={{ border: '1px solid #1e3a5f', fontSize: 11.5, fontWeight: 800 }}>موقع العمل</th>
              <th style={{ width: 96, border: '1px solid #1e3a5f', fontSize: 11.5, fontWeight: 800 }}>سعر المشوار</th>
              <th style={{ width: 96, border: '1px solid #1e3a5f', fontSize: 11.5, fontWeight: 800 }}>مصاريف أخرى</th>
              <th style={{ width: 98, border: '1px solid #1e3a5f', fontSize: 11.5, fontWeight: 800 }}>المبلغ</th>
            </tr>
          </thead>
          <tbody>
            {computedDays.map(({ day, item, price, exp, hasActivity, net }, i) => (
              <tr key={day} style={{ background: i % 2 === 0 ? '#ffffff' : '#f8fafc', height: 21 }}>
                <td style={{ border: '1px solid #cbd5e1', textAlign: 'center', fontWeight: 800, fontSize: 10.5, background: '#fef3c7', color: NAVY }}>
                  {day}
                </td>
                <td style={{ border: '1px solid #cbd5e1', padding: '0 6px', fontSize: 10.5, color: '#1e293b', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                  {item?.workType || ''}
                </td>
                <td style={{ border: '1px solid #cbd5e1', padding: '0 6px', fontSize: 10.5, color: '#1e293b', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                  {item?.location || ''}
                </td>
                <td style={{ border: '1px solid #cbd5e1', textAlign: 'center', fontSize: 10.5, fontWeight: 700, color: '#0f172a' }}>
                  {price ? amount(price) : ''}
                </td>
                <td style={{ border: '1px solid #cbd5e1', textAlign: 'center', fontSize: 10.5, fontWeight: 700, color: '#b91c1c' }}>
                  {exp ? amount(exp) : ''}
                </td>
                <td style={{ border: '1px solid #cbd5e1', textAlign: 'center', fontSize: 10.5, fontWeight: 800, color: NAVY }}>
                  {hasActivity ? amount(net) : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* بطاقات الملخص السفلي */}
      <div style={{ padding: '9px 24px 10px', display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 9, flexShrink: 0 }}>
        <div style={{ border: '1.5px solid #cbd5e1', borderRadius: 10, padding: 7, textAlign: 'center', background: '#f8fafc' }}>
          <div style={{ fontSize: 11, color: '#334155', fontWeight: 800 }}>إجمالي المشاوير</div>
          <div style={{ fontSize: 15.5, fontWeight: 900, color: NAVY, marginTop: 2 }}>{totalTrips}</div>
        </div>
        <div style={{ border: '1.5px solid #86efac', borderRadius: 10, padding: 7, textAlign: 'center', background: '#f0fdf4' }}>
          <div style={{ fontSize: 11, color: '#166534', fontWeight: 800 }}>إجمالي الدخل</div>
          <div style={{ fontSize: 15.5, fontWeight: 900, color: '#15803d', marginTop: 2 }}>{amount(totalIncome)}</div>
        </div>
        <div style={{ border: '1.5px solid #fca5a5', borderRadius: 10, padding: 7, textAlign: 'center', background: '#fef2f2' }}>
          <div style={{ fontSize: 11, color: '#991b1b', fontWeight: 800 }}>إجمالي المصروفات</div>
          <div style={{ fontSize: 15.5, fontWeight: 900, color: '#b91c1c', marginTop: 2 }}>{amount(totalExpenses)}</div>
        </div>
        <div style={{ border: `2px solid ${GOLD}`, borderRadius: 10, padding: 7, textAlign: 'center', background: NAVY, color: '#ffffff' }}>
          <div style={{ fontSize: 11, color: '#e8ba61', fontWeight: 800 }}>صافي الشهر</div>
          <div style={{ fontSize: 16, fontWeight: 900, color: '#ffffff', marginTop: 2 }}>{amount(netMonth)}</div>
        </div>
      </div>

      {/* التذييل */}
      <div
        style={{
          height: 32,
          background: NAVY,
          borderTop: `4px solid ${GOLD}`,
          padding: '0 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          color: '#ffffff',
          fontSize: 11.5,
          fontWeight: 800,
          flexShrink: 0,
        }}
      >
        <span style={{ color: '#e8ba61' }} dir="ltr">BAKR PRO</span>
        <span style={{ color: '#cbd5e1', fontSize: 10.5 }}>جميع الحقوق محفوظة — BAKR ALMASBHI © {year}</span>
        <span dir="ltr">📞 {phone}</span>
      </div>
    </div>
  );
}

function buildRowsFromReport(data: ReportData): { rows: MonthlyWorkRow[]; monthName: string; year: number } {
  const isTrips = data.mode === 'trips';
  const sourceDates = isTrips ? data.trips.map((t) => t.date) : data.workedDays.map((d) => d.date);
  const { monthName, year } = monthParts(sourceDates[0]);
  const map = new Map<number, MonthlyWorkRow>();

  if (isTrips) {
    data.trips.forEach((t) => {
      const day = Number(String(t.date || '').split('-')[2]);
      if (!day || day < 1 || day > 31) return;
      const existing = map.get(day);
      const price = Number(t.price) || 0;
      map.set(day, {
        day,
        workType: existing ? `${existing.workType} + مشوار` : (t.notes || 'مشوار'),
        location: data.site || existing?.location || '',
        tripPrice: (existing?.tripPrice || 0) + price,
        otherExpenses: existing?.otherExpenses || 0,
      });
    });
  } else {
    data.workedDays.forEach((d) => {
      const day = Number(String(d.date || '').split('-')[2]);
      if (!day || day < 1 || day > 31) return;
      map.set(day, {
        day,
        workType: d.notes || 'يومية عمل',
        location: data.site || '',
        tripPrice: data.dailyRate,
        otherExpenses: 0,
      });
    });
  }

  return { rows: Array.from(map.values()), monthName, year };
}

type ClientLine = {
  id: string;
  recordId: string;
  date: string;
  equipmentId: string;
  equipmentName: string;
  driver: string;
  notes: string;
  price: number;
};

function buildRowsFromClientLines(items: ClientLine[], mode: WorkMode): { rows: MonthlyWorkRow[]; monthName: string; year: number; equipmentName: string } {
  const { monthName, year } = monthParts(items[0]?.date);
  const equipNames = [...new Set(items.map((x) => x.equipmentName).filter(Boolean))];
  const map = new Map<number, MonthlyWorkRow>();

  items.forEach((item) => {
    const day = Number(String(item.date || '').split('-')[2]);
    if (!day || day < 1 || day > 31) return;
    const existing = map.get(day);
    map.set(day, {
      day,
      workType: existing ? `${existing.workType} + ${item.notes || (mode === 'trips' ? 'مشوار' : 'يومية')}` : (item.notes || (mode === 'trips' ? 'مشوار' : 'يومية')),
      location: existing?.location || '',
      tripPrice: (existing?.tripPrice || 0) + (Number(item.price) || 0),
      otherExpenses: 0,
    });
  });

  return {
    rows: Array.from(map.values()),
    monthName,
    year,
    equipmentName: equipNames.join(' / ') || 'غير محددة',
  };
}

export function DailyCraneWorkPage() {
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [equipmentError, setEquipmentError] = useState('');
  const [records, setRecords] = useState<WorkRecord[]>(parseRecords);
  const [tripRecords, setTripRecords] = useState<TripRecord[]>(parseTrips);
  const [mode, setMode] = useState<WorkMode>('daily');
  const [editing, setEditing] = useState<string | null>(null);
  const [equipmentId, setEquipmentId] = useState('');
  const [client, setClient] = useState('');
  const [driver, setDriver] = useState('');
  const [site, setSite] = useState('');
  const [rate, setRate] = useState('');
  const [paid, setPaid] = useState('0');
  const [newDate, setNewDate] = useState(today());
  const [days, setDays] = useState<WorkDay[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [tripPrice, setTripPrice] = useState('');
  const [tripNotes, setTripNotes] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewImages, setPreviewImages] = useState<string[]>([]);
  const reportRef = useRef<HTMLDivElement>(null);
  const clientReportRef = useRef<HTMLDivElement>(null);
  const [statementOpen, setStatementOpen] = useState(false);
  const [statementClient, setStatementClient] = useState('');
  const [statementEquipment, setStatementEquipment] = useState('');
  const [statementFrom, setStatementFrom] = useState('');
  const [statementTo, setStatementTo] = useState('');
  const [excludedStatementRows, setExcludedStatementRows] = useState<string[]>([]);
  const [previewTitle, setPreviewTitle] = useState('');

  useEffect(() => {
    let active = true;
    fetchEquipment().then(v => { if (active) setEquipment(v || []); })
      .catch(() => { if (active) setEquipmentError('تعذر تحميل المعدات'); });
    return () => { active = false; };
  }, []);

  const selected = useMemo(() => equipment.find(e => String(e.id) === equipmentId), [equipment, equipmentId]);
  const workDays = useMemo(() => days.filter(d => d.worked).sort((a, b) => a.date.localeCompare(b.date)), [days]);
  const dailyRate = validNumber(rate) ? Number(clean(rate)) : 0;
  const received = validNumber(paid) ? Number(clean(paid)) : 0;
  const total = mode === 'trips' ? trips.reduce((sum, t) => sum + t.price, 0) : workDays.length * dailyRate;
  const title = mode === 'trips' ? 'كشف شغل مشاوير' : 'كشف شغل اليوميات';
  const balance = total - received;

  const customerNames = useMemo(() => [...new Set((mode === 'daily' ? records : tripRecords)
    .map(r => r.client.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar')), [mode, records, tripRecords]);
  const customerEquipment = useMemo(() => {
    const list = mode === 'daily' ? records : tripRecords;
    return [...new Map(list.filter(r => r.client.trim() === statementClient)
      .map(r => [String(r.equipmentId), { id: String(r.equipmentId), name: r.equipmentName }])).values()];
  }, [mode, records, tripRecords, statementClient]);
  const availableStatementRows = useMemo<ClientLine[]>(() => {
    if (!statementClient || (statementFrom && statementTo && statementFrom > statementTo)) return [];
    const inPeriod = (date: string) => (!statementFrom || date >= statementFrom) && (!statementTo || date <= statementTo);
    if (mode === 'daily') return records.filter(r => r.client.trim() === statementClient &&
      (!statementEquipment || String(r.equipmentId) === statementEquipment)).flatMap(r =>
      (r.days || []).filter(d => d.worked && inPeriod(d.date)).map(d => ({
        id: `daily:${r.id}:${d.date}`, recordId: r.id, date: d.date, equipmentId: String(r.equipmentId),
        equipmentName: r.equipmentName, driver: r.driver, notes: d.notes, price: Number(r.rate) || 0,
      }))).sort((a, b) => a.date.localeCompare(b.date));
    return tripRecords.filter(r => r.client.trim() === statementClient &&
      (!statementEquipment || String(r.equipmentId) === statementEquipment)).flatMap(r =>
      (r.trips || []).filter(t => inPeriod(t.date)).map((t, i) => ({
        id: `trips:${r.id}:${t.id || i}`, recordId: r.id, date: t.date, equipmentId: String(r.equipmentId),
        equipmentName: r.equipmentName, driver: r.driver, notes: t.notes, price: Number(t.price) || 0,
      }))).sort((a, b) => a.date.localeCompare(b.date));
  }, [mode, records, tripRecords, statementClient, statementEquipment, statementFrom, statementTo]);
  const statementRows = useMemo(() => availableStatementRows.filter(r => !excludedStatementRows.includes(r.id)),
    [availableStatementRows, excludedStatementRows]);
  const statementTotal = statementRows.reduce((sum, r) => sum + r.price, 0);
  const statementPaid = useMemo<number | null>(() => {
    if (!statementRows.length) return null;
    const selectedRecordIds = new Set(statementRows.map(row => row.recordId));
    const sourceRecords = mode === 'daily' ? records : tripRecords;
    let sum = 0;
    for (const r of sourceRecords) {
      if (!selectedRecordIds.has(r.id)) continue;
      const fullCount = mode === 'daily'
        ? (r as WorkRecord).days.filter(d => d.worked).length
        : (r as TripRecord).trips.length;
      const chosenCount = statementRows.filter(row => row.recordId === r.id).length;
      if (chosenCount !== fullCount) return null;
      sum += Number(r.paid) || 0;
    }
    return sum;
  }, [mode, records, tripRecords, statementRows]);
  const statementReportName = `كشف حساب ${mode === 'daily' ? 'شغل اليوميات' : 'شغل مشاوير'}`;
  const statementFilename = () => {
    const safe = statementClient.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 75) || 'عميل';
    return `${safe} - ${statementReportName}.pdf`;
  };
  const changeStatementFilter = () => setExcludedStatementRows([]);

  const addDay = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) || Number.isNaN(new Date(newDate + 'T12:00:00').getTime())) {
      setNotice('اختر تاريخاً صحيحاً'); return;
    }
    if (days.some(d => d.date === newDate && d.worked)) { setNotice('هذا اليوم مضاف بالفعل'); return; }
    setDays(old => [...old.filter(d => d.date !== newDate), { date: newDate, worked: true, notes: '' }]
      .sort((a, b) => a.date.localeCompare(b.date)));
    setNotice('تمت إضافة يوم العمل');
  };
  const removeDay = (date: string) => setDays(old => old.filter(d => d.date !== date));
  const addTrip = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) || Number.isNaN(new Date(`${newDate}T12:00:00`).getTime())) {
      setNotice('اختر تاريخ مشوار صحيحاً'); return;
    }
    if (!validNumber(tripPrice)) { setNotice('أدخل قيمة المشوار بشكل صحيح'); return; }
    setTrips(old => [...old, { id: `trip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, date: newDate, price: Number(clean(tripPrice)), notes: tripNotes.trim() }]);
    setTripPrice(''); setTripNotes(''); setNotice('تمت إضافة المشوار');
  };
  const switchMode = (next: WorkMode) => {
    if (next === mode) return;
    setMode(next); setEditing(null); setEquipmentId(''); setClient(''); setDriver(''); setSite('');
    setRate(''); setPaid('0'); setNewDate(today()); setDays([]); setTrips([]); setTripPrice(''); setTripNotes('');
    setNotice(''); setPreviewImages([]);
  };
  const reset = () => {
    setEditing(null); setEquipmentId(''); setClient(''); setDriver(''); setSite(''); setRate('');
    setPaid('0'); setNewDate(today()); setDays([]); setTrips([]); setTripPrice(''); setTripNotes(''); setPreviewImages([]); setNotice('كشف جديد');
  };
  const load = (r: WorkRecord) => {
    setEditing(r.id); setEquipmentId(String(r.equipmentId)); setClient(r.client);
    setDriver(r.driver); setSite(r.site); setRate(String(r.rate)); setPaid(String(r.paid));
    setDays((r.days || []).map(d => ({ ...d })));
    setNewDate(today()); setNotice('تم فتح الكشف للتعديل. أيام التوقف القديمة لا تدخل في الحساب.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const loadTrip = (r: TripRecord) => {
    setEditing(r.id); setEquipmentId(String(r.equipmentId)); setClient(r.client);
    setDriver(r.driver); setSite(r.site); setPaid(String(r.paid));
    setTrips((r.trips || []).map(t => ({ ...t }))); setNewDate(today());
    setNotice('تم فتح كشف المشاوير للتعديل.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const check = () => {
    if (!selected || !client.trim() || (mode === 'trips' ? trips.length === 0 : workDays.length === 0) || (mode === 'daily' && !validNumber(rate)) || !validNumber(paid)) {
      setNotice(mode === 'trips'
        ? 'اختر الكرين والعميل وأضف مشواراً واحداً على الأقل وأدخل المستلم بشكل صحيح.'
        : 'اختر الكرين والعميل وأضف يوم عمل واحداً على الأقل وأدخل السعر والمستلم بشكل صحيح.');
      return false;
    }
    return true;
  };
  const save = () => {
    if (!check()) return;
    if (mode === 'trips') {
      const entry: TripRecord = {
        id: editing || `tr-${Date.now()}`, equipmentId: String(selected!.id), equipmentName: selected!.name,
        client: client.trim(), driver: driver.trim(), site: site.trim(), paid: received,
        trips: trips.map(t => ({ ...t })),
        createdAt: editing ? (tripRecords.find(r => r.id === editing)?.createdAt || new Date().toISOString()) : new Date().toISOString(),
      };
      const next = editing ? tripRecords.map(r => r.id === editing ? entry : r) : [entry, ...tripRecords];
      try {
        localStorage.setItem(TRIPS_KEY, JSON.stringify(next)); setTripRecords(next); setEditing(entry.id);
        setNotice('تم حفظ كشف شغل مشاوير على الجهاز.');
      } catch { setNotice('تعذر حفظ المشاوير؛ تحقق من المساحة المتاحة.'); }
      return;
    }
    const entry: WorkRecord = {
      id: editing || `dw-${Date.now()}`, equipmentId: String(selected!.id), equipmentName: selected!.name,
      client: client.trim(), driver: driver.trim(), site: site.trim(), rate: dailyRate,
      paid: received, days: workDays,
      createdAt: editing ? (records.find(r => r.id === editing)?.createdAt || new Date().toISOString()) : new Date().toISOString(),
    };
    const next = editing ? records.map(r => r.id === editing ? entry : r) : [entry, ...records];
    try {
      localStorage.setItem(KEY, JSON.stringify(next)); setRecords(next); setEditing(entry.id);
      setNotice('تم حفظ الكشف بنجاح على الجهاز.');
    } catch { setNotice('تعذر الحفظ، تحقق من مساحة الجهاز.'); }
  };

  const makePdf = async (withPreview = false, source: 'current' | 'client' = 'current'): Promise<{ base64: string; filename: string } | null> => {
    if (busy) return null;
    if (source === 'current' && !check()) return null;
    if (source === 'client' && (!statementClient || !statementRows.length)) {
      setNotice('اختر العميل وحدد يوماً أو مشواراً واحداً على الأقل.'); return null;
    }
    const target = source === 'client' ? clientReportRef.current : reportRef.current;
    if (!target) return null;
    setBusy(true); setNotice('جار إعداد كشف PDF الاحترافي...');
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const imgs = Array.from(target.querySelectorAll('img')) as HTMLImageElement[];
      await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
        setTimeout(resolve, 3500);
      })));
      const pages = Array.from(target.querySelectorAll<HTMLElement>('[data-report-page]'));
      if (!pages.length) throw new Error('No PDF pages');
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      const images: string[] = [];
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        const canvas = await html2canvas(page, {
          scale: withPreview ? 2 : 3.125, backgroundColor: '#ffffff', useCORS: true, logging: false,
          scrollX: 0, scrollY: 0, windowWidth: 1200,
        });
        const png = canvas.toDataURL('image/png');
        if (i) pdf.addPage();
        pdf.addImage(png, 'PNG', 0, 0, 210, 297);
        if (withPreview) images.push(png);
        canvas.width = 0; canvas.height = 0;
      }
      if (withPreview) {
        setPreviewImages(images);
        setPreviewTitle(source === 'client' ? statementReportName : title);
        setNotice('تم تجهيز المعاينة. راجع الصفحة ثم احفظ ملف PDF.');
      }
      return { base64: pdf.output('datauristring').split(',')[1], filename: source === 'client' ? statementFilename() : pdfFileName(client, mode) };
    } catch (error) {
      console.error(error);
      setNotice('تعذر إنشاء PDF، حاول مرة أخرى.');
      return null;
    } finally { setBusy(false); }
  };

  const availableFilename = async (preferred: string): Promise<string> => {
    const stem = preferred.replace(/\.pdf$/i, '');
    for (let i = 1; i <= 999; i++) {
      const candidate = i === 1 ? preferred : `${stem} (${i}).pdf`;
      try {
        await Filesystem.stat({ path: candidate, directory: Directory.Documents });
      } catch {
        return candidate;
      }
    }
    return `${stem}-${Date.now()}.pdf`;
  };

  const exportPdf = async (source: 'current' | 'client' = 'current') => {
    const result = await makePdf(false, source); if (!result) return;
    try {
      const filename = await availableFilename(result.filename);
      await Filesystem.writeFile({ path: filename, data: result.base64, directory: Directory.Documents, recursive: true });
      setNotice(`تم حفظ PDF بجودة طباعة عالية باسم: ${filename}`);
    } catch (error) {
      console.warn(error);
      const a = document.createElement('a');
      a.href = `data:application/pdf;base64,${result.base64}`; a.download = result.filename;
      document.body.appendChild(a); a.click(); a.remove();
      setNotice('تم طلب تنزيل PDF. تحقق من التنزيلات.');
    }
  };
  const sharePdf = async (source: 'current' | 'client' = 'current') => {
    const result = await makePdf(false, source); if (!result) return;
    try {
      const saved = await Filesystem.writeFile({
        path: `BAKR-PDF/${result.filename}`, data: result.base64, directory: Directory.Cache, recursive: true,
      });
      await Share.share({ title: `${source === 'client' ? statementReportName : title} - BAKR PRO`, text: source === 'client' ? statementReportName : title, url: saved.uri, dialogTitle: 'مشاركة PDF عبر واتساب' });
      setNotice('اختر واتساب من قائمة المشاركة.');
    } catch (error) {
      console.error(error);
      setNotice('تعذرت مشاركة PDF مباشرة. استخدم حفظ PDF ثم شاركه من ملفاتي.');
    }
  };
  const field = (label: string, value: string, onChange: (s: string) => void, type = 'text') => <label style={{ display: 'block', minWidth: 0 }}>
    <span style={{ display: 'block', fontWeight: 800, fontSize: 13, marginBottom: 6 }}>{label}</span>
    <input style={inputStyle} type={type} value={value} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)} />
  </label>;

  const currentMonthly = useMemo(
    () => buildRowsFromReport({ client, equipmentName: selected?.name || '', driver, site, dailyRate, paid: received, workedDays: workDays, mode, trips }),
    [client, selected, driver, site, dailyRate, received, workDays, mode, trips]
  );

  const clientMonthly = useMemo(
    () => buildRowsFromClientLines(statementRows, mode),
    [statementRows, mode]
  );

  return <AppLayout>
    <div dir="rtl" style={{ width: '100%', maxWidth: '100%', minWidth: 0, overflowX: 'clip', boxSizing: 'border-box', padding: '0 0 24px', color: NAVY }}>
      <header style={{ background: NAVY, color: '#fff', borderRadius: 17, padding: 18, marginBottom: 14 }}>
        <div style={{ color: '#e5bd65', fontSize: 12, fontWeight: 800 }}>BAKR PRO</div>
        <h1 style={{ fontSize: 22, fontWeight: 900, margin: '5px 0' }}>شغل اليوميات والمشاوير</h1>
        <div style={{ fontSize: 12, color: '#dbe3ec' }}>كشوف مستقلة لليوميات والمشاوير • معاينة وحفظ ومشاركة PDF</div>
      </header>

      <section style={{ ...card, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8 }}>
        {([['daily', 'شغل اليوميات'], ['trips', 'شغل المشاوير']] as const).map(([value, label]) => <button
          type="button" key={value} onClick={() => switchMode(value)}
          style={{ ...btn, background: mode === value ? NAVY : '#e9eef4', color: mode === value ? '#fff' : NAVY,
            border: mode === value ? `2px solid ${GOLD}` : '2px solid transparent', minWidth: 0 }}>
          {label}
        </button>)}
      </section>

      <section style={card}>
        <h2 style={{ fontSize: 17, fontWeight: 900, margin: '0 0 14px' }}>بيانات العمل — {mode === 'trips' ? 'مشاوير' : 'يوميات'}</h2>
        <label style={{ display: 'block', fontWeight: 800, fontSize: 13, marginBottom: 6 }}>الكرين من المعدات المحفوظة</label>
        <select style={inputStyle} value={equipmentId} onChange={(e: ChangeEvent<HTMLSelectElement>) => setEquipmentId(e.target.value)}>
          <option value="">اختر الكرين</option>
          {equipment.map(e => <option key={e.id} value={String(e.id)}>{e.name}{e.capacity ? ` - ${e.capacity}` : ''}</option>)}
        </select>
        {equipmentError && <p style={{ color: '#b91c1c' }}>{equipmentError}</p>}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 12, marginTop: 12 }}>
          {field('اسم العميل', client, setClient)}
          {field('اسم السائق', driver, setDriver)}
          {field('موقع العمل', site, setSite)}
        </div>
      </section>

      {mode === 'daily' ? <section style={card}>
        <h2 style={{ fontSize: 17, fontWeight: 900, margin: '0 0 8px' }}>أيام الشغل الفعلية</h2>
        <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 12px' }}>
          اختر تاريخ اليوم الذي اشتغل فيه الكرين ثم اضغط إضافة. الأيام التي لم يشتغل فيها لا تضيفها.
        </p>
        {field('تاريخ يوم العمل', newDate, setNewDate, 'date')}
        <button type="button" style={{ ...btn, width: '100%', marginTop: 10, background: '#157347' }} onClick={addDay}>+ إضافة يوم عمل</button>
        <div style={{ marginTop: 12 }}>
          {workDays.length === 0 ? <p style={{ fontSize: 13, color: '#64748b' }}>لم تضف أيام عمل بعد.</p> : workDays.map(d => <div key={d.date} style={{ padding: '10px 0', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: 'block', fontSize: 13 }}>{dayName(d.date)} — {d.date}</b>
              <input aria-label={`ملاحظة ${d.date}`} value={d.notes} onChange={(e: ChangeEvent<HTMLInputElement>) => setDays(old => old.map(x => x.date === d.date ? { ...x, notes: e.target.value } : x))}
                placeholder="ملاحظة (اختياري)" style={{ ...inputStyle, height: 38, fontSize: 13, marginTop: 5 }} />
            </div>
            <button type="button" onClick={() => removeDay(d.date)} style={{ ...btn, background: '#fee2e2', color: '#991b1b', padding: '8px 10px', fontSize: 12, flexShrink: 0 }}>حذف</button>
          </div>)}
        </div>
      </section> : <section style={card}>
        <h2 style={{ fontSize: 17, fontWeight: 900, margin: '0 0 8px' }}>تفاصيل شغل المشاوير</h2>
        <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 12px' }}>
          أضف كل مشوار بتاريخ وقيمة مستقلة، حتى لو تكرر التاريخ في نفس اليوم.
        </p>
        {field('تاريخ المشوار', newDate, setNewDate, 'date')}
        <div style={{ marginTop: 12 }}>{field('قيمة المشوار (ريال)', tripPrice, setTripPrice)}</div>
        <div style={{ marginTop: 12 }}>{field('وصف / ملاحظات المشوار (اختياري)', tripNotes, setTripNotes)}</div>
        <button type="button" style={{ ...btn, width: '100%', marginTop: 12, background: '#157347' }} onClick={addTrip}>+ إضافة مشوار</button>
        <div style={{ marginTop: 12 }}>
          {trips.length === 0 ? <p style={{ fontSize: 13, color: '#64748b' }}>لم تضف مشاوير بعد.</p> : trips.map((t, index) => <div key={t.id} style={{ padding: '10px 0', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
              <b>{index + 1}. {dayName(t.date)} — {t.date}</b>
              <div style={{ color: '#166534', fontWeight: 900 }}>{amount(t.price)}</div>
              {t.notes && <div style={{ overflowWrap: 'anywhere' }}>{t.notes}</div>}
            </div>
            <button type="button" style={{ ...btn, background: '#fee2e2', color: '#991b1b', padding: '8px 10px', fontSize: 12, flexShrink: 0 }} onClick={() => setTrips(old => old.filter(x => x.id !== t.id))}>حذف</button>
          </div>)}
        </div>
      </section>}

      <section style={card}>
        <h2 style={{ fontSize: 17, fontWeight: 900, margin: '0 0 14px' }}>الحساب المالي</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 12 }}>
          {mode === 'daily' && field('سعر اليوم (ريال)', rate, setRate, 'text')}
          {field('المبلغ المستلم (ريال)', paid, setPaid, 'text')}
        </div>
        <div style={{ marginTop: 14, background: '#f1f5f9', borderRadius: 12, padding: 13, lineHeight: 2, fontSize: 14 }}>
          <div>{mode === 'trips' ? 'عدد المشاوير' : 'أيام العمل'}: <b>{mode === 'trips' ? trips.length : workDays.length}</b></div>
          <div>الإجمالي: <b>{amount(total)}</b></div>
          <div>المستلم: <b>{amount(received)}</b></div>
          <div style={{ fontSize: 19, fontWeight: 900, color: balance > 0 ? '#9a3412' : '#166534' }}>المتبقي: {amount(balance)}</div>
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 9, marginBottom: 14 }}>
        <button type="button" style={{ ...btn, background: '#15803d' }} onClick={save}>حفظ الكشف</button>
        <button type="button" style={{ ...btn, background: '#475569' }} disabled={busy} onClick={() => { void makePdf(true); }}>{busy ? 'جار التجهيز...' : 'معاينة PDF'}</button>
        <button type="button" style={{ ...btn, background: '#98712b' }} disabled={busy} onClick={() => { void exportPdf(); }}>{busy ? 'جار التجهيز...' : 'حفظ PDF'}</button>
        <button type="button" style={{ ...btn, background: '#0b7a4b' }} disabled={busy} onClick={() => { void sharePdf(); }}>مشاركة PDF عبر واتساب</button>
        <button type="button" style={{ ...btn, background: '#475569' }} onClick={reset}>كشف جديد</button>
      </div>
      {notice && <p role="status" style={{ background: '#fef3c7', color: '#78350f', padding: 12, borderRadius: 12, fontSize: 13 }}>{notice}</p>}

      <section style={{ ...card, border: `1px solid ${GOLD}` }}>
        <button type="button" style={{ ...btn, width: '100%', background: NAVY, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          onClick={() => { setStatementOpen(v => !v); setNotice(''); }}>
          <span>استخراج كشف حساب العميل</span><span>{statementOpen ? '−' : '+'}</span>
        </button>
        {statementOpen && <div style={{ marginTop: 15 }}>
          <p style={{ color: '#64748b', fontSize: 12, margin: '0 0 14px' }}>يجمع أعمال العميل المسجلة سابقاً، ويمكنك اختيار الفترة أو استبعاد أيام ومشاوير محددة.</p>
          <label style={{ display: 'block', fontWeight: 800, fontSize: 13, marginBottom: 6 }}>اختر العميل من الكشوف المحفوظة</label>
          <select style={inputStyle} value={statementClient} onChange={e => {
            setStatementClient(e.target.value); setStatementEquipment(''); changeStatementFilter();
          }}>
            <option value="">اختر العميل</option>
            {customerNames.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <label style={{ display: 'block', marginTop: 12, fontWeight: 800, fontSize: 13, marginBottom: 6 }}>الكرين / المعدة</label>
          <select style={inputStyle} value={statementEquipment} onChange={e => { setStatementEquipment(e.target.value); changeStatementFilter(); }}>
            <option value="">جميع كرينات العميل</option>
            {customerEquipment.map(e => <option value={e.id} key={e.id}>{e.name}</option>)}
          </select>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 9, marginTop: 12 }}>
            <label style={{ minWidth: 0 }}><span style={{ fontSize: 12, fontWeight: 800 }}>من تاريخ</span>
              <input style={{ ...inputStyle, marginTop: 6 }} type="date" value={statementFrom} onChange={e => { setStatementFrom(e.target.value); changeStatementFilter(); }}/></label>
            <label style={{ minWidth: 0 }}><span style={{ fontSize: 12, fontWeight: 800 }}>إلى تاريخ</span>
              <input style={{ ...inputStyle, marginTop: 6 }} type="date" value={statementTo} onChange={e => { setStatementTo(e.target.value); changeStatementFilter(); }}/></label>
          </div>
          <button type="button" style={{ ...btn, marginTop: 10, width: '100%', background: '#64748b' }}
            onClick={() => { setStatementFrom(''); setStatementTo(''); setStatementEquipment(''); changeStatementFilter(); }}>عرض جميع الأيام / المشاوير</button>
          {statementFrom && statementTo && statementFrom > statementTo &&
            <p style={{ fontSize: 12, color: '#b91c1c' }}>تاريخ البداية يجب أن يسبق تاريخ النهاية.</p>}
          <div style={{ marginTop: 15, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <b style={{ fontSize: 14 }}>الأعمال المحددة ({statementRows.length})</b>
            <button type="button" onClick={() => setExcludedStatementRows([])}
              style={{ ...btn, background: '#e9eef4', color: NAVY, minHeight: 36, fontSize: 12 }}>تحديد الكل</button>
          </div>
          <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 8 }}>
            {!availableStatementRows.length ? <p style={{ fontSize: 12, color: '#64748b' }}>لا توجد أعمال محفوظة مطابقة للاختيار.</p> :
              availableStatementRows.map(item => <label key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 5px', borderBottom: '1px solid #edf0f4', fontSize: 12 }}>
                <input type="checkbox" checked={!excludedStatementRows.includes(item.id)}
                  onChange={e => setExcludedStatementRows(old => e.target.checked ? old.filter(x => x !== item.id) : [...old, item.id])}
                  style={{ width: 19, height: 19, flexShrink: 0 }}/>
                <span style={{ flex: 1, minWidth: 0 }}><b>{item.date}</b> — {item.equipmentName}</span>
                <b style={{ whiteSpace: 'nowrap' }}>{amount(item.price)}</b>
              </label>)}
          </div>
          <div style={{ background: SOFT, borderRadius: 12, marginTop: 12, padding: 13, lineHeight: 2 }}>
            <div>إجمالي الأعمال المحددة: <b>{amount(statementTotal)}</b></div>
            <div>المستلم: <b>{statementPaid === null ? 'غير محتسب لكشف جزئي' : amount(statementPaid)}</b></div>
            {statementPaid !== null && <div>المتبقي: <b>{amount(statementTotal - statementPaid)}</b></div>}
          </div>
          {statementPaid === null && statementRows.length > 0 && <p style={{ fontSize: 12, color: '#92400e' }}>
            عند اختيار بعض أيام كشف سابق فقط، لا نخصم دفعاته بالكامل حتى لا يظهر رصيد غير صحيح.
          </p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 8, marginTop: 12 }}>
            <button type="button" style={{ ...btn, background: '#475569' }} disabled={busy || !statementRows.length}
              onClick={() => { void makePdf(true, 'client'); }}>معاينة كشف حساب العميل PDF</button>
            <button type="button" style={{ ...btn, background: '#98712b' }} disabled={busy || !statementRows.length}
              onClick={() => { void exportPdf('client'); }}>حفظ كشف الحساب PDF</button>
            <button type="button" style={{ ...btn, background: '#0b7a4b' }} disabled={busy || !statementRows.length}
              onClick={() => { void sharePdf('client'); }}>إرسال كشف الحساب عبر واتساب</button>
          </div>
        </div>}
      </section>

      <section style={card}>
        <h2 style={{ fontSize: 16, fontWeight: 900, margin: '0 0 12px' }}>الكشوف المحفوظة — {mode === 'trips' ? 'المشاوير' : 'اليوميات'}</h2>
        {(mode === 'trips' ? tripRecords : records).length === 0 ? <p style={{ fontSize: 13 }}>لا توجد كشوف محفوظة بعد.</p> : mode === 'daily' ? records.map(r => <button type="button" key={r.id} onClick={() => load(r)} style={{ ...inputStyle, height: 'auto', textAlign: 'right', marginBottom: 8, padding: 12, cursor: 'pointer' }}>
          <b>{r.client}</b>
          <div style={{ fontSize: 12 }}>{r.equipmentName} — {(r.days || []).filter(x => x.worked).length} أيام — {amount((r.days || []).filter(x => x.worked).length * r.rate)}</div>
        </button>) : tripRecords.map(r => <button type="button" key={r.id} onClick={() => loadTrip(r)} style={{ ...inputStyle, height: 'auto', textAlign: 'right', marginBottom: 8, padding: 12, cursor: 'pointer' }}>
          <b>{r.client}</b>
          <div style={{ fontSize: 12 }}>{r.equipmentName} — {(r.trips || []).length} مشوار — {amount((r.trips || []).reduce((sum, t) => sum + t.price, 0))}</div>
        </button>)}
      </section>

      {/* قوالب A4 للتصدير عبر html2canvas */}
      <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, width: 794, pointerEvents: 'none' }}>
        <div ref={reportRef}>
          <MonthlyStatementA4
            equipmentName={selected?.name || 'غير محددة'}
            monthName={currentMonthly.monthName}
            year={currentMonthly.year}
            rows={currentMonthly.rows}
          />
        </div>
        <div ref={clientReportRef}>
          <MonthlyStatementA4
            equipmentName={clientMonthly.equipmentName}
            monthName={clientMonthly.monthName}
            year={clientMonthly.year}
            rows={clientMonthly.rows}
          />
        </div>
      </div>

      {previewImages.length > 0 && <div role="dialog" aria-modal="true" aria-label={`معاينة ${previewTitle || title}`} style={{
        position: 'fixed', zIndex: 9999, inset: 0, background: '#071323ec', padding: '18px 10px 25px',
        overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12,
      }}>
        <div style={{ width: '100%', maxWidth: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#fff' }}>
          <b>معاينة كشف PDF — {previewImages.length} صفحة</b>
          <button type="button" onClick={() => setPreviewImages([])} style={{ ...btn, background: '#b63e3e' }}>إغلاق ✕</button>
        </div>
        {previewImages.map((src, index) => <img key={index} alt={`صفحة ${index + 1} من ${previewTitle || title}`} src={src} style={{ width: '100%', maxWidth: 600, height: 'auto', display: 'block', boxShadow: '0 8px 24px #0005' }} />)}
      </div>}
    </div>
  </AppLayout>;
}

export default DailyCraneWorkPage;
