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
  companyNameEn?: string;
  companyActivity: string;
  companyActivityEn?: string;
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
  signatureMode?: 'auto' | 'draw' | 'image' | 'none';
  signatureImage?: string;
  items: QuotationItem[];
};

const PAPER_WIDTH = 794;
const PAPER_HEIGHT = 1123;

const NAVY = '#0c2c4d';
const NAVY_DARK = '#071c33';
const GOLD = '#c99b38';
const GOLD_LIGHT = '#e5c16c';
const SOFT_BG = '#eef3f8';
const TOTAL_BG = '#f6f3ea';
const STAMP_BLUE = '#163c8c';
const INK = '#0a1826';

function formatDisplayDate(value: string) {
  if (!value) return '2026/12/12';
  const parts = value.split('-');
  if (parts.length !== 3) return value;
  return `${parts[0]}/${parts[1]}/${parts[2]}`;
}

function formatEnglishDate(value: string) {
  if (!value) return '12/12/2026';
  const parts = value.split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function normalizeNumber(value: string) {
  return String(value || '')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[^0-9.]/g, '');
}

function parseAmount(value: string) {
  const cleaned = normalizeNumber(value);
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function moneySaudi(value: string | number) {
  const num = typeof value === 'number' ? value : parseAmount(value);
  if (!num && typeof value === 'string' && !normalizeNumber(value)) return '—';
  return `${new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(num)} ريال سعودي`;
}

export function QuotationDocumentModern({ data }: { data: QuotationForm }) {
  const visibleItems = data.items
    .filter(
      (item) =>
        String(item.equipment || '').trim() ||
        String(item.description || '').trim() ||
        normalizeNumber(item.monthly) ||
        normalizeNumber(item.daily)
    )
    .slice(0, 6);

  const itemsToRender = visibleItems.length ? visibleItems : data.items.slice(0, 1);

  const hasMonthly = itemsToRender.some((item) => Boolean(normalizeNumber(item.monthly)));
  const hasDaily =
    itemsToRender.some((item) => Boolean(normalizeNumber(item.daily))) || !hasMonthly;

  const totalQty = itemsToRender.reduce(
    (sum, item) => sum + Math.max(1, Math.floor(parseAmount(item.quantity) || 1)),
    0
  );
  const totalMonthly = itemsToRender.reduce(
    (sum, item) =>
      sum + parseAmount(item.monthly) * Math.max(1, Math.floor(parseAmount(item.quantity) || 1)),
    0
  );
  const totalDaily = itemsToRender.reduce(
    (sum, item) =>
      sum + parseAmount(item.daily) * Math.max(1, Math.floor(parseAmount(item.quantity) || 1)),
    0
  );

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
  const signatureMode = data.signatureMode || 'auto';

  const companyTitle = data.companyName?.trim() || 'مؤسسة صقر الجنوب';
  const companySub = data.companyActivity?.trim() || 'لتأجير المعدات والرافعات';
  const companyTitleEn = data.companyNameEn?.trim() || 'SAQR AL-JANOUB EST.';
  const companySubEn = data.companyActivityEn?.trim() || 'For Equipment & Cranes Rental';
  const crText = data.crNumber?.trim() || '702529684';
  const footerText = data.region?.trim() || 'خميس مشيط • أبها • المنطقة الجنوبية';
  const quoteNo = data.quoteNo?.trim() || 'Q-2026-145';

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
        fontFamily: 'Cairo, Tajawal, "Noto Kufi Arabic", Arial, sans-serif',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* الترويسة الكحلية والذهبية ثنائية اللغة */}
      <header
        style={{
          background: `linear-gradient(135deg, ${NAVY_DARK} 0%, ${NAVY} 55%, #123e6b 100%)`,
          borderBottom: `5px solid ${GOLD}`,
          padding: '20px 32px 18px',
          display: 'grid',
          gridTemplateColumns: '1.25fr 0.9fr 1fr',
          alignItems: 'center',
          gap: 10,
          color: '#ffffff',
          position: 'relative',
        }}
      >
        {/* يمين: اسم المؤسسة ونشاطها بالعربية والإنجليزية */}
        <div style={{ textAlign: 'right' }}>
          <div
            style={{
              fontSize: companyTitle.length > 22 ? 23 : 27,
              fontWeight: 900,
              color: '#ffffff',
              lineHeight: 1.2,
            }}
          >
            {companyTitle}
          </div>
          <div
            style={{
              marginTop: 2,
              fontSize: 15,
              fontWeight: 800,
              color: GOLD_LIGHT,
            }}
          >
            {companySub}
          </div>
          <div
            dir="ltr"
            style={{
              marginTop: 7,
              fontSize: 14.5,
              fontWeight: 900,
              color: '#ffffff',
              letterSpacing: 0.4,
            }}
          >
            {companyTitleEn}
          </div>
          <div
            dir="ltr"
            style={{
              marginTop: 1,
              fontSize: 12,
              fontWeight: 700,
              color: GOLD_LIGHT,
            }}
          >
            {companySubEn}
          </div>
        </div>

        {/* وسط: شعار الدرع الهندسي الكحلي والذهبي */}
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <ShieldQuotationBadge />
        </div>

        {/* يسار: التاريخ ورقم العرض بالعربية والإنجليزية */}
        <div
          style={{
            textAlign: 'left',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 8,
          }}
        >
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 900, color: '#ffffff' }}>
              <span>التاريخ : </span>
              <span dir="ltr">{formatDisplayDate(data.date)}</span>
              <span> م</span>
            </div>
            <div
              dir="ltr"
              style={{ fontSize: 12, fontWeight: 700, color: '#cbd5e1', textAlign: 'left' }}
            >
              Date: {formatEnglishDate(data.date)}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 14.5, fontWeight: 900, color: '#ffffff' }}>
              <span>رقم العرض : </span>
              <span dir="ltr">{quoteNo}</span>
            </div>
            <div
              dir="ltr"
              style={{ fontSize: 12, fontWeight: 700, color: '#cbd5e1', textAlign: 'left' }}
            >
              Quote No: {quoteNo}
            </div>
          </div>
        </div>
      </header>

      {/* محتوى الصفحة الداخلي */}
      <div
        style={{
          flex: 1,
          padding: '20px 34px 16px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* مقدمة الخطاب */}
        <section style={{ textAlign: 'right' }}>
          <div
            style={{
              fontSize: 21,
              fontWeight: 900,
              color: INK,
              lineHeight: 1.35,
            }}
          >
            {recipientLine}
          </div>
          <div
            style={{
              marginTop: 3,
              fontSize: 16.5,
              fontWeight: 800,
              color: INK,
            }}
          >
            السلام عليكم ورحمة الله وبركاته ..
          </div>
          <div
            style={{
              marginTop: 8,
              fontSize: 16,
              fontWeight: 800,
              color: INK,
              lineHeight: 1.55,
            }}
          >
            إشارة إلى طلبكم الكريم ، يسرنا تقديم عرض السعر لتأجير معدات الرفع وفق التفاصيل التالية:
          </div>
        </section>

        {/* جدول المعدات الاحترافي مع صف الإجمالي */}
        <section style={{ marginTop: 16 }}>
          <div
            style={{
              border: `2px solid ${NAVY}`,
              borderRadius: 10,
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
                    height: 46,
                    background: NAVY,
                    color: GOLD_LIGHT,
                  }}
                >
                  <th style={{ ...thStyle, width: 54 }}>م</th>
                  <th style={thStyle}>نوع المعدة</th>
                  {hasDaily && (
                    <th style={{ ...thStyle, width: hasMonthly ? 185 : 235 }}>
                      الإيجار اليومي
                    </th>
                  )}
                  {hasMonthly && (
                    <th style={{ ...thStyle, width: hasDaily ? 185 : 235 }}>
                      الإيجار الشهري
                    </th>
                  )}
                  <th style={{ ...thStyle, width: 98, borderLeft: 'none' }}>العدد</th>
                </tr>
              </thead>
              <tbody>
                {itemsToRender.map((item, index) => {
                  const fullEquipment = [item.equipment, item.description]
                    .map((s) => String(s || '').trim())
                    .filter(Boolean)
                    .join(' ');

                  return (
                    <tr
                      key={item.id}
                      style={{
                        height: itemsToRender.length > 4 ? 42 : 48,
                        background: index % 2 === 0 ? '#ffffff' : '#f8fafc',
                      }}
                    >
                      <td style={tdStyle}>{index + 1}</td>
                      <td style={tdStyle}>{fullEquipment || '—'}</td>
                      {hasDaily && <td style={tdStyle}>{moneySaudi(item.daily)}</td>}
                      {hasMonthly && <td style={tdStyle}>{moneySaudi(item.monthly)}</td>}
                      <td style={{ ...tdStyle, borderLeft: 'none' }}>
                        {item.quantity || '1'}
                      </td>
                    </tr>
                  );
                })}

                {/* صف الإجمالي الذهبي */}
                <tr
                  style={{
                    height: 46,
                    background: TOTAL_BG,
                  }}
                >
                  <td
                    colSpan={2}
                    style={{
                      ...tdStyle,
                      borderTop: `2px solid ${NAVY}`,
                      fontSize: 17.5,
                      fontWeight: 900,
                      color: NAVY_DARK,
                    }}
                  >
                    {hasMonthly && !hasDaily
                      ? 'الإجمالي الشهري'
                      : hasDaily && !hasMonthly
                      ? 'الإجمالي اليومي'
                      : 'الإجمالي'}
                  </td>
                  {hasDaily && (
                    <td
                      style={{
                        ...tdStyle,
                        borderTop: `2px solid ${NAVY}`,
                        fontSize: 17,
                        fontWeight: 900,
                        color: NAVY_DARK,
                      }}
                    >
                      {totalDaily > 0 ? moneySaudi(totalDaily) : '—'}
                    </td>
                  )}
                  {hasMonthly && (
                    <td
                      style={{
                        ...tdStyle,
                        borderTop: `2px solid ${NAVY}`,
                        fontSize: 17,
                        fontWeight: 900,
                        color: NAVY_DARK,
                      }}
                    >
                      {totalMonthly > 0 ? moneySaudi(totalMonthly) : '—'}
                    </td>
                  )}
                  <td
                    style={{
                      ...tdStyle,
                      borderTop: `2px solid ${NAVY}`,
                      borderLeft: 'none',
                      fontSize: 17.5,
                      fontWeight: 900,
                      color: NAVY_DARK,
                    }}
                  >
                    {totalQty}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* شروط التشغيل والخدمات */}
        <section style={{ marginTop: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div
              style={{
                background: NAVY,
                color: '#ffffff',
                fontSize: 17.5,
                fontWeight: 900,
                padding: '7px 24px 8px 34px',
                borderTopRightRadius: 10,
                borderTopLeftRadius: 22,
                clipPath: 'polygon(6% 0%, 100% 0%, 100% 100%, 0% 100%)',
              }}
            >
              شروط التشغيل والخدمات:
            </div>
          </div>

          <div
            style={{
              position: 'relative',
              border: `2px solid ${NAVY}`,
              borderRadius: '14px 0 14px 14px',
              padding: resolvedTerms.length > 7 ? '11px 22px' : '14px 24px',
              background: '#ffffff',
              display: 'flex',
              flexDirection: 'column',
              gap: resolvedTerms.length > 7 ? 6 : 8.5,
            }}
          >
            {/* زوايا ذهبية زخرفية خفيفة */}
            <div
              style={{
                position: 'absolute',
                top: -2,
                left: -2,
                width: 34,
                height: 34,
                borderTop: `4px solid ${GOLD}`,
                borderLeft: `4px solid ${GOLD}`,
                borderTopLeftRadius: 14,
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'absolute',
                bottom: -2,
                right: -2,
                width: 34,
                height: 34,
                borderBottom: `4px solid ${GOLD}`,
                borderRight: `4px solid ${GOLD}`,
                borderBottomRightRadius: 14,
                pointerEvents: 'none',
              }}
            />

            {resolvedTerms.map((line, idx) => (
              <div
                key={`${idx}-${line.slice(0, 12)}`}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 11,
                  fontSize: resolvedTerms.length > 7 ? 14.5 : 15.8,
                  fontWeight: 800,
                  color: INK,
                  lineHeight: 1.45,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    marginTop: 7,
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
            marginTop: 16,
            background: SOFT_BG,
            borderRadius: 10,
            padding: '10px 18px',
            textAlign: 'center',
            fontSize: 17.5,
            fontWeight: 900,
            color: INK,
          }}
        >
          شاكرين لكم حسن التعاون، ونتطلع إلى التعاون معاكم.
        </section>

        {/* منطقة الختم والتوقيع */}
        <div
          style={{
            marginTop: 'auto',
            paddingTop: 18,
            paddingBottom: 6,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            alignItems: 'flex-end',
            gap: 34,
          }}
        >
          {/* الختم */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
            <span style={{ fontSize: 17.5, fontWeight: 900, color: INK, whiteSpace: 'nowrap' }}>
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
                    bottom: 8,
                    right: 16,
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
                    bottom: 8,
                    right: 10,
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
            <span style={{ fontSize: 17.5, fontWeight: 900, color: INK, whiteSpace: 'nowrap' }}>
              التوقيع :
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
              {(signatureMode === 'draw' || signatureMode === 'image') && data.signatureImage ? (
                <img
                  src={data.signatureImage}
                  alt="التوقيع"
                  style={{
                    position: 'absolute',
                    bottom: 4,
                    right: 22,
                    width: 165,
                    height: 78,
                    objectFit: 'contain',
                  }}
                />
              ) : null}

              {signatureMode === 'auto' ? (
                <div
                  style={{
                    position: 'absolute',
                    bottom: 2,
                    right: 22,
                    pointerEvents: 'none',
                  }}
                >
                  <ExecutiveSignatureSvg />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* الشريط السفلي الكحلي والذهبي */}
      <footer
        style={{
          background: NAVY_DARK,
          borderTop: `4px solid ${GOLD}`,
          padding: '9px 24px',
          textAlign: 'center',
          color: '#ffffff',
          fontSize: 14,
          fontWeight: 800,
          letterSpacing: 0.3,
        }}
      >
        {footerText}
      </footer>
    </div>
  );
}

function ShieldQuotationBadge() {
  return (
    <svg width="166" height="122" viewBox="0 0 180 132" style={{ overflow: 'visible' }}>
      {/* الإطار السداسي الخارجي الذهبي */}
      <polygon
        points="90,4 162,32 162,96 90,128 18,96 18,32"
        fill={NAVY_DARK}
        stroke={GOLD}
        strokeWidth="3.5"
      />
      <polygon
        points="90,11 155,36 155,92 90,121 25,92 25,36"
        fill="none"
        stroke={GOLD_LIGHT}
        strokeWidth="1.2"
        opacity="0.8"
      />

      {/* رمز خطاف الكرين في الأعلى */}
      <line x1="86" y1="18" x2="86" y2="33" stroke={GOLD_LIGHT} strokeWidth="2" />
      <line x1="94" y1="18" x2="94" y2="33" stroke={GOLD_LIGHT} strokeWidth="2" />
      <rect x="82" y="31" width="16" height="10" rx="2" fill={GOLD} />
      <path
        d="M 90,41 L 90,46 C 95,46 96,53 90,54 C 86,55 84,51 86,49"
        fill="none"
        stroke={GOLD_LIGHT}
        strokeWidth="2.3"
        strokeLinecap="round"
      />

      {/* شريط عرض سعر */}
      <rect
        x="10"
        y="59"
        width="160"
        height="34"
        rx="5"
        fill={NAVY}
        stroke={GOLD}
        strokeWidth="2"
      />
      <text
        x="90"
        y="83"
        fill={GOLD_LIGHT}
        fontSize="23"
        fontWeight="900"
        textAnchor="middle"
        fontFamily="Cairo, Tajawal, Arial, sans-serif"
      >
        عرض سعر
      </text>

      {/* كلمة QUOTATION */}
      <text
        x="90"
        y="109"
        fill="#ffffff"
        fontSize="12.5"
        fontWeight="800"
        letterSpacing="1.2"
        textAnchor="middle"
        fontFamily="Cairo, Arial, sans-serif"
      >
        QUOTATION
      </text>
    </svg>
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
    <svg width="204" height="110" viewBox="0 0 220 120" style={{ overflow: 'visible' }}>
      <defs>
        <path id="stampTopArc" d="M 24,66 A 86,44 0 0,1 196,66" fill="none" />
      </defs>

      <ellipse
        cx="110"
        cy="60"
        rx="103"
        ry="53"
        fill="rgba(255,255,255,0.75)"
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

      <text
        fill={STAMP_BLUE}
        fontSize={companyName.length > 20 ? '14.5' : '16.5'}
        fontWeight="900"
        fontFamily="Cairo, Tajawal, Arial, sans-serif"
      >
        <textPath href="#stampTopArc" startOffset="50%" textAnchor="middle">
          {companyName}
        </textPath>
      </text>

      <text x="26" y="67" fill={STAMP_BLUE} fontSize="14" textAnchor="middle">
        ★
      </text>
      <text x="194" y="67" fill={STAMP_BLUE} fontSize="14" textAnchor="middle">
        ★
      </text>

      <text
        x="110"
        y="65"
        fill={STAMP_BLUE}
        fontSize={activity.length > 26 ? '11.5' : '13'}
        fontWeight="800"
        textAnchor="middle"
        fontFamily="Cairo, Tajawal, Arial, sans-serif"
      >
        {activity}
      </text>

      <text
        x="110"
        y="89"
        fill={STAMP_BLUE}
        fontSize="13.5"
        fontWeight="800"
        textAnchor="middle"
        fontFamily="Cairo, Tajawal, Arial, sans-serif"
      >
        {`س.ت : ${crNumber}`}
      </text>
    </svg>
  );
}

function ExecutiveSignatureSvg() {
  return (
    <svg width="165" height="74" viewBox="0 0 180 80" style={{ overflow: 'visible' }}>
      <path
        d="M 22,52 C 34,24 58,10 66,18 C 72,24 44,58 34,64 C 24,70 18,58 36,48 C 56,37 74,46 82,36 C 88,28 84,48 92,46 C 98,44 102,34 108,45 C 113,52 120,35 126,44 C 132,50 144,24 152,18 C 156,15 142,46 150,48 C 158,50 168,42 174,38"
        fill="none"
        stroke={STAMP_BLUE}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 28,62 C 66,56 118,54 164,58"
        fill="none"
        stroke={STAMP_BLUE}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

const thStyle: CSSProperties = {
  fontSize: 17.5,
  fontWeight: 900,
  color: GOLD_LIGHT,
  textAlign: 'center',
  borderBottom: `2px solid ${NAVY}`,
  borderLeft: `1.5px solid rgba(255,255,255,0.22)`,
  padding: '6px 8px',
};

const tdStyle: CSSProperties = {
  fontSize: 17,
  fontWeight: 800,
  color: INK,
  textAlign: 'center',
  borderTop: `1.5px solid ${NAVY}`,
  borderLeft: `2px solid ${NAVY}`,
  padding: '7px 10px',
  lineHeight: 1.35,
};
