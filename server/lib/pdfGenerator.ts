import PDFDocument from 'pdfkit';
import type {
  KfsRecord,
  OfficeSettings,
  RepaymentInstallment,
  SanctionRecord,
} from '../../src/types/lending';

function formatMoney(amount: number, symbol = 'Rs.'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${symbol} ${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Generates a PDF Buffer for an official Sanction Letter using PDFKit.
 */
export function buildSanctionLetterPdf(
  record: SanctionRecord,
  settings: OfficeSettings,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const curr = settings.currencySymbol === '₹' ? 'INR' : settings.currencySymbol;

    // Header band
    doc.rect(48, 42, 499, 54).fill('#0F172A');
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(settings.institutionName, 62, 54);
    doc
      .fillColor('#CBD5E1')
      .font('Helvetica')
      .fontSize(8.5)
      .text(`${record.branchName} · ${settings.branchAddress}`, 62, 74, { width: 470 });

    doc.moveDown(2.2);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(13).text('LOAN SANCTION LETTER', {
      align: 'center',
    });
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(8.5)
      .text(
        `Sanction No: ${record.sanctionLetterNumber} (Version ${record.version})  |  Application ID: ${record.applicationId}  |  Date: ${record.sanctionDate}`,
        { align: 'center' },
      );

    doc.moveDown(1);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#CBD5E1').lineWidth(0.8).stroke();
    doc.moveDown(0.8);

    // Borrower details
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text('To,');
    doc.font('Helvetica-Bold').fontSize(10.5).text(record.customerName);
    doc.font('Helvetica').fontSize(9.5).fillColor('#334155').text(record.customerAddress, { width: 320 });
    doc.text(`Customer ID: ${record.customerId}`);
    doc.moveDown(0.8);

    doc
      .fillColor('#0F172A')
      .font('Helvetica')
      .fontSize(9.5)
      .text(
        `Dear ${record.customerName}, with reference to your loan application (${record.applicationId}) and credit approval reference (${record.approvalReference || 'Internal Credit Approval'}), we are pleased to inform you that your ${record.loanProduct} facility has been sanctioned subject to the key terms and conditions set out below:`,
        { align: 'justify' },
      );

    doc.moveDown(0.9);

    // Key Terms Table
    const rows: Array<[string, string]> = [
      ['Loan Product', record.loanProduct],
      ['Sanctioned Loan Amount', formatMoney(record.sanctionedAmount, curr)],
      ['Interest Rate & Type', `${record.interestRate.toFixed(2)}% p.a. (${record.interestType} · ${record.calculationMethod})`],
      ['Loan Tenure', `${record.loanTenureMonths} Months`],
      ['Equated Monthly Installment (EMI)', formatMoney(record.emiAmount, curr)],
      ['Repayment Frequency', record.repaymentFrequency],
      ['Processing Fee', formatMoney(record.processingFeeAmount, curr)],
      ['Sanction Date', record.sanctionDate],
      ['Sanction Validity', `Valid until ${record.validityDate} (${record.validityDays} days)`],
      ['Servicing Branch', record.branchName],
    ];

    const startX = 48;
    const col1W = 215;
    const col2W = 284;
    const rowH = 22;

    rows.forEach(([label, value], idx) => {
      const y = doc.y;
      if (idx % 2 === 0) {
        doc.rect(startX, y, col1W + col2W, rowH).fill('#F8FAFC');
      }
      doc.rect(startX, y, col1W + col2W, rowH).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
      doc
        .fillColor('#334155')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(label, startX + 8, y + 6, { width: col1W - 14 });
      doc
        .fillColor('#0F172A')
        .font('Helvetica')
        .fontSize(9)
        .text(value, startX + col1W + 8, y + 6, { width: col2W - 14 });
      doc.y = y + rowH;
    });

    doc.moveDown(1);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text('Conditions of Sanction');
    doc.moveDown(0.3);
    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(8.8)
      .text(record.conditionsOfSanction || settings.defaultSanctionConditions, {
        lineGap: 3,
      });

    doc.moveDown(1.8);
    const sigY = doc.y;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text('For ' + settings.institutionName, 48, sigY);
    doc.font('Helvetica').fontSize(9).text('Authorized Signatory', 48, sigY + 34);
    doc.font('Helvetica-Bold').fontSize(9.5).text(record.authorizedSignatoryName, 48, sigY + 46);
    doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(record.authorizedSignatoryTitle, 48, sigY + 58);

    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text('Borrower Acceptance', 345, sigY);
    doc.font('Helvetica').fontSize(9).text('Signature: _______________________', 345, sigY + 34);
    doc.font('Helvetica-Bold').fontSize(9.5).text(record.customerName, 345, sigY + 48);
    doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text('Date: ____________________', 345, sigY + 60);

    doc.moveDown(4.2);
    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(7.5)
      .text(
        `Generated by ${settings.institutionName} Internal Lending System · Status: ${record.status} · Approval Ref: ${record.approvalReference || 'N/A'} · ${settings.registrationNumber}`,
        48,
        775,
        { align: 'center', width: 499 },
      );

    doc.end();
  });
}

