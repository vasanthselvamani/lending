import fs from 'fs';
import path from 'path';
import type { BackupMetadata, CsvTableHealth } from '../../src/types/lending';

export type CsvTableName =
  | 'customers'
  | 'loan_applications'
  | 'document_checklist'
  | 'sanction_records'
  | 'kfs_records'
  | 'repayment_schedule'
  | 'transactions'
  | 'users'
  | 'audit_logs';

export const CSV_SCHEMAS: Record<CsvTableName, string[]> = {
  customers: [
    'customerId',
    'customerName',
    'mobileNumber',
    'emailAddress',
    'residentialAddress',
    'dateOfBirth',
    'panNumber',
    'aadhaarVerificationStatus',
    'aadhaarReferenceId',
    'occupation',
    'monthlyIncome',
    'employerOrBusinessName',
    'customerType',
    'assignedSalesOfficer',
    'createdDate',
  ],
  loan_applications: [
    'applicationId',
    'customerId',
    'loanProduct',
    'requestedLoanAmount',
    'sanctionedLoanAmount',
    'disbursedLoanAmount',
    'interestRate',
    'interestType',
    'calculationMethod',
    'loanTenureMonths',
    'applicationDate',
    'sanctionDate',
    'disbursementDate',
    'processingFeePercent',
    'processingFeeAmount',
    'propertyValue',
    'ltvRatio',
    'monthlyIncome',
    'existingObligations',
    'salesOfficerName',
    'branchName',
    'applicationStatus',
    'remarks',
  ],
  document_checklist: [
    'checklistId',
    'applicationId',
    'documentName',
    'status',
    'referenceNote',
    'verifiedBy',
    'updatedDate',
  ],
  sanction_records: [
    'sanctionId',
    'sanctionLetterNumber',
    'version',
    'applicationId',
    'customerId',
    'customerName',
    'customerAddress',
    'loanProduct',
    'sanctionedAmount',
    'interestRate',
    'interestType',
    'calculationMethod',
    'loanTenureMonths',
    'emiAmount',
    'repaymentFrequency',
    'processingFeeAmount',
    'sanctionDate',
    'validityDate',
    'validityDays',
    'conditionsOfSanction',
    'authorizedSignatoryName',
    'authorizedSignatoryTitle',
    'branchName',
    'approvalReference',
    'status',
    'issuedBy',
    'createdAt',
  ],
  kfs_records: [
    'kfsId',
    'kfsNumber',
    'version',
    'applicationId',
    'customerId',
    'customerName',
    'loanProduct',
    'loanAmount',
    'loanTenureMonths',
    'interestRate',
    'interestType',
    'calculationMethod',
    'apr',
    'emiAmount',
    'processingFeeAmount',
    'otherChargesAmount',
    'otherChargesDescription',
    'thirdPartyChargesAmount',
    'thirdPartyChargesDescription',
    'netDisbursementAmount',
    'totalInterestPayable',
    'totalRepaymentAmount',
    'penalChargesPolicy',
    'prepaymentForeclosureTerms',
    'grievanceRedressalDetails',
    'borrowerDisclosures',
    'status',
    'issuedBy',
    'createdAt',
  ],
  repayment_schedule: [
    'scheduleId',
    'kfsId',
    'applicationId',
    'installmentNumber',
    'dueDate',
    'openingBalance',
    'emiAmount',
    'principalComponent',
    'interestComponent',
    'closingBalance',
  ],
  transactions: [
    'transactionId',
    'applicationId',
    'customerId',
    'customerName',
    'transactionType',
    'amount',
    'transactionDate',
    'referenceNumber',
    'recordedBy',
    'notes',
  ],
  users: [
    'userId',
    'username',
    'fullName',
    'email',
    'role',
    'branchName',
    'status',
    'passwordSalt',
    'passwordHash',
    'createdAt',
    'lastLoginAt',
  ],
  audit_logs: [
    'logId',
    'timestamp',
    'userId',
    'username',
    'role',
    'action',
    'entityType',
    'entityId',
    'details',
  ],
};

