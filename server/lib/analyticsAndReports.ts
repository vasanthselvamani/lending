import {
  LOAN_PRODUCTS,
  type ApplicationStatus,
  type Customer,
  type DashboardMetrics,
  type LoanApplication,
  type LoanProduct,
  type TransactionRecord,
} from '../../src/types/lending';

export function parseCustomerRow(r: Record<string, string>): Customer {
  return {
    customerId: r.customerId || '',
    customerName: r.customerName || '',
    mobileNumber: r.mobileNumber || '',
    emailAddress: r.emailAddress || '',
    residentialAddress: r.residentialAddress || '',
    dateOfBirth: r.dateOfBirth || '',
    panNumber: r.panNumber || '',
    aadhaarVerificationStatus: (r.aadhaarVerificationStatus as Customer['aadhaarVerificationStatus']) || 'Pending',
    aadhaarReferenceId: r.aadhaarReferenceId || '',
    occupation: r.occupation || '',
    monthlyIncome: Number(r.monthlyIncome) || 0,
    employerOrBusinessName: r.employerOrBusinessName || '',
    customerType: r.customerType === 'Self-employed' ? 'Self-employed' : 'Salaried',
    assignedSalesOfficer: r.assignedSalesOfficer || '',
    createdDate: r.createdDate || '',
  };
}

export function parseApplicationRow(
  r: Record<string, string>,
  customerMap?: Map<string, Customer>,
): LoanApplication {
  const customer = customerMap?.get(r.customerId);
  return {
    applicationId: r.applicationId || '',
    customerId: r.customerId || '',
    customerName: customer?.customerName || r.customerName || 'Unknown Customer',
    loanProduct: (r.loanProduct as LoanProduct) || 'Home Loan (HL)',
    requestedLoanAmount: Number(r.requestedLoanAmount) || 0,
    sanctionedLoanAmount: Number(r.sanctionedLoanAmount) || 0,
    disbursedLoanAmount: Number(r.disbursedLoanAmount) || 0,
    interestRate: Number(r.interestRate) || 0,
    interestType: r.interestType === 'Fixed' ? 'Fixed' : 'Floating',
    calculationMethod: r.calculationMethod === 'Flat Rate' ? 'Flat Rate' : 'Reducing Balance',
    loanTenureMonths: Number(r.loanTenureMonths) || 0,
    applicationDate: r.applicationDate || '',
    sanctionDate: r.sanctionDate || '',
    disbursementDate: r.disbursementDate || '',
    processingFeePercent: Number(r.processingFeePercent) || 0,
    processingFeeAmount: Number(r.processingFeeAmount) || 0,
    propertyValue: Number(r.propertyValue) || 0,
    ltvRatio: Number(r.ltvRatio) || 0,
    monthlyIncome: Number(r.monthlyIncome) || 0,
    existingObligations: Number(r.existingObligations) || 0,
    salesOfficerName: r.salesOfficerName || '',
    branchName: r.branchName || '',
    applicationStatus: (r.applicationStatus as ApplicationStatus) || 'Lead',
    remarks: r.remarks || '',
  };
}

export function parseTransactionRow(r: Record<string, string>): TransactionRecord {
  return {
    transactionId: r.transactionId || '',
    applicationId: r.applicationId || '',
    customerId: r.customerId || '',
    customerName: r.customerName || '',
    transactionType: (r.transactionType as TransactionRecord['transactionType']) || 'Disbursement',
    amount: Number(r.amount) || 0,
    transactionDate: r.transactionDate || '',
    referenceNumber: r.referenceNumber || '',
    recordedBy: r.recordedBy || '',
    notes: r.notes || '',
  };
}

const PENDING_STATUSES = new Set<ApplicationStatus>([
  'Lead',
  'Login',
  'Under Processing',
  'Documents Pending',
]);

const APPROVED_STATUSES = new Set<ApplicationStatus>([
  'Credit Approved',
  'Sanctioned',
  'Disbursed',
]);

