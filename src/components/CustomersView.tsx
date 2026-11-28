import React, { useEffect, useState } from 'react';
import { Eye, Pencil, Plus, Search, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrency, getApplicationStatusTone } from '../lib/formatters';
import type {
  AadhaarStatus,
  Customer,
  CustomerType,
  LoanApplication,
  OfficeSettings,
} from '../types/lending';

interface CustomerWithCount extends Customer {
  linkedApplicationsCount: number;
}

interface CustomersViewProps {
  settings: OfficeSettings;
  currentUserFullName: string;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onStartApplicationForCustomer: (customerId: string) => void;
  onUnauthorized: () => void;
}

const EMPTY_FORM = {
  customerName: '',
  mobileNumber: '',
  emailAddress: '',
  residentialAddress: '',
  dateOfBirth: '',
  panNumber: '',
  aadhaarVerificationStatus: 'Pending' as AadhaarStatus,
  aadhaarReferenceId: '',
  occupation: '',
  monthlyIncome: '',
  employerOrBusinessName: '',
  customerType: 'Salaried' as CustomerType,
  assignedSalesOfficer: '',
};

export const CustomersView: React.FC<CustomersViewProps> = ({
  settings,
  currentUserFullName,
  onNotify,
  onStartApplicationForCustomer,
  onUnauthorized,
}) => {
  const [customers, setCustomers] = useState<CustomerWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [aadhaarFilter, setAadhaarFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(null);
  const [detailApps, setDetailApps] = useState<LoanApplication[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const sym = settings.currencySymbol || '₹';

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (typeFilter !== 'All') qs.set('type', typeFilter);
      if (aadhaarFilter !== 'All') qs.set('aadhaar', aadhaarFilter);
      const res = await apiRequest<{ customers: CustomerWithCount[] }>(`/api/customers?${qs.toString()}`, {
        onUnauthorized,
      });
      setCustomers(res.customers);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load customers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCustomers();
  }, [typeFilter, aadhaarFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadCustomers();
  };

  const openAddModal = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, assignedSalesOfficer: currentUserFullName });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (c: Customer) => {
    setEditingId(c.customerId);
    setForm({
      customerName: c.customerName,
      mobileNumber: c.mobileNumber,
      emailAddress: c.emailAddress,
      residentialAddress: c.residentialAddress,
      dateOfBirth: c.dateOfBirth,
      panNumber: c.panNumber,
      aadhaarVerificationStatus: c.aadhaarVerificationStatus,
      aadhaarReferenceId: c.aadhaarReferenceId,
      occupation: c.occupation,
      monthlyIncome: String(c.monthlyIncome),
      employerOrBusinessName: c.employerOrBusinessName,
      customerType: c.customerType,
      assignedSalesOfficer: c.assignedSalesOfficer,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openDetails = async (customerId: string) => {
    setLoadingDetail(true);
    try {
      const res = await apiRequest<{ customer: Customer; linkedApplications: LoanApplication[] }>(
        `/api/customers/${encodeURIComponent(customerId)}`,
        { onUnauthorized },
      );
      setDetailCustomer(res.customer);
      setDetailApps(res.linkedApplications);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load customer details.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const digitsRef = form.aadhaarReferenceId.replace(/[\s-]/g, '');
    if (/\b\d{12}\b/.test(digitsRef)) {
      setFormError('Do not enter a raw 12-digit Aadhaar number. Use a verification reference code (e.g. UID-VER-4821).');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        monthlyIncome: Number(form.monthlyIncome),
      };
      if (editingId) {
        await apiRequest(`/api/customers/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: payload,
          onUnauthorized,
        });
        onNotify('success', `Customer ${editingId} updated successfully.`);
      } else {
        const created = await apiRequest<{ customer: Customer }>('/api/customers', {
          method: 'POST',
          body: payload,
          onUnauthorized,
        });
        onNotify('success', `Customer ${created.customer.customerId} registered.`);
      }
      setModalOpen(false);
      await loadCustomers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save customer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Customer Directory
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Register borrowers, track KYC verification status, and link multiple loan applications per customer.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Customer
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <form onSubmit={handleSearchSubmit} className="flex min-w-[260px] flex-1 items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search customers by name, ID, PAN, mobile, or officer"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID, name, PAN, mobile, or officer..."
              className="w-full rounded-md border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
          <button
            type="submit"
            className="whitespace-nowrap rounded-md border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Search
          </button>
        </form>

        <div className="flex items-center gap-2">
          <label htmlFor="cust-type-filter" className="text-xs font-medium text-slate-600">
            Segment
          </label>
          <select
            id="cust-type-filter"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800"
          >
            <option value="All">All Segments</option>
            <option value="Salaried">Salaried</option>
            <option value="Self-employed">Self-employed</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="cust-aadhaar-filter" className="text-xs font-medium text-slate-600">
            Aadhaar KYC
          </label>
          <select
            id="cust-aadhaar-filter"
            value={aadhaarFilter}
            onChange={(e) => setAadhaarFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800"
          >
            <option value="All">All Statuses</option>
            <option value="Verified">Verified</option>
            <option value="Pending">Pending</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Customer ID</th>
                <th className="px-4 py-3">Name & Contact</th>
                <th className="px-4 py-3">PAN & Aadhaar KYC</th>
                <th className="px-4 py-3">Segment & Employer</th>
                <th className="px-4 py-3 text-right">Monthly Income</th>
                <th className="px-4 py-3">Sales Officer</th>
                <th className="px-4 py-3 text-right">Loans</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                    Loading customer records...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                    No customers match your current filter. Click &ldquo;Add Customer&rdquo; to register a new borrower.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.customerId} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900">
                      <div>{c.customerId}</div>
                      <div className="text-[11px] font-normal text-slate-500">{c.createdDate}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{c.customerName}</div>
                      <div className="text-xs text-slate-500">
                        <span className="font-mono">{c.mobileNumber}</span> · {c.emailAddress || 'No email'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-medium text-slate-900">{c.panNumber}</div>
                      <div
                        className={`text-xs ${
                          c.aadhaarVerificationStatus === 'Verified'
                            ? 'text-emerald-700 font-medium'
                            : c.aadhaarVerificationStatus === 'Rejected'
                              ? 'text-red-700 font-medium'
                              : 'text-amber-700 font-medium'
                        }`}
                      >
                        Aadhaar: {c.aadhaarVerificationStatus}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-800">{c.customerType}</div>
                      <div className="max-w-[200px] truncate text-xs text-slate-500">
                        {c.employerOrBusinessName || c.occupation}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                      {formatCurrency(c.monthlyIncome, sym)}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{c.assignedSalesOfficer}</td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums">
                      {c.linkedApplicationsCount}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openDetails(c.customerId)}
                          aria-label={`View details for ${c.customerName}`}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          aria-label={`Edit ${c.customerName}`}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Customer Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="customer-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 id="customer-modal-title" className="font-display text-lg font-semibold text-slate-900">
                {editingId ? `Edit Customer (${editingId})` : 'Register New Customer'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close customer form"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 px-6 py-5">
              {formError && (
                <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="c-name" className="block text-xs font-medium text-slate-700">
                    Customer Full Name *
                  </label>
                  <input
                    id="c-name"
                    type="text"
                    required
                    value={form.customerName}
                    onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="c-mobile" className="block text-xs font-medium text-slate-700">
                    Mobile Number *
                  </label>
                  <input
                    id="c-mobile"
                    type="tel"
                    required
                    value={form.mobileNumber}
                    onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                    placeholder="9820012345"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="c-email" className="block text-xs font-medium text-slate-700">
                    Email Address
                  </label>
                  <input
                    id="c-email"
                    type="email"
                    value={form.emailAddress}
                    onChange={(e) => setForm({ ...form, emailAddress: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="c-dob" className="block text-xs font-medium text-slate-700">
                    Date of Birth
                  </label>
                  <input
                    id="c-dob"
                    type="date"
                    value={form.dateOfBirth}
                    onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="c-pan" className="block text-xs font-medium text-slate-700">
                    PAN Number *
                  </label>
                  <input
                    id="c-pan"
                    type="text"
                    required
                    maxLength={10}
                    value={form.panNumber}
                    onChange={(e) => setForm({ ...form, panNumber: e.target.value.toUpperCase() })}
                    placeholder="ABCDE1234F"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="c-aadhaar-status" className="block text-xs font-medium text-slate-700">
                    Aadhaar Verification Status
                  </label>
                  <select
                    id="c-aadhaar-status"
                    value={form.aadhaarVerificationStatus}
                    onChange={(e) =>
                      setForm({ ...form, aadhaarVerificationStatus: e.target.value as AadhaarStatus })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Verified">Verified</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="c-aadhaar-ref" className="block text-xs font-medium text-slate-700">
                    Aadhaar Verification Ref (Never Raw Number)
                  </label>
                  <input
                    id="c-aadhaar-ref"
                    type="text"
                    value={form.aadhaarReferenceId}
                    onChange={(e) => setForm({ ...form, aadhaarReferenceId: e.target.value })}
                    placeholder="e.g. UID-VER-4821"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="c-type" className="block text-xs font-medium text-slate-700">
                    Customer Type *
                  </label>
                  <select
                    id="c-type"
                    value={form.customerType}
                    onChange={(e) => setForm({ ...form, customerType: e.target.value as CustomerType })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="Salaried">Salaried</option>
                    <option value="Self-employed">Self-employed</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="c-occupation" className="block text-xs font-medium text-slate-700">
                    Occupation / Designation
                  </label>
                  <input
                    id="c-occupation"
                    type="text"
                    value={form.occupation}
                    onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="c-employer" className="block text-xs font-medium text-slate-700">
                    Employer or Business Name
                  </label>
                  <input
                    id="c-employer"
                    type="text"
                    value={form.employerOrBusinessName}
                    onChange={(e) => setForm({ ...form, employerOrBusinessName: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="c-income" className="block text-xs font-medium text-slate-700">
                    Monthly Income ({sym}) *
                  </label>
                  <input
                    id="c-income"
                    type="number"
                    required
                    min={1000}
                    value={form.monthlyIncome}
                    onChange={(e) => setForm({ ...form, monthlyIncome: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="c-officer" className="block text-xs font-medium text-slate-700">
                    Assigned Sales Officer
                  </label>
                  <input
                    id="c-officer"
                    type="text"
                    value={form.assignedSalesOfficer}
                    onChange={(e) => setForm({ ...form, assignedSalesOfficer: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="c-address" className="block text-xs font-medium text-slate-700">
                  Residential Address *
                </label>
                <textarea
                  id="c-address"
                  rows={2}
                  required
                  value={form.residentialAddress}
                  onChange={(e) => setForm({ ...form, residentialAddress: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <p className="text-xs text-slate-500">
                KYC Privacy Safeguard: Raw 12-digit Aadhaar numbers and sensitive KYC document contents are blocked from plain CSV storage.
              </p>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Register Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer Detail Drawer/Modal */}
      {(detailCustomer || loadingDetail) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="customer-detail-title"
        >
          <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 id="customer-detail-title" className="font-display text-lg font-semibold text-slate-900">
                  {detailCustomer?.customerName || 'Loading profile...'}
                </h2>
                {detailCustomer && (
                  <p className="font-mono text-xs text-slate-500">
                    {detailCustomer.customerId} · Registered {detailCustomer.createdDate}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailCustomer(null)}
                aria-label="Close customer profile"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {loadingDetail || !detailCustomer ? (
              <div className="p-6 text-sm text-slate-500">Loading customer profile...</div>
            ) : (
              <div className="flex-1 space-y-6 overflow-y-auto p-6">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Mobile</p>
                    <p className="font-mono text-slate-900">{detailCustomer.mobileNumber}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Email</p>
                    <p className="text-slate-900">{detailCustomer.emailAddress || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">PAN Number</p>
                    <p className="font-mono text-slate-900">{detailCustomer.panNumber}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Aadhaar KYC Status</p>
                    <p className="text-slate-900">
                      {detailCustomer.aadhaarVerificationStatus} ({detailCustomer.aadhaarReferenceId || 'No ref'})
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Segment & Occupation</p>
                    <p className="text-slate-900">
                      {detailCustomer.customerType} · {detailCustomer.occupation}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Monthly Income</p>
                    <p className="font-mono font-semibold text-slate-900">
                      {formatCurrency(detailCustomer.monthlyIncome, sym)}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-slate-500">Employer / Business</p>
                    <p className="text-slate-900">{detailCustomer.employerOrBusinessName || '—'}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-slate-500">Residential Address</p>
                    <p className="text-slate-900">{detailCustomer.residentialAddress}</p>
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Linked Loan Applications ({detailApps.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        const cid = detailCustomer.customerId;
                        setDetailCustomer(null);
                        onStartApplicationForCustomer(cid);
                      }}
                      className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      New Loan Application
                    </button>
                  </div>

                  {detailApps.length === 0 ? (
                    <p className="rounded-md border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                      No loan applications linked to this customer yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 rounded-md border border-slate-200">
                      {detailApps.map((app) => (
                        <div key={app.applicationId} className="flex items-center justify-between p-3.5 text-sm">
                          <div>
                            <p className="font-mono text-xs font-semibold text-slate-900">
                              {app.applicationId} · {app.loanProduct}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              Applied {app.applicationDate} · Requested {formatCurrency(app.requestedLoanAmount, sym)}
                            </p>
                          </div>
                          <span className={`text-xs ${getApplicationStatusTone(app.applicationStatus)}`}>
                            {app.applicationStatus}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
