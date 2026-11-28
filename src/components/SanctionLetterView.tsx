import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileCheck2, Printer } from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { formatCurrencyExact } from '../lib/formatters';
import type {
  CalculationMethod,
  Customer,
  InterestType,
  LoanApplication,
  LoanCalculationResult,
  OfficeSettings,
  SanctionRecord,
} from '../types/lending';

interface SanctionLetterViewProps {
  settings: OfficeSettings;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onUnauthorized: () => void;
}

export const SanctionLetterView: React.FC<SanctionLetterViewProps> = ({
  settings,
  onNotify,
  onUnauthorized,
}) => {
  const [applications, setApplications] = useState<LoanApplication[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sanctions, setSanctions] = useState<SanctionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAppId, setSelectedAppId] = useState('');
  const [previewRecord, setPreviewRecord] = useState<SanctionRecord | null>(null);
  const [calcPreview, setCalcPreview] = useState<LoanCalculationResult | null>(null);
  const [generating, setGenerating] = useState(false);

  const [form, setForm] = useState({
    sanctionedAmount: '',
    interestRate: '',
    interestType: 'Floating' as InterestType,
    calculationMethod: settings.defaultCalculationMethod as CalculationMethod,
    loanTenureMonths: '',
    processingFeeAmount: '',
    repaymentFrequency: 'Monthly',
    sanctionDate: new Date().toISOString().slice(0, 10),
    validityDays: String(settings.defaultSanctionValidityDays),
    branchName: settings.branchName,
    authorizedSignatoryName: settings.authorizedSignatoryName,
    authorizedSignatoryTitle: settings.authorizedSignatoryTitle,
    approvalReference: '',
    approvalConfirmed: false,
    conditionsOfSanction: settings.defaultSanctionConditions,
  });

  const sym = settings.currencySymbol || '₹';

  const loadData = async () => {
    setLoading(true);
    try {
      const [appRes, custRes, sancRes] = await Promise.all([
        apiRequest<{ applications: LoanApplication[] }>('/api/applications', { onUnauthorized }),
        apiRequest<{ customers: Customer[] }>('/api/customers', { onUnauthorized }),
        apiRequest<{ sanctions: SanctionRecord[] }>('/api/sanctions', { onUnauthorized }),
      ]);
      const eligible = appRes.applications.filter((a) =>
        ['Credit Approved', 'Sanctioned', 'Disbursed'].includes(a.applicationStatus),
      );
      setApplications(eligible);
      setCustomers(custRes.customers);
      setSanctions(sancRes.sanctions);
      if (eligible.length > 0 && !selectedAppId) {
        setSelectedAppId(eligible[0].applicationId);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load sanction records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const selectedApp = useMemo(
    () => applications.find((a) => a.applicationId === selectedAppId) || null,
    [applications, selectedAppId],
  );
  const selectedCustomer = useMemo(
    () => customers.find((c) => c.customerId === selectedApp?.customerId) || null,
    [customers, selectedApp],
  );

  // Sync form defaults when user switches selected application
  useEffect(() => {
    if (!selectedApp) return;
    setPreviewRecord(null);
    const amt = selectedApp.sanctionedLoanAmount > 0 ? selectedApp.sanctionedLoanAmount : selectedApp.requestedLoanAmount;
    setForm((prev) => ({
      ...prev,
      sanctionedAmount: String(amt),
      interestRate: String(selectedApp.interestRate),
      interestType: selectedApp.interestType,
      calculationMethod: selectedApp.calculationMethod,
      loanTenureMonths: String(selectedApp.loanTenureMonths),
      processingFeeAmount: String(selectedApp.processingFeeAmount),
      sanctionDate: selectedApp.sanctionDate || new Date().toISOString().slice(0, 10),
      branchName: selectedApp.branchName || settings.branchName,
      approvalReference: '',
      approvalConfirmed: false,
    }));
  }, [selectedAppId]);

  useEffect(() => {
    const principal = Number(form.sanctionedAmount);
    const rate = Number(form.interestRate);
    const tenure = Number(form.loanTenureMonths);
    if (!principal || !tenure || principal <= 0 || tenure < 1) {
      setCalcPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      void apiRequest<LoanCalculationResult>('/api/calculator/compute', {
        method: 'POST',
        body: {
          principal,
          annualInterestRate: rate,
          tenureMonths: tenure,
          method: form.calculationMethod,
          processingFeeFixed: Number(form.processingFeeAmount) || 0,
          startDate: form.sanctionDate,
        },
        onUnauthorized,
      })
        .then(setCalcPreview)
        .catch(() => setCalcPreview(null));
    }, 150);
    return () => clearTimeout(timer);
  }, [
    form.sanctionedAmount,
    form.interestRate,
    form.loanTenureMonths,
    form.calculationMethod,
    form.processingFeeAmount,
    form.sanctionDate,
  ]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    if (!form.approvalConfirmed || form.approvalReference.trim().length < 3) {
      onNotify(
        'error',
        'Please enter the authorized credit approval reference and tick the approval confirmation checkbox.',
      );
      return;
    }

    setGenerating(true);
    try {
      const res = await apiRequest<{ sanction: SanctionRecord }>('/api/sanctions', {
        method: 'POST',
        body: {
          applicationId: selectedApp.applicationId,
          sanctionedAmount: Number(form.sanctionedAmount),
          interestRate: Number(form.interestRate),
          interestType: form.interestType,
          calculationMethod: form.calculationMethod,
          loanTenureMonths: Number(form.loanTenureMonths),
          processingFeeAmount: Number(form.processingFeeAmount),
          repaymentFrequency: form.repaymentFrequency,
          sanctionDate: form.sanctionDate,
          validityDays: Number(form.validityDays),
          branchName: form.branchName,
          authorizedSignatoryName: form.authorizedSignatoryName,
          authorizedSignatoryTitle: form.authorizedSignatoryTitle,
          approvalReference: form.approvalReference.trim(),
          approvalConfirmed: form.approvalConfirmed,
          conditionsOfSanction: form.conditionsOfSanction,
        },
        onUnauthorized,
      });
      setPreviewRecord(res.sanction);
      onNotify(
        'success',
        `Issued Sanction Letter ${res.sanction.sanctionLetterNumber} (v${res.sanction.version}).`,
      );
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to generate sanction letter.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadPdf = async (rec: SanctionRecord) => {
    try {
      await downloadAuthenticatedFile(
        `/api/sanctions/${encodeURIComponent(rec.sanctionId)}/pdf`,
        `${rec.sanctionLetterNumber}-v${rec.version}.pdf`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'PDF download failed.');
    }
  };

  const activePreview = useMemo(() => {
    if (previewRecord) return previewRecord;
    if (!selectedApp || !selectedCustomer) return null;
    const validDays = Number(form.validityDays) || 30;
    const d = new Date(`${form.sanctionDate}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) d.setUTCDate(d.getUTCDate() + validDays);
    return {
      sanctionId: 'PREVIEW',
      sanctionLetterNumber: 'DRAFT PREVIEW',
      version: 1,
      applicationId: selectedApp.applicationId,
      customerId: selectedCustomer.customerId,
      customerName: selectedCustomer.customerName,
      customerAddress: selectedCustomer.residentialAddress,
      loanProduct: selectedApp.loanProduct,
      sanctionedAmount: Number(form.sanctionedAmount) || 0,
      interestRate: Number(form.interestRate) || 0,
      interestType: form.interestType,
      calculationMethod: form.calculationMethod,
      loanTenureMonths: Number(form.loanTenureMonths) || 0,
      emiAmount: calcPreview?.emi || 0,
      repaymentFrequency: form.repaymentFrequency,
      processingFeeAmount: Number(form.processingFeeAmount) || 0,
      sanctionDate: form.sanctionDate,
      validityDate: !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : form.sanctionDate,
      validityDays: validDays,
      conditionsOfSanction: form.conditionsOfSanction,
      authorizedSignatoryName: form.authorizedSignatoryName,
      authorizedSignatoryTitle: form.authorizedSignatoryTitle,
      branchName: form.branchName,
      approvalReference: form.approvalReference || 'PENDING APPROVAL REF',
      status: 'Draft' as const,
      issuedBy: 'Preview',
      createdAt: new Date().toISOString(),
    };
  }, [previewRecord, selectedApp, selectedCustomer, form, calcPreview]);

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Sanction Letter Generator
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Issue versioned, immutable Sanction Letters strictly for Credit Approved, Sanctioned, or Disbursed applications.
          </p>
        </div>
        {activePreview && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print Letter
            </button>
            {previewRecord && (
              <button
                type="button"
                onClick={() => void handleDownloadPdf(previewRecord)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download PDF
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Configuration Form */}
        <form
          onSubmit={handleGenerate}
          className="no-print space-y-4 rounded-lg border border-slate-200 bg-white p-5 xl:col-span-5"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Sanction Terms & Authorization
          </h2>

          <div>
            <label htmlFor="sl-app" className="block text-xs font-medium text-slate-700">
              Approved Loan Application *
            </label>
            <select
              id="sl-app"
              value={selectedAppId}
              onChange={(e) => setSelectedAppId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {applications.length === 0 && <option value="">No Credit Approved applications</option>}
              {applications.map((a) => (
                <option key={a.applicationId} value={a.applicationId}>
                  {a.applicationId} — {a.customerName} ({a.loanProduct} · {a.applicationStatus})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sl-amt" className="block text-xs font-medium text-slate-700">
                Sanctioned Amount ({sym})
              </label>
              <input
                id="sl-amt"
                type="number"
                required
                value={form.sanctionedAmount}
                onChange={(e) => setForm({ ...form, sanctionedAmount: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sl-rate" className="block text-xs font-medium text-slate-700">
                Interest Rate (% p.a.)
              </label>
              <input
                id="sl-rate"
                type="number"
                step="0.05"
                required
                value={form.interestRate}
                onChange={(e) => setForm({ ...form, interestRate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sl-tenure" className="block text-xs font-medium text-slate-700">
                Tenure (Months)
              </label>
              <input
                id="sl-tenure"
                type="number"
                required
                value={form.loanTenureMonths}
                onChange={(e) => setForm({ ...form, loanTenureMonths: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sl-pf" className="block text-xs font-medium text-slate-700">
                Processing Fee ({sym})
              </label>
              <input
                id="sl-pf"
                type="number"
                required
                value={form.processingFeeAmount}
                onChange={(e) => setForm({ ...form, processingFeeAmount: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sl-date" className="block text-xs font-medium text-slate-700">
                Sanction Date
              </label>
              <input
                id="sl-date"
                type="date"
                required
                value={form.sanctionDate}
                onChange={(e) => setForm({ ...form, sanctionDate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sl-valid" className="block text-xs font-medium text-slate-700">
                Validity (Days)
              </label>
              <input
                id="sl-valid"
                type="number"
                min={1}
                max={180}
                value={form.validityDays}
                onChange={(e) => setForm({ ...form, validityDays: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sl-sig-name" className="block text-xs font-medium text-slate-700">
                Authorized Signatory
              </label>
              <input
                id="sl-sig-name"
                type="text"
                value={form.authorizedSignatoryName}
                onChange={(e) => setForm({ ...form, authorizedSignatoryName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sl-sig-title" className="block text-xs font-medium text-slate-700">
                Signatory Title
              </label>
              <input
                id="sl-sig-title"
                type="text"
                value={form.authorizedSignatoryTitle}
                onChange={(e) => setForm({ ...form, authorizedSignatoryTitle: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sl-conditions" className="block text-xs font-medium text-slate-700">
              Conditions of Sanction
            </label>
            <textarea
              id="sl-conditions"
              rows={4}
              value={form.conditionsOfSanction}
              onChange={(e) => setForm({ ...form, conditionsOfSanction: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs leading-relaxed"
            />
          </div>

          <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50 p-3.5">
            <div>
              <label htmlFor="sl-approval-ref" className="block text-xs font-semibold text-amber-900">
                Credit Committee / Approval Reference Number *
              </label>
              <input
                id="sl-approval-ref"
                type="text"
                required
                value={form.approvalReference}
                onChange={(e) => setForm({ ...form, approvalReference: e.target.value })}
                placeholder="e.g. CC-MIN-2026-1127-04"
                className="mt-1 w-full rounded-md border border-amber-300 bg-white px-3 py-1.5 text-sm font-mono"
              />
            </div>
            <label className="flex items-start gap-2 text-xs text-amber-950">
              <input
                type="checkbox"
                checked={form.approvalConfirmed}
                onChange={(e) => setForm({ ...form, approvalConfirmed: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-amber-400"
              />
              <span>
                I confirm that formal internal credit approval has been completed for this application before issuing this Sanction Letter.
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={generating || !selectedApp}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <FileCheck2 className="h-4 w-4" aria-hidden="true" />
            {generating ? 'Issuing Sanction Letter...' : 'Issue Versioned Sanction Letter'}
          </button>
        </form>

        {/* Live Print-Ready Preview */}
        <div className="print-sheet rounded-lg border border-slate-200 bg-white p-8 xl:col-span-7">
          {!activePreview ? (
            <p className="py-16 text-center text-sm text-slate-500">
              Select a Credit Approved, Sanctioned, or Disbursed application to preview the Sanction Letter.
            </p>
          ) : (
            <div className="space-y-6 text-sm text-slate-800">
              <div className="flex items-start justify-between border-b-2 border-slate-900 pb-4">
                <div className="flex items-center gap-3">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                    <rect width="36" height="36" rx="4" fill="#0F172A" />
                    <path d="M9 25V11H13.2L18 19.2L22.8 11H27V25H23.6V16.6L19.4 23.6H16.6L12.4 16.6V25H9Z" fill="white" />
                  </svg>
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      {settings.institutionName}
                    </h2>
                    <p className="text-xs text-slate-600">Branch: {activePreview.branchName}</p>
                    <p className="text-[11px] text-slate-500">Regd. Office: {settings.branchAddress}</p>
                  </div>
                </div>
                <div className="text-right font-mono text-xs">
                  <p className="font-semibold text-slate-900">
                    {activePreview.sanctionLetterNumber} (v{activePreview.version})
                  </p>
                  <p className="text-slate-600">Date: {activePreview.sanctionDate}</p>
                  <p className="text-slate-500">Status: {activePreview.status}</p>
                </div>
              </div>

              <div className="text-center">
                <h3 className="font-display text-base font-bold tracking-wide text-slate-900">
                  LOAN SANCTION LETTER
                </h3>
                <p className="font-mono text-xs text-slate-500">
                  Application Ref: {activePreview.applicationId} · Approval Ref: {activePreview.approvalReference}
                </p>
              </div>

              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-slate-900">To,</p>
                <p className="font-semibold text-slate-900">{activePreview.customerName}</p>
                <p className="max-w-md text-slate-600">{activePreview.customerAddress}</p>
                <p className="font-mono text-slate-500">Customer ID: {activePreview.customerId}</p>
              </div>

              <p className="text-xs leading-relaxed text-slate-700">
                Dear {activePreview.customerName}, with reference to your loan application ({activePreview.applicationId}), we are pleased to sanction your{' '}
                <strong>{activePreview.loanProduct}</strong> facility on the terms summarized below:
              </p>

              <table className="w-full border-collapse border border-slate-300 text-xs">
                <tbody>
                  {[
                    ['Loan Product', activePreview.loanProduct],
                    ['Sanctioned Loan Amount', formatCurrencyExact(activePreview.sanctionedAmount, sym)],
                    [
                      'Interest Rate & Basis',
                      `${activePreview.interestRate.toFixed(2)}% p.a. (${activePreview.interestType} · ${activePreview.calculationMethod})`,
                    ],
                    ['Loan Tenure', `${activePreview.loanTenureMonths} Months`],
                    ['Equated Monthly Installment (EMI)', formatCurrencyExact(activePreview.emiAmount, sym)],
                    ['Repayment Frequency', activePreview.repaymentFrequency],
                    ['Processing Fee', formatCurrencyExact(activePreview.processingFeeAmount, sym)],
                    [
                      'Validity Period',
                      `Valid until ${activePreview.validityDate} (${activePreview.validityDays} days)`,
                    ],
                  ].map(([k, v]) => (
                    <tr key={k} className="border-b border-slate-200">
                      <th className="w-2/5 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">{k}</th>
                      <td className="px-3 py-2 font-mono text-slate-900 tabular-nums">{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div>
                <h4 className="text-xs font-bold text-slate-900">Conditions of Sanction</h4>
                <pre className="mt-1.5 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
                  {activePreview.conditionsOfSanction}
                </pre>
              </div>

              <div className="grid grid-cols-2 gap-8 border-t border-slate-200 pt-6 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">For {settings.institutionName}</p>
                  <div className="mt-8 border-t border-slate-400 pt-1.5">
                    <p className="font-semibold text-slate-900">{activePreview.authorizedSignatoryName}</p>
                    <p className="text-slate-600">{activePreview.authorizedSignatoryTitle}</p>
                  </div>
                </div>
                <div>
                  <p className="font-semibold text-slate-900">Borrower Acceptance</p>
                  <div className="mt-8 border-t border-slate-400 pt-1.5">
                    <p className="font-semibold text-slate-900">{activePreview.customerName}</p>
                    <p className="text-slate-600">Date: ___________________</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Issued Sanction Registry */}
      <section className="no-print overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Issued Sanction Letter Registry ({sanctions.length})
          </h2>
          <p className="text-xs text-slate-500">
            Issued sanction records are immutable. Re-issuing for an application automatically increments the version number.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Sanction No.</th>
                <th className="px-4 py-3">Application / Borrower</th>
                <th className="px-4 py-3 text-right">Sanctioned Amount</th>
                <th className="px-4 py-3 text-right">EMI</th>
                <th className="px-4 py-3">Validity</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    Loading sanction records...
                  </td>
                </tr>
              ) : sanctions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    No sanction letters issued yet.
                  </td>
                </tr>
              ) : (
                sanctions.map((s) => (
                  <tr key={s.sanctionId} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                      {s.sanctionLetterNumber} <span className="text-slate-500">v{s.version}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{s.customerName}</div>
                      <div className="font-mono text-xs text-slate-500">
                        {s.applicationId} · {s.loanProduct}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                      {formatCurrencyExact(s.sanctionedAmount, sym)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                      {formatCurrencyExact(s.emiAmount, sym)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{s.validityDate}</td>
                    <td
                      className={`px-4 py-3 text-xs font-semibold ${
                        s.status === 'Issued' ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {s.status}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewRecord(s)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadPdf(s)}
                          className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
