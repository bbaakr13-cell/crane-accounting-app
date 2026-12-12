
import type { CSSProperties } from 'react';

export type QuotationItem = {
  id: string;
  equipment: string;
  description: string;
  quantity: string;
  monthly: string;
  daily: string;
};

export type QuotationForm = {
  quoteNo: string;
  date: string;
  companyName: string;
  companyActivity: string;
  crNumber: string;
  customer: string;
  region: string;
  workDays: string;
  workHours: string;
  housingDiesel: string;
  vatNote: string;
  extraNote: string;
  customTerms?: string[];
  stampMode?: 'auto' | 'image' | 'none';
  stampImage?: string;
  items: QuotationItem[];
};

const PAPER_WIDTH = 794;
const PAPER_HEIGHT = 1123;

const NAVY = '#0d2c4d';
const NAVY_DARK = '#081d34';
const BORDER_NAVY = '#14385c';
const SOFT_BG = '#e4ebf3';
const STAMP_BLUE = '#163c8c';
const INK = '#0b1928';

function formatDisplayDate(value: string) {
  if (!value) return '2026/12/12';
  const parts = value.split('-');
  if (parts.length !== 3) return value;
  return `${parts[0]}/${parts[1]}/${parts[2]}`;
}

function normalizeNumber(value: string) {
  return String(value || '')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[^0-9.]/g, '');
}

function moneySaudi(value: string) {
  const cleaned = normalizeNumber(value);
  if (!cleaned) return '—';
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return value;
  return `${new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(num)} ريال سعودي`;
}

