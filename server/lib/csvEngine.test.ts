import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  CsvStorageEngine,
  parseCsv,
  sanitizeForCsvExport,
  serializeCsv,
} from './csvEngine';

test('RFC 4180 CSV parser handles commas, escaped quotes, and embedded newlines', () => {
  const input = 'id,name,address\r\n1,"Sharma, Priya","Line 1\n""Tower B"", Mumbai"\r\n';
  const rows = parseCsv(input);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], ['id', 'name', 'address']);
  assert.deepEqual(rows[1], ['1', 'Sharma, Priya', 'Line 1\n"Tower B", Mumbai']);
});

test('CSV export neutralizes formula injection while preserving pure numeric values', () => {
  assert.equal(sanitizeForCsvExport('=CMD|" /C calc"!A0'), "'=CMD|\" /C calc\"!A0");
  assert.equal(sanitizeForCsvExport('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(sanitizeForCsvExport('@IMPORT'), "'@IMPORT");
  assert.equal(sanitizeForCsvExport('-2+3'), "'-2+3");
  assert.equal(sanitizeForCsvExport('-1250.50'), '-1250.50');
  assert.equal(sanitizeForCsvExport('Normal Text'), 'Normal Text');

  const csvOut = serializeCsv(
    ['name', 'formula'],
    [{ name: 'Test, User', formula: '=HYPERLINK("http://evil")' }],
    { preventFormulaInjection: true },
  );
  assert.ok(csvOut.includes(`"'=HYPERLINK(""http://evil"")"`));
});

test('CsvStorageEngine creates all 9 CSV files, supports CRUD, IDs, and backup/restore', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lending-csv-test-'));
  try {
    const engine = new CsvStorageEngine(tmpDir);
    const health = engine.getTableHealth();
    assert.equal(health.length, 9);

    const id1 = engine.generateNextId('customers', 'customerId', 'CUST-2026-', 4);
    assert.equal(id1, 'CUST-2026-0001');

    await engine.appendRow('customers', {
      customerId: id1,
      customerName: 'Asha Rao',
      mobileNumber: '9876543210',
      emailAddress: 'asha@example.com',
      residentialAddress: '12, MG Road, Pune',
      dateOfBirth: '1985-04-12',
      panNumber: 'ABCPR1234K',
      aadhaarVerificationStatus: 'Verified',
      aadhaarReferenceId: 'UID-VER-1001',
      occupation: 'Engineer',
      monthlyIncome: 150000,
      employerOrBusinessName: 'Apex Systems',
      customerType: 'Salaried',
      assignedSalesOfficer: 'Priya Nair',
      createdDate: '2026-05-01',
    });

    const id2 = engine.generateNextId('customers', 'customerId', 'CUST-2026-', 4);
    assert.equal(id2, 'CUST-2026-0002');

    const backup = await engine.createBackup('Unit test snapshot', 'tester');
    assert.equal(engine.listBackups().length, 1);

    await engine.updateWhere(
      'customers',
      (r) => r.customerId === id1,
      (r) => ({ ...r, customerName: 'Asha Rao Modified' }),
    );
    assert.equal(engine.readTable('customers')[0].customerName, 'Asha Rao Modified');

    await engine.restoreBackup(backup.backupId, 'tester');
    assert.equal(engine.readTable('customers')[0].customerName, 'Asha Rao');

    // Path traversal rejection
    await assert.rejects(() => engine.restoreBackup('../outside', 'tester'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
