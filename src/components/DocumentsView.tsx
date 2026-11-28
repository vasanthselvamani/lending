import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Save } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getDocumentStatusTone } from '../lib/formatters';
import type {
  DocumentChecklistItem,
  DocumentStatus,
  LoanApplication,
} from '../types/lending';

interface DocumentsViewProps {
  initialApplicationId?: string | null;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onUnauthorized: () => void;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  initialApplicationId,
  onNotify,
  onUnauthorized,
}) => {
  const [applications, setApplications] = useState<LoanApplication[]>([]);
  const [selectedAppId, setSelectedAppId] = useState<string>(initialApplicationId || '');
  const [items, setItems] = useState<DocumentChecklistItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { status: DocumentStatus; referenceNote: string }>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    const loadApps = async () => {
      try {
        const res = await apiRequest<{ applications: LoanApplication[] }>('/api/applications', {
          onUnauthorized,
        });
        setApplications(res.applications);
        if (initialApplicationId) {
          setSelectedAppId(initialApplicationId);
        } else if (res.applications.length > 0 && !selectedAppId) {
          setSelectedAppId(res.applications[0].applicationId);
        }
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to load applications.');
      }
    };
    void loadApps();
  }, [initialApplicationId]);

  const loadChecklist = async (appId: string) => {
    if (!appId) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ documents: DocumentChecklistItem[] }>(
        `/api/documents?applicationId=${encodeURIComponent(appId)}`,
        { onUnauthorized },
      );
      setItems(res.documents);
      const nextDrafts: Record<string, { status: DocumentStatus; referenceNote: string }> = {};
      res.documents.forEach((doc) => {
        nextDrafts[doc.checklistId] = {
          status: doc.status,
          referenceNote: doc.referenceNote,
        };
      });
      setDrafts(nextDrafts);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load document checklist.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadChecklist(selectedAppId);
  }, [selectedAppId]);

  const selectedApp = useMemo(
    () => applications.find((a) => a.applicationId === selectedAppId) || null,
    [applications, selectedAppId],
  );

  const summary = useMemo(() => {
    const total = items.length;
    const verified = items.filter((i) => i.status === 'Verified').length;
    const received = items.filter((i) => i.status === 'Received').length;
    const rejected = items.filter((i) => i.status === 'Rejected').length;
    const pending = total - verified - received - rejected;
    return { total, verified, received, rejected, pending };
  }, [items]);

  const handleSaveItem = async (item: DocumentChecklistItem) => {
    const draft = drafts[item.checklistId];
    if (!draft) return;
    setSavingId(item.checklistId);
    try {
      await apiRequest(`/api/documents/${encodeURIComponent(item.checklistId)}`, {
        method: 'PUT',
        body: draft,
        onUnauthorized,
      });
      onNotify('success', `Updated "${item.documentName}" to ${draft.status}.`);
      await loadChecklist(selectedAppId);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save document status.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
          Document Verification Checklist
        </h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Track collection and verification status for every loan file. Sensitive document contents and raw Aadhaar numbers are never stored in CSV files.
        </p>
      </div>

      {/* Application Selector & Progress Summary */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <label htmlFor="doc-app-select" className="block text-xs font-medium text-slate-600">
            Select Loan Application
          </label>
          <select
            id="doc-app-select"
            value={selectedAppId}
            onChange={(e) => setSelectedAppId(e.target.value)}
            className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {applications.map((app) => (
              <option key={app.applicationId} value={app.applicationId}>
                {app.applicationId} — {app.customerName} ({app.loanProduct} · {app.applicationStatus})
              </option>
            ))}
          </select>
          {selectedApp && (
            <p className="mt-2 text-xs text-slate-500">
              Branch: {selectedApp.branchName} · Officer: {selectedApp.salesOfficerName} · Status:{' '}
              <span className="font-semibold text-slate-800">{selectedApp.applicationStatus}</span>
            </p>
          )}
        </div>

        <div className="flex flex-col justify-center lg:col-span-6">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium">Verification Progress</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {summary.verified} / {summary.total} Verified
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-emerald-600 transition-all"
              style={{ width: `${summary.total > 0 ? (summary.verified / summary.total) * 100 : 0}%` }}
            />
          </div>
          <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
            <span>
              Verified: <strong className="font-mono text-emerald-700">{summary.verified}</strong>
            </span>
            <span>
              Received: <strong className="font-mono text-blue-700">{summary.received}</strong>
            </span>
            <span>
              Pending: <strong className="font-mono text-amber-700">{summary.pending}</strong>
            </span>
            <span>
              Rejected: <strong className="font-mono text-red-700">{summary.rejected}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Checklist Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Document Requirement</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Verification Reference / Note</th>
                <th className="px-4 py-3">Last Verified By</th>
                <th className="px-4 py-3 text-right">Save</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                    Loading document checklist...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                    No document checklist items found for this application.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const draft = drafts[item.checklistId] || {
                    status: item.status,
                    referenceNote: item.referenceNote,
                  };
                  const isDirty =
                    draft.status !== item.status || draft.referenceNote !== item.referenceNote;

                  return (
                    <tr key={item.checklistId} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {item.status === 'Verified' && (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                          )}
                          <span className="font-medium text-slate-900">{item.documentName}</span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">{item.checklistId}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Status for ${item.documentName}`}
                          value={draft.status}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [item.checklistId]: {
                                ...draft,
                                status: e.target.value as DocumentStatus,
                              },
                            }))
                          }
                          className={`rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs ${getDocumentStatusTone(
                            draft.status,
                          )}`}
                        >
                          <option value="Pending">Pending</option>
                          <option value="Received">Received</option>
                          <option value="Verified">Verified</option>
                          <option value="Rejected">Rejected</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          aria-label={`Reference note for ${item.documentName}`}
                          value={draft.referenceNote}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [item.checklistId]: {
                                ...draft,
                                referenceNote: e.target.value,
                              },
                            }))
                          }
                          placeholder="Verification reference or office remark..."
                          className="w-full min-w-[220px] rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800"
                        />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>{item.verifiedBy || '—'}</div>
                        <div className="font-mono text-[11px] text-slate-400">{item.updatedDate}</div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={!isDirty || savingId === item.checklistId}
                          onClick={() => void handleSaveItem(item)}
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
                            isDirty
                              ? 'bg-blue-700 text-white hover:bg-blue-800'
                              : 'border border-slate-200 bg-slate-50 text-slate-400'
                          }`}
                        >
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                          {savingId === item.checklistId ? 'Saving...' : 'Update'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