/**
 * Generates a PDF Buffer for a Key Fact Statement (KFS) including full Repayment Schedule.
 */
export function buildKfsPdf(
  record: KfsRecord,
  schedule: RepaymentInstallment[],
  settings: OfficeSettings,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const curr = settings.currencySymbol === '₹' ? 'INR' : settings.currencySymbol;

    // Header
    doc.rect(44, 38, 507, 50).fill('#0F172A');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text(settings.institutionName, 56, 48);
    doc
      .fillColor('#CBD5E1')
      .font('Helvetica')
      .fontSize(8.5)
      .text(`KEY FACT STATEMENT (KFS) · ${record.kfsNumber} (v${record.version}) · Application ${record.applicationId}`, 56, 68);

    doc.y = 100;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11).text('Part 1: Interest Rate, Fees & Key Loan Terms');
    doc.moveDown(0.4);

    const summaryRows: Array<[string, string]> = [
      ['Borrower Name & Customer ID', `${record.customerName} (${record.customerId})`],
      ['Loan Product', record.loanProduct],
      ['Sanctioned Loan Amount', formatMoney(record.loanAmount, curr)],
      ['Loan Tenure & Repayment Frequency', `${record.loanTenureMonths} Months (Monthly EMI)`],
      ['Interest Rate & Type', `${record.interestRate.toFixed(2)}% p.a. (${record.interestType} · ${record.calculationMethod})`],
      ['Annual Percentage Rate (APR — IRR Basis)', `${record.apr.toFixed(2)}% p.a.`],
      ['Equated Monthly Installment (EMI)', formatMoney(record.emiAmount, curr)],
      ['Processing Fee', formatMoney(record.processingFeeAmount, curr)],
      ['Other Applicable Charges', `${formatMoney(record.otherChargesAmount, curr)} (${record.otherChargesDescription || 'N/A'})`],
      ['Third-Party Charges', `${formatMoney(record.thirdPartyChargesAmount, curr)} (${record.thirdPartyChargesDescription || 'N/A'})`],
      ['Net Disbursed Amount (Loan minus Upfront Deductions)', formatMoney(record.netDisbursementAmount, curr)],
      ['Total Interest Payable over Tenure', formatMoney(record.totalInterestPayable, curr)],
      ['Total Amount to be Paid by Borrower', formatMoney(record.totalRepaymentAmount, curr)],
    ];

    const x0 = 44;
    const w1 = 240;
    const w2 = 267;
    const rh = 20;

    summaryRows.forEach(([k, v], i) => {
      const y = doc.y;
      if (i % 2 === 0) doc.rect(x0, y, w1 + w2, rh).fill('#F8FAFC');
      doc.rect(x0, y, w1 + w2, rh).strokeColor('#CBD5E1').lineWidth(0.5).stroke();
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5).text(k, x0 + 7, y + 6, { width: w1 - 12 });
      doc.fillColor('#0F172A').font('Helvetica').fontSize(8.5).text(v, x0 + w1 + 7, y + 6, { width: w2 - 12 });
      doc.y = y + rh;
    });

    doc.moveDown(0.8);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text('Part 2: Penal Charges, Prepayment & Grievance Redressal');
    doc.moveDown(0.3);

    const blocks: Array<[string, string]> = [
      ['Penal Charges Policy', record.penalChargesPolicy],
      ['Prepayment & Foreclosure Terms', record.prepaymentForeclosureTerms],
      ['Grievance Redressal Details', record.grievanceRedressalDetails],
      ['Key Borrower Disclosures', record.borrowerDisclosures],
    ];

    for (const [heading, text] of blocks) {
      if (doc.y > 700) doc.addPage();
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.8).text(heading);
      doc.fillColor('#334155').font('Helvetica').fontSize(8.2).text(text || 'N/A', { lineGap: 2 });
      doc.moveDown(0.45);
    }

    // Repayment Schedule section on new page
    doc.addPage();
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11).text('Part 3: Indicative Monthly Repayment Schedule');
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(8)
      .text(
        `APR Formula: IRR solving sum(EMI_t / (1 + r)^t) = Net Disbursement (${formatMoney(record.netDisbursementAmount, curr)}), annualized as r * 12 * 100 = ${record.apr.toFixed(2)}%.`,
      );
    doc.moveDown(0.5);

    const cols = [
      { label: '#', width: 32, align: 'left' as const },
      { label: 'Due Date', width: 78, align: 'left' as const },
      { label: 'Opening Bal.', width: 100, align: 'right' as const },
      { label: 'EMI', width: 88, align: 'right' as const },
      { label: 'Principal', width: 96, align: 'right' as const },
      { label: 'Interest', width: 88, align: 'right' as const },
      { label: 'Closing Bal.', width: 25, align: 'right' as const },
    ];
    // Rebalance column widths to sum to 507
    const widths = [32, 74, 96, 78, 76, 75, 76];
    const headers = ['#', 'Due Date', 'Opening Bal.', 'EMI', 'Principal', 'Interest', 'Closing Bal.'];

    const drawTableHeader = () => {
      const hy = doc.y;
      doc.rect(x0, hy, 507, 19).fill('#0F172A');
      let cx = x0;
      headers.forEach((h, idx) => {
        doc
          .fillColor('#FFFFFF')
          .font('Helvetica-Bold')
          .fontSize(7.8)
          .text(h, cx + 4, hy + 5, { width: widths[idx] - 8, align: idx < 2 ? 'left' : 'right' });
        cx += widths[idx];
      });
      doc.y = hy + 19;
    };

    void cols;
    drawTableHeader();

    for (let i = 0; i < schedule.length; i += 1) {
      if (doc.y > 760) {
        doc.addPage();
        drawTableHeader();
      }
      const item = schedule[i];
      const ry = doc.y;
      if (i % 2 === 0) doc.rect(x0, ry, 507, 16).fill('#F8FAFC');
      doc.rect(x0, ry, 507, 16).strokeColor('#E2E8F0').lineWidth(0.3).stroke();

      const vals = [
        String(item.installmentNumber),
        item.dueDate,
        item.openingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        item.emiAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        item.principalComponent.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        item.interestComponent.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        item.closingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      ];

      let cx = x0;
      vals.forEach((val, idx) => {
        doc
          .fillColor('#0F172A')
          .font('Helvetica')
          .fontSize(7.5)
          .text(val, cx + 4, ry + 4, { width: widths[idx] - 8, align: idx < 2 ? 'left' : 'right' });
        cx += widths[idx];
      });
      doc.y = ry + 16;
    }

    doc.end();
  });
}

