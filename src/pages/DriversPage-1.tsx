  function buildStatementMarkup(driver: Driver) {
    const movements = getDriverExpenseRecords(driver)
      .filter(m => statementAllMovements || String(m.date || '').slice(0, 7) === statementMonth)
      .slice()
      .sort((a, b) => {
        const dateCompare = String(a.date || '').localeCompare(String(b.date || ''));
        if (dateCompare) return dateCompare;
        const createdCompare = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
        return createdCompare || Number(a.id || 0) - Number(b.id || 0);
      });

    const isDriverDebit = (m: ExpenseRecord) =>
      m.affectsDriverBalance === true || m.category === 'سلفة / سحب';

    const debitMovements = movements.filter(isDriverDebit);
    const infoMovements = movements.filter(m => !isDriverDebit(m));
    const filteredDebitAmount = debitMovements.reduce((sum, m) => sum + safeMoney(m.amount), 0);

    const salary = safeMoney(driver.salary);
    const extra = safeMoney(driver.extraAmount);
    const totalEarnings = salary + extra;
    const manual = safeMoney(driver.withdrawals);
    const automatic = getAutomaticWithdrawals(driver);
    const totalWithdrawals = getTotalWithdrawals(driver);
    const previousPayments = getSettledPayments(driver);
    const absenceDeductions = getAbsenceDeductions(driver);
    const totalDeductions = totalWithdrawals + previousPayments + absenceDeductions;
    const remaining = getRemaining(driver);

    const issueDate = new Date().toLocaleDateString('en-GB');
    const scopeLabel = statementAllMovements
      ? 'سجل جميع الحركات والسلف المسجلة'
      : `حركات شهر ${periodText(statementMonth)}`;
    const statementNo = `DRV-${String(driver.id).slice(-6)}-${statementAllMovements ? 'ALL' : statementMonth.replace('-', '')}`;
    const amount = (n: number) => `${englishNumber(n)} ر.س`;
    const esc = (v: unknown) => safeText(v == null || v === '' ? '—' : v);

    // قراءة اسم المؤسسة والسجل التجاري من إعدادات عرض السعر المحفوظة إن وجدت
    let orgName = 'مؤسسة صقر الجنوب';
    let orgActivity = 'لتأجير المعدات والرافعات';
    let orgCr = '702529684';
    try {
      const qSaved = JSON.parse(localStorage.getItem('bakr_pro_professional_quotation_v4') || '{}');
      if (qSaved.companyName) orgName = String(qSaved.companyName);
      if (qSaved.companyActivity) orgActivity = String(qSaved.companyActivity);
      if (qSaved.crNumber) orgCr = String(qSaved.crNumber);
    } catch {
      // default values
    }

    const hasDriverImg = Boolean(
      driver.driverImage && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(driver.driverImage)
    );
    const hasEquipImg = Boolean(
      driver.equipmentImage && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(driver.equipmentImage)
    );

    const driverAvatarHtml = hasDriverImg
      ? `<img src="${driver.driverImage}" alt="${esc(driver.name)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" />`
      : `<div style="width:100%;height:100%;border-radius:50%;background:linear-gradient(135deg,#0c2c4d,#1a4b7c);color:#f3cf7a;display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:900;">${esc(String(driver.name || 'س').trim().charAt(0))}</div>`;

    const equipmentBoxHtml = hasEquipImg
      ? `<div style="height:64px;width:140px;margin:0 auto 6px;border-radius:10px;overflow:hidden;border:1.5px solid #cbd5e1;"><img src="${driver.equipmentImage}" alt="المعدة" style="width:100%;height:100%;object-fit:cover;" /></div>`
      : `<div style="display:inline-block;background:#0c2c4d;color:#f3cf7a;font-size:11px;font-weight:900;padding:4px 12px;border-radius:20px;margin-bottom:6px;">المعدة المخصصة</div>`;

    const card = (label: string, value: string, bg: string, border: string, color: string) => `
      <div class="drv-metric" style="background:${bg};border-color:${border}">
        <div class="drv-metric-label">${label}</div>
        <div class="drv-metric-amount" style="color:${color}">${value}</div>
      </div>`;

    const detail = (label: string, val: string, strongColor = '#0b1e36', bg = '#ffffff') => `
      <div class="drv-detail-row" style="background:${bg}">
        <span>${label}</span>
        <strong style="color:${strongColor}">${val}</strong>
      </div>`;

    // دمج السحوبات اليدوية القديمة كسطر توضيحي أول في الجدول إذا كانت أكبر من صفر
    const combinedRowsHtml: string[] = [];
    if (manual > 0) {
      combinedRowsHtml.push(`
        <div class="drv-tx-row" style="background:#fffbeb">
          <div style="direction:ltr;text-align:center;font-weight:800;color:#1e293b">رصيد سابق</div>
          <div style="font-weight:900;color:#92400e">سحوبات يدوية</div>
          <div class="drv-tx-note" style="color:#1e293b">سلف وسحوبات يدوية مسجلة في ملف السائق</div>
          <div style="font-weight:900;color:#b45309;text-align:center">${amount(manual)}</div>
          <div style="font-size:12px;font-weight:900;color:#b45309;text-align:center">محتسبة</div>
        </div>
      `);
    }

    movements.forEach((m, i) => {
      const deductible = isDriverDebit(m);
      const rowBg = (combinedRowsHtml.length + i) % 2 === 0 ? '#ffffff' : '#f8fafc';
      combinedRowsHtml.push(`
        <div class="drv-tx-row" style="background:${rowBg}">
          <div style="direction:ltr;text-align:center;font-weight:800;color:#0f172a">${esc(m.date || '-')}</div>
          <div style="font-weight:900;color:#0c2c4d">${esc(m.category || 'حركة')}</div>
          <div class="drv-tx-note" style="color:#1e293b">${esc(m.notes || m.location || '—')}</div>
          <div style="font-weight:900;color:${deductible ? '#b45309' : '#1e293b'};text-align:center">${amount(safeMoney(m.amount))}</div>
          <div style="font-size:12px;font-weight:900;color:${deductible ? '#b45309' : '#475569'};text-align:center">${deductible ? 'على السائق' : 'للعرض فقط'}</div>
        </div>
      `);
    });

    const tableHeader = `<div class="drv-tx-head"><div>التاريخ</div><div>النوع</div><div>البيان والتفاصيل</div><div>المبلغ</div><div>الحالة</div></div>`;

    const maxOnFirstPage = 6;
    const continuationSize = 12;
    const firstRows = combinedRowsHtml.slice(0, maxOnFirstPage);
    const restRows = combinedRowsHtml.slice(maxOnFirstPage);
    const chunks: string[][] = [];
    for (let i = 0; i < restRows.length; i += continuationSize) {
      chunks.push(restRows.slice(i, i + continuationSize));
    }
    const pageCount = 1 + chunks.length;

    const stampAndSignBlock = `
      <div class="drv-signatures">
        <div class="drv-sign-box">
          <div class="drv-sign-title">توقيع السائق / المشغل بالاستلام والمصادقة</div>
          <div class="drv-sign-line"></div>
        </div>
        <div class="drv-sign-box" style="position:relative;">
          <div class="drv-sign-title">اعتماد وختم الإدارة</div>
          <svg width="175" height="92" viewBox="0 0 220 120" style="margin:2px auto -18px;display:block;transform:rotate(-4deg);">
            <defs><path id="drvStampArc" d="M 24,66 A 86,44 0 0,1 196,66" fill="none" /></defs>
            <ellipse cx="110" cy="60" rx="103" ry="53" fill="rgba(255,255,255,0.8)" stroke="#163c8c" stroke-width="3.2" />
            <ellipse cx="110" cy="60" rx="96" ry="46" fill="none" stroke="#163c8c" stroke-width="1.4" />
            <text fill="#163c8c" font-size="15.5" font-weight="900" font-family="Tahoma, Arial, sans-serif">
              <textPath href="#drvStampArc" startOffset="50%" text-anchor="middle">${esc(orgName)}</textPath>
            </text>
            <text x="26" y="67" fill="#163c8c" font-size="14" text-anchor="middle">★</text>
            <text x="194" y="67" fill="#163c8c" font-size="14" text-anchor="middle">★</text>
            <text x="110" y="65" fill="#163c8c" font-size="12.5" font-weight="800" text-anchor="middle" font-family="Tahoma, Arial, sans-serif">${esc(orgActivity)}</text>
            <text x="110" y="89" fill="#163c8c" font-size="13.5" font-weight="800" text-anchor="middle" font-family="Tahoma, Arial, sans-serif">س.ت : ${esc(orgCr)}</text>
          </svg>
          <div class="drv-sign-line"></div>
        </div>
      </div>
    `;

    const header = (page: number, sub: string) => `<div class="drv-header">
      <div class="drv-brand-col">
        <div style="font-size:18px;font-weight:900;color:#ffffff;line-height:1.25">${esc(orgName)}</div>
        <div style="font-size:11px;font-weight:800;color:#f1c978;margin-top:2px">${esc(orgActivity)}</div>
        <div class="drv-tag" dir="ltr">BAKR PRO • FLEET & PAYROLL</div>
      </div>
      <div class="drv-heading">
        <div class="drv-super">DRIVER FINANCIAL STATEMENT</div>
        <h1>كشف حساب السائق / المشغل</h1>
        <p>${sub}</p>
      </div>
      <div class="drv-head-date">
        <div class="drv-date-caption">تاريخ الإصدار</div>
        <strong dir="ltr">${issueDate}</strong>
        <div class="drv-page-chip">صفحة ${page} من ${pageCount}</div>
      </div>
    </div>`;

    const footer = (page: number) => `<div class="drv-footer"><span>${esc(orgName)} &nbsp; | &nbsp; كشف حساب مالي معتمد</span><span dir="ltr">${statementNo}</span><span dir="ltr">${page} / ${pageCount}</span></div>`;

    const page = (content: string, pageNo: number, title: string) => `
      <section data-bakr-driver-pdf-page="${pageNo}" class="drv-page" dir="rtl">
        ${header(pageNo, title)}
        <div class="drv-page-body">${content}</div>
        ${footer(pageNo)}
      </section>`;

    const first = `
      <div class="drv-doc-line"><span class="drv-doc-symbol">■</span> بيانات السائق والمعدة <span class="drv-code" dir="ltr">${statementNo}</span></div>
      <div class="drv-profile">
        <div class="drv-avatar">${driverAvatarHtml}</div>
        <div class="drv-profile-text">
          <span class="drv-small-label">اسم السائق / المشغل</span>
          <div class="drv-driver-name">${esc(driver.name)}</div>
          <div class="drv-driver-phone">☎ ${esc(driver.phone || 'رقم الجوال غير مسجل')}</div>
          <div class="drv-note">أيام العمل: <b>${englishNumber(driver.workDays)} يوم</b> &nbsp; | &nbsp; أيام الغياب: <b>${englishNumber(driver.absentDays)} يوم</b></div>
        </div>
        <div class="drv-equipment">
          ${equipmentBoxHtml}
          <strong style="font-size:16px;color:#0c2c4d">${esc(driver.equipment || 'غير محددة')}</strong>
        </div>
      </div>

      <div class="drv-metrics">
        ${card('إجمالي المستحقات', amount(totalEarnings), '#eef5fc', '#1d4ed8', '#0c2c4d')}
        ${card('إجمالي السحوبات', amount(totalWithdrawals), '#fffbeb', '#d97706', '#b45309')}
        ${card('دفعات وخصومات', amount(previousPayments + absenceDeductions), '#f8fafc', '#64748b', '#1e293b')}
        ${card('صافي المتبقي', amount(remaining), remaining > 0 ? '#ecfdf5' : '#f1f5f9', remaining > 0 ? '#059669' : '#475569', remaining > 0 ? '#065f46' : '#0f172a')}
      </div>

      <div class="drv-section-heading"><span class="drv-title-mark">▮</span> تفاصيل الحساب المالي التراكمي</div>
      <div class="drv-details">
        ${detail('الراتب الأساسي', amount(salary), '#0c2c4d')}
        ${detail('العمل الإضافي', amount(extra), '#047857')}
        ${detail('السلف اليدوية السابقة', amount(manual), '#b45309')}
        ${detail('السلف من سجل الحركات', amount(automatic), '#b45309')}
        ${detail('دفعات تصفية سابقة', amount(previousPayments), '#334155')}
        ${detail('خصومات الغياب المعتمدة', amount(absenceDeductions), '#be123c')}
      </div>

      <div class="drv-balance">
        <div>
          <div class="drv-balance-en" dir="ltr">NET PAYABLE BALANCE</div>
          <span>صافي المستحق المتبقي للسائق</span>
        </div>
        <strong>${amount(remaining)}</strong>
      </div>

      <div class="drv-section-heading drv-movement-label">
        <span>${scopeLabel}</span>
        <span>إجمالي السلف بالفترة: ${amount(filteredDebitAmount + manual)}</span>
      </div>
      <div class="drv-table">
        ${tableHeader}
        ${firstRows.length ? firstRows.join('') : '<div class="drv-empty">لا توجد حركات مسجلة في هذه الفترة</div>'}
      </div>

      ${chunks.length
        ? `<div class="drv-more">تستكمل بقية الحركات في الصفحة التالية (${englishNumber(restRows.length)} حركة)</div>`
        : stampAndSignBlock}
    `;

    const extraPages = chunks.map((chunk, index) => {
      const isLast = index === chunks.length - 1;
      const body = `
        <div class="drv-followup">
          <strong>السائق: ${esc(driver.name)}</strong>
          <span>المعدة: ${esc(driver.equipment || 'غير محددة')}</span>
        </div>
        <div class="drv-section-heading">تكملة سجل الحركات والسلف</div>
        <div class="drv-table">${tableHeader}${chunk.join('')}</div>
        ${isLast
          ? `<div class="drv-followup-total"><span>صافي المستحق المتبقي</span><strong>${amount(remaining)}</strong></div>${stampAndSignBlock}`
          : `<div class="drv-more">توجد حركات أخرى في الصفحة التالية</div>`}
      `;
      return page(body, index + 2, 'تكملة سجل الحركات والسلف');
    }).join('');

    return `<div id="bakr-driver-pdf-root" style="font-family:Tahoma,Arial,sans-serif;color:#0b1e36;background:#fff">
      <style>
        .drv-page{box-sizing:border-box;width:794px;height:1123px;background:#ffffff;display:flex;flex-direction:column;overflow:hidden;page-break-after:always;position:relative;}
        .drv-page *{box-sizing:border-box}
        .drv-header{height:126px;flex-shrink:0;display:grid;grid-template-columns:210px 1fr 145px;align-items:center;gap:10px;padding:0 26px;background:linear-gradient(135deg,#071728 0%,#0c2c4d 60%,#144270 100%);color:#fff;border-bottom:5px solid #d5a54a;}
        .drv-tag{font-family:Arial,sans-serif;color:#cbd5e1;font-size:9px;letter-spacing:1px;margin-top:6px;font-weight:700}
        .drv-heading{text-align:center}
        .drv-heading .drv-super{font-size:9.5px;color:#f1c978;letter-spacing:1px;font-weight:800;margin-bottom:5px}
        .drv-heading h1{margin:0;font-size:23px;color:#fff;font-weight:900;line-height:1.3}
        .drv-heading p{margin:5px 0 0;color:#e2e8f0;font-size:12.5px;font-weight:700}
        .drv-head-date{text-align:left;color:#f1f5f9;font-size:12px;line-height:1.4}
        .drv-head-date strong{display:block;font-size:15px;color:#fff;text-align:left;direction:ltr;margin-top:2px}
        .drv-date-caption{color:#f1c978;font-weight:800}
        .drv-page-chip{margin-top:6px;display:inline-block;background:rgba(255,255,255,.12);border:1px solid rgba(241,201,120,.4);padding:3px 9px;border-radius:6px;font-size:10.5px;font-weight:800}
        .drv-page-body{padding:16px 28px 10px;flex:1;min-height:0;display:flex;flex-direction:column}
        .drv-doc-line{display:flex;align-items:center;gap:8px;color:#0c2c4d;font-size:14.5px;font-weight:900;margin-bottom:9px}
        .drv-doc-symbol{color:#c99b38;font-size:13px}
        .drv-code{margin-right:auto;font-family:Arial,sans-serif;font-size:12px;font-weight:900;color:#785a22;background:#fef9ec;border:1px solid #e6cfa0;padding:3px 9px;border-radius:6px}
        .drv-profile{display:grid;grid-template-columns:84px 1fr 185px;gap:14px;border:1.5px solid #cbd5e1;border-right:5px solid #c99b38;border-radius:14px;padding:12px 14px;background:#f8fafc;align-items:center;}
        .drv-avatar{width:80px;height:80px;border:3px solid #c99b38;border-radius:50%;overflow:hidden;}
        .drv-small-label{font-size:12px;color:#475569;font-weight:800}
        .drv-driver-name{font-size:25px;font-weight:900;color:#071728;margin:2px 0 4px;line-height:1.2}
        .drv-driver-phone{font-size:14.5px;font-weight:900;color:#1e3a5f;direction:ltr;text-align:right}
        .drv-note{margin-top:6px;font-size:12.5px;color:#334155;font-weight:700}
        .drv-equipment{text-align:center;border-right:1.5px solid #cbd5e1;padding-right:12px}
        .drv-metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:12px}
        .drv-metric{border:1.5px solid;border-radius:12px;padding:9px 8px;text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
        .drv-metric-label{font-size:12.5px;color:#1e293b;font-weight:900;white-space:nowrap}
        .drv-metric-amount{font-size:19.5px;font-weight:900;white-space:nowrap}
        .drv-section-heading{font-size:15px;font-weight:900;background:#0c2c4d;color:#fff;padding:8px 14px;border-radius:9px 9px 0 0;margin-top:12px;border-bottom:3px solid #c99b38;}
        .drv-title-mark{color:#f1c978;margin-left:6px}
        .drv-details{border:1.5px solid #cbd5e1;border-top:0;border-radius:0 0 10px 10px;overflow:hidden;display:grid;grid-template-columns:1fr 1fr}
        .drv-detail-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 13px;font-size:13.5px;border-bottom:1px solid #e2e8f0;border-left:1px solid #e2e8f0}
        .drv-detail-row span{color:#1e293b;font-weight:800}
        .drv-detail-row strong{font-size:14.5px;font-weight:900;white-space:nowrap}
        .drv-balance{background:linear-gradient(100deg,#071728,#0f355c);color:#fff;border:2px solid #c99b38;border-radius:12px;margin-top:12px;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;}
        .drv-balance span{font-weight:900;font-size:18px}
        .drv-balance strong{font-size:27px;color:#f5d076;font-weight:900}
        .drv-balance-en{font-family:Arial,sans-serif;font-size:9.5px;color:#f1c978;letter-spacing:1.2px;font-weight:800;margin-bottom:2px}
        .drv-movement-label{display:flex;justify-content:space-between;align-items:center;margin-top:12px}
        .drv-movement-label span:last-child{font-size:13px;color:#f5d076;font-weight:900}
        .drv-table{border:1.5px solid #cbd5e1;border-top:0;border-radius:0 0 10px 10px;overflow:hidden}
        .drv-tx-head,.drv-tx-row{display:grid;grid-template-columns:104px 128px 1fr 116px 86px;align-items:center}
        .drv-tx-head{font-size:13px;font-weight:900;background:#e2e8f0;text-align:center;color:#0c2c4d;min-height:36px;border-bottom:1.5px solid #cbd5e1}
        .drv-tx-row{font-size:12.8px;min-height:38px;border-top:1px solid #e2e8f0;text-align:center;padding:4px}
        .drv-tx-note{text-align:right;padding:2px 6px;font-weight:700;line-height:1.35}
        .drv-empty{padding:16px;text-align:center;font-size:14px;font-weight:800;color:#475569}
        .drv-more{font-weight:800;color:#92400e;text-align:left;font-size:12px;margin-top:8px}
        .drv-signatures{margin-top:auto;display:grid;grid-template-columns:1fr 1fr;gap:22px;padding-top:12px;}
        .drv-sign-box{border:1.5px solid #cbd5e1;border-radius:11px;padding:10px 14px 12px;background:#f8fafc;text-align:center;display:flex;flex-direction:column;justify-content:space-between;min-height:96px;}
        .drv-sign-title{font-size:13px;font-weight:900;color:#0c2c4d}
        .drv-sign-line{border-bottom:2px solid #0f172a;width:82%;margin:24px auto 2px}
        .drv-followup{display:flex;justify-content:space-between;gap:16px;border:1.5px solid #cbd5e1;border-right:5px solid #c99b38;border-radius:11px;padding:14px 18px;background:#f8fafc;font-size:16px;font-weight:900}
        .drv-followup-total{display:flex;justify-content:space-between;margin-top:18px;border:2px solid #c99b38;border-radius:12px;padding:16px 22px;background:#0c2c4d;color:#fff;font-size:19px;font-weight:900}
        .drv-followup-total strong{color:#f5d076;font-size:25px}
        .drv-footer{flex-shrink:0;height:34px;display:flex;justify-content:space-between;align-items:center;padding:0 26px;background:#071728;color:#f1f5f9;font-size:11.5px;font-weight:800;border-top:4px solid #c99b38}
      </style>
      ${page(first, 1, 'كشف الرواتب والسلف والمستحقات')}
      ${extraPages}
    </div>`;
  }
