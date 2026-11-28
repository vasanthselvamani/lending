import React, { useEffect, useState } from 'react';
import { Download, FileText, Plus, X } from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import {
  APPLICATION_STATUSES,
  LOAN_PRODUCTS,
  type LoanApplication,
  type OfficeSettings,
} from '../types/lending';

interface ReportResponse {
  title: string;
  subtitle: string;
  columns: string[];
  rows: Array<Record<string, string | number>>;
  summaryMetrics: Array<{ label: string; value: string }>;
}

interface ReportsViewProps {
  settings: OfficeSettings;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onUnauthorized: () => void;
}

const REPORT_TYPES = [
  { group: 'Daily', id: 'daily_applications', label: 'Daily Loan Applications' },
  { group: 'Daily', id: 'daily_sanctions', label: 'Daily Sanctions' },
  { group: 'Daily', id: 'daily_disbursements', label: 'Daily Disbursements' },
  { group: 'Daily', id: 'daily_collections', label: 'Collections & Transactions' },
  { group: 'Monthly', id: 'monthly_applications', label: 'Monthly Applications' },
  { group: 'Monthly', id: 'monthly_sanctions', label: 'Monthly Sanctions' },
  { group: 'Monthly', id: 'monthly_disbursements', label: 'Monthly Disbursements' },
  { group: 'Monthly', id: 'monthly_officer_performance', label: 'Sales Officer Performance' },
  { group: 'Yearly', id: 'yearly_applications', label: 'Annual Applications' },
  { group: 'Yearly', id: 'yearly_sanctions', label: 'Annual Sanctions' },
  { group: 'Yearly', id: 'yearly_disbursements', label: 'Annual Disbursements' },
  { group: 'Yearly', id: 'yearly_business_performance', label: 'Annual Business Summary' },
];