export function computeDashboardMetrics(
  customers: Customer[],
  applications: LoanApplication[],
): DashboardMetrics {
  const today = new Date().toISOString().slice(0, 10);

  let pendingApplications = 0;
  let approvedApplications = 0;
  let rejectedApplications = 0;
  let sanctionedAmount = 0;
  let disbursedAmount = 0;
  let todaysApplications = 0;
  let todaysSanctions = 0;

  const monthlyMap = new Map<
    string,
    { month: string; applications: number; requestedAmount: number; sanctionedAmount: number; disbursedAmount: number }
  >();
  const yearlyMap = new Map<
    string,
    { year: string; applications: number; sanctionedAmount: number; disbursedAmount: number }
  >();
  const productMap = new Map<
    LoanProduct,
    { product: LoanProduct; count: number; sanctionedAmount: number; disbursedAmount: number }
  >();
  LOAN_PRODUCTS.forEach((p) => {
    productMap.set(p, { product: p, count: 0, sanctionedAmount: 0, disbursedAmount: 0 });
  });

  const officerMap = new Map<
    string,
    { officer: string; totalApplications: number; approvedCount: number; sanctionedAmount: number; disbursedAmount: number }
  >();

  for (const app of applications) {
    if (PENDING_STATUSES.has(app.applicationStatus)) pendingApplications += 1;
    if (APPROVED_STATUSES.has(app.applicationStatus)) approvedApplications += 1;
    if (app.applicationStatus === 'Rejected') rejectedApplications += 1;

    sanctionedAmount += app.sanctionedLoanAmount;
    disbursedAmount += app.disbursedLoanAmount;

    if (app.applicationDate === today) todaysApplications += 1;
    if (app.sanctionDate === today && app.sanctionedLoanAmount > 0) todaysSanctions += 1;

    const monthKey = (app.applicationDate || today).slice(0, 7);
    const mEntry = monthlyMap.get(monthKey) ?? {
      month: monthKey,
      applications: 0,
      requestedAmount: 0,
      sanctionedAmount: 0,
      disbursedAmount: 0,
    };
    mEntry.applications += 1;
    mEntry.requestedAmount += app.requestedLoanAmount;
    mEntry.sanctionedAmount += app.sanctionedLoanAmount;
    mEntry.disbursedAmount += app.disbursedLoanAmount;
    monthlyMap.set(monthKey, mEntry);

    const yearKey = (app.applicationDate || today).slice(0, 4);
    const yEntry = yearlyMap.get(yearKey) ?? {
      year: yearKey,
      applications: 0,
      sanctionedAmount: 0,
      disbursedAmount: 0,
    };
    yEntry.applications += 1;
    yEntry.sanctionedAmount += app.sanctionedLoanAmount;
    yEntry.disbursedAmount += app.disbursedLoanAmount;
    yearlyMap.set(yearKey, yEntry);

    const pEntry = productMap.get(app.loanProduct) ?? {
      product: app.loanProduct,
      count: 0,
      sanctionedAmount: 0,
      disbursedAmount: 0,
    };
    pEntry.count += 1;
    pEntry.sanctionedAmount += app.sanctionedLoanAmount;
    pEntry.disbursedAmount += app.disbursedLoanAmount;
    productMap.set(app.loanProduct, pEntry);

    const officerKey = app.salesOfficerName || 'Unassigned';
    const oEntry = officerMap.get(officerKey) ?? {
      officer: officerKey,
      totalApplications: 0,
      approvedCount: 0,
      sanctionedAmount: 0,
      disbursedAmount: 0,
    };
    oEntry.totalApplications += 1;
    if (APPROVED_STATUSES.has(app.applicationStatus)) oEntry.approvedCount += 1;
    oEntry.sanctionedAmount += app.sanctionedLoanAmount;
    oEntry.disbursedAmount += app.disbursedLoanAmount;
    officerMap.set(officerKey, oEntry);
  }

  const pendingDisbursementAmount = Math.max(0, sanctionedAmount - disbursedAmount);

  const recentApplications = [...applications]
    .sort((a, b) => b.applicationDate.localeCompare(a.applicationDate) || b.applicationId.localeCompare(a.applicationId))
    .slice(0, 6);

  return {
    kpis: {
      totalCustomers: customers.length,
      totalApplications: applications.length,
      pendingApplications,
      approvedApplications,
      rejectedApplications,
      sanctionedAmount,
      disbursedAmount,
      pendingDisbursementAmount,
      todaysApplications,
      todaysSanctions,
    },
    monthlyPerformance: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    yearlyPerformance: Array.from(yearlyMap.values()).sort((a, b) => a.year.localeCompare(b.year)),
    productPerformance: Array.from(productMap.values()),
    officerPerformance: Array.from(officerMap.values()).sort((a, b) => b.sanctionedAmount - a.sanctionedAmount),
    recentApplications,
  };
}

export interface ReportQueryParams {
  reportType: string;
  dateFrom?: string;
  dateTo?: string;
  product?: string;
  status?: string;
  officer?: string;
  branch?: string;
}