/**
 * Generates a PDF Summary Report for the Reports & Export module.
 */
export function buildReportSummaryPdf(params: {
  title: string;
  subtitle: string;
  generatedBy: string;
  settings: OfficeSettings;
  summaryMetrics: Array<{ label: string; value: string }>;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = 770;
    doc.rect(36, 32, pageWidth, 46).fill('#0F172A');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13).text(`${params.settings.institutionName} — ${params.title}`, 48, 42);
    doc
      .fillColor('#CBD5E1')
      .font('Helvetica')
      .fontSize(8)
      .text(`${params.subtitle} · Generated by ${params.generatedBy} on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, 48, 60);

    doc.y = 90;

    // Summary metrics bar
    if (params.summaryMetrics.length > 0) {
      const boxW = pageWidth / params.summaryMetrics.length;
      const sy = doc.y;
      params.summaryMetrics.forEach((m, idx) => {
        const bx = 36 + idx * boxW;
        doc.rect(bx, sy, boxW - 6, 38).fill('#F8FAFC').strokeColor('#CBD5E1').lineWidth(0.5).stroke();
        doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(m.label, bx + 8, sy + 7, { width: boxW - 20 });
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text(m.value, bx + 8, sy + 20, { width: boxW - 20 });
      });
      doc.y = sy + 48;
    }

    const colCount = Math.max(1, params.columns.length);
    const colW = pageWidth / colCount;

    const drawHeader = () => {
      const hy = doc.y;
      doc.rect(36, hy, pageWidth, 20).fill('#1E293B');
      params.columns.forEach((col, i) => {
        doc
          .fillColor('#FFFFFF')
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .text(col, 36 + i * colW + 4, hy + 6, { width: colW - 8, ellipsis: true });
      });
      doc.y = hy + 20;
    };

    drawHeader();

    if (params.rows.length === 0) {
      doc.moveDown(1);
      doc.fillColor('#475569').font('Helvetica').fontSize(9.5).text('No records matched the selected report filters.');
    } else {
      params.rows.forEach((row, idx) => {
        if (doc.y > 530) {
          doc.addPage();
          drawHeader();
        }
        const ry = doc.y;
        if (idx % 2 === 0) doc.rect(36, ry, pageWidth, 18).fill('#F8FAFC');
        doc.rect(36, ry, pageWidth, 18).strokeColor('#E2E8F0').lineWidth(0.3).stroke();
        params.columns.forEach((col, i) => {
          const text = row[col] === null || row[col] === undefined ? '' : String(row[col]);
          doc
            .fillColor('#0F172A')
            .font('Helvetica')
            .fontSize(7.3)
            .text(text, 36 + i * colW + 4, ry + 5, { width: colW - 8, ellipsis: true });
        });
        doc.y = ry + 18;
      });
    }

    doc.end();
  });
}
