import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { formatCurrencyExact } from '../lib/formatters';
import type {
  CalculationMethod,
  InterestType,
  KfsRecord,
  LoanApplication,
  LoanCalculationResult,
  OfficeSettings,
  RepaymentInstallment,
} from '../types/lending';

interface KfsGeneratorViewProps {
  settings: OfficeSettings;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onUnauthorized: () => void;
}

export const KfsGeneratorView: React.FC<KfsGeneratorViewProps> = ({
  settings,
  onNotify,
  onUnauthorized,
}) => {
  const [applications, setApplications] = useState<LoanApplication[]>([]);
  const [kfsRecords, setKfsRecords] = useState<KfsRecord[]>([]);
  const [selectedAppId, setSelectedAppId] = useState('');
  const [activeKfs, setActiveKfs] = useState<KfsRecord | null>(null);
  const [activeSchedule, setActiveSchedule] = useState<RepaymentInstallment[]>([]);
  const [calcPreview, setCalcPreview] = useState<LoanCalculationResult | null>(null);
  const [generating, setGenerating] = useState(false);

  const [form, setForm] = useState({
    loanAmount: '',
    loanTenureMonths: '',
    interestRate: '',
    interestType: 'Floating' as InterestType,
    calculationMethod: settings.defaultCalculationMethod as CalculationMethod,
    processingFeeAmount: '',
    otherChargesAmount: '12500',
    otherChargesDescription: 'Legal & Technical Valuation Fee',
    thirdPartyChargesAmount: '15000',
    thirdPartyChargesDescription: 'CERSAI Registration & Insurance',
    penalChargesPolicy: settings.defaultPenalChargesPolicy,
    prepaymentForeclosureTerms: settings.defaultPrepaymentTerms,
    grievanceRedressalDetails: `${settings.grievanceOfficerName} · ${settings.grievanceOfficerContact} · ${settings.grievanceEscalationEmail}`,
    borrowerDisclosures: settings.defaultBorrowerDisclosures,
    startDate: new Date().toISOString().slice(0, 10),
  });

  const sym = settings.currencySymbol || '₹';

  const loadData = async () => {
    try {
      const [appRes, kfsRes] = await Promise.all([
        apiRequest<{ applications: LoanApplication[] }>('/api/applications', { onUnauthorized }),
        apiRequest<{ kfsRecords: KfsRecord[] }>('/api/kfs', { onUnauthorized }),
      ]);
      const eligible = appRes.applications.filter((a) =>
        ['Credit Approved', 'Sanctioned', 'Disbursed'].includes(a.applicationStatus),
      );
      setApplications(eligible);
      setKfsRecords(kfsRes.kfsRecords);
      if (eligible.length > 0 && !selectedAppId) {
        setSelectedAppId(eligible[0].applicationId);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load KFS records.');
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const selectedApp = useMemo(
    () => applications.find((a) => a.applicationId === selectedAppId) || null,
    [applications, selectedAppId],
  );

  useEffect(() => {
    if (!selectedApp) return;
    setActiveKfs(null);
    const amt = selectedApp.sanctionedLoanAmount > 0 ? selectedApp.sanctionedLoanAmount : selectedApp.requestedLoanAmount;
    setForm((prev) => ({
      ...prev,
      loanAmount: String(amt),
      loanTenureMonths: String(selectedApp.loanTenureMonths),
      interestRate: String(selectedApp.interestRate),
      interestType: selectedApp.interestType,
      calculationMethod: selectedApp.calculationMethod,
      processingFeeAmount: String(selectedApp.processingFeeAmount),
      startDate: selectedApp.sanctionDate || new Date().toISOString().slice(0, 10),
    }));
  }, [selectedAppId]);

  useEffect(() => {
    const principal = Number(form.loanAmount);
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
          otherUpfrontCharges: Number(form.otherChargesAmount) || 0,
          thirdPartyCharges: Number(form.thirdPartyChargesAmount) || 0,
          startDate: form.startDate,
        },
        onUnauthorized,
      })
        .then(setCalcPreview)
        .catch(() => setCalcPreview(null));
    }, 150);
    return () => clearTimeout(timer);
  }, [
    form.loanAmount,
    form.interestRate,
    form.loanTenureMonths,
    form.calculationMethod,
    form.processingFeeAmount,
    form.otherChargesAmount,
    form.thirdPartyChargesAmount,
    form.startDate,
  ]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    setGenerating(true);
    try {
      const res = await apiRequest<{ kfs: KfsRecord; schedule: RepaymentInstallment[] }>('/api/kfs', {
        method: 'POST',
        body: {
          applicationId: selectedApp.applicationId,
          loanAmount: Number(form.loanAmount),
          loanTenureMonths: Number(form.loanTenureMonths),
          interestRate: Number(form.interestRate),
          interestType: form.interestType,
          calculationMethod: form.calculationMethod,
          processingFeeAmount: Number(form.processingFeeAmount),
          otherChargesAmount: Number(form.otherChargesAmount) || 0,
          otherChargesDescription: form.otherChargesDescription,
          thirdPartyChargesAmount: Number(form.thirdPartyChargesAmount) || 0,
          thirdPartyChargesDescription: form.thirdPartyChargesDescription,
          penalChargesPolicy: form.penalChargesPolicy,
          prepaymentForeclosureTerms: form.prepaymentForeclosureTerms,
          grievanceRedressalDetails: form.grievanceRedressalDetails,
          borrowerDisclosures: form.borrowerDisclosures,
          startDate: form.startDate,
        },
        onUnauthorized,
      });
      setActiveKfs(res.kfs);
      setActiveSchedule(res.schedule);
      onNotify('success', `Generated ${res.kfs.kfsNumber} (v${res.kfs.version}) with ${res.schedule.length}-month schedule.`);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to generate KFS.');
    } finally {
      setGenerating(false);
    }
  };

  const handleLoadSavedKfs = async (kfs: KfsRecord) => {
    setActiveKfs(kfs);
    try {
      const res = await apiRequest<{ schedule: RepaymentInstallment[] }>(
        `/api/kfs/${encodeURIComponent(kfs.kfsId)}/schedule`,
        { onUnauthorized },
      );
      setActiveSchedule(res.schedule);
    } catch {
      setActiveSchedule([]);
    }
  };

  const handleDownloadPdf = async (kfs: KfsRecord) => {
    try {
      await downloadAuthenticatedFile(
        `/api/kfs/${encodeURIComponent(kfs.kfsId)}/pdf`,
        `${kfs.kfsNumber}-v${kfs.version}.pdf`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'PDF download failed.');
    }
  };

  const displayKfs = useMemo(() => {
    if (activeKfs) {
      return {
        kfs: activeKfs,
        schedule: activeSchedule,
      };
    }
    if (!selectedApp || !calcPreview) return null;
    return {
      kfs: {
        kfsId: 'PREVIEW',
        kfsNumber: 'DRAFT PREVIEW',
        version: 1,
        applicationId: selectedApp.applicationId,
        customerId: selectedApp.customerId,
        customerName: selectedApp.customerName || '',
        loanProduct: selectedApp.loanProduct,
        loanAmount: calcPreview.principal,
        loanTenureMonths: calcPreview.tenureMonths,
        interestRate: calcPreview.annualInterestRate,
        interestType: form.interestType,
        calculationMethod: form.calculationMethod,
        apr: calcPreview.apr,
        emiAmount: calcPreview.emi,
        processingFeeAmount: calcPreview.processingFee,
        otherChargesAmount: calcPreview.otherUpfrontCharges,
        otherChargesDescription: form.otherChargesDescription,
        thirdPartyChargesAmount: calcPreview.thirdPartyCharges,
        thirdPartyChargesDescription: form.thirdPartyChargesDescription,
        netDisbursementAmount: calcPreview.netDisbursement,
        totalInterestPayable: calcPreview.totalInterest,
        totalRepaymentAmount: calcPreview.totalRepayment,
        penalChargesPolicy: form.penalChargesPolicy,
        prepaymentForeclosureTerms: form.prepaymentForeclosureTerms,
        grievanceRedressalDetails: form.grievanceRedressalDetails,
        borrowerDisclosures: form.borrowerDisclosures,
        status: 'Draft' as const,
        issuedBy: 'Preview',
        createdAt: new Date().toISOString(),
      },
      schedule: calcPreview.schedule.map((row) => ({
        scheduleId: `PRE-${row.installmentNumber}`,
        kfsId: 'PREVIEW',
        applicationId: selectedApp.applicationId,
        ...row,
      })),
    };
  }, [activeKfs, activeSchedule, selectedApp, calcPreview, form]);

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Key Fact Statement (KFS) Generator
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Generate transparent KFS disclosures with IRR-computed APR, net disbursement, and full repayment schedules.
          </p>
        </div>
        {displayKfs && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print KFS
            </button>
            {activeKfs && (
              <button
                type="button"
                onClick={() => void handleDownloadPdf(activeKfs)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download Full PDF
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* KFS Form */}
        <form
          onSubmit={handleGenerate}
          className="no-print space-y-4 rounded-lg border border-slate-200 bg-white p-5 xl:col-span-5"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Approved Loan Terms & Charges
          </h2>

          <div>
            <label htmlFor="kfs-app" className="block text-xs font-medium text-slate-700">
              Approved Loan Application *
            </label>
            <select
              id="kfs-app"
              value={selectedAppId}
              onChange={(e) => setSelectedAppId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {applications.length === 0 && <option value="">No approved applications available</option>}
              {applications.map((a) => (
                <option key={a.applicationId} value={a.applicationId}>
                  {a.applicationId} — {a.customerName} ({a.loanProduct})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="kfs-amt" className="block text-xs font-medium text-slate-700">
                Loan Amount ({sym})
              </label>
              <input
                id="kfs-amt"
                type="number"
                required
                value={form.loanAmount}
                onChange={(e) => setForm({ ...form, loanAmount: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="kfs-tenure" className="block text-xs font-medium text-slate-700">
                Tenure (Months)
              </label>
              <input
                id="kfs-tenure"
                type="number"
                required
                value={form.loanTenureMonths}
                onChange={(e) => setForm({ ...form, loanTenureMonths: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="kfs-rate" className="block text-xs font-medium text-slate-700">
                Interest Rate (% p.a.)
              </label>
              <input
                id="kfs-rate"
                type="number"
                step="0.05"
                required
                value={form.interestRate}
                onChange={(e) => setForm({ ...form, interestRate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="kfs-pf" className="block text-xs font-medium text-slate-700">
                Processing Fee ({sym})
              </label>
              <input
                id="kfs-pf"
                type="number"
                value={form.processingFeeAmount}
                onChange={(e) => setForm({ ...form, processingFeeAmount: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="kfs-other-amt" className="block text-xs font-medium text-slate-700">
                Other Charges ({sym})
              </label>
              <input
                id="kfs-other-amt"
                type="number"
                min={0}
                value={form.otherChargesAmount}
                onChange={(e) => setForm({ ...form, otherChargesAmount: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="kfs-3p-amt" className="block text-xs font-medium text-slate-700">
                Third-Party Charges ({sym})
              </label>
              <input
                id="kfs-3p-amt"
                type="number"
                min={0}
                value={form.thirdPartyChargesAmount}
                onChange={(e) => setForm({ ...form, thirdPartyChargesAmount: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="kfs-other-desc" className="block text-xs font-medium text-slate-700">
              Other Applicable Charges Description
            </label>
            <input
              id="kfs-other-desc"
              type="text"
              value={form.otherChargesDescription}
              onChange={(e) => setForm({ ...form, otherChargesDescription: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="kfs-3p-desc" className="block text-xs font-medium text-slate-700">
              Third-Party Charges Description
            </label>
            <input
              id="kfs-3p-desc"
              type="text"
              value={form.thirdPartyChargesDescription}
              onChange={(e) => setForm({ ...form, thirdPartyChargesDescription: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="kfs-penal" className="block text-xs font-medium text-slate-700">
              Penal Charges Policy
            </label>
            <textarea
              id="kfs-penal"
              rows={2}
              value={form.penalChargesPolicy}
              onChange={(e) => setForm({ ...form, penalChargesPolicy: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div>
            <label htmlFor="kfs-prepay" className="block text-xs font-medium text-slate-700">
              Prepayment & Foreclosure Terms
            </label>
            <textarea
              id="kfs-prepay"
              rows={2}
              value={form.prepaymentForeclosureTerms}
              onChange={(e) => setForm({ ...form, prepaymentForeclosureTerms: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div>
            <label htmlFor="kfs-grievance" className="block text-xs font-medium text-slate-700">
              Grievance Redressal Details
            </label>
            <input
              id="kfs-grievance"
              type="text"
              value={form.grievanceRedressalDetails}
              onChange={(e) => setForm({ ...form, grievanceRedressalDetails: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={generating || !selectedApp}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            {generating ? 'Generating KFS & Schedule...' : 'Issue Versioned KFS & Save Schedule'}
          </button>
        </form>

        {/* Live KFS Preview + Repayment Schedule */}
        <div className="print-sheet rounded-lg border border-slate-200 bg-white p-7 xl:col-span-7">
          {!displayKfs ? (
            <p className="py-16 text-center text-sm text-slate-500">
              Select an approved loan application to preview the Key Fact Statement and amortization schedule.
            </p>
          ) : (
            <div className="space-y-5 text-xs text-slate-800">
              <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {settings.institutionName}
                  </h2>
                  <p className="font-semibold text-slate-700">KEY FACT STATEMENT (KFS)</p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-semibold text-slate-900">
                    {displayKfs.kfs.kfsNumber} (v{displayKfs.kfs.version})
                  </p>
                  <p className="text-slate-600">App: {displayKfs.kfs.applicationId}</p>
                  <p className="text-slate-500">Status: {displayKfs.kfs.status}</p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 rounded-md border border-slate-200 bg-slate-50 p-3.5">
                <div>
                  <p className="text-[11px] text-slate-500">Effective APR (IRR)</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-blue-700 tabular-nums">
                    {displayKfs.kfs.apr.toFixed(2)}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Monthly EMI</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {formatCurrencyExact(displayKfs.kfs.emiAmount, sym)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Net Disbursement</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                    {formatCurrencyExact(displayKfs.kfs.netDisbursementAmount, sym)}
                  </p>
                </div>
              </div>

              <table className="w-full border-collapse border border-slate-300">
                <tbody>
                  {[
                    ['Borrower Name & ID', `${displayKfs.kfs.customerName} (${displayKfs.kfs.customerId})`],
                    ['Loan Product', displayKfs.kfs.loanProduct],
                    ['Loan Amount', formatCurrencyExact(displayKfs.kfs.loanAmount, sym)],
                    [
                      'Interest Rate & Type',
                      `${displayKfs.kfs.interestRate.toFixed(2)}% p.a. (${displayKfs.kfs.interestType} · ${displayKfs.kfs.calculationMethod})`,
                    ],
                    ['Loan Tenure', `${displayKfs.kfs.loanTenureMonths} Monthly Installments`],
                    ['Processing Fee', formatCurrencyExact(displayKfs.kfs.processingFeeAmount, sym)],
                    [
                      'Other Applicable Charges',
                      `${formatCurrencyExact(displayKfs.kfs.otherChargesAmount, sym)} (${displayKfs.kfs.otherChargesDescription})`,
                    ],
                    [
                      'Third-Party Charges',
                      `${formatCurrencyExact(displayKfs.kfs.thirdPartyChargesAmount, sym)} (${displayKfs.kfs.thirdPartyChargesDescription})`,
                    ],
                    ['Total Interest Payable', formatCurrencyExact(displayKfs.kfs.totalInterestPayable, sym)],
                    ['Total Repayment Amount', formatCurrencyExact(displayKfs.kfs.totalRepaymentAmount, sym)],
                  ].map(([k, v]) => (
                    <tr key={k} className="border-b border-slate-200">
                      <th className="w-2/5 bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-700">{k}</th>
                      <td className="px-3 py-1.5 font-mono text-slate-900 tabular-nums">{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="space-y-2 rounded-md border border-slate-200 p-3.5 leading-relaxed">
                <p>
                  <strong className="text-slate-900">APR Formula:</strong> Computed via Newton-Raphson Internal Rate of Return (IRR) solving{' '}
                  <span className="font-mono">sum(EMI_t / (1 + r)^t) = Net Disbursement</span>, annualized as{' '}
                  <span className="font-mono">r × 12 × 100</span>.
                </p>
                <p>
                  <strong className="text-slate-900">Penal Charges:</strong> {displayKfs.kfs.penalChargesPolicy}
                </p>
                <p>
                  <strong className="text-slate-900">Prepayment / Foreclosure:</strong>{' '}
                  {displayKfs.kfs.prepaymentForeclosureTerms}
                </p>
                <p>
                  <strong className="text-slate-900">Grievance Redressal:</strong>{' '}
                  {displayKfs.kfs.grievanceRedressalDetails}
                </p>
              </div>

              {/* Repayment Schedule Preview (first 12 + final installment) */}
              <div>
                <h3 className="font-display text-xs font-bold text-slate-900">
                  Repayment Schedule Preview (Showing first 12 of {displayKfs.schedule.length} installments; full schedule included in PDF)
                </h3>
                <div className="mt-2 max-h-60 overflow-y-auto rounded border border-slate-200">
                  <table className="w-full border-collapse text-right font-mono text-[11px] tabular-nums">
                    <thead className="sticky top-0 bg-slate-100 text-slate-700">
                      <tr>
                        <th className="px-2 py-1.5 text-left">#</th>
                        <th className="px-2 py-1.5 text-left">Due Date</th>
                        <th className="px-2 py-1.5">Opening</th>
                        <th className="px-2 py-1.5">EMI</th>
                        <th className="px-2 py-1.5">Principal</th>
                        <th className="px-2 py-1.5">Interest</th>
                        <th className="px-2 py-1.5">Closing</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayKfs.schedule.slice(0, 12).map((row) => (
                        <tr key={row.installmentNumber}>
                          <td className="px-2 py-1 text-left">{row.installmentNumber}</td>
                          <td className="px-2 py-1 text-left">{row.dueDate}</td>
                          <td className="px-2 py-1">{row.openingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-1">{row.emiAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-1">{row.principalComponent.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-1">{row.interestComponent.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                          <td className="px-2 py-1">{row.closingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Issued KFS Registry */}
      <section className="no-print overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Issued KFS Document Registry ({kfsRecords.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">KFS No.</th>
                <th className="px-4 py-3">Application / Borrower</th>
                <th className="px-4 py-3 text-right">Loan Amount</th>
                <th className="px-4 py-3 text-right">APR</th>
                <th className="px-4 py-3 text-right">Net Disbursal</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {kfsRecords.map((k) => (
                <tr key={k.kfsId} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                    {k.kfsNumber} <span className="text-slate-500">v{k.version}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{k.customerName}</div>
                    <div className="font-mono text-xs text-slate-500">
                      {k.applicationId} · {k.loanProduct}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatCurrencyExact(k.loanAmount, sym)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-blue-700 tabular-nums">
                    {k.apr.toFixed(2)}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatCurrencyExact(k.netDisbursementAmount, sym)}
                  </td>
                  <td
                    className={`px-4 py-3 text-xs font-semibold ${
                      k.status === 'Issued' ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {k.status}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleLoadSavedKfs(k)}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDownloadPdf(k)}
                        className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        PDF
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