export const ReportsView: React.FC<ReportsViewProps> = ({
  settings,
  onNotify,
  onUnauthorized,
}) => {
  const [periodGroup, setPeriodGroup] = useState<'Daily' | 'Monthly' | 'Yearly' | 'Custom'>('Monthly');
  const [reportType, setReportType] = useState('monthly_applications');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [product, setProduct] = useState('All');
  const [status, setStatus] = useState('All');
  const [officer, setOfficer] = useState('All');
  const [branch, setBranch] = useState('All');

  const [applications, setApplications] = useState<LoanApplication[]>([]);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [txnModalOpen, setTxnModalOpen] = useState(false);
  const [txnForm, setTxnForm] = useState({
    applicationId: '',
    transactionType: 'EMI Collection',
    amount: '',
    transactionDate: new Date().toISOString().slice(0, 10),
    referenceNumber: '',
    notes: '',
  });
  const [savingTxn, setSavingTxn] = useState(false);

  useEffect(() => {
    void apiRequest<{ applications: LoanApplication[] }>('/api/applications', { onUnauthorized })
      .then((res) => {
        setApplications(res.applications);
        if (res.applications.length > 0) {
          setTxnForm((prev) => ({ ...prev, applicationId: res.applications[0].applicationId }));
        }
      })
      .catch(() => {});
  }, []);

  const applyPresetRange = (group: 'Daily' | 'Monthly' | 'Yearly' | 'Custom') => {
    setPeriodGroup(group);
    const today = new Date().toISOString().slice(0, 10);
    if (group === 'Daily') {
      setDateFrom(today);
      setDateTo(today);
      setReportType('daily_applications');
    } else if (group === 'Monthly') {
      setDateFrom(`${today.slice(0, 7)}-01`);
      setDateTo(today);
      setReportType('monthly_applications');
    } else if (group === 'Yearly') {
      setDateFrom(`${today.slice(0, 4)}-01-01`);
      setDateTo(`${today.slice(0, 4)}-12-31`);
      setReportType('yearly_business_performance');
    } else {
      setDateFrom('');
      setDateTo('');
    }
  };

  const buildQueryString = () => {
    const qs = new URLSearchParams({ reportType });
    if (dateFrom) qs.set('dateFrom', dateFrom);
    if (dateTo) qs.set('dateTo', dateTo);
    if (product !== 'All') qs.set('product', product);
    if (status !== 'All') qs.set('status', status);
    if (officer !== 'All') qs.set('officer', officer);
    if (branch !== 'All') qs.set('branch', branch);
    return qs.toString();
  };

  const loadReport = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ReportResponse>(`/api/reports/query?${buildQueryString()}`, {
        onUnauthorized,
      });
      setReport(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReport();
  }, [reportType, dateFrom, dateTo, product, status, officer, branch]);

  const officers = Array.from(new Set(applications.map((a) => a.salesOfficerName).filter(Boolean))).sort();
  const branches = Array.from(new Set(applications.map((a) => a.branchName).filter(Boolean))).sort();

  const handleExportCsv = async () => {
    try {
      await downloadAuthenticatedFile(`/api/reports/export/csv?${buildQueryString()}`, `${reportType}.csv`);
      onNotify('success', 'CSV report downloaded (UTF-8, formula-injection protected).');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'CSV export failed.');
    }
  };

  const handleExportPdf = async () => {
    try {
      await downloadAuthenticatedFile(`/api/reports/export/pdf?${buildQueryString()}`, `${reportType}.pdf`);
      onNotify('success', 'PDF report summary downloaded.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'PDF export failed.');
    }
  };

  const handleRecordTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTxn(true);
    try {
      await apiRequest('/api/transactions', {
        method: 'POST',
        body: {
          ...txnForm,
          amount: Number(txnForm.amount),
        },
        onUnauthorized,
      });
      onNotify('success', 'Collection / transaction entry recorded to transactions.csv.');
      setTxnModalOpen(false);
      setTxnForm((prev) => ({ ...prev, amount: '', referenceNumber: '', notes: '' }));
      setReportType('daily_collections');
      await loadReport();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to record transaction.');
    } finally {
      setSavingTxn(false);
    }
  };

  const sym = settings.currencySymbol || '₹';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Reports & CSV Export
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Generate Daily, Monthly, Yearly, and Custom Date-Range reports with UTF-8 CSV & PDFKit summary downloads.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTxnModalOpen(true)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Record Collection
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download CSV
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            Download PDF Summary
          </button>
        </div>
      </div>

      {/* Period Preset Tabs & Filter Matrix */}
      <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-md bg-slate-100 p-1">
            {(['Daily', 'Monthly', 'Yearly', 'Custom'] as const).map((group) => (
              <button
                key={group}
                type="button"
                onClick={() => applyPresetRange(group)}
                className={`whitespace-nowrap rounded px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  periodGroup === group
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {group} Reports
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setDateFrom('');
              setDateTo('');
              setProduct('All');
              setStatus('All');
              setOfficer('All');
              setBranch('All');
            }}
            className="text-xs font-medium text-blue-700 hover:text-blue-800"
          >
            Reset Filters (All Dates)
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="rep-type" className="block text-xs font-medium text-slate-600">
              Report Type
            </label>
            <select
              id="rep-type"
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              {REPORT_TYPES.map((rt) => (
                <option key={rt.id} value={rt.id}>
                  {rt.group} — {rt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-from" className="block text-xs font-medium text-slate-600">
              Date From
            </label>
            <input
              id="rep-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setPeriodGroup('Custom');
                setDateFrom(e.target.value);
              }}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label htmlFor="rep-to" className="block text-xs font-medium text-slate-600">
              Date To
            </label>
            <input
              id="rep-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setPeriodGroup('Custom');
                setDateTo(e.target.value);
              }}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label htmlFor="rep-product" className="block text-xs font-medium text-slate-600">
              Loan Product
            </label>
            <select
              id="rep-product"
              value={product}
              onChange={(e) => setProduct(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              <option value="All">All Products</option>
              {LOAN_PRODUCTS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-status" className="block text-xs font-medium text-slate-600">
              Application Status
            </label>
            <select
              id="rep-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              <option value="All">All Statuses</option>
              {APPLICATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-officer" className="block text-xs font-medium text-slate-600">
              Sales Officer
            </label>
            <select
              id="rep-officer"
              value={officer}
              onChange={(e) => setOfficer(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              <option value="All">All Officers</option>
              {officers.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-branch" className="block text-xs font-medium text-slate-600">
              Branch
            </label>
            <select
              id="rep-branch"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              <option value="All">All Branches</option>
              {branches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Report Summary Strip */}
      {report && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {report.summaryMetrics.map((m) => (
            <div key={m.label} className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">{m.label}</p>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">{m.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Report Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            {report?.title || 'Report Preview'}
          </h2>
          {report && <p className="text-xs text-slate-500">{report.subtitle}</p>}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                {(report?.columns || []).map((col) => (
                  <th key={col} className="whitespace-nowrap px-3.5 py-3">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={Math.max(1, report?.columns.length || 5)} className="px-4 py-10 text-center text-slate-500">
                    Running report query...
                  </td>
                </tr>
              ) : !report || report.rows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, report?.columns.length || 5)} className="px-4 py-10 text-center text-slate-500">
                    No records match the selected date range and filters. Try resetting dates to view all records.
                  </td>
                </tr>
              ) : (
                report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {report.columns.map((col) => {
                      const val = row[col];
                      const isNumeric = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          className={`whitespace-nowrap px-3.5 py-2.5 ${
                            isNumeric ? 'font-mono text-slate-900 tabular-nums' : 'text-slate-700'
                          }`}
                        >
                          {isNumeric && col.toLowerCase().includes('amount')
                            ? `${sym}${val.toLocaleString('en-IN')}`
                            : String(val ?? '')}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Collection / Transaction Modal */}
      {txnModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="txn-modal-title"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 id="txn-modal-title" className="font-display text-base font-semibold text-slate-900">
                Record Internal Collection / Disbursement Entry
              </h2>
              <button
                type="button"
                onClick={() => setTxnModalOpen(false)}
                aria-label="Close transaction modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleRecordTransaction} className="space-y-3.5 px-5 py-4">
              <div>
                <label htmlFor="txn-app" className="block text-xs font-medium text-slate-700">
                  Loan Application
                </label>
                <select
                  id="txn-app"
                  required
                  value={txnForm.applicationId}
                  onChange={(e) => setTxnForm({ ...txnForm, applicationId: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {applications.map((a) => (
                    <option key={a.applicationId} value={a.applicationId}>
                      {a.applicationId} — {a.customerName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="txn-type" className="block text-xs font-medium text-slate-700">
                    Entry Type
                  </label>
                  <select
                    id="txn-type"
                    value={txnForm.transactionType}
                    onChange={(e) => setTxnForm({ ...txnForm, transactionType: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="EMI Collection">EMI Collection</option>
                    <option value="Disbursement">Disbursement</option>
                    <option value="Processing Fee">Processing Fee</option>
                    <option value="Prepayment">Prepayment</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="txn-amt" className="block text-xs font-medium text-slate-700">
                    Amount ({sym})
                  </label>
                  <input
                    id="txn-amt"
                    type="number"
                    required
                    min={1}
                    value={txnForm.amount}
                    onChange={(e) => setTxnForm({ ...txnForm, amount: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="txn-date" className="block text-xs font-medium text-slate-700">
                    Date
                  </label>
                  <input
                    id="txn-date"
                    type="date"
                    required
                    value={txnForm.transactionDate}
                    onChange={(e) => setTxnForm({ ...txnForm, transactionDate: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="txn-ref" className="block text-xs font-medium text-slate-700">
                    UTR / NACH Ref
                  </label>
                  <input
                    id="txn-ref"
                    type="text"
                    value={txnForm.referenceNumber}
                    onChange={(e) => setTxnForm({ ...txnForm, referenceNumber: e.target.value })}
                    placeholder="UTR / Cheque / NACH"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="txn-notes" className="block text-xs font-medium text-slate-700">
                  Notes
                </label>
                <input
                  id="txn-notes"
                  type="text"
                  value={txnForm.notes}
                  onChange={(e) => setTxnForm({ ...txnForm, notes: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setTxnModalOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTxn}
                  className="rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {savingTxn ? 'Recording...' : 'Save Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