export interface ReportResult {
  title: string;
  subtitle: string;
  columns: string[];
  rows: Array<Record<string, string | number>>;
  summaryMetrics: Array<{ label: string; value: string }>;
}

function formatInr(amount: number): string {
  return `INR ${Math.round(amount).toLocaleString('en-IN')}`;
}

export function generateReportData(
  params: ReportQueryParams,
  applications: LoanApplication[],
  transactions: TransactionRecord[],
): ReportResult {
  const { reportType, dateFrom, dateTo, product, status, officer, branch } = params;

  const filterApps = (dateField: 'applicationDate' | 'sanctionDate' | 'disbursementDate') =>
    applications.filter((app) => {
      const targetDate = app[dateField];
      if (dateFrom && (!targetDate || targetDate < dateFrom)) return false;
      if (dateTo && (!targetDate || targetDate > dateTo)) return false;
      if (product && product !== 'All' && app.loanProduct !== product) return false;
      if (status && status !== 'All' && app.applicationStatus !== status) return false;
      if (officer && officer !== 'All' && app.salesOfficerName !== officer) return false;
      if (branch && branch !== 'All' && app.branchName !== branch) return false;
      return true;
    });

  const periodLabel =
    dateFrom && dateTo
      ? `${dateFrom} to ${dateTo}`
      : dateFrom
        ? `From ${dateFrom}`
        : dateTo
          ? `Up to ${dateTo}`
          : 'All Dates';

  if (reportType === 'daily_collections') {
    const filteredTxns = transactions.filter((t) => {
      if (dateFrom && t.transactionDate < dateFrom) return false;
      if (dateTo && t.transactionDate > dateTo) return false;
      return true;
    });
    const totalAmt = filteredTxns.reduce((s, t) => s + t.amount, 0);
    return {
      title: 'Transactions & Collection Register',
      subtitle: `Period: ${periodLabel}`,
      columns: [
        'Transaction ID',
        'Date',
        'Application ID',
        'Customer Name',
        'Type',
        'Amount',
        'Reference',
        'Recorded By',
      ],
      rows: filteredTxns.map((t) => ({
        'Transaction ID': t.transactionId,
        Date: t.transactionDate,
        'Application ID': t.applicationId,
        'Customer Name': t.customerName,
        Type: t.transactionType,
        Amount: t.amount,
        Reference: t.referenceNumber,
        'Recorded By': t.recordedBy,
      })),
      summaryMetrics: [
        { label: 'Total Records', value: String(filteredTxns.length) },
        { label: 'Total Volume', value: formatInr(totalAmt) },
      ],
    };
  }

  if (reportType === 'monthly_officer_performance') {
    const apps = filterApps('applicationDate');
    const byOfficer = new Map<
      string,
      { officer: string; total: number; approved: number; rejected: number; sanctioned: number; disbursed: number }
    >();
    for (const a of apps) {
      const key = a.salesOfficerName || 'Unassigned';
      const curr = byOfficer.get(key) ?? {
        officer: key,
        total: 0,
        approved: 0,
        rejected: 0,
        sanctioned: 0,
        disbursed: 0,
      };
      curr.total += 1;
      if (APPROVED_STATUSES.has(a.applicationStatus)) curr.approved += 1;
      if (a.applicationStatus === 'Rejected') curr.rejected += 1;
      curr.sanctioned += a.sanctionedLoanAmount;
      curr.disbursed += a.disbursedLoanAmount;
      byOfficer.set(key, curr);
    }

    const officerRows = Array.from(byOfficer.values()).sort((a, b) => b.sanctioned - a.sanctioned);
    const totSanc = officerRows.reduce((s, r) => s + r.sanctioned, 0);
    const totDisb = officerRows.reduce((s, r) => s + r.disbursed, 0);

    return {
      title: 'Sales Officer Performance Report',
      subtitle: `Period: ${periodLabel}`,
      columns: [
        'Sales Officer',
        'Total Applications',
        'Approved Cases',
        'Rejected Cases',
        'Conversion %',
        'Sanctioned Amount',
        'Disbursed Amount',
      ],
      rows: officerRows.map((r) => ({
        'Sales Officer': r.officer,
        'Total Applications': r.total,
        'Approved Cases': r.approved,
        'Rejected Cases': r.rejected,
        'Conversion %': r.total > 0 ? `${((r.approved / r.total) * 100).toFixed(1)}%` : '0.0%',
        'Sanctioned Amount': r.sanctioned,
        'Disbursed Amount': r.disbursed,
      })),
      summaryMetrics: [
        { label: 'Active Officers', value: String(officerRows.length) },
        { label: 'Total Applications', value: String(apps.length) },
        { label: 'Total Sanctioned', value: formatInr(totSanc) },
        { label: 'Total Disbursed', value: formatInr(totDisb) },
      ],
    };
  }

  if (reportType === 'yearly_business_performance') {
    const apps = filterApps('applicationDate');
    const byYear = new Map<
      string,
      { year: string; count: number; requested: number; sanctioned: number; disbursed: number }
    >();
    for (const a of apps) {
      const y = (a.applicationDate || 'Unknown').slice(0, 4);
      const curr = byYear.get(y) ?? { year: y, count: 0, requested: 0, sanctioned: 0, disbursed: 0 };
      curr.count += 1;
      curr.requested += a.requestedLoanAmount;
      curr.sanctioned += a.sanctionedLoanAmount;
      curr.disbursed += a.disbursedLoanAmount;
      byYear.set(y, curr);
    }
    const list = Array.from(byYear.values()).sort((a, b) => a.year.localeCompare(b.year));
    return {
      title: 'Annual Business Performance Summary',
      subtitle: `Period: ${periodLabel}`,
      columns: ['Year', 'Applications', 'Requested Amount', 'Sanctioned Amount', 'Disbursed Amount', 'Pending Disbursement'],
      rows: list.map((r) => ({
        Year: r.year,
        Applications: r.count,
        'Requested Amount': r.requested,
        'Sanctioned Amount': r.sanctioned,
        'Disbursed Amount': r.disbursed,
        'Pending Disbursement': Math.max(0, r.sanctioned - r.disbursed),
      })),
      summaryMetrics: [
        { label: 'Years Covered', value: String(list.length) },
        { label: 'Total Applications', value: String(apps.length) },
        { label: 'Total Sanctioned', value: formatInr(list.reduce((s, x) => s + x.sanctioned, 0)) },
        { label: 'Total Disbursed', value: formatInr(list.reduce((s, x) => s + x.disbursed, 0)) },
      ],
    };
  }

  // Standard application / sanction / disbursement reports
  let dateField: 'applicationDate' | 'sanctionDate' | 'disbursementDate' = 'applicationDate';
  let title = 'Loan Applications Report';
  if (reportType.includes('sanction')) {
    dateField = 'sanctionDate';
    title = 'Sanctioned Loans Report';
  } else if (reportType.includes('disbursement')) {
    dateField = 'disbursementDate';
    title = 'Loan Disbursements Report';
  }

  let filtered = filterApps(dateField);
  if (dateField === 'sanctionDate') {
    filtered = filtered.filter((a) => a.sanctionedLoanAmount > 0);
  } else if (dateField === 'disbursementDate') {
    filtered = filtered.filter((a) => a.disbursedLoanAmount > 0);
  }

  const totalReq = filtered.reduce((s, a) => s + a.requestedLoanAmount, 0);
  const totalSanc = filtered.reduce((s, a) => s + a.sanctionedLoanAmount, 0);
  const totalDisb = filtered.reduce((s, a) => s + a.disbursedLoanAmount, 0);

  return {
    title,
    subtitle: `Period: ${periodLabel} · Product: ${product || 'All'} · Status: ${status || 'All'}`,
    columns: [
      'Application ID',
      'Date',
      'Customer ID',
      'Customer Name',
      'Loan Product',
      'Requested Amount',
      'Sanctioned Amount',
      'Disbursed Amount',
      'Rate %',
      'Tenure (M)',
      'Sales Officer',
      'Branch',
      'Status',
    ],
    rows: filtered.map((a) => ({
      'Application ID': a.applicationId,
      Date: a[dateField] || a.applicationDate,
      'Customer ID': a.customerId,
      'Customer Name': a.customerName || '',
      'Loan Product': a.loanProduct,
      'Requested Amount': a.requestedLoanAmount,
      'Sanctioned Amount': a.sanctionedLoanAmount,
      'Disbursed Amount': a.disbursedLoanAmount,
      'Rate %': a.interestRate,
      'Tenure (M)': a.loanTenureMonths,
      'Sales Officer': a.salesOfficerName,
      Branch: a.branchName,
      Status: a.applicationStatus,
    })),
    summaryMetrics: [
      { label: 'Records', value: String(filtered.length) },
      { label: 'Requested Volume', value: formatInr(totalReq) },
      { label: 'Sanctioned Volume', value: formatInr(totalSanc) },
      { label: 'Disbursed Volume', value: formatInr(totalDisb) },
    ],
  };
}