export function QuotationDocumentModern({ data }: { data: QuotationForm }) {
  const visibleItems = data.items.slice(0, 6);
  const hasMonthly = visibleItems.some((item) => Boolean(normalizeNumber(item.monthly)));
  const hasDaily = visibleItems.some((item) => Boolean(normalizeNumber(item.daily))) || !hasMonthly;

  const resolvedTerms =
    Array.isArray(data.customTerms) && data.customTerms.length > 0
      ? data.customTerms.filter((t) => String(t || '').trim().length > 0)
      : [
          data.workDays,
          data.workHours,
          data.housingDiesel,
          data.vatNote,
          data.extraNote,
        ].filter((t) => String(t || '').trim().length > 0);

  const stampMode = data.stampMode || 'auto';
  const companyTitle = data.companyName?.trim() || 'مؤسسة صقر الجنوب';
  const companySub = data.companyActivity?.trim() || 'لتأجير المعدات والرافعات';
  const crText = data.crNumber?.trim() || '702529684';
  const customerName = data.customer?.trim() || 'المحترمين';
  const recipientLine =
    customerName === 'المحترمين'
      ? 'السادة / المحترمين'
      : `السادة / ${customerName} المحترمين`;

  return (
    <div
      dir="rtl"
      style={{
        width: PAPER_WIDTH,
        height: PAPER_HEIGHT,
        position: 'relative',
        overflow: 'hidden',
        boxSizing: 'border-box',
        background: '#ffffff',
        color: INK,
        fontFamily: 'Tajawal, "Noto Kufi Arabic", Arial, sans-serif',
        padding: '28px 34px 26px',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* الترويسة العلوية المطابقة للتصميم */}
      <header
        style={{
          display: 'grid',
          gridTemplateColumns: '1.15fr 0.95fr 1fr',
          alignItems: 'center',
          gap: 10,
          paddingBottom: 14,
          borderBottom: `3px solid ${NAVY}`,
        }}
      >
        {/* يمين: اسم المؤسسة والنشاط */}
        <div style={{ textAlign: 'right' }}>
          <div
            style={{
              fontSize: companyTitle.length > 22 ? 23 : 27,
              fontWeight: 950,
              color: NAVY_DARK,
              lineHeight: 1.25,
            }}
          >
            {companyTitle}
          </div>
          <div
            style={{
              marginTop: 4,
              fontSize: 17,
              fontWeight: 800,
              color: INK,
            }}
          >
            {companySub}
          </div>
        </div>

        {/* وسط: كبسولة عرض سعر Quotation */}
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <div
            style={{
              border: `2px solid ${NAVY}`,
              borderRadius: '44px / 34px',
              padding: '8px 34px 10px',
              background: 'linear-gradient(180deg, #f3f7fb 0%, #e4ecf5 100%)',
              textAlign: 'center',
              boxShadow: '0 2px 6px rgba(13,44,77,0.08)',
            }}
          >
            <div
              style={{
                fontSize: 28,
                fontWeight: 950,
                color: NAVY_DARK,
                lineHeight: 1.15,
              }}
            >
              عرض سعر
            </div>
            <div
              dir="ltr"
              style={{
                marginTop: 2,
                fontSize: 17,
                fontWeight: 800,
                color: NAVY,
                letterSpacing: 0.4,
              }}
            >
              Quotation
            </div>
          </div>
        </div>

        {/* يسار: التاريخ ورقم العرض */}
        <div
          style={{
            textAlign: 'left',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 6,
            fontSize: 15.5,
            fontWeight: 850,
            color: INK,
          }}
        >
          <div>
            <span>التاريخ : </span>
            <span dir="ltr">{formatDisplayDate(data.date)}</span>
            <span> م</span>
          </div>
          <div>
            <span>رقم العرض : </span>
            <span dir="ltr">{data.quoteNo || 'Q-2026-145'}</span>
          </div>
        </div>
      </header>

      {/* مقدمة الخطاب */}
      <section style={{ marginTop: 18, textAlign: 'right' }}>
        <div
          style={{
            fontSize: 21,
            fontWeight: 950,
            color: INK,
            lineHeight: 1.4,
          }}
        >
          {recipientLine}
        </div>
        <div
          style={{
            marginTop: 4,
            fontSize: 17,
            fontWeight: 850,
            color: INK,
          }}
        >
          السلام عليكم ورحمة الله وبركاته ..
        </div>
        <div
          style={{
            marginTop: 10,
            fontSize: 16.5,
            fontWeight: 850,
            color: INK,
            lineHeight: 1.6,
          }}
        >
          إشارة إلى طلبكم الكريم ، يسرنا تقديم عرض السعر لتأجير معدات الرفع وفق التفاصيل التالية:
        </div>
      </section>

      {/* جدول المعدات */}
      <section style={{ marginTop: 18 }}>
        <div
          style={{
            border: `2px solid ${BORDER_NAVY}`,
            borderRadius: 12,
            overflow: 'hidden',
          }}
        >
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              tableLayout: 'fixed',
            }}
          >
            <thead>
              <tr
                style={{
                  height: 48,
                  background: SOFT_BG,
                  color: INK,
                }}
              >
                <th style={{ ...thStyle, width: 58 }}>م</th>
                <th style={thStyle}>نوع المعدة</th>
                {hasDaily && <th style={{ ...thStyle, width: hasMonthly ? 185 : 240 }}>الإيجار اليومي</th>}
                {hasMonthly && <th style={{ ...thStyle, width: hasDaily ? 185 : 240 }}>الإيجار الشهري</th>}
                <th style={{ ...thStyle, width: 105, borderLeft: 'none' }}>العدد</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item, index) => {
                const fullEquipment = [item.equipment, item.description]
                  .map((s) => String(s || '').trim())
                  .filter(Boolean)
                  .join(' ');

                return (
                  <tr
                    key={item.id}
                    style={{
                      height: visibleItems.length > 4 ? 44 : 52,
                      background: '#ffffff',
                    }}
                  >
                    <td style={tdStyle}>{index + 1}</td>
                    <td style={tdStyle}>{fullEquipment || '—'}</td>
                    {hasDaily && (
                      <td style={tdStyle}>{moneySaudi(item.daily)}</td>
                    )}
                    {hasMonthly && (
                      <td style={tdStyle}>{moneySaudi(item.monthly)}</td>
                    )}
                    <td style={{ ...tdStyle, borderLeft: 'none' }}>
                      {item.quantity || '1'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* شروط التشغيل والخدمات */}
      <section style={{ marginTop: 22 }}>
        {/* لسان العنوان الكحلي المائل */}
        <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
          <div
            style={{
              background: NAVY,
              color: '#ffffff',
              fontSize: 18.5,
              fontWeight: 900,
              padding: '8px 26px 9px 34px',
              borderTopRightRadius: 12,
              borderTopLeftRadius: 24,
              clipPath: 'polygon(6% 0%, 100% 0%, 100% 100%, 0% 100%)',
            }}
          >
            شروط التشغيل والخدمات:
          </div>
        </div>

        {/* صندوق الشروط */}
        <div
          style={{
            border: `2px solid ${BORDER_NAVY}`,
            borderRadius: '14px 0 14px 14px',
            padding: resolvedTerms.length > 7 ? '12px 24px' : '16px 26px',
            background: '#ffffff',
            display: 'flex',
            flexDirection: 'column',
            gap: resolvedTerms.length > 7 ? 7 : 10,
          }}
        >
          {resolvedTerms.map((line, idx) => (
            <div
              key={`${idx}-${line.slice(0, 12)}`}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 12,
                fontSize: resolvedTerms.length > 7 ? 15 : 16.5,
                fontWeight: 850,
                color: INK,
                lineHeight: 1.5,
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  marginTop: 8,
                  flexShrink: 0,
                  background: INK,
                  display: 'inline-block',
                }}
              />
              <span>{line}</span>
            </div>
          ))}
        </div>
      </section>

      {/* شريط الخاتمة */}
      <section
        style={{
          marginTop: 20,
          background: SOFT_BG,
          borderRadius: 10,
          padding: '12px 20px',
          textAlign: 'center',
          fontSize: 18.5,
          fontWeight: 900,
          color: INK,
        }}
      >
        شاكرين لكم حسن التعاون، ونتطلع إلى التعاون معاكم.
      </section>

      {/* منطقة الختم والتوقيع */}
      <footer
        style={{
          marginTop: 'auto',
          paddingTop: 18,
          paddingBottom: 8,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          alignItems: 'flex-end',
          gap: 30,
        }}
      >
        {/* الختم */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-end', gap: 10 }}>
          <span style={{ fontSize: 18, fontWeight: 950, color: INK, whiteSpace: 'nowrap' }}>
            الختم :
          </span>
          <div
            style={{
              flex: 1,
              borderBottom: `2px solid ${INK}`,
              height: 4,
              marginBottom: 4,
              position: 'relative',
            }}
          >
            {stampMode === 'image' && data.stampImage ? (
              <img
                src={data.stampImage}
                alt="الختم"
                style={{
                  position: 'absolute',
                  bottom: 6,
                  right: 18,
                  width: 175,
                  height: 98,
                  objectFit: 'contain',
                  transform: 'rotate(-4deg)',
                }}
              />
            ) : null}

            {stampMode === 'auto' ? (
              <div
                style={{
                  position: 'absolute',
                  bottom: 4,
                  right: 12,
                  transform: 'rotate(-4deg)',
                  pointerEvents: 'none',
                }}
              >
                <OfficialOvalStamp
                  companyName={companyTitle}
                  activity={companySub}
                  crNumber={crText}
                />
              </div>
            ) : null}
          </div>
        </div>

        {/* التوقيع */}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
          <span style={{ fontSize: 18, fontWeight: 950, color: INK, whiteSpace: 'nowrap' }}>
            التوقيع :
          </span>
          <div
            style={{
              flex: 1,
              borderBottom: `2px solid ${INK}`,
              height: 4,
              marginBottom: 4,
            }}
          />
        </div>
      </footer>
    </div>
  );
}

