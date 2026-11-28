export type LoanProduct =
  | 'Home Loan (HL)'
  | 'Loan Against Property (LAP)'
  | 'Salary LAP'
  | 'Business LAP';

export type ApplicationStatus =
  | 'Lead'
  | 'Login'
  | 'Under Processing'
  | 'Documents Pending'
  | 'Credit Approved'
  | 'Sanctioned'
  | 'Rejected'
  | 'Disbursed'
  | 'Cancelled';

export type AadhaarStatus = 'Pending' | 'Verified' | 'Rejected';
export type CustomerType = 'Salaried' | 'Self-employed';
export type DocumentStatus = 'Pending' | 'Received' | 'Verified' | 'Rejected';
export type InterestType = 'Floating' | 'Fixed';
export type CalculationMethod = 'Reducing Balance' | 'Flat Rate';
export type UserRole = 'Admin' | 'Loan Officer';

export interface Customer {
  customerId: string;
  customerName: string;
  mobileNumber: string;
  emailAddress: string;
  residentialAddress: string;
  dateOfBirth: string;
  panNumber: string;
  aadhaarVerificationStatus: AadhaarStatus;
  aadhaarReferenceId: string;
  occupation: string;
  monthlyIncome: number;
  employerOrBusinessName: string;
  customerType: CustomerType;
  assignedSalesOfficer: string;
  createdDate: string;
}

export interface LoanApplication {
  applicationId: string;
  customerId: string;
  customerName?: string;
  loanProduct: LoanProduct;
  requestedLoanAmount: number;
  sanctionedLoanAmount: number;
  disbursedLoanAmount: number;
  interestRate: number;
  interestType: InterestType;
  calculationMethod: CalculationMethod;
  loanTenureMonths: number;
  applicationDate: string;
  sanctionDate: string;
  disbursementDate: string;
  processingFeePercent: number;
  processingFeeAmount: number;
  propertyValue: number;
  ltvRatio: number;
  monthlyIncome: number;
  existingObligations: number;
  salesOfficerName: string;
  branchName: string;
  applicationStatus: ApplicationStatus;
  remarks: string;
}

export interface DocumentChecklistItem {
  checklistId: string;
  applicationId: string;
  documentName: string;
  status: DocumentStatus;
  referenceNote: string;
  verifiedBy: string;
  updatedDate: string;
}

export interface SanctionRecord {
  sanctionId: string;
  sanctionLetterNumber: string;
  version: number;
  applicationId: string;
  customerId: string;
  customerName: string;
  customerAddress: string;
  loanProduct: LoanProduct;
  sanctionedAmount: number;
  interestRate: number;
  interestType: InterestType;
  calculationMethod: CalculationMethod;
  loanTenureMonths: number;
  emiAmount: number;
  repaymentFrequency: string;
  processingFeeAmount: number;
  sanctionDate: string;
  validityDate: string;
  validityDays: number;
  conditionsOfSanction: string;
  authorizedSignatoryName: string;
  authorizedSignatoryTitle: string;
  branchName: string;
  approvalReference: string;
  status: 'Draft' | 'Issued' | 'Superseded';
  issuedBy: string;
  createdAt: string;
}

export interface KfsRecord {
  kfsId: string;
  kfsNumber: string;
  version: number;
  applicationId: string;
  customerId: string;
  customerName: string;
  loanProduct: LoanProduct;
  loanAmount: number;
  loanTenureMonths: number;
  interestRate: number;
  interestType: InterestType;
  calculationMethod: CalculationMethod;
  apr: number;
  emiAmount: number;
  processingFeeAmount: number;
  otherChargesAmount: number;
  otherChargesDescription: string;
  thirdPartyChargesAmount: number;
  thirdPartyChargesDescription: string;
  netDisbursementAmount: number;
  totalInterestPayable: number;
  totalRepaymentAmount: number;
  penalChargesPolicy: string;
  prepaymentForeclosureTerms: string;
  grievanceRedressalDetails: string;
  borrowerDisclosures: string;
  status: 'Draft' | 'Issued' | 'Superseded';
  issuedBy: string;
  createdAt: string;
}

export interface RepaymentInstallment {
  scheduleId: string;
  kfsId: string;
  applicationId: string;
  installmentNumber: number;
  dueDate: string;
  openingBalance: number;
  emiAmount: number;
  principalComponent: number;
  interestComponent: number;
  closingBalance: number;
}