const FORMULA_TRIGGER_REGEX = /^[=+\-@\t\r]/;
const SAFE_NUMBER_REGEX = /^-?\d+(\.\d+)?$/;

/**
 * Neutralizes CSV formula injection for spreadsheet exports (Excel / LibreOffice / Google Sheets).
 * Preserves pure numeric strings (like -1200.50) while prefixing any formula trigger with a single quote.
 */
export function sanitizeForCsvExport(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (!str) return '';
  if (SAFE_NUMBER_REGEX.test(str)) {
    return str;
  }
  const trimmedLeading = str.replace(/^\s+/, '');
  if (FORMULA_TRIGGER_REGEX.test(str) || FORMULA_TRIGGER_REGEX.test(trimmedLeading)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Escapes a single CSV field according to RFC 4180.
 */
export function escapeCsvField(value: unknown, preventFormulaInjection = false): string {
  const raw = preventFormulaInjection
    ? sanitizeForCsvExport(value)
    : value === null || value === undefined
      ? ''
      : String(value);
  if (raw.includes(',') || raw.includes('"') || raw.includes('\n') || raw.includes('\r')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/**
 * RFC 4180 compliant CSV parser supporting quoted fields, embedded commas, escaped quotes, and newlines.
 */
export function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  const cleaned = content.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return rows;

  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

export function serializeCsv(
  headers: string[],
  rows: Array<Record<string, unknown>>,
  options?: { preventFormulaInjection?: boolean },
): string {
  const prevent = options?.preventFormulaInjection ?? false;
  const lines: string[] = [headers.map((h) => escapeCsvField(h, false)).join(',')];
  for (const row of rows) {
    const line = headers.map((header) => escapeCsvField(row[header], prevent)).join(',');
    lines.push(line);
  }
  return `${lines.join('\r\n')}\r\n`;
}

export class CsvStorageEngine {
  public readonly dataDir: string;
  public readonly backupsDir: string;
  private readonly writeLocks = new Map<string, Promise<void>>();

  constructor(baseDir: string) {
    this.dataDir = path.resolve(baseDir);
    this.backupsDir = path.resolve(this.dataDir, 'backups');
    this.ensureStorageStructure();
  }

  public ensureStorageStructure(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.backupsDir, { recursive: true });

    (Object.keys(CSV_SCHEMAS) as CsvTableName[]).forEach((table) => {
      const filePath = this.getTablePath(table);
      if (!fs.existsSync(filePath)) {
        const headerLine = `${CSV_SCHEMAS[table].join(',')}\r\n`;
        fs.writeFileSync(filePath, headerLine, { encoding: 'utf8' });
      }
    });
  }

  public getTablePath(table: CsvTableName): string {
    const filePath = path.resolve(this.dataDir, `${table}.csv`);
    if (!filePath.startsWith(this.dataDir + path.sep)) {
      throw new Error('Invalid CSV table path.');
    }
    return filePath;
  }

  private async withLock<T>(lockKey: string, task: () => Promise<T> | T): Promise<T> {
    const previous = this.writeLocks.get(lockKey) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current);
    this.writeLocks.set(lockKey, chained);

    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.writeLocks.get(lockKey) === chained) {
        this.writeLocks.delete(lockKey);
      }
    }
  }

  public readTable(table: CsvTableName): Array<Record<string, string>> {
    this.ensureStorageStructure();
    const filePath = this.getTablePath(table);
    const raw = fs.readFileSync(filePath, { encoding: 'utf8' });
    const parsed = parseCsv(raw);
    if (parsed.length <= 1) return [];

    const headers = parsed[0];
    const records: Array<Record<string, string>> = [];

    for (let i = 1; i < parsed.length; i += 1) {
      const cols = parsed[i];
      if (cols.every((c) => c.trim() === '')) continue;
      const obj: Record<string, string> = {};
      for (let c = 0; c < headers.length; c += 1) {
        obj[headers[c]] = cols[c] ?? '';
      }
      records.push(obj);
    }

    return records;
  }

  public async writeTable(
    table: CsvTableName,
    rows: Array<Record<string, unknown>>,
  ): Promise<void> {
    await this.withLock(table, () => {
      this.ensureStorageStructure();
      const filePath = this.getTablePath(table);
      const headers = CSV_SCHEMAS[table];
      const csvContent = serializeCsv(headers, rows, { preventFormulaInjection: false });
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, csvContent, { encoding: 'utf8' });
      fs.renameSync(tmpPath, filePath);
    });
  }

  public async appendRow(
    table: CsvTableName,
    row: Record<string, unknown>,
  ): Promise<void> {
    await this.withLock(table, () => {
      const existing = this.readTable(table);
      const headers = CSV_SCHEMAS[table];
      const nextRows = [...existing, row];
      const filePath = this.getTablePath(table);
      const csvContent = serializeCsv(headers, nextRows, { preventFormulaInjection: false });
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, csvContent, { encoding: 'utf8' });
      fs.renameSync(tmpPath, filePath);
    });
  }

  public async updateWhere(
    table: CsvTableName,
    predicate: (row: Record<string, string>) => boolean,
    updater: (row: Record<string, string>) => Record<string, unknown>,
  ): Promise<number> {
    return this.withLock(table, () => {
      const existing = this.readTable(table);
      let updatedCount = 0;
      const nextRows = existing.map((row) => {
        if (predicate(row)) {
          updatedCount += 1;
          return updater(row);
        }
        return row;
      });
      if (updatedCount > 0) {
        const headers = CSV_SCHEMAS[table];
        const filePath = this.getTablePath(table);
        const csvContent = serializeCsv(headers, nextRows, { preventFormulaInjection: false });
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmpPath, csvContent, { encoding: 'utf8' });
        fs.renameSync(tmpPath, filePath);
      }
      return updatedCount;
    });
  }

  public async deleteWhere(
    table: CsvTableName,
    predicate: (row: Record<string, string>) => boolean,
  ): Promise<number> {
    return this.withLock(table, () => {
      const existing = this.readTable(table);
      const nextRows = existing.filter((row) => !predicate(row));
      const deletedCount = existing.length - nextRows.length;
      if (deletedCount > 0) {
        const headers = CSV_SCHEMAS[table];
        const filePath = this.getTablePath(table);
        const csvContent = serializeCsv(headers, nextRows, { preventFormulaInjection: false });
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmpPath, csvContent, { encoding: 'utf8' });
        fs.renameSync(tmpPath, filePath);
      }
      return deletedCount;
    });
  }

  public generateNextId(
    table: CsvTableName,
    idField: string,
    prefix: string,
    padLength = 4,
  ): string {
    const rows = this.readTable(table);
    let maxNum = 0;
    const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`^${escapedPrefix}(\\d+)$`);

    for (const row of rows) {
      const val = row[idField] || '';
      const match = val.match(regex);
      if (match) {
        const parsed = parseInt(match[1], 10);
        if (parsed > maxNum) maxNum = parsed;
      }
    }

    return `${prefix}${String(maxNum + 1).padStart(padLength, '0')}`;
  }

  public exportTableCsv(table: CsvTableName, excludeColumns: string[] = []): string {
    const headers = CSV_SCHEMAS[table].filter((h) => !excludeColumns.includes(h));
    const rows = this.readTable(table);
    return `\uFEFF${serializeCsv(headers, rows, { preventFormulaInjection: true })}`;
  }

  public getTableHealth(): CsvTableHealth[] {
    this.ensureStorageStructure();
    return (Object.keys(CSV_SCHEMAS) as CsvTableName[]).map((table) => {
      const filePath = this.getTablePath(table);
      const stat = fs.statSync(filePath);
      const rows = this.readTable(table);
      return {
        tableName: table,
        fileName: `${table}.csv`,
        rowCount: rows.length,
        sizeBytes: stat.size,
        lastModified: stat.mtime.toISOString(),
      };
    });
  }

  public async createBackup(reason: string, createdBy: string): Promise<BackupMetadata> {
    return this.withLock('__backup__', () => {
      this.ensureStorageStructure();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupId = `backup_${stamp}`;
      const targetDir = path.resolve(this.backupsDir, backupId);
      if (!targetDir.startsWith(this.backupsDir + path.sep)) {
        throw new Error('Invalid backup directory.');
      }

      fs.mkdirSync(targetDir, { recursive: true });
      let totalSizeBytes = 0;
      let fileCount = 0;

      for (const table of Object.keys(CSV_SCHEMAS) as CsvTableName[]) {
        const src = this.getTablePath(table);
        const dest = path.resolve(targetDir, `${table}.csv`);
        fs.copyFileSync(src, dest);
        totalSizeBytes += fs.statSync(dest).size;
        fileCount += 1;
      }

      const settingsFile = path.resolve(this.dataDir, 'settings.json');
      if (fs.existsSync(settingsFile)) {
        const destSettings = path.resolve(targetDir, 'settings.json');
        fs.copyFileSync(settingsFile, destSettings);
        totalSizeBytes += fs.statSync(destSettings).size;
        fileCount += 1;
      }

      const meta: BackupMetadata = {
        backupId,
        createdAt: new Date().toISOString(),
        reason,
        createdBy,
        fileCount,
        totalSizeBytes,
      };
      fs.writeFileSync(
        path.resolve(targetDir, 'manifest.json'),
        JSON.stringify(meta, null, 2),
        { encoding: 'utf8' },
      );

      // Keep latest 30 backups to prevent unbounded disk growth
      const allBackups = this.listBackups();
      if (allBackups.length > 30) {
        const toPrune = allBackups.slice(30);
        for (const old of toPrune) {
          const oldDir = path.resolve(this.backupsDir, old.backupId);
          if (oldDir.startsWith(this.backupsDir + path.sep)) {
            fs.rmSync(oldDir, { recursive: true, force: true });
          }
        }
      }

      return meta;
    });
  }

  public listBackups(): BackupMetadata[] {
    this.ensureStorageStructure();
    const entries = fs.readdirSync(this.backupsDir, { withFileTypes: true });
    const list: BackupMetadata[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!/^[a-zA-Z0-9_-]+$/.test(entry.name)) continue;
      const manifestPath = path.resolve(this.backupsDir, entry.name, 'manifest.json');
      if (!manifestPath.startsWith(this.backupsDir + path.sep)) continue;
      if (fs.existsSync(manifestPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupMetadata;
          list.push(parsed);
        } catch {
          // Skip malformed manifest
        }
      }
    }

    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public async restoreBackup(backupId: string, restoredBy: string): Promise<BackupMetadata> {
    if (!/^[a-zA-Z0-9_-]+$/.test(backupId)) {
      throw new Error('Invalid backup identifier.');
    }
    const sourceDir = path.resolve(this.backupsDir, backupId);
    if (!sourceDir.startsWith(this.backupsDir + path.sep) || !fs.existsSync(sourceDir)) {
      throw new Error('Backup snapshot not found.');
    }

    // Create automatic pre-restore safety snapshot first
    const safetyBackup = await this.createBackup(`Auto safety snapshot before restoring ${backupId}`, restoredBy);

    await this.withLock('__backup__', () => {
      for (const table of Object.keys(CSV_SCHEMAS) as CsvTableName[]) {
        const src = path.resolve(sourceDir, `${table}.csv`);
        const dest = this.getTablePath(table);
        if (fs.existsSync(src)) {
          const tmp = `${dest}.restore.${Date.now()}.tmp`;
          fs.copyFileSync(src, tmp);
          fs.renameSync(tmp, dest);
        }
      }
      const srcSettings = path.resolve(sourceDir, 'settings.json');
      const destSettings = path.resolve(this.dataDir, 'settings.json');
      if (fs.existsSync(srcSettings)) {
        const tmp = `${destSettings}.restore.${Date.now()}.tmp`;
        fs.copyFileSync(srcSettings, tmp);
        fs.renameSync(tmp, destSettings);
      }
    });

    return safetyBackup;
  }
}
