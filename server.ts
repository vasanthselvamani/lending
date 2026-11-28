import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  APPLICATION_STATUSES,
  LOAN_PRODUCTS,
  STANDARD_DOCUMENTS,
  type ApplicationStatus,
  type Customer,
  type KfsRecord,
  type LoanProduct,
  type RepaymentInstallment,
  type SanctionRecord,
} from './src/types/lending';
import {
  computeDashboardMetrics,
  generateReportData,
  parseApplicationRow,
  parseCustomerRow,
  parseTransactionRow,
} from './server/lib/analyticsAndReports';
import { AuthService, hashPassword, toPublicStaffUser, type AuthenticatedRequest } from './server/lib/auth';
import { CSV_SCHEMAS, CsvStorageEngine, serializeCsv, type CsvTableName } from './server/lib/csvEngine';
import { calculateLoan, calculateLtv } from './server/lib/loanCalculator';
import { buildKfsPdf, buildReportSummaryPdf, buildSanctionLetterPdf } from './server/lib/pdfGenerator';
import { seedInitialDataIfEmpty } from './server/lib/seedData';
import { SettingsStore } from './server/lib/settingsStore';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');

const csv = new CsvStorageEngine(DATA_DIR);
const settingsStore = new SettingsStore(DATA_DIR);
const auth = new AuthService(csv, () => settingsStore.get().sessionTimeoutMinutes);

async function writeAuditLog(
  req: AuthenticatedRequest | null,
  action: string,
  entityType: string,
  entityId: string,
  details: string,
): Promise<void> {
  const logId = csv.generateNextId('audit_logs', 'logId', 'AUD-', 5);
  await csv.appendRow('audit_logs', {
    logId,
    timestamp: new Date().toISOString(),
    userId: req?.session?.user.userId || 'SYSTEM',
    username: req?.session?.user.username || 'system',
    role: req?.session?.user.role || 'System',
    action,
    entityType,
    entityId,
    details,
  });
}

function containsRawAadhaarNumber(text: string): boolean {
  const digitsOnly = text.replace(/[\s-]/g, '');
  return /\b\d{12}\b/.test(digitsOnly);
}