export interface TransactionRecord {
  transactionId: string;
  applicationId: string;
  customerId: string;
  customerName: string;
  transactionType: 'Disbursement' | 'Processing Fee' | 'EMI Collection' | 'Prepayment';
  amount: number;
  transactionDate: string;
  referenceNumber: string;
  recordedBy: string;
  notes: string;
}

export interface StaffUser {
  userId: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  branchName: string;
  status: 'Active' | 'Disabled';
  createdAt: string;
  lastLoginAt: string;
}

export interface AuditLogEntry {
  logId: string;
  timestamp: string;
  userId: string;
  username: string;
  role: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}

export interface OfficeSettings {
  institutionName: string;
  institutionSubtitle: string;
  registrationNumber: string;
  branchName: string;
  branchCode: string;
  branchAddress: string;
  branchPhone: string;
  branchEmail: string;
  authorizedSignatoryName: string;
  authorizedSignatoryTitle: string;
  grievanceOfficerName: string;
  grievanceOfficerContact: string;
  grievanceEscalationEmail: string;
  defaultCalculationMethod: CalculationMethod;
  allowFlatRateCalculation: boolean;
  defaultProcessingFeePercent: number;
  defaultSanctionValidityDays: number;
  defaultPenalChargesPolicy: string;
  defaultPrepaymentTerms: string;
  defaultSanctionConditions: string;
  defaultBorrowerDisclosures: string;
  sessionTimeoutMinutes: number;
  currencySymbol: string;
}

export interface LoanCalculationInput {
  principal: number;
  annualInterestRate: number;
  tenureMonths: number;
  method: CalculationMethod;
  processingFeePercent?: number;
  processingFeeFixed?: number;
  otherUpfrontCharges?: number;
  thirdPartyCharges?: number;
  propertyValue?: number;
  monthlyIncome?: number;
  existingObligations?: number;
  startDate?: string;
}

export interface LoanCalculationResult {
  principal: number;
  annualInterestRate: number;
  tenureMonths: number;
  method: CalculationMethod;
  emi: number;
  totalInterest: number;
  totalRepayment: number;
  processingFee: number;
  otherUpfrontCharges: number;
  thirdPartyCharges: number;
  totalUpfrontDeductions: number;
  netDisbursement: number;
  apr: number;
  ltvRatio: number | null;
  foirRatio: number | null;
  schedule: Array<{
    installmentNumber: number;
    dueDate: string;
    openingBalance: number;
    emiAmount: number;
    principalComponent: number;
    interestComponent: number;
    closingBalance: number;
  }>;
}

export interface DashboardMetrics {
  kpis: {
    totalCustomers: number;
    totalApplications: number;
    pendingApplications: number;
    approvedApplications: number;
    rejectedApplications: number;
    sanctionedAmount: number;
    disbursedAmount: number;
    pendingDisbursementAmount: number;
    todaysApplications: number;
    todaysSanctions: number;
  };
  monthlyPerformance: Array<{
    month: string;
    applications: number;
    requestedAmount: number;
    sanctionedAmount: number;
    disbursedAmount: number;
  }>;
  yearlyPerformance: Array<{
    year: string;
    applications: number;
    sanctionedAmount: number;
    disbursedAmount: number;
  }>;
  productPerformance: Array<{
    product: LoanProduct;
    count: number;
    sanctionedAmount: number;
    disbursedAmount: number;
  }>;
  officerPerformance: Array<{
    officer: string;
    totalApplications: number;
    approvedCount: number;
    sanctionedAmount: number;
    disbursedAmount: number;
  }>;
  recentApplications: LoanApplication[];
}

export interface BackupMetadata {
  backupId: string;
  createdAt: string;
  reason: string;
  createdBy: string;
  fileCount: number;
  totalSizeBytes: number;
}

export interface CsvTableHealth {
  tableName: string;
  fileName: string;
  rowCount: number;
  sizeBytes: number;
  lastModified: string;
}

export const LOAN_PRODUCTS: LoanProduct[] = [
  'Home Loan (HL)',
  'Loan Against Property (LAP)',
  'Salary LAP',
  'Business LAP',
];

export const APPLICATION_STATUSES: ApplicationStatus[] = [
  'Lead',
  'Login',
  'Under Processing',
  'Documents Pending',
  'Credit Approved',
  'Sanctioned',
  'Rejected',
  'Disbursed',
  'Cancelled',
];

export const STANDARD_DOCUMENTS: string[] = [
  'Aadhaar verification',
  'PAN verification',
  'Address proof',
  'Salary slips',
  'Bank statements',
  'Income proof',
  'Property documents',
  'Legal verification',
  'Technical valuation',
  'Other supporting documents',
];
