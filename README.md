# Meridian Lending Office — Lending Office Management System

An internal, desktop-friendly Lending Office Management System for **Home Loan (HL)**, **Loan Against Property (LAP)**, **Salary LAP**, and **Business LAP** operations, built with Node.js, Express.js, local CSV file storage, Chart.js analytics, and PDFKit document generation.

> **Internal Use & Compliance Notice**: This application is an internal office management tool. It does not process online payments, transfer funds, independently approve loans, or replace the lender's authorized credit approval and regulatory compliance processes.

---

## 1. Project Folder Structure

```text
.
├── data/                         # Protected local CSV storage (blocked from public HTTP)
│   ├── customers.csv
│   ├── loan_applications.csv
│   ├── document_checklist.csv
│   ├── sanction_records.csv
│   ├── kfs_records.csv
│   ├── repayment_schedule.csv
│   ├── transactions.csv
│   ├── users.csv
│   ├── audit_logs.csv
│   ├── settings.json
│   └── backups/                  # Timestamped CSV backup snapshots
├── server/
│   └── lib/
│       ├── analyticsAndReports.ts # Live KPI & Daily/Monthly/Yearly report engine
│       ├── auth.ts                # Scrypt password hashing, session TTL, RBAC
│       ├── csvEngine.ts           # RFC 4180 CSV parser, atomic writes, formula sanitization
│       ├── csvEngine.test.ts      # Unit tests for CSV engine & backups
│       ├── loanCalculator.ts      # Reducing balance, Flat rate, IRR-based APR, LTV, FOIR
│       ├── loanCalculator.test.ts # Unit tests for financial calculations
│       ├── pdfGenerator.ts        # PDFKit generators for Sanction Letters, KFS, Reports
│       ├── seedData.ts            # First-run non-destructive sample office data
│       └── settingsStore.ts       # Institution, branch & template configuration
├── src/
│   ├── components/                # Modular React UI for all 10 navigation modules
│   ├── lib/                       # In-memory Bearer API client & currency formatters
│   ├── types/lending.ts           # Shared TypeScript domain interfaces
│   ├── App.tsx                    # Main workspace shell & inactivity auto-logout
│   └── index.css                  # Typography, tabular-nums, and print styles
├── server.ts                      # Express.js API + Vite SPA server (port 3000)
├── .env.example                   # Environment variable template
└── package.json
```

---

## 2. CSV Storage Schemas

All 9 CSV files under `data/` are created automatically on startup with RFC 4180 escaping and atomic temporary-file writes:

1. `customers.csv` — `customerId, customerName, mobileNumber, emailAddress, residentialAddress, dateOfBirth, panNumber, aadhaarVerificationStatus, aadhaarReferenceId, occupation, monthlyIncome, employerOrBusinessName, customerType, assignedSalesOfficer, createdDate` (raw 12-digit Aadhaar numbers are rejected)
2. `loan_applications.csv` — `applicationId, customerId, loanProduct, requestedLoanAmount, sanctionedLoanAmount, disbursedLoanAmount, interestRate, interestType, calculationMethod, loanTenureMonths, applicationDate, sanctionDate, disbursementDate, processingFeePercent, processingFeeAmount, propertyValue, ltvRatio, monthlyIncome, existingObligations, salesOfficerName, branchName, applicationStatus, remarks`
3. `document_checklist.csv` — `checklistId, applicationId, documentName, status, referenceNote, verifiedBy, updatedDate`
4. `sanction_records.csv` — Versioned, immutable issued sanction letters (`sanctionId, sanctionLetterNumber, version, ...`)
5. `kfs_records.csv` — Versioned Key Fact Statements (`kfsId, kfsNumber, version, apr, emiAmount, netDisbursementAmount, ...`)
6. `repayment_schedule.csv` — Monthly amortization rows linked by `kfsId` and `applicationId`
7. `transactions.csv` — Disbursement, processing fee, EMI collection, and prepayment entries
8. `users.csv` — Staff accounts storing random salt + scrypt password hashes (`passwordSalt`, `passwordHash` are never returned by API or table exports)
9. `audit_logs.csv` — Immutable operational audit trail for logins, mutations, issuances, exports, and backups

---

## 3. Financial Calculation Formulas

- **Reducing Balance EMI**:
  $$EMI = P \cdot r \cdot \frac{(1 + r)^n}{(1 + r)^n - 1}, \quad r = \frac{R}{12 \times 100}$$
- **Flat Interest Rate**:
  $$\text{Total Interest} = P \cdot \frac{R}{100} \cdot \frac{n}{12}, \quad EMI = \frac{P + \text{Total Interest}}{n}$$
- **Net Disbursement**:
  $$\text{Net Disbursement} = P - (\text{Processing Fee} + \text{Other Upfront Charges} + \text{Third-Party Charges})$$
- **Annual Percentage Rate (APR — IRR Basis)**:
  Solved numerically via Newton-Raphson Internal Rate of Return (IRR):
  $$\sum_{t=1}^{n} \frac{EMI_t}{(1 + i)^t} = \text{Net Disbursement}, \quad APR = i \times 12 \times 100$$
- **LTV (%)**: $(\text{Loan Amount} / \text{Property Value}) \times 100$
- **FOIR (%)**: $((\text{EMI} + \text{Existing Obligations}) / \text{Monthly Income}) \times 100$

---

## 4. Setup, Testing & Deployment (Windows & Linux)

```bash
# 1. Install dependencies
npm install

# 2. Configure optional environment variables (copy .env.example to .env)
cp .env.example .env

# 3. Run unit tests (Loan Calculation Engine & CSV Storage Engine)
npm test

# 4. Run locally in development (port 3000)
npm run dev

# 5. Build & run for local office production deployment
npm run build
NODE_ENV=production npm start
```

### Backup & Recovery
- Navigate to **Backup & Restore** to create timestamped snapshots in `data/backups/`.
- Restoring any snapshot requires Administrator privileges plus typed `RESTORE` confirmation and automatically saves a pre-restore safety backup before replacing CSV files.