function OfficialOvalStamp({
  companyName,
  activity,
  crNumber,
}: {
  companyName: string;
  activity: string;
  crNumber: string;
}) {
  return (
    <svg
      width="206"
      height="112"
      viewBox="0 0 220 120"
      style={{ overflow: 'visible' }}
    >
      <defs>
        <path
          id="stampTopArc"
          d="M 24,66 A 86,44 0 0,1 196,66"
          fill="none"
        />
      </defs>

      {/* الإطار البيضاوي الخارجي والداخلي */}
      <ellipse
        cx="110"
        cy="60"
        rx="103"
        ry="53"
        fill="rgba(255,255,255,0.65)"
        stroke={STAMP_BLUE}
        strokeWidth="3.2"
      />
      <ellipse
        cx="110"
        cy="60"
        rx="96"
        ry="46"
        fill="none"
        stroke={STAMP_BLUE}
        strokeWidth="1.4"
      />

      {/* اسم المؤسسة المقوس في الأعلى */}
      <text
        fill={STAMP_BLUE}
        fontSize={companyName.length > 20 ? '14.5' : '16.5'}
        fontWeight="900"
        fontFamily="Tajawal, Arial, sans-serif"
      >
        <textPath href="#stampTopArc" startOffset="50%" textAnchor="middle">
          {companyName}
        </textPath>
      </text>

      {/* النجمتان الجانبيتان */}
      <text
        x="26"
        y="67"
        fill={STAMP_BLUE}
        fontSize="14"
        textAnchor="middle"
      >
        ★
      </text>
      <text
        x="194"
        y="67"
        fill={STAMP_BLUE}
        fontSize="14"
        textAnchor="middle"
      >
        ★
      </text>

      {/* النشاط في المنتصف */}
      <text
        x="110"
        y="65"
        fill={STAMP_BLUE}
        fontSize={activity.length > 26 ? '11.5' : '13'}
        fontWeight="800"
        textAnchor="middle"
        fontFamily="Tajawal, Arial, sans-serif"
      >
        {activity}
      </text>

      {/* رقم السجل التجاري في الأسفل */}
      <text
        x="110"
        y="89"
        fill={STAMP_BLUE}
        fontSize="13.5"
        fontWeight="800"
        textAnchor="middle"
        fontFamily="Tajawal, Arial, sans-serif"
      >
        {`س.ت : ${crNumber}`}
      </text>
    </svg>
  );
}

const thStyle: CSSProperties = {
  fontSize: 18,
  fontWeight: 950,
  color: INK,
  textAlign: 'center',
  borderBottom: `2px solid ${BORDER_NAVY}`,
  borderLeft: `2px solid ${BORDER_NAVY}`,
  padding: '6px 8px',
};

const tdStyle: CSSProperties = {
  fontSize: 18,
  fontWeight: 900,
  color: INK,
  textAlign: 'center',
  borderTop: `1.5px solid ${BORDER_NAVY}`,
  borderLeft: `2px solid ${BORDER_NAVY}`,
  padding: '8px 10px',
  lineHeight: 1.35,
};
