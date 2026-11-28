import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  formatCurrency,
  formatCurrencyExact,
  getApplicationStatusTone,
} from '../lib/formatters';
import {
  APPLICATION_STATUSES,
  LOAN_PRODUCTS,
  type ApplicationStatus,
  type CalculationMethod,
  type Customer,
  type InterestType,
  type LoanApplication,
  type LoanCalculationResult,
  type LoanProduct,
  type OfficeSettings,
  type UserRole,
} from '../types/lending';
import { ConfirmDialog } from './ConfirmDialog';

interface ApplicationsViewProps {
  settings: OfficeSettings;
  userRole: UserRole;
  currentUserFullName: string;
  preselectedCustomerId?: string | null;
  onClearPreselectedCustomer?: () => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onOpenChecklist: (applicationId: string) => void;
  onUnauthorized: () => void;
}

export const ApplicationsView: React.FC<ApplicationsViewProps> = ({
  settings,
  userRole,
  currentUserFullName,
  preselectedCustomerId,
  onClearPreselectedCustomer,
  onNotify,
  onOpenChecklist,
  onUnauthorized,
}) => {
  const [applications, setApplications] = useState<LoanApplication[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [productFilter, setProductFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [officerFilter, setOfficerFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<LoanApplication | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<LoanApplication | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [calcPreview, setCalcPreview] = useState<LoanCalculationResult | null>(null);

  const sym = settings.currencySymbol || '₹';

  const defaultForm = (customerId = '') => ({
    customerId,
    loanProduct: 'Home Loan (HL)' as LoanProduct,
    requestedLoanAmount: '5000000',
    sanctionedLoanAmount: '0',
    disbursedLoanAmount: '0',
    interestRate: '8.75',
    interestType: 'Floating' as InterestType,
    calculationMethod: settings.defaultCalculationMethod as CalculationMethod,
    loanTenureMonths: '180',
    applicationDate: new Date().toISOString().slice(0, 10),
    processingFeePercent: String(settings.defaultProcessingFeePercent),
    propertyValue: '7500000',
    monthlyIncome: '180000',
    existingObligations: '15000',
    salesOfficerName: currentUserFullName,
    branchName: settings.branchName,
    applicationStatus: 'Lead' as ApplicationStatus,
    remarks: '',
  });

  const [form, setForm] = useState(defaultForm());

  const loadAll = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (productFilter !== 'All') qs.set('product', productFilter);
      if (statusFilter !== 'All') qs.set('status', statusFilter);
      if (officerFilter !== 'All') qs.set('officer', officerFilter);

      const [appRes, custRes] = await Promise.all([
        apiRequest<{ applications: LoanApplication[] }>(`/api/applications?${qs.toString()}`, { onUnauthorized }),
        apiRequest<{ customers: Customer[] }>('/api/customers', { onUnauthorized }),
      ]);
      setApplications(appRes.applications);
      setCustomers(custRes.customers);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load loan applications.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [productFilter, statusFilter, officerFilter]);

  // Auto-open New Application modal if navigated from Customer Detail
  useEffect(() => {
    if (preselectedCustomerId && customers.length > 0) {
      const c = customers.find((x) => x.customerId === preselectedCustomerId);
      setEditingApp(null);
      setForm({
        ...defaultForm(preselectedCustomerId),
        monthlyIncome: c ? String(c.monthlyIncome) : '150000',
        salesOfficerName: c?.assignedSalesOfficer || currentUserFullName,
      });
      setFormError(null);
      setModalOpen(true);
      onClearPreselectedCustomer?.();
    }
  }, [preselectedCustomerId, customers]);

  // Live financial preview via server calculation engine whenever modal parameters change
  useEffect(() => {
    if (!modalOpen) return;
    const principal = Number(form.sanctionedLoanAmount) > 0
      ? Number(form.sanctionedLoanAmount)
      : Number(form.requestedLoanAmount);
    const rate = Number(form.interestRate);
    const tenure = Number(form.loanTenureMonths);
    if (!Number.isFinite(principal) || principal <= 0 || !Number.isFinite(rate) || !Number.isInteger(tenure) || tenure < 1) {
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
          processingFeePercent: Number(form.processingFeePercent) || 0,
          propertyValue: Number(form.propertyValue) || 0,
          monthlyIncome: Number(form.monthlyIncome) || 0,
          existingObligations: Number(form.existingObligations) || 0,
          startDate: form.applicationDate,
        },
        onUnauthorized,
      })
        .then(setCalcPreview)
        .catch(() => setCalcPreview(null));
    }, 180);

    return () => clearTimeout(timer);
  }, [
    modalOpen,
    form.requestedLoanAmount,
    form.sanctionedLoanAmount,
    form.interestRate,
    form.loanTenureMonths,
    form.calculationMethod,
    form.processingFeePercent,
    form.propertyValue,
    form.monthlyIncome,
    form.existingObligations,
    form.applicationDate,
  ]);

  const officers = useMemo(() => {
    const set = new Set<string>();
    applications.forEach((a) => {
      if (a.salesOfficerName) set.add(a.salesOfficerName);
    });
    return Array.from(set).sort();
  }, [applications]);

  const openNewModal = () => {
    const firstCust = customers[0];
    setEditingApp(null);
    setForm({
      ...defaultForm(firstCust?.customerId || ''),
      monthlyIncome: firstCust ? String(firstCust.monthlyIncome) : '180000',
      salesOfficerName: firstCust?.assignedSalesOfficer || currentUserFullName,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (app: LoanApplication) => {
    setEditingApp(app);
    setForm({
      customerId: app.customerId,
      loanProduct: app.loanProduct,
      requestedLoanAmount: String(app.requestedLoanAmount),
      sanctionedLoanAmount: String(app.sanctionedLoanAmount),
      disbursedLoanAmount: String(app.disbursedLoanAmount),
      interestRate: String(app.interestRate),
      interestType: app.interestType,
      calculationMethod: app.calculationMethod,
      loanTenureMonths: String(app.loanTenureMonths),
      applicationDate: app.applicationDate,
      processingFeePercent: String(app.processingFeePercent),
      propertyValue: String(app.propertyValue),
      monthlyIncome: String(app.monthlyIncome),
      existingObligations: String(app.existingObligations),
      salesOfficerName: app.salesOfficerName,
      branchName: app.branchName,
      applicationStatus: app.applicationStatus,
      remarks: app.remarks,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleCustomerSelect = (cid: string) => {
    const found = customers.find((c) => c.customerId === cid);
    setForm((prev) => ({
      ...prev,
      customerId: cid,
      monthlyIncome: found ? String(found.monthlyIncome) : prev.monthlyIncome,
      salesOfficerName: found?.assignedSalesOfficer || prev.salesOfficerName,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        ...form,
        requestedLoanAmount: Number(form.requestedLoanAmount),
        sanctionedLoanAmount: Number(form.sanctionedLoanAmount),
        disbursedLoanAmount: Number(form.disbursedLoanAmount),
        interestRate: Number(form.interestRate),
        loanTenureMonths: Number(form.loanTenureMonths),
        processingFeePercent: Number(form.processingFeePercent),
        propertyValue: Number(form.propertyValue),
        monthlyIncome: Number(form.monthlyIncome),
        existingObligations: Number(form.existingObligations),
      };

      if (editingApp) {
        await apiRequest(`/api/applications/${encodeURIComponent(editingApp.applicationId)}`, {
          method: 'PUT',
          body: payload,
          onUnauthorized,
        });
        onNotify('success', `Application ${editingApp.applicationId} updated.`);
      } else {
        const res = await apiRequest<{ application: LoanApplication }>('/api/applications', {
          method: 'POST',
          body: payload,
          onUnauthorized,
        });
        onNotify('success', `Application ${res.application.applicationId} created with 10-item checklist.`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save loan application.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/applications/${encodeURIComponent(deleteTarget.applicationId)}`, {
        method: 'DELETE',
        onUnauthorized,
      });
      onNotify('success', `Application ${deleteTarget.applicationId} deleted (safety backup created).`);
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Loan Applications
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Manage Home Loan (HL), LAP, Salary LAP, and Business LAP files across all underwriting stages.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Application
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadAll();
          }}
          className="flex min-w-[240px] flex-1 items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search loan applications"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search application ID, borrower, branch, officer..."
              className="w-full rounded-md border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <button
            type="submit"
            className="whitespace-nowrap rounded-md border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Search
          </button>
        </form>

        <select
          aria-label="Filter by loan product"
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800"
        >
          <option value="All">All Products</option>
          {LOAN_PRODUCTS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by application status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800"
        >
          <option value="All">All Statuses</option>
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by sales officer"
          value={officerFilter}
          onChange={(e) => setOfficerFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800"
        >
          <option value="All">All Officers</option>
          {officers.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>

      {/* Applications Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-3 py-3">Application</th>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3">Product & Terms</th>
                <th className="px-3 py-3 text-right">Requested</th>
                <th className="px-3 py-3 text-right">Sanctioned</th>
                <th className="px-2.5 py-3 text-right">LTV</th>
                <th className="px-3 py-3">Officer / Branch</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-500">
                    Loading loan applications...
                  </td>
                </tr>
              ) : applications.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-500">
                    No applications found for the selected criteria.
                  </td>
                </tr>
              ) : (
                applications.map((app) => (
                  <tr key={app.applicationId} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <div className="font-mono text-xs font-semibold text-slate-900">{app.applicationId}</div>
                      <div className="font-mono text-[11px] text-slate-500">{app.applicationDate}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900">{app.customerName}</div>
                      <div className="font-mono text-[11px] text-slate-500">{app.customerId}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-slate-900">{app.loanProduct}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {app.interestRate}% ({app.interestType}) · {app.loanTenureMonths}m
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                      {formatCurrency(app.requestedLoanAmount, sym)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                      {app.sanctionedLoanAmount > 0 ? formatCurrency(app.sanctionedLoanAmount, sym) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                      {app.ltvRatio > 0 ? `${app.ltvRatio.toFixed(1)}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-slate-800">{app.salesOfficerName}</div>
                      <div className="text-[11px] text-slate-500">{app.branchName}</div>
                    </td>
                    <td className={`whitespace-nowrap px-3 py-2.5 text-xs ${getApplicationStatusTone(app.applicationStatus)}`}>
                      {app.applicationStatus}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenChecklist(app.applicationId)}
                          className="whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Docs
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(app)}
                          aria-label={`Edit application ${app.applicationId}`}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          Edit
                        </button>
                        {userRole === 'Admin' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(app)}
                            aria-label={`Delete application ${app.applicationId}`}
                            className="rounded border border-red-200 bg-white p-1 text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Application Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="app-modal-title"
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 id="app-modal-title" className="font-display text-lg font-semibold text-slate-900">
                {editingApp ? `Edit Loan Application (${editingApp.applicationId})` : 'New Loan Application'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close application form"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="grid grid-cols-1 gap-6 px-6 py-5 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-8">
                {formError && (
                  <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="a-customer" className="block text-xs font-medium text-slate-700">
                      Customer *
                    </label>
                    <select
                      id="a-customer"
                      required
                      disabled={Boolean(editingApp)}
                      value={form.customerId}
                      onChange={(e) => handleCustomerSelect(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
                    >
                      <option value="">Select customer...</option>
                      {customers.map((c) => (
                        <option key={c.customerId} value={c.customerId}>
                          {c.customerId} — {c.customerName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="a-product" className="block text-xs font-medium text-slate-700">
                      Loan Product *
                    </label>
                    <select
                      id="a-product"
                      value={form.loanProduct}
                      onChange={(e) => setForm({ ...form, loanProduct: e.target.value as LoanProduct })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {LOAN_PRODUCTS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="a-req" className="block text-xs font-medium text-slate-700">
                      Requested Loan Amount ({sym}) *
                    </label>
                    <input
                      id="a-req"
                      type="number"
                      required
                      min={10000}
                      value={form.requestedLoanAmount}
                      onChange={(e) => setForm({ ...form, requestedLoanAmount: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-sanc" className="block text-xs font-medium text-slate-700">
                      Sanctioned Amount ({sym})
                    </label>
                    <input
                      id="a-sanc"
                      type="number"
                      min={0}
                      value={form.sanctionedLoanAmount}
                      onChange={(e) => setForm({ ...form, sanctionedLoanAmount: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-disb" className="block text-xs font-medium text-slate-700">
                      Disbursed Amount ({sym})
                    </label>
                    <input
                      id="a-disb"
                      type="number"
                      min={0}
                      value={form.disbursedLoanAmount}
                      onChange={(e) => setForm({ ...form, disbursedLoanAmount: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-prop" className="block text-xs font-medium text-slate-700">
                      Property Market Value ({sym})
                    </label>
                    <input
                      id="a-prop"
                      type="number"
                      min={0}
                      value={form.propertyValue}
                      onChange={(e) => setForm({ ...form, propertyValue: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-rate" className="block text-xs font-medium text-slate-700">
                      Interest Rate (% p.a.) *
                    </label>
                    <input
                      id="a-rate"
                      type="number"
                      step="0.05"
                      required
                      min={0}
                      max={45}
                      value={form.interestRate}
                      onChange={(e) => setForm({ ...form, interestRate: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-tenure" className="block text-xs font-medium text-slate-700">
                      Loan Tenure (Months) *
                    </label>
                    <input
                      id="a-tenure"
                      type="number"
                      required
                      min={6}
                      max={480}
                      value={form.loanTenureMonths}
                      onChange={(e) => setForm({ ...form, loanTenureMonths: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-rate-type" className="block text-xs font-medium text-slate-700">
                      Interest Type
                    </label>
                    <select
                      id="a-rate-type"
                      value={form.interestType}
                      onChange={(e) => setForm({ ...form, interestType: e.target.value as InterestType })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="Floating">Floating</option>
                      <option value="Fixed">Fixed</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="a-calc-method" className="block text-xs font-medium text-slate-700">
                      Calculation Method
                    </label>
                    <select
                      id="a-calc-method"
                      value={form.calculationMethod}
                      onChange={(e) => setForm({ ...form, calculationMethod: e.target.value as CalculationMethod })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="Reducing Balance">Reducing Balance</option>
                      {settings.allowFlatRateCalculation && <option value="Flat Rate">Flat Rate</option>}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="a-pf" className="block text-xs font-medium text-slate-700">
                      Processing Fee (%)
                    </label>
                    <input
                      id="a-pf"
                      type="number"
                      step="0.05"
                      min={0}
                      max={25}
                      value={form.processingFeePercent}
                      onChange={(e) => setForm({ ...form, processingFeePercent: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-status" className="block text-xs font-medium text-slate-700">
                      Application Status *
                    </label>
                    <select
                      id="a-status"
                      value={form.applicationStatus}
                      onChange={(e) => setForm({ ...form, applicationStatus: e.target.value as ApplicationStatus })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {APPLICATION_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="a-income" className="block text-xs font-medium text-slate-700">
                      Monthly Income ({sym})
                    </label>
                    <input
                      id="a-income"
                      type="number"
                      min={0}
                      value={form.monthlyIncome}
                      onChange={(e) => setForm({ ...form, monthlyIncome: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-oblig" className="block text-xs font-medium text-slate-700">
                      Existing Monthly Obligations ({sym})
                    </label>
                    <input
                      id="a-oblig"
                      type="number"
                      min={0}
                      value={form.existingObligations}
                      onChange={(e) => setForm({ ...form, existingObligations: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-officer" className="block text-xs font-medium text-slate-700">
                      Sales Officer
                    </label>
                    <input
                      id="a-officer"
                      type="text"
                      value={form.salesOfficerName}
                      onChange={(e) => setForm({ ...form, salesOfficerName: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="a-branch" className="block text-xs font-medium text-slate-700">
                      Branch Name
                    </label>
                    <input
                      id="a-branch"
                      type="text"
                      value={form.branchName}
                      onChange={(e) => setForm({ ...form, branchName: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="a-remarks" className="block text-xs font-medium text-slate-700">
                    Underwriting / Office Remarks
                  </label>
                  <textarea
                    id="a-remarks"
                    rows={2}
                    value={form.remarks}
                    onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Live Calculation Preview Side Panel */}
              <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50 p-4 lg:col-span-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Live Underwriting Calculator
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Computed by server financial engine ({form.calculationMethod})
                  </p>

                  {calcPreview ? (
                    <dl className="mt-4 space-y-2.5 text-sm">
                      <div className="flex justify-between border-b border-slate-200 pb-2">
                        <dt className="text-slate-600">Monthly EMI</dt>
                        <dd className="font-mono font-semibold text-blue-700 tabular-nums">
                          {formatCurrencyExact(calcPreview.emi, sym)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-600">Effective APR</dt>
                        <dd className="font-mono font-medium text-slate-900 tabular-nums">
                          {calcPreview.apr.toFixed(2)}%
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-600">LTV Ratio</dt>
                        <dd className="font-mono font-medium text-slate-900 tabular-nums">
                          {calcPreview.ltvRatio !== null ? `${calcPreview.ltvRatio.toFixed(2)}%` : '—'}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-600">FOIR (Oblig + EMI)</dt>
                        <dd
                          className={`font-mono font-medium tabular-nums ${
                            calcPreview.foirRatio !== null && calcPreview.foirRatio > 60
                              ? 'text-red-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {calcPreview.foirRatio !== null ? `${calcPreview.foirRatio.toFixed(1)}%` : '—'}
                        </dd>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-2">
                        <dt className="text-slate-600">Processing Fee</dt>
                        <dd className="font-mono text-slate-900 tabular-nums">
                          {formatCurrencyExact(calcPreview.processingFee, sym)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-600">Net Disbursement</dt>
                        <dd className="font-mono text-slate-900 tabular-nums">
                          {formatCurrencyExact(calcPreview.netDisbursement, sym)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-600">Total Interest</dt>
                        <dd className="font-mono text-slate-900 tabular-nums">
                          {formatCurrencyExact(calcPreview.totalInterest, sym)}
                        </dd>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-2">
                        <dt className="font-medium text-slate-800">Total Repayment</dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatCurrencyExact(calcPreview.totalRepayment, sym)}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="mt-4 text-xs text-slate-500">
                      Enter valid loan amount, rate, and tenure to preview EMI, APR, LTV, and FOIR.
                    </p>
                  )}
                </div>

                <div className="mt-6 flex flex-col gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : editingApp ? 'Save Application' : 'Create Application'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Loan Application"
        message={
          deleteTarget
            ? `Are you sure you want to permanently remove application ${deleteTarget.applicationId} (${deleteTarget.customerName}) and its document checklist? An automatic backup snapshot will be created before deletion.`
            : ''
        }
        confirmLabel="Delete Application"
        destructive
        busy={deleting}
        onConfirm={() => void handleDeleteConfirm()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