function addDaysIso(dateIso: string, days: number): string {
  const base = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return dateIso;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

async function startServer(): Promise<void> {
  await seedInitialDataIfEmpty(csv);

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Explicitly block any direct web access to CSV data files
  app.use('/data', (_req, res) => {
    res.status(403).json({ error: 'Direct access to local CSV storage is prohibited.' });
  });

  // ---------------------------------------------------------------------------
  // Authentication Routes (Unauthenticated Entry Points)
  // ---------------------------------------------------------------------------
  app.get('/api/auth/status', (_req, res) => {
    const settings = settingsStore.get();
    res.json({
      needsSetup: auth.needsFirstRunSetup(),
      envPasscodeActive: auth.isEnvPasscodeConfigured(),
      institutionName: settings.institutionName,
      institutionSubtitle: settings.institutionSubtitle,
      branchName: settings.branchName,
      sessionTimeoutMinutes: settings.sessionTimeoutMinutes,
    });
  });

  app.post('/api/auth/bootstrap', async (req, res) => {
    try {
      const { username, fullName, email, password, branchName } = req.body ?? {};
      const result = await auth.bootstrapAdmin({
        username: String(username || ''),
        fullName: String(fullName || ''),
        email: String(email || ''),
        password: String(password || ''),
        branchName: branchName ? String(branchName) : undefined,
      });
      await writeAuditLog(
        null,
        'ADMIN_BOOTSTRAP',
        'User',
        result.user.userId,
        `Initial administrator account (${result.user.username}) created.`,
      );
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Setup failed.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { username, password } = req.body ?? {};
      const result = await auth.login(String(username || ''), String(password || ''));
      await writeAuditLog(
        null,
        'LOGIN',
        'Session',
        result.user.userId,
        `User ${result.user.username} (${result.user.role}) signed in.`,
      );
      res.json(result);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid credentials.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Protected API Routes (Require Valid Bearer Session Token)
  // ---------------------------------------------------------------------------
  app.get('/api/auth/me', auth.requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      user: req.session!.user,
      expiresAt: req.session!.expiresAt,
      sessionTimeoutMinutes: settingsStore.get().sessionTimeoutMinutes,
    });
  });

  app.post('/api/auth/logout', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    await writeAuditLog(req, 'LOGOUT', 'Session', req.session!.user.userId, 'User signed out.');
    auth.revokeToken(req.session!.token);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Dashboard Analytics (Calculated Live from Stored CSV Files)
  // ---------------------------------------------------------------------------
  app.get('/api/dashboard', auth.requireAuth, (_req, res) => {
    const customers = csv.readTable('customers').map(parseCustomerRow);
    const customerMap = new Map(customers.map((c) => [c.customerId, c]));
    const applications = csv.readTable('loan_applications').map((r) => parseApplicationRow(r, customerMap));
    const metrics = computeDashboardMetrics(customers, applications);
    res.json(metrics);
  });

  // ---------------------------------------------------------------------------
  // Customer Management
  // ---------------------------------------------------------------------------
  app.get('/api/customers', auth.requireAuth, (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const type = String(req.query.type || '');
    const aadhaar = String(req.query.aadhaar || '');
    const customers = csv.readTable('customers').map(parseCustomerRow);
    const apps = csv.readTable('loan_applications');

    const appCountMap = new Map<string, number>();
    for (const a of apps) {
      appCountMap.set(a.customerId, (appCountMap.get(a.customerId) || 0) + 1);
    }

    const filtered = customers
      .filter((c) => {
        if (type && type !== 'All' && c.customerType !== type) return false;
        if (aadhaar && aadhaar !== 'All' && c.aadhaarVerificationStatus !== aadhaar) return false;
        if (q) {
          const hay = `${c.customerId} ${c.customerName} ${c.mobileNumber} ${c.emailAddress} ${c.panNumber} ${c.assignedSalesOfficer}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((c) => ({
        ...c,
        linkedApplicationsCount: appCountMap.get(c.customerId) || 0,
      }))
      .sort((a, b) => b.createdDate.localeCompare(a.createdDate) || b.customerId.localeCompare(a.customerId));

    res.json({ customers: filtered });
  });

  app.get('/api/customers/:id', auth.requireAuth, (req, res) => {
    const customers = csv.readTable('customers').map(parseCustomerRow);
    const customer = customers.find((c) => c.customerId === req.params.id);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const customerMap = new Map([[customer.customerId, customer]]);
    const linkedApplications = csv
      .readTable('loan_applications')
      .filter((a) => a.customerId === customer.customerId)
      .map((a) => parseApplicationRow(a, customerMap));

    res.json({ customer, linkedApplications });
  });

  app.post('/api/customers', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const b = req.body ?? {};
      const customerName = String(b.customerName || '').trim();
      const mobileNumber = String(b.mobileNumber || '').trim();
      const emailAddress = String(b.emailAddress || '').trim();
      const residentialAddress = String(b.residentialAddress || '').trim();
      const dateOfBirth = String(b.dateOfBirth || '').trim();
      const panNumber = String(b.panNumber || '').trim().toUpperCase();
      const aadhaarVerificationStatus = String(b.aadhaarVerificationStatus || 'Pending');
      const aadhaarReferenceId = String(b.aadhaarReferenceId || '').trim();
      const occupation = String(b.occupation || '').trim();
      const monthlyIncome = Number(b.monthlyIncome);
      const employerOrBusinessName = String(b.employerOrBusinessName || '').trim();
      const customerType = b.customerType === 'Self-employed' ? 'Self-employed' : 'Salaried';
      const assignedSalesOfficer = String(b.assignedSalesOfficer || req.session!.user.fullName).trim();

      if (customerName.length < 2) throw new Error('Customer name is required.');
      if (!/^[0-9+\-\s]{10,15}$/.test(mobileNumber)) throw new Error('Valid 10-digit mobile number is required.');
      if (emailAddress && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress)) throw new Error('Invalid email address.');
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber)) {
        throw new Error('PAN number must follow standard 10-character format (e.g., ABCDE1234F).');
      }
      if (containsRawAadhaarNumber(aadhaarReferenceId) || containsRawAadhaarNumber(residentialAddress)) {
        throw new Error('For privacy compliance, do not store raw 12-digit Aadhaar numbers in CSV fields. Store verification status and reference ID only.');
      }
      if (!Number.isFinite(monthlyIncome) || monthlyIncome <= 0) {
        throw new Error('Monthly income must be a positive number.');
      }

      const existing = csv.readTable('customers');
      if (existing.some((c) => c.panNumber.toUpperCase() === panNumber)) {
        throw new Error(`A customer with PAN ${panNumber} is already registered.`);
      }

      const year = new Date().getFullYear();
      const customerId = csv.generateNextId('customers', 'customerId', `CUST-${year}-`, 4);
      const createdDate = new Date().toISOString().slice(0, 10);

      const record: Customer = {
        customerId,
        customerName,
        mobileNumber,
        emailAddress,
        residentialAddress,
        dateOfBirth,
        panNumber,
        aadhaarVerificationStatus: (['Pending', 'Verified', 'Rejected'].includes(aadhaarVerificationStatus)
          ? aadhaarVerificationStatus
          : 'Pending') as Customer['aadhaarVerificationStatus'],
        aadhaarReferenceId: aadhaarReferenceId || `UID-REF-${customerId.slice(-4)}`,
        occupation,
        monthlyIncome,
        employerOrBusinessName,
        customerType,
        assignedSalesOfficer,
        createdDate,
      };

      await csv.appendRow('customers', record as unknown as Record<string, unknown>);
      await writeAuditLog(req, 'CREATE_CUSTOMER', 'Customer', customerId, `Registered customer ${customerName}.`);
      res.status(201).json({ customer: record });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create customer.' });
    }
  });

  app.put('/api/customers/:id', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id);
      const b = req.body ?? {};
      const panNumber = String(b.panNumber || '').trim().toUpperCase();
      const aadhaarReferenceId = String(b.aadhaarReferenceId || '').trim();
      const residentialAddress = String(b.residentialAddress || '').trim();

      if (panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber)) {
        throw new Error('PAN number must follow standard 10-character format (e.g., ABCDE1234F).');
      }
      if (containsRawAadhaarNumber(aadhaarReferenceId) || containsRawAadhaarNumber(residentialAddress)) {
        throw new Error('Raw 12-digit Aadhaar numbers cannot be saved in CSV storage.');
      }

      let updatedCustomer: Customer | null = null;
      const count = await csv.updateWhere(
        'customers',
        (r) => r.customerId === id,
        (r) => {
          const next = {
            ...r,
            customerName: b.customerName !== undefined ? String(b.customerName).trim() : r.customerName,
            mobileNumber: b.mobileNumber !== undefined ? String(b.mobileNumber).trim() : r.mobileNumber,
            emailAddress: b.emailAddress !== undefined ? String(b.emailAddress).trim() : r.emailAddress,
            residentialAddress: b.residentialAddress !== undefined ? residentialAddress : r.residentialAddress,
            dateOfBirth: b.dateOfBirth !== undefined ? String(b.dateOfBirth).trim() : r.dateOfBirth,
            panNumber: panNumber || r.panNumber,
            aadhaarVerificationStatus: b.aadhaarVerificationStatus || r.aadhaarVerificationStatus,
            aadhaarReferenceId: b.aadhaarReferenceId !== undefined ? aadhaarReferenceId : r.aadhaarReferenceId,
            occupation: b.occupation !== undefined ? String(b.occupation).trim() : r.occupation,
            monthlyIncome: b.monthlyIncome !== undefined ? Number(b.monthlyIncome) : Number(r.monthlyIncome),
            employerOrBusinessName:
              b.employerOrBusinessName !== undefined ? String(b.employerOrBusinessName).trim() : r.employerOrBusinessName,
            customerType: b.customerType === 'Self-employed' ? 'Self-employed' : b.customerType === 'Salaried' ? 'Salaried' : r.customerType,
            assignedSalesOfficer:
              b.assignedSalesOfficer !== undefined ? String(b.assignedSalesOfficer).trim() : r.assignedSalesOfficer,
          };
          updatedCustomer = parseCustomerRow(next as unknown as Record<string, string>);
          return next;
        },
      );

      if (count === 0 || !updatedCustomer) {
        res.status(404).json({ error: 'Customer not found.' });
        return;
      }

      await writeAuditLog(req, 'UPDATE_CUSTOMER', 'Customer', id, `Updated customer profile.`);
      res.json({ customer: updatedCustomer });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update customer.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Loan Applications Management
  // ---------------------------------------------------------------------------
  app.get('/api/applications', auth.requireAuth, (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const product = String(req.query.product || '');
    const status = String(req.query.status || '');
    const officer = String(req.query.officer || '');
    const branch = String(req.query.branch || '');

    const customers = csv.readTable('customers').map(parseCustomerRow);
    const customerMap = new Map(customers.map((c) => [c.customerId, c]));
    const apps = csv
      .readTable('loan_applications')
      .map((r) => parseApplicationRow(r, customerMap))
      .filter((a) => {
        if (product && product !== 'All' && a.loanProduct !== product) return false;
        if (status && status !== 'All' && a.applicationStatus !== status) return false;
        if (officer && officer !== 'All' && a.salesOfficerName !== officer) return false;
        if (branch && branch !== 'All' && a.branchName !== branch) return false;
        if (q) {
          const hay = `${a.applicationId} ${a.customerId} ${a.customerName} ${a.loanProduct} ${a.salesOfficerName} ${a.branchName} ${a.applicationStatus}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.applicationDate.localeCompare(a.applicationDate) || b.applicationId.localeCompare(a.applicationId));

    res.json({ applications: apps });
  });

  app.post('/api/applications', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const b = req.body ?? {};
      const customerId = String(b.customerId || '').trim();
      const loanProduct = String(b.loanProduct || '') as LoanProduct;
      const requestedLoanAmount = Number(b.requestedLoanAmount);
      const sanctionedLoanAmount = Number(b.sanctionedLoanAmount || 0);
      const disbursedLoanAmount = Number(b.disbursedLoanAmount || 0);
      const interestRate = Number(b.interestRate);
      const interestType = b.interestType === 'Fixed' ? 'Fixed' : 'Floating';
      const settings = settingsStore.get();
      const calculationMethod =
        b.calculationMethod === 'Flat Rate' && settings.allowFlatRateCalculation
          ? 'Flat Rate'
          : 'Reducing Balance';
      const loanTenureMonths = Number(b.loanTenureMonths);
      const applicationDate = String(b.applicationDate || new Date().toISOString().slice(0, 10));
      const processingFeePercent = Number(
        b.processingFeePercent !== undefined ? b.processingFeePercent : settings.defaultProcessingFeePercent,
      );
      const propertyValue = Number(b.propertyValue || 0);
      const existingObligations = Number(b.existingObligations || 0);
      const applicationStatus = (b.applicationStatus || 'Lead') as ApplicationStatus;

      const customers = csv.readTable('customers').map(parseCustomerRow);
      const customer = customers.find((c) => c.customerId === customerId);
      if (!customer) throw new Error('Selected customer does not exist.');
      if (!LOAN_PRODUCTS.includes(loanProduct)) throw new Error('Invalid loan product selected.');
      if (!APPLICATION_STATUSES.includes(applicationStatus)) throw new Error('Invalid application status.');
      if (!Number.isFinite(requestedLoanAmount) || requestedLoanAmount <= 0) {
        throw new Error('Requested loan amount must be greater than zero.');
      }
      if (!Number.isFinite(interestRate) || interestRate < 0 || interestRate > 45) {
        throw new Error('Interest rate must be between 0% and 45%.');
      }
      if (!Number.isInteger(loanTenureMonths) || loanTenureMonths < 6 || loanTenureMonths > 480) {
        throw new Error('Loan tenure must be between 6 and 480 months.');
      }
      if (sanctionedLoanAmount < 0 || disbursedLoanAmount < 0) {
        throw new Error('Sanctioned and disbursed amounts cannot be negative.');
      }
      if (disbursedLoanAmount > sanctionedLoanAmount && sanctionedLoanAmount > 0) {
        throw new Error('Disbursed amount cannot exceed sanctioned loan amount.');
      }

      // Duplicate application guard: prevent duplicate active application for same customer + product + requested amount on same day
      const existingApps = csv.readTable('loan_applications');
      const isDuplicate = existingApps.some(
        (a) =>
          a.customerId === customerId &&
          a.loanProduct === loanProduct &&
          Number(a.requestedLoanAmount) === requestedLoanAmount &&
          a.applicationDate === applicationDate &&
          a.applicationStatus !== 'Cancelled' &&
          a.applicationStatus !== 'Rejected',
      );
      if (isDuplicate) {
        throw new Error(
          'Duplicate application detected: an active application for this customer, product, and amount already exists today.',
        );
      }

      const year = new Date().getFullYear();
      const applicationId = csv.generateNextId('loan_applications', 'applicationId', `APP-${year}-`, 4);
      const baseAmountForFee = sanctionedLoanAmount > 0 ? sanctionedLoanAmount : requestedLoanAmount;
      const processingFeeAmount = Math.round(((baseAmountForFee * processingFeePercent) / 100) * 100) / 100;
      const ltvRatio = calculateLtv(baseAmountForFee, propertyValue) ?? 0;
      const monthlyIncome = Number(b.monthlyIncome) || customer.monthlyIncome;

      const sanctionDate =
        sanctionedLoanAmount > 0 || ['Sanctioned', 'Disbursed'].includes(applicationStatus)
          ? String(b.sanctionDate || new Date().toISOString().slice(0, 10))
          : '';
      const disbursementDate =
        disbursedLoanAmount > 0 || applicationStatus === 'Disbursed'
          ? String(b.disbursementDate || new Date().toISOString().slice(0, 10))
          : '';

      const record = {
        applicationId,
        customerId,
        loanProduct,
        requestedLoanAmount,
        sanctionedLoanAmount,
        disbursedLoanAmount,
        interestRate,
        interestType,
        calculationMethod,
        loanTenureMonths,
        applicationDate,
        sanctionDate,
        disbursementDate,
        processingFeePercent,
        processingFeeAmount,
        propertyValue,
        ltvRatio,
        monthlyIncome,
        existingObligations,
        salesOfficerName: String(b.salesOfficerName || customer.assignedSalesOfficer || req.session!.user.fullName).trim(),
        branchName: String(b.branchName || req.session!.user.branchName || settings.branchName).trim(),
        applicationStatus,
        remarks: String(b.remarks || '').trim(),
      };

      await csv.appendRow('loan_applications', record);

      // Automatically initialize the 10-document verification checklist for this loan application
      const existingChecklist = csv.readTable('document_checklist');
      let maxChk = 0;
      for (const row of existingChecklist) {
        const m = row.checklistId.match(/^CHK-(\d+)$/);
        if (m) maxChk = Math.max(maxChk, parseInt(m[1], 10));
      }
      const newChecklistRows = STANDARD_DOCUMENTS.map((docName, idx) => ({
        checklistId: `CHK-${String(maxChk + idx + 1).padStart(5, '0')}`,
        applicationId,
        documentName: docName,
        status:
          docName === 'Aadhaar verification' && customer.aadhaarVerificationStatus === 'Verified'
            ? 'Verified'
            : 'Pending',
        referenceNote:
          docName === 'Aadhaar verification' && customer.aadhaarVerificationStatus === 'Verified'
            ? `Linked customer KYC ref ${customer.aadhaarReferenceId}`
            : 'Pending office collection',
        verifiedBy:
          docName === 'Aadhaar verification' && customer.aadhaarVerificationStatus === 'Verified'
            ? req.session!.user.fullName
            : '',
        updatedDate: applicationDate,
      }));
      await csv.writeTable('document_checklist', [...existingChecklist, ...newChecklistRows]);

      await writeAuditLog(
        req,
        'CREATE_APPLICATION',
        'LoanApplication',
        applicationId,
        `Created ${loanProduct} application for ${customer.customerName} (${requestedLoanAmount}).`,
      );

      res.status(201).json({
        application: { ...record, customerName: customer.customerName },
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create loan application.' });
    }
  });

  app.put('/api/applications/:id', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id);
      const b = req.body ?? {};
      const customers = csv.readTable('customers').map(parseCustomerRow);
      const customerMap = new Map(customers.map((c) => [c.customerId, c]));

      let prevDisbursed = 0;
      let nextDisbursed = 0;
      let updatedRow: Record<string, unknown> | null = null;

      const count = await csv.updateWhere(
        'loan_applications',
        (r) => r.applicationId === id,
        (r) => {
          prevDisbursed = Number(r.disbursedLoanAmount) || 0;
          const requestedLoanAmount = b.requestedLoanAmount !== undefined ? Number(b.requestedLoanAmount) : Number(r.requestedLoanAmount);
          const sanctionedLoanAmount = b.sanctionedLoanAmount !== undefined ? Number(b.sanctionedLoanAmount) : Number(r.sanctionedLoanAmount);
          const disbursedLoanAmount = b.disbursedLoanAmount !== undefined ? Number(b.disbursedLoanAmount) : Number(r.disbursedLoanAmount);
          const propertyValue = b.propertyValue !== undefined ? Number(b.propertyValue) : Number(r.propertyValue);
          const processingFeePercent =
            b.processingFeePercent !== undefined ? Number(b.processingFeePercent) : Number(r.processingFeePercent);
          const applicationStatus = (b.applicationStatus || r.applicationStatus) as ApplicationStatus;

          if (!APPLICATION_STATUSES.includes(applicationStatus)) {
            throw new Error('Invalid application status.');
          }
          if (disbursedLoanAmount > sanctionedLoanAmount && sanctionedLoanAmount > 0) {
            throw new Error('Disbursed amount cannot exceed sanctioned amount.');
          }

          nextDisbursed = disbursedLoanAmount;
          const baseAmt = sanctionedLoanAmount > 0 ? sanctionedLoanAmount : requestedLoanAmount;
          const processingFeeAmount = Math.round(((baseAmt * processingFeePercent) / 100) * 100) / 100;
          const ltvRatio = calculateLtv(baseAmt, propertyValue) ?? 0;

          const today = new Date().toISOString().slice(0, 10);
          const sanctionDate =
            b.sanctionDate !== undefined
              ? String(b.sanctionDate)
              : r.sanctionDate || (['Sanctioned', 'Credit Approved', 'Disbursed'].includes(applicationStatus) && sanctionedLoanAmount > 0 ? today : '');
          const disbursementDate =
            b.disbursementDate !== undefined
              ? String(b.disbursementDate)
              : r.disbursementDate || (disbursedLoanAmount > 0 ? today : '');

          const next = {
            ...r,
            loanProduct: b.loanProduct || r.loanProduct,
            requestedLoanAmount,
            sanctionedLoanAmount,
            disbursedLoanAmount,
            interestRate: b.interestRate !== undefined ? Number(b.interestRate) : Number(r.interestRate),
            interestType: b.interestType || r.interestType,
            calculationMethod: b.calculationMethod || r.calculationMethod,
            loanTenureMonths: b.loanTenureMonths !== undefined ? Number(b.loanTenureMonths) : Number(r.loanTenureMonths),
            sanctionDate,
            disbursementDate,
            processingFeePercent,
            processingFeeAmount,
            propertyValue,
            ltvRatio,
            monthlyIncome: b.monthlyIncome !== undefined ? Number(b.monthlyIncome) : Number(r.monthlyIncome),
            existingObligations: b.existingObligations !== undefined ? Number(b.existingObligations) : Number(r.existingObligations),
            salesOfficerName: b.salesOfficerName !== undefined ? String(b.salesOfficerName).trim() : r.salesOfficerName,
            branchName: b.branchName !== undefined ? String(b.branchName).trim() : r.branchName,
            applicationStatus,
            remarks: b.remarks !== undefined ? String(b.remarks).trim() : r.remarks,
          };
          updatedRow = next;
          return next;
        },
      );

      if (count === 0 || !updatedRow) {
        res.status(404).json({ error: 'Loan application not found.' });
        return;
      }

      const parsed = parseApplicationRow(updatedRow as unknown as Record<string, string>, customerMap);

      // Record disbursement transaction automatically if disbursed amount increased
      if (nextDisbursed > prevDisbursed) {
        const delta = Math.round((nextDisbursed - prevDisbursed) * 100) / 100;
        const year = new Date().getFullYear();
        const txnId = csv.generateNextId('transactions', 'transactionId', `TXN-${year}-`, 4);
        await csv.appendRow('transactions', {
          transactionId: txnId,
          applicationId: id,
          customerId: parsed.customerId,
          customerName: parsed.customerName || '',
          transactionType: 'Disbursement',
          amount: delta,
          transactionDate: parsed.disbursementDate || new Date().toISOString().slice(0, 10),
          referenceNumber: `DISB-${id}`,
          recordedBy: req.session!.user.fullName,
          notes: 'Auto-logged upon disbursement update.',
        });
      }

      await writeAuditLog(
        req,
        'UPDATE_APPLICATION',
        'LoanApplication',
        id,
        `Updated status=${parsed.applicationStatus}, sanctioned=${parsed.sanctionedLoanAmount}, disbursed=${parsed.disbursedLoanAmount}.`,
      );

      res.json({ application: parsed });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update application.' });
    }
  });

  app.delete('/api/applications/:id', auth.requireAuth, auth.requireAdmin, async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    await csv.createBackup(`Pre-delete backup for ${id}`, req.session!.user.username);
    const deleted = await csv.deleteWhere('loan_applications', (r) => r.applicationId === id);
    if (deleted === 0) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    await csv.deleteWhere('document_checklist', (r) => r.applicationId === id);
    await writeAuditLog(req, 'DELETE_APPLICATION', 'LoanApplication', id, 'Deleted loan application and checklist.');
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Loan Calculation Engine API
  // ---------------------------------------------------------------------------
  app.post('/api/calculator/compute', auth.requireAuth, (req, res) => {
    try {
      const b = req.body ?? {};
      const settings = settingsStore.get();
      const requestedMethod = b.method === 'Flat Rate' ? 'Flat Rate' : 'Reducing Balance';
      if (requestedMethod === 'Flat Rate' && !settings.allowFlatRateCalculation) {
        res.status(400).json({ error: 'Flat interest rate calculation is currently disabled by administrator settings.' });
        return;
      }
      const result = calculateLoan({
        principal: Number(b.principal),
        annualInterestRate: Number(b.annualInterestRate),
        tenureMonths: Number(b.tenureMonths),
        method: requestedMethod,
        processingFeePercent: b.processingFeePercent !== undefined ? Number(b.processingFeePercent) : undefined,
        processingFeeFixed: b.processingFeeFixed !== undefined ? Number(b.processingFeeFixed) : undefined,
        otherUpfrontCharges: b.otherUpfrontCharges !== undefined ? Number(b.otherUpfrontCharges) : 0,
        thirdPartyCharges: b.thirdPartyCharges !== undefined ? Number(b.thirdPartyCharges) : 0,
        propertyValue: b.propertyValue !== undefined ? Number(b.propertyValue) : 0,
        monthlyIncome: b.monthlyIncome !== undefined ? Number(b.monthlyIncome) : 0,
        existingObligations: b.existingObligations !== undefined ? Number(b.existingObligations) : 0,
        startDate: b.startDate ? String(b.startDate) : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Calculation failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Document Checklist
  // ---------------------------------------------------------------------------
  app.get('/api/documents', auth.requireAuth, (req, res) => {
    const applicationId = String(req.query.applicationId || '').trim();
    const rows = csv.readTable('document_checklist');
    const filtered = applicationId ? rows.filter((r) => r.applicationId === applicationId) : rows;
    res.json({ documents: filtered });
  });

  app.put('/api/documents/:checklistId', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const checklistId = String(req.params.checklistId);
      const { status, referenceNote } = req.body ?? {};
      if (!['Pending', 'Received', 'Verified', 'Rejected'].includes(status)) {
        throw new Error('Invalid document status.');
      }
      const safeNote = String(referenceNote || '').trim();
      if (containsRawAadhaarNumber(safeNote)) {
        throw new Error('Do not store raw 12-digit Aadhaar numbers or sensitive document contents in checklist notes.');
      }

      let updated: Record<string, unknown> | null = null;
      const count = await csv.updateWhere(
        'document_checklist',
        (r) => r.checklistId === checklistId,
        (r) => {
          const next = {
            ...r,
            status,
            referenceNote: safeNote,
            verifiedBy: status === 'Verified' || status === 'Rejected' ? req.session!.user.fullName : r.verifiedBy,
            updatedDate: new Date().toISOString().slice(0, 10),
          };
          updated = next;
          return next;
        },
      );

      if (count === 0 || !updated) {
        res.status(404).json({ error: 'Checklist item not found.' });
        return;
      }

      await writeAuditLog(
        req,
        'UPDATE_DOCUMENT',
        'DocumentChecklist',
        checklistId,
        `Marked ${(updated as Record<string, string>).documentName} (${(updated as Record<string, string>).applicationId}) as ${status}.`,
      );
      res.json({ document: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update document.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Sanction Letter Generator & PDFKit Export
  // ---------------------------------------------------------------------------
  app.get('/api/sanctions', auth.requireAuth, (_req, res) => {
    const rows = csv.readTable('sanction_records').map((r): SanctionRecord => ({
      sanctionId: r.sanctionId,
      sanctionLetterNumber: r.sanctionLetterNumber,
      version: Number(r.version) || 1,
      applicationId: r.applicationId,
      customerId: r.customerId,
      customerName: r.customerName,
      customerAddress: r.customerAddress,
      loanProduct: r.loanProduct as LoanProduct,
      sanctionedAmount: Number(r.sanctionedAmount) || 0,
      interestRate: Number(r.interestRate) || 0,
      interestType: r.interestType === 'Fixed' ? 'Fixed' : 'Floating',
      calculationMethod: r.calculationMethod === 'Flat Rate' ? 'Flat Rate' : 'Reducing Balance',
      loanTenureMonths: Number(r.loanTenureMonths) || 0,
      emiAmount: Number(r.emiAmount) || 0,
      repaymentFrequency: r.repaymentFrequency || 'Monthly',
      processingFeeAmount: Number(r.processingFeeAmount) || 0,
      sanctionDate: r.sanctionDate,
      validityDate: r.validityDate,
      validityDays: Number(r.validityDays) || 30,
      conditionsOfSanction: r.conditionsOfSanction,
      authorizedSignatoryName: r.authorizedSignatoryName,
      authorizedSignatoryTitle: r.authorizedSignatoryTitle,
      branchName: r.branchName,
      approvalReference: r.approvalReference,
      status: (r.status as SanctionRecord['status']) || 'Issued',
      issuedBy: r.issuedBy,
      createdAt: r.createdAt,
    }));
    res.json({ sanctions: rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  });

  app.post('/api/sanctions', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const b = req.body ?? {};
      const applicationId = String(b.applicationId || '').trim();
      const approvalReference = String(b.approvalReference || '').trim();
      const approvalConfirmed = Boolean(b.approvalConfirmed);

      if (!approvalConfirmed || approvalReference.length < 3) {
        throw new Error(
          'Authorized credit approval confirmation and approval reference number are required before issuing a Sanction Letter.',
        );
      }

      const customers = csv.readTable('customers').map(parseCustomerRow);
      const customerMap = new Map(customers.map((c) => [c.customerId, c]));
      const appRow = csv.readTable('loan_applications').find((a) => a.applicationId === applicationId);
      if (!appRow) throw new Error('Loan application not found.');

      const application = parseApplicationRow(appRow, customerMap);
      const customer = customerMap.get(application.customerId);
      if (!customer) throw new Error('Linked customer not found.');

      if (!['Credit Approved', 'Sanctioned', 'Disbursed'].includes(application.applicationStatus)) {
        throw new Error(
          `Sanction letter cannot be generated for status "${application.applicationStatus}". Application must be Credit Approved, Sanctioned, or Disbursed.`,
        );
      }

      const settings = settingsStore.get();
      const sanctionedAmount = Number(b.sanctionedAmount) || application.sanctionedLoanAmount || application.requestedLoanAmount;
      const interestRate = Number(b.interestRate) || application.interestRate;
      const loanTenureMonths = Number(b.loanTenureMonths) || application.loanTenureMonths;
      const interestType = b.interestType === 'Fixed' ? 'Fixed' : 'Floating';
      const calculationMethod =
        b.calculationMethod === 'Flat Rate' && settings.allowFlatRateCalculation ? 'Flat Rate' : 'Reducing Balance';
      const processingFeeAmount =
        b.processingFeeAmount !== undefined ? Number(b.processingFeeAmount) : application.processingFeeAmount;
      const sanctionDate = String(b.sanctionDate || new Date().toISOString().slice(0, 10));
      const validityDays = Math.max(1, Number(b.validityDays) || settings.defaultSanctionValidityDays);
      const validityDate = addDaysIso(sanctionDate, validityDays);

      const calc = calculateLoan({
        principal: sanctionedAmount,
        annualInterestRate: interestRate,
        tenureMonths: loanTenureMonths,
        method: calculationMethod,
        processingFeeFixed: processingFeeAmount,
        startDate: sanctionDate,
      });

      const existing = csv.readTable('sanction_records');
      const priorForApp = existing.filter((r) => r.applicationId === applicationId);
      const nextVersion = priorForApp.reduce((max, r) => Math.max(max, Number(r.version) || 1), 0) + 1;

      // Preserve immutability: mark earlier issued versions as Superseded rather than overwriting them
      if (priorForApp.length > 0) {
        await csv.updateWhere(
          'sanction_records',
          (r) => r.applicationId === applicationId && r.status === 'Issued',
          (r) => ({ ...r, status: 'Superseded' }),
        );
      }

      const year = new Date().getFullYear();
      const sanctionId = csv.generateNextId('sanction_records', 'sanctionId', 'SANC-', 4);
      const sanctionLetterNumber =
        priorForApp[0]?.sanctionLetterNumber ||
        csv.generateNextId('sanction_records', 'sanctionLetterNumber', `SL-${year}-`, 4);

      const record: SanctionRecord = {
        sanctionId,
        sanctionLetterNumber,
        version: nextVersion,
        applicationId,
        customerId: customer.customerId,
        customerName: customer.customerName,
        customerAddress: customer.residentialAddress,
        loanProduct: application.loanProduct,
        sanctionedAmount,
        interestRate,
        interestType,
        calculationMethod,
        loanTenureMonths,
        emiAmount: calc.emi,
        repaymentFrequency: String(b.repaymentFrequency || 'Monthly'),
        processingFeeAmount,
        sanctionDate,
        validityDate,
        validityDays,
        conditionsOfSanction: String(b.conditionsOfSanction || settings.defaultSanctionConditions),
        authorizedSignatoryName: String(b.authorizedSignatoryName || settings.authorizedSignatoryName),
        authorizedSignatoryTitle: String(b.authorizedSignatoryTitle || settings.authorizedSignatoryTitle),
        branchName: String(b.branchName || application.branchName || settings.branchName),
        approvalReference,
        status: 'Issued',
        issuedBy: req.session!.user.fullName,
        createdAt: new Date().toISOString(),
      };

      await csv.appendRow('sanction_records', record as unknown as Record<string, unknown>);

      // Update application status to Sanctioned if currently Credit Approved
      if (application.applicationStatus === 'Credit Approved') {
        await csv.updateWhere(
          'loan_applications',
          (r) => r.applicationId === applicationId,
          (r) => ({
            ...r,
            sanctionedLoanAmount: sanctionedAmount,
            sanctionDate,
            applicationStatus: 'Sanctioned',
          }),
        );
      }

      await writeAuditLog(
        req,
        'ISSUE_SANCTION_LETTER',
        'SanctionRecord',
        sanctionId,
        `Issued ${sanctionLetterNumber} v${nextVersion} for ${applicationId} (Ref: ${approvalReference}).`,
      );

      res.status(201).json({ sanction: record });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to generate sanction letter.' });
    }
  });

  app.get('/api/sanctions/:id/pdf', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    const row = csv.readTable('sanction_records').find((r) => r.sanctionId === req.params.id);
    if (!row) {
      res.status(404).json({ error: 'Sanction record not found.' });
      return;
    }
    const record: SanctionRecord = {
      sanctionId: row.sanctionId,
      sanctionLetterNumber: row.sanctionLetterNumber,
      version: Number(row.version) || 1,
      applicationId: row.applicationId,
      customerId: row.customerId,
      customerName: row.customerName,
      customerAddress: row.customerAddress,
      loanProduct: row.loanProduct as LoanProduct,
      sanctionedAmount: Number(row.sanctionedAmount) || 0,
      interestRate: Number(row.interestRate) || 0,
      interestType: row.interestType === 'Fixed' ? 'Fixed' : 'Floating',
      calculationMethod: row.calculationMethod === 'Flat Rate' ? 'Flat Rate' : 'Reducing Balance',
      loanTenureMonths: Number(row.loanTenureMonths) || 0,
      emiAmount: Number(row.emiAmount) || 0,
      repaymentFrequency: row.repaymentFrequency || 'Monthly',
      processingFeeAmount: Number(row.processingFeeAmount) || 0,
      sanctionDate: row.sanctionDate,
      validityDate: row.validityDate,
      validityDays: Number(row.validityDays) || 30,
      conditionsOfSanction: row.conditionsOfSanction,
      authorizedSignatoryName: row.authorizedSignatoryName,
      authorizedSignatoryTitle: row.authorizedSignatoryTitle,
      branchName: row.branchName,
      approvalReference: row.approvalReference,
      status: (row.status as SanctionRecord['status']) || 'Issued',
      issuedBy: row.issuedBy,
      createdAt: row.createdAt,
    };

    const pdfBuf = await buildSanctionLetterPdf(record, settingsStore.get());
    await writeAuditLog(req, 'DOWNLOAD_SANCTION_PDF', 'SanctionRecord', record.sanctionId, `Downloaded PDF ${record.sanctionLetterNumber}.`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${record.sanctionLetterNumber}-v${record.version}.pdf"`);
    res.send(pdfBuf);
  });

  // ---------------------------------------------------------------------------
  // Key Fact Statement (KFS) Generator & PDFKit Export
  // ---------------------------------------------------------------------------
  app.get('/api/kfs', auth.requireAuth, (_req, res) => {
    const rows = csv.readTable('kfs_records').map((r): KfsRecord => ({
      kfsId: r.kfsId,
      kfsNumber: r.kfsNumber,
      version: Number(r.version) || 1,
      applicationId: r.applicationId,
      customerId: r.customerId,
      customerName: r.customerName,
      loanProduct: r.loanProduct as LoanProduct,
      loanAmount: Number(r.loanAmount) || 0,
      loanTenureMonths: Number(r.loanTenureMonths) || 0,
      interestRate: Number(r.interestRate) || 0,
      interestType: r.interestType === 'Fixed' ? 'Fixed' : 'Floating',
      calculationMethod: r.calculationMethod === 'Flat Rate' ? 'Flat Rate' : 'Reducing Balance',
      apr: Number(r.apr) || 0,
      emiAmount: Number(r.emiAmount) || 0,
      processingFeeAmount: Number(r.processingFeeAmount) || 0,
      otherChargesAmount: Number(r.otherChargesAmount) || 0,
      otherChargesDescription: r.otherChargesDescription,
      thirdPartyChargesAmount: Number(r.thirdPartyChargesAmount) || 0,
      thirdPartyChargesDescription: r.thirdPartyChargesDescription,
      netDisbursementAmount: Number(r.netDisbursementAmount) || 0,
      totalInterestPayable: Number(r.totalInterestPayable) || 0,
      totalRepaymentAmount: Number(r.totalRepaymentAmount) || 0,
      penalChargesPolicy: r.penalChargesPolicy,
      prepaymentForeclosureTerms: r.prepaymentForeclosureTerms,
      grievanceRedressalDetails: r.grievanceRedressalDetails,
      borrowerDisclosures: r.borrowerDisclosures,
      status: (r.status as KfsRecord['status']) || 'Issued',
      issuedBy: r.issuedBy,
      createdAt: r.createdAt,
    }));
    res.json({ kfsRecords: rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  });

  app.get('/api/kfs/:id/schedule', auth.requireAuth, (req, res) => {
    const rows = csv
      .readTable('repayment_schedule')
      .filter((r) => r.kfsId === req.params.id)
      .map((r): RepaymentInstallment => ({
        scheduleId: r.scheduleId,
        kfsId: r.kfsId,
        applicationId: r.applicationId,
        installmentNumber: Number(r.installmentNumber) || 0,
        dueDate: r.dueDate,
        openingBalance: Number(r.openingBalance) || 0,
        emiAmount: Number(r.emiAmount) || 0,
        principalComponent: Number(r.principalComponent) || 0,
        interestComponent: Number(r.interestComponent) || 0,
        closingBalance: Number(r.closingBalance) || 0,
      }))
      .sort((a, b) => a.installmentNumber - b.installmentNumber);

    res.json({ schedule: rows });
  });

  app.post('/api/kfs', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const b = req.body ?? {};
      const applicationId = String(b.applicationId || '').trim();
      const customers = csv.readTable('customers').map(parseCustomerRow);
      const customerMap = new Map(customers.map((c) => [c.customerId, c]));
      const appRow = csv.readTable('loan_applications').find((a) => a.applicationId === applicationId);
      if (!appRow) throw new Error('Loan application not found.');

      const application = parseApplicationRow(appRow, customerMap);
      const customer = customerMap.get(application.customerId);
      if (!customer) throw new Error('Linked customer not found.');

      if (!['Credit Approved', 'Sanctioned', 'Disbursed'].includes(application.applicationStatus)) {
        throw new Error(
          `KFS can only be issued for Credit Approved, Sanctioned, or Disbursed applications (current status: ${application.applicationStatus}).`,
        );
      }

      const settings = settingsStore.get();
      const loanAmount = Number(b.loanAmount) || application.sanctionedLoanAmount || application.requestedLoanAmount;
      const loanTenureMonths = Number(b.loanTenureMonths) || application.loanTenureMonths;
      const interestRate = Number(b.interestRate) || application.interestRate;
      const interestType = b.interestType === 'Fixed' ? 'Fixed' : 'Floating';
      const calculationMethod =
        b.calculationMethod === 'Flat Rate' && settings.allowFlatRateCalculation ? 'Flat Rate' : 'Reducing Balance';
      const processingFeeAmount =
        b.processingFeeAmount !== undefined ? Number(b.processingFeeAmount) : application.processingFeeAmount;
      const otherChargesAmount = Number(b.otherChargesAmount || 0);
      const thirdPartyChargesAmount = Number(b.thirdPartyChargesAmount || 0);
      const startDate = String(b.startDate || application.sanctionDate || new Date().toISOString().slice(0, 10));

      const calc = calculateLoan({
        principal: loanAmount,
        annualInterestRate: interestRate,
        tenureMonths: loanTenureMonths,
        method: calculationMethod,
        processingFeeFixed: processingFeeAmount,
        otherUpfrontCharges: otherChargesAmount,
        thirdPartyCharges: thirdPartyChargesAmount,
        startDate,
      });

      const existing = csv.readTable('kfs_records');
      const priorForApp = existing.filter((r) => r.applicationId === applicationId);
      const nextVersion = priorForApp.reduce((max, r) => Math.max(max, Number(r.version) || 1), 0) + 1;

      if (priorForApp.length > 0) {
        await csv.updateWhere(
          'kfs_records',
          (r) => r.applicationId === applicationId && r.status === 'Issued',
          (r) => ({ ...r, status: 'Superseded' }),
        );
      }

      const year = new Date().getFullYear();
      const kfsId = csv.generateNextId('kfs_records', 'kfsId', 'KFS-', 4);
      const kfsNumber =
        priorForApp[0]?.kfsNumber || csv.generateNextId('kfs_records', 'kfsNumber', `KFS-${year}-`, 4);

      const record: KfsRecord = {
        kfsId,
        kfsNumber,
        version: nextVersion,
        applicationId,
        customerId: customer.customerId,
        customerName: customer.customerName,
        loanProduct: application.loanProduct,
        loanAmount,
        loanTenureMonths,
        interestRate,
        interestType,
        calculationMethod,
        apr: calc.apr,
        emiAmount: calc.emi,
        processingFeeAmount: calc.processingFee,
        otherChargesAmount: calc.otherUpfrontCharges,
        otherChargesDescription: String(b.otherChargesDescription || 'Legal & Technical Verification Charges'),
        thirdPartyChargesAmount: calc.thirdPartyCharges,
        thirdPartyChargesDescription: String(b.thirdPartyChargesDescription || 'CERSAI & Stamp/Insurance Charges'),
        netDisbursementAmount: calc.netDisbursement,
        totalInterestPayable: calc.totalInterest,
        totalRepaymentAmount: calc.totalRepayment,
        penalChargesPolicy: String(b.penalChargesPolicy || settings.defaultPenalChargesPolicy),
        prepaymentForeclosureTerms: String(b.prepaymentForeclosureTerms || settings.defaultPrepaymentTerms),
        grievanceRedressalDetails: String(
          b.grievanceRedressalDetails ||
            `${settings.grievanceOfficerName} · ${settings.grievanceOfficerContact} · ${settings.grievanceEscalationEmail}`,
        ),
        borrowerDisclosures: String(b.borrowerDisclosures || settings.defaultBorrowerDisclosures),
        status: 'Issued',
        issuedBy: req.session!.user.fullName,
        createdAt: new Date().toISOString(),
      };

      await csv.appendRow('kfs_records', record as unknown as Record<string, unknown>);

      // Save full repayment schedule to repayment_schedule.csv
      const existingSchedules = csv.readTable('repayment_schedule');
      const scheduleRows = calc.schedule.map((item) => ({
        scheduleId: `SCH-${kfsId.slice(-4)}-${String(item.installmentNumber).padStart(3, '0')}`,
        kfsId,
        applicationId,
        installmentNumber: item.installmentNumber,
        dueDate: item.dueDate,
        openingBalance: item.openingBalance,
        emiAmount: item.emiAmount,
        principalComponent: item.principalComponent,
        interestComponent: item.interestComponent,
        closingBalance: item.closingBalance,
      }));
      await csv.writeTable('repayment_schedule', [...existingSchedules, ...scheduleRows]);

      await writeAuditLog(
        req,
        'ISSUE_KFS',
        'KfsRecord',
        kfsId,
        `Issued ${kfsNumber} v${nextVersion} for ${applicationId} (APR ${calc.apr}%).`,
      );

      res.status(201).json({ kfs: record, schedule: scheduleRows });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to generate KFS.' });
    }
  });

  app.get('/api/kfs/:id/pdf', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    const r = csv.readTable('kfs_records').find((row) => row.kfsId === req.params.id);
    if (!r) {
      res.status(404).json({ error: 'KFS record not found.' });
      return;
    }

    const record: KfsRecord = {
      kfsId: r.kfsId,
      kfsNumber: r.kfsNumber,
      version: Number(r.version) || 1,
      applicationId: r.applicationId,
      customerId: r.customerId,
      customerName: r.customerName,
      loanProduct: r.loanProduct as LoanProduct,
      loanAmount: Number(r.loanAmount) || 0,
      loanTenureMonths: Number(r.loanTenureMonths) || 0,
      interestRate: Number(r.interestRate) || 0,
      interestType: r.interestType === 'Fixed' ? 'Fixed' : 'Floating',
      calculationMethod: r.calculationMethod === 'Flat Rate' ? 'Flat Rate' : 'Reducing Balance',
      apr: Number(r.apr) || 0,
      emiAmount: Number(r.emiAmount) || 0,
      processingFeeAmount: Number(r.processingFeeAmount) || 0,
      otherChargesAmount: Number(r.otherChargesAmount) || 0,
      otherChargesDescription: r.otherChargesDescription,
      thirdPartyChargesAmount: Number(r.thirdPartyChargesAmount) || 0,
      thirdPartyChargesDescription: r.thirdPartyChargesDescription,
      netDisbursementAmount: Number(r.netDisbursementAmount) || 0,
      totalInterestPayable: Number(r.totalInterestPayable) || 0,
      totalRepaymentAmount: Number(r.totalRepaymentAmount) || 0,
      penalChargesPolicy: r.penalChargesPolicy,
      prepaymentForeclosureTerms: r.prepaymentForeclosureTerms,
      grievanceRedressalDetails: r.grievanceRedressalDetails,
      borrowerDisclosures: r.borrowerDisclosures,
      status: (r.status as KfsRecord['status']) || 'Issued',
      issuedBy: r.issuedBy,
      createdAt: r.createdAt,
    };

    const schedule = csv
      .readTable('repayment_schedule')
      .filter((s) => s.kfsId === record.kfsId)
      .map((s): RepaymentInstallment => ({
        scheduleId: s.scheduleId,
        kfsId: s.kfsId,
        applicationId: s.applicationId,
        installmentNumber: Number(s.installmentNumber) || 0,
        dueDate: s.dueDate,
        openingBalance: Number(s.openingBalance) || 0,
        emiAmount: Number(s.emiAmount) || 0,
        principalComponent: Number(s.principalComponent) || 0,
        interestComponent: Number(s.interestComponent) || 0,
        closingBalance: Number(s.closingBalance) || 0,
      }))
      .sort((a, b) => a.installmentNumber - b.installmentNumber);

    const pdfBuf = await buildKfsPdf(record, schedule, settingsStore.get());
    await writeAuditLog(req, 'DOWNLOAD_KFS_PDF', 'KfsRecord', record.kfsId, `Downloaded KFS PDF ${record.kfsNumber}.`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${record.kfsNumber}-v${record.version}.pdf"`);
    res.send(pdfBuf);
  });

  // ---------------------------------------------------------------------------
  // Transactions (Disbursements / Collections Register)
  // ---------------------------------------------------------------------------
  app.get('/api/transactions', auth.requireAuth, (_req, res) => {
    const list = csv
      .readTable('transactions')
      .map(parseTransactionRow)
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate) || b.transactionId.localeCompare(a.transactionId));
    res.json({ transactions: list });
  });

  app.post('/api/transactions', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const b = req.body ?? {};
      const applicationId = String(b.applicationId || '').trim();
      const amount = Number(b.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Transaction amount must be greater than zero.');

      const customers = csv.readTable('customers').map(parseCustomerRow);
      const customerMap = new Map(customers.map((c) => [c.customerId, c]));
      const appRow = csv.readTable('loan_applications').find((a) => a.applicationId === applicationId);
      if (!appRow) throw new Error('Loan application not found.');
      const application = parseApplicationRow(appRow, customerMap);

      const year = new Date().getFullYear();
      const transactionId = csv.generateNextId('transactions', 'transactionId', `TXN-${year}-`, 4);
      const record = {
        transactionId,
        applicationId,
        customerId: application.customerId,
        customerName: application.customerName || '',
        transactionType: b.transactionType || 'EMI Collection',
        amount,
        transactionDate: String(b.transactionDate || new Date().toISOString().slice(0, 10)),
        referenceNumber: String(b.referenceNumber || `REF-${transactionId}`).trim(),
        recordedBy: req.session!.user.fullName,
        notes: String(b.notes || '').trim(),
      };
      await csv.appendRow('transactions', record);
      await writeAuditLog(req, 'RECORD_TRANSACTION', 'Transaction', transactionId, `${record.transactionType} of ${amount} for ${applicationId}.`);
      res.status(201).json({ transaction: record });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to log transaction.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Reports & CSV / PDF Export
  // ---------------------------------------------------------------------------
  const runReportQuery = (query: RequestQuery) => {
    const customers = csv.readTable('customers').map(parseCustomerRow);
    const customerMap = new Map(customers.map((c) => [c.customerId, c]));
    const applications = csv.readTable('loan_applications').map((r) => parseApplicationRow(r, customerMap));
    const transactions = csv.readTable('transactions').map(parseTransactionRow);

    return generateReportData(
      {
        reportType: String(query.reportType || 'daily_applications'),
        dateFrom: query.dateFrom ? String(query.dateFrom) : undefined,
        dateTo: query.dateTo ? String(query.dateTo) : undefined,
        product: query.product ? String(query.product) : undefined,
        status: query.status ? String(query.status) : undefined,
        officer: query.officer ? String(query.officer) : undefined,
        branch: query.branch ? String(query.branch) : undefined,
      },
      applications,
      transactions,
    );
  };

  type RequestQuery = Record<string, unknown>;

  app.get('/api/reports/query', auth.requireAuth, (req, res) => {
    const report = runReportQuery(req.query as RequestQuery);
    res.json(report);
  });

  app.get('/api/reports/export/csv', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    const report = runReportQuery(req.query as RequestQuery);
    const csvText = `\uFEFF${serializeCsv(report.columns, report.rows, { preventFormulaInjection: true })}`;
    const safeFileName = report.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    await writeAuditLog(req, 'EXPORT_REPORT_CSV', 'Report', safeFileName, `Exported ${report.rows.length} rows (${report.subtitle}).`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csvText);
  });

  app.get('/api/reports/export/pdf', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    const report = runReportQuery(req.query as RequestQuery);
    const pdfBuf = await buildReportSummaryPdf({
      title: report.title,
      subtitle: report.subtitle,
      generatedBy: req.session!.user.fullName,
      settings: settingsStore.get(),
      summaryMetrics: report.summaryMetrics,
      columns: report.columns,
      rows: report.rows,
    });
    const safeFileName = report.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    await writeAuditLog(req, 'EXPORT_REPORT_PDF', 'Report', safeFileName, `Exported PDF summary (${report.rows.length} rows).`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}_${new Date().toISOString().slice(0, 10)}.pdf"`);
    res.send(pdfBuf);
  });

  // ---------------------------------------------------------------------------
  // User Management & Audit Logs (RBAC Protected)
  // ---------------------------------------------------------------------------
  app.get('/api/users', auth.requireAuth, auth.requireAdmin, (_req, res) => {
    const users = csv.readTable('users').map(toPublicStaffUser);
    res.json({ users });
  });

  app.post('/api/users', auth.requireAuth, auth.requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { username, fullName, email, role, branchName, password } = req.body ?? {};
      const cleanUser = String(username || '').trim().toLowerCase();
      const cleanName = String(fullName || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPassword = String(password || '');

      if (!/^[a-z0-9._-]{3,32}$/.test(cleanUser)) {
        throw new Error('Username must be 3–32 characters (letters, numbers, dot, underscore, hyphen).');
      }
      if (cleanName.length < 2) throw new Error('Full name is required.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Valid email address is required.');
      if (cleanPassword.length < 8) throw new Error('Password must be at least 8 characters.');

      const existing = csv.readTable('users');
      if (existing.some((u) => u.username.toLowerCase() === cleanUser || u.email.toLowerCase() === cleanEmail)) {
        throw new Error('Username or email is already registered.');
      }

      const { salt, hash } = hashPassword(cleanPassword);
      const userId = csv.generateNextId('users', 'userId', 'USR-', 4);
      const record = {
        userId,
        username: cleanUser,
        fullName: cleanName,
        email: cleanEmail,
        role: role === 'Admin' ? 'Admin' : 'Loan Officer',
        branchName: String(branchName || settingsStore.get().branchName).trim(),
        status: 'Active',
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: new Date().toISOString(),
        lastLoginAt: '',
      };

      await csv.appendRow('users', record);
      await writeAuditLog(req, 'CREATE_USER', 'User', userId, `Created ${record.role} account for ${cleanUser}.`);
      res.status(201).json({ user: toPublicStaffUser(record) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create user.' });
    }
  });

  app.put('/api/users/:id', auth.requireAuth, auth.requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id);
      const { role, branchName, status, newPassword, fullName } = req.body ?? {};
      if (id === req.session!.user.userId && status === 'Disabled') {
        throw new Error('You cannot disable your own active administrator account.');
      }

      let updatedUser = null as ReturnType<typeof toPublicStaffUser> | null;
      const count = await csv.updateWhere(
        'users',
        (r) => r.userId === id,
        (r) => {
          let passwordSalt = r.passwordSalt;
          let passwordHash = r.passwordHash;
          if (newPassword && String(newPassword).length > 0) {
            if (String(newPassword).length < 8) {
              throw new Error('New password must be at least 8 characters.');
            }
            const hashed = hashPassword(String(newPassword));
            passwordSalt = hashed.salt;
            passwordHash = hashed.hash;
          }
          const next = {
            ...r,
            fullName: fullName ? String(fullName).trim() : r.fullName,
            role: role === 'Admin' || role === 'Loan Officer' ? role : r.role,
            branchName: branchName ? String(branchName).trim() : r.branchName,
            status: status === 'Disabled' || status === 'Active' ? status : r.status,
            passwordSalt,
            passwordHash,
          };
          updatedUser = toPublicStaffUser(next);
          return next;
        },
      );

      if (count === 0 || !updatedUser) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      if (status === 'Disabled') {
        auth.revokeUserSessions(id);
      }

      await writeAuditLog(req, 'UPDATE_USER', 'User', id, `Updated user role/status (${updatedUser.role}, ${updatedUser.status}).`);
      res.json({ user: updatedUser });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update user.' });
    }
  });

  app.get('/api/audit-logs', auth.requireAuth, (req: AuthenticatedRequest, res) => {
    const all = csv.readTable('audit_logs');
    const filtered =
      req.session!.user.role === 'Admin'
        ? all
        : all.filter((entry) => entry.userId === req.session!.user.userId);
    res.json({
      auditLogs: filtered.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 200),
    });
  });

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  app.get('/api/settings', auth.requireAuth, (_req, res) => {
    res.json({ settings: settingsStore.get() });
  });

  app.put('/api/settings', auth.requireAuth, auth.requireAdmin, async (req: AuthenticatedRequest, res) => {
    const updated = settingsStore.update(req.body ?? {});
    await writeAuditLog(req, 'UPDATE_SETTINGS', 'Settings', 'OFFICE_SETTINGS', 'Updated institution, template, or calculation settings.');
    res.json({ settings: updated });
  });

  // ---------------------------------------------------------------------------
  // Backup & Restore (Local CSV Snapshots)
  // ---------------------------------------------------------------------------
  app.get('/api/backups/status', auth.requireAuth, (_req, res) => {
    res.json({
      tables: csv.getTableHealth(),
      backups: csv.listBackups(),
    });
  });

  app.post('/api/backups/create', auth.requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const reason = String(req.body?.reason || 'Manual office backup snapshot').trim();
      const backup = await csv.createBackup(reason, req.session!.user.username);
      await writeAuditLog(req, 'CREATE_BACKUP', 'Backup', backup.backupId, reason);
      res.status(201).json({ backup, backups: csv.listBackups() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Backup creation failed.' });
    }
  });

  app.post('/api/backups/restore', auth.requireAuth, auth.requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const backupId = String(req.body?.backupId || '').trim();
      const safetyBackup = await csv.restoreBackup(backupId, req.session!.user.username);
      await writeAuditLog(
        req,
        'RESTORE_BACKUP',
        'Backup',
        backupId,
        `Restored CSV database from ${backupId}. Safety snapshot created: ${safetyBackup.backupId}.`,
      );
      res.json({
        ok: true,
        safetyBackup,
        tables: csv.getTableHealth(),
        backups: csv.listBackups(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.get('/api/backups/download/:table', auth.requireAuth, auth.requireAdmin, async (req: AuthenticatedRequest, res) => {
    const table = String(req.params.table) as CsvTableName;
    if (!(table in CSV_SCHEMAS)) {
      res.status(404).json({ error: 'Unknown CSV table.' });
      return;
    }
    const exclude = table === 'users' ? ['passwordSalt', 'passwordHash'] : [];
    const content = csv.exportTableCsv(table, exclude);
    await writeAuditLog(req, 'EXPORT_TABLE_CSV', 'Backup', table, `Downloaded ${table}.csv.`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${table}_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(content);
  });

  // ---------------------------------------------------------------------------
  // Frontend Serving (Vite Dev Middleware or Static Production Build)
  // ---------------------------------------------------------------------------
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Lending Office server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
