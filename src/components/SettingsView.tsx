import React, { useEffect, useState } from 'react';
import { Calculator, Save } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrencyExact } from '../lib/formatters';
import type {
  CalculationMethod,
  LoanCalculationResult,
  OfficeSettings,
  UserRole,
} from '../types/lending';

interface SettingsViewProps {
  settings: OfficeSettings;
  userRole: UserRole;
  onSettingsUpdated: (next: OfficeSettings) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onUnauthorized: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  userRole,
  onSettingsUpdated,
  onNotify,
  onUnauthorized,
}) => {
  const [form, setForm] = useState<OfficeSettings>(settings);
  const [saving, setSaving] = useState(false);

  // Interactive Loan Calculation Engine Sandbox
  const [calcInput, setCalcInput] = useState({
    principal: '5000000',
    annualInterestRate: '9.25',
    tenureMonths: '180',
    method: settings.defaultCalculationMethod as CalculationMethod,
    processingFeePercent: String(settings.defaultProcessingFeePercent),
    otherUpfrontCharges: '10000',
    thirdPartyCharges: '15000',
  });
  const [calcResult, setCalcResult] = useState<LoanCalculationResult | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const runSandbox = async () => {
    setCalcError(null);
    try {
      const res = await apiRequest<LoanCalculationResult>('/api/calculator/compute', {
        method: 'POST',
        body: {
          principal: Number(calcInput.principal),
          annualInterestRate: Number(calcInput.annualInterestRate),
          tenureMonths: Number(calcInput.tenureMonths),
          method: calcInput.method,
          processingFeePercent: Number(calcInput.processingFeePercent),
          otherUpfrontCharges: Number(calcInput.otherUpfrontCharges) || 0,
          thirdPartyCharges: Number(calcInput.thirdPartyCharges) || 0,
        },
        onUnauthorized,
      });
      setCalcResult(res);
    } catch (err) {
      setCalcError(err instanceof Error ? err.message : 'Calculation failed.');
    }
  };

  useEffect(() => {
    void runSandbox();
  }, []);

  const isAdmin = userRole === 'Admin';
  const sym = form.currencySymbol || '₹';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: OfficeSettings }>('/api/settings', {
        method: 'PUT',
        body: form,
        onUnauthorized,
      });
      onSettingsUpdated(res.settings);
      onNotify('success', 'Office settings and template defaults saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
          Office Settings & Loan Calculation Engine
        </h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Configure institution profile, Sanction Letter & KFS templates, supported calculation methods, and session timeout.
        </p>
      </div>

      {/* Interactive Loan Calculation Engine Sandbox */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center gap-2">
          <Calculator className="h-5 w-5 text-blue-700" aria-hidden="true" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Loan Calculation Engine Simulator
            </h2>
            <p className="text-xs text-slate-500">
              Test Reducing Balance vs. Flat Interest EMI, IRR-based APR, processing fee, net disbursement, and amortization schedules.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="grid grid-cols-2 gap-3 lg:col-span-5">
            <div>
              <label htmlFor="sim-p" className="block text-xs font-medium text-slate-700">
                Loan Principal ({sym})
              </label>
              <input
                id="sim-p"
                type="number"
                value={calcInput.principal}
                onChange={(e) => setCalcInput({ ...calcInput, principal: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sim-r" className="block text-xs font-medium text-slate-700">
                Interest Rate (% p.a.)
              </label>
              <input
                id="sim-r"
                type="number"
                step="0.05"
                value={calcInput.annualInterestRate}
                onChange={(e) => setCalcInput({ ...calcInput, annualInterestRate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sim-n" className="block text-xs font-medium text-slate-700">
                Tenure (Months)
              </label>
              <input
                id="sim-n"
                type="number"
                value={calcInput.tenureMonths}
                onChange={(e) => setCalcInput({ ...calcInput, tenureMonths: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sim-m" className="block text-xs font-medium text-slate-700">
                Calculation Method
              </label>
              <select
                id="sim-m"
                value={calcInput.method}
                onChange={(e) => setCalcInput({ ...calcInput, method: e.target.value as CalculationMethod })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              >
                <option value="Reducing Balance">Reducing Balance</option>
                {settings.allowFlatRateCalculation && <option value="Flat Rate">Flat Rate</option>}
              </select>
            </div>
            <div>
              <label htmlFor="sim-pf" className="block text-xs font-medium text-slate-700">
                Processing Fee (%)
              </label>
              <input
                id="sim-pf"
                type="number"
                step="0.1"
                value={calcInput.processingFeePercent}
                onChange={(e) => setCalcInput({ ...calcInput, processingFeePercent: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sim-other" className="block text-xs font-medium text-slate-700">
                Other Upfront ({sym})
              </label>
              <input
                id="sim-other"
                type="number"
                value={calcInput.otherUpfrontCharges}
                onChange={(e) => setCalcInput({ ...calcInput, otherUpfrontCharges: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-mono"
              />
            </div>
            <div className="col-span-2">
              <button
                type="button"
                onClick={() => void runSandbox()}
                className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Compute EMI, APR & Schedule
              </button>
              {calcError && <p className="mt-2 text-xs text-red-700">{calcError}</p>}
            </div>
          </div>

          <div className="lg:col-span-7">
            {calcResult && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  { label: 'Monthly EMI', val: formatCurrencyExact(calcResult.emi, sym), tone: 'text-blue-700' },
                  { label: 'Effective APR (IRR)', val: `${calcResult.apr.toFixed(2)}%`, tone: 'text-slate-900' },
                  { label: 'Net Disbursement', val: formatCurrencyExact(calcResult.netDisbursement, sym), tone: 'text-emerald-700' },
                  { label: 'Processing Fee', val: formatCurrencyExact(calcResult.processingFee, sym), tone: 'text-slate-900' },
                  { label: 'Total Interest', val: formatCurrencyExact(calcResult.totalInterest, sym), tone: 'text-slate-900' },
                  { label: 'Total Repayment', val: formatCurrencyExact(calcResult.totalRepayment, sym), tone: 'text-slate-900' },
                ].map((box) => (
                  <div key={box.label} className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">{box.label}</p>
                    <p className={`mt-1 font-mono text-sm font-semibold tabular-nums ${box.tone}`}>{box.val}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Institution & Template Configuration Form */}
      <form onSubmit={handleSave} className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Institution Profile, Calculation Policies & Templates
            </h2>
            {!isAdmin && (
              <p className="text-xs text-amber-700">Read-only view — Administrator role required to modify office settings.</p>
            )}
          </div>
          {isAdmin && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          )}
        </div>

        <fieldset disabled={!isAdmin} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="s-inst" className="block text-xs font-medium text-slate-700">
                Institution / Company Name
              </label>
              <input
                id="s-inst"
                type="text"
                value={form.institutionName}
                onChange={(e) => setForm({ ...form, institutionName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="s-branch" className="block text-xs font-medium text-slate-700">
                Primary Branch Name
              </label>
              <input
                id="s-branch"
                type="text"
                value={form.branchName}
                onChange={(e) => setForm({ ...form, branchName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="s-reg" className="block text-xs font-medium text-slate-700">
                Registration / Footer Reference
              </label>
              <input
                id="s-reg"
                type="text"
                value={form.registrationNumber}
                onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="s-sig-n" className="block text-xs font-medium text-slate-700">
                Default Authorized Signatory
              </label>
              <input
                id="s-sig-n"
                type="text"
                value={form.authorizedSignatoryName}
                onChange={(e) => setForm({ ...form, authorizedSignatoryName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="s-sig-t" className="block text-xs font-medium text-slate-700">
                Signatory Title
              </label>
              <input
                id="s-sig-t"
                type="text"
                value={form.authorizedSignatoryTitle}
                onChange={(e) => setForm({ ...form, authorizedSignatoryTitle: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="s-timeout" className="block text-xs font-medium text-slate-700">
                Auto-Logout Idle Timeout (Minutes)
              </label>
              <input
                id="s-timeout"
                type="number"
                min={5}
                max={240}
                value={form.sessionTimeoutMinutes}
                onChange={(e) => setForm({ ...form, sessionTimeoutMinutes: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="s-method" className="block text-xs font-medium text-slate-700">
                Default Calculation Method
              </label>
              <select
                id="s-method"
                value={form.defaultCalculationMethod}
                onChange={(e) =>
                  setForm({ ...form, defaultCalculationMethod: e.target.value as CalculationMethod })
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
              >
                <option value="Reducing Balance">Reducing Balance</option>
                <option value="Flat Rate">Flat Rate</option>
              </select>
            </div>
            <div>
              <label htmlFor="s-pf" className="block text-xs font-medium text-slate-700">
                Default Processing Fee (%)
              </label>
              <input
                id="s-pf"
                type="number"
                step="0.05"
                value={form.defaultProcessingFeePercent}
                onChange={(e) => setForm({ ...form, defaultProcessingFeePercent: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono disabled:bg-slate-50"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.allowFlatRateCalculation}
                  onChange={(e) => setForm({ ...form, allowFlatRateCalculation: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Allow Flat Interest Rate Calculation
              </label>
            </div>
          </div>

          <div>
            <label htmlFor="s-addr" className="block text-xs font-medium text-slate-700">
              Branch Address
            </label>
            <input
              id="s-addr"
              type="text"
              value={form.branchAddress}
              onChange={(e) => setForm({ ...form, branchAddress: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="s-griev-n" className="block text-xs font-medium text-slate-700">
                Grievance Redressal Officer
              </label>
              <input
                id="s-griev-n"
                type="text"
                value={form.grievanceOfficerName}
                onChange={(e) => setForm({ ...form, grievanceOfficerName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="s-griev-e" className="block text-xs font-medium text-slate-700">
                Grievance Escalation Email
              </label>
              <input
                id="s-griev-e"
                type="email"
                value={form.grievanceEscalationEmail}
                onChange={(e) => setForm({ ...form, grievanceEscalationEmail: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label htmlFor="s-cond" className="block text-xs font-medium text-slate-700">
              Default Sanction Conditions Template
            </label>
            <textarea
              id="s-cond"
              rows={4}
              value={form.defaultSanctionConditions}
              onChange={(e) => setForm({ ...form, defaultSanctionConditions: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs leading-relaxed disabled:bg-slate-50"
            />
          </div>
        </fieldset>
      </form>
    </div>
  );
};
