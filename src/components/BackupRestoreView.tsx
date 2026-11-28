import React, { useEffect, useState } from 'react';
import { Archive, Download, RotateCcw } from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { formatBytes } from '../lib/formatters';
import type { BackupMetadata, CsvTableHealth, UserRole } from '../types/lending';
import { ConfirmDialog } from './ConfirmDialog';

interface BackupRestoreViewProps {
  userRole: UserRole;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onUnauthorized: () => void;
}

export const BackupRestoreView: React.FC<BackupRestoreViewProps> = ({
  userRole,
  onNotify,
  onUnauthorized,
}) => {
  const [tables, setTables] = useState<CsvTableHealth[]>([]);
  const [backups, setBackups] = useState<BackupMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState('');
  const [creating, setCreating] = useState(false);

  const [restoreTarget, setRestoreTarget] = useState<BackupMetadata | null>(null);
  const [restoring, setRestoring] = useState(false);

  const isAdmin = userRole === 'Admin';

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ tables: CsvTableHealth[]; backups: BackupMetadata[] }>(
        '/api/backups/status',
        { onUnauthorized },
      );
      setTables(res.tables);
      setBackups(res.backups);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load CSV storage health.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiRequest<{ backup: BackupMetadata }>('/api/backups/create', {
        method: 'POST',
        body: { reason: reason.trim() || 'Manual office backup snapshot' },
        onUnauthorized,
      });
      onNotify('success', `Backup snapshot ${res.backup.backupId} created successfully.`);
      setReason('');
      await loadStatus();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Backup creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      await apiRequest('/api/backups/restore', {
        method: 'POST',
        body: { backupId: restoreTarget.backupId },
        onUnauthorized,
      });
      onNotify(
        'success',
        `Restored CSV database from ${restoreTarget.backupId}. A pre-restore safety snapshot was saved automatically.`,
      );
      setRestoreTarget(null);
      await loadStatus();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setRestoring(false);
    }
  };

  const handleDownloadTable = async (tableName: string) => {
    try {
      await downloadAuthenticatedFile(
        `/api/backups/download/${encodeURIComponent(tableName)}`,
        `${tableName}.csv`,
      );
      onNotify('success', `Downloaded ${tableName}.csv (formula-injection protected).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
          CSV Storage Health, Backup & Restore
        </h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Inspect all 9 local CSV tables, create timestamped backups, download sanitized tables, and recover safely from snapshots.
        </p>
      </div>

      {/* Manual Backup Action Bar */}
      <form
        onSubmit={handleCreateBackup}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-5"
      >
        <div className="min-w-[260px] flex-1">
          <label htmlFor="backup-reason" className="block text-xs font-medium text-slate-700">
            Snapshot Description / Label
          </label>
          <input
            id="backup-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. End-of-day closing snapshot"
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
        >
          <Archive className="h-4 w-4" aria-hidden="true" />
          {creating ? 'Creating Snapshot...' : 'Create Backup Snapshot'}
        </button>
      </form>

      {/* CSV Storage Architecture Health */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Local CSV Tables (Protected Directory: data/)
          </h2>
          <p className="text-xs text-slate-500">
            CSV files are never served publicly over HTTP. Writes use atomic temporary-file replacement with serialized locking.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">CSV File</th>
                <th className="px-4 py-3 text-right">Records</th>
                <th className="px-4 py-3 text-right">File Size</th>
                <th className="px-4 py-3">Last Updated (UTC)</th>
                {isAdmin && <th className="px-4 py-3 text-right">Authorized Export</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 5 : 4} className="px-4 py-8 text-center text-sm text-slate-500">
                    Inspecting CSV storage...
                  </td>
                </tr>
              ) : (
                tables.map((t) => (
                  <tr key={t.tableName} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900">{t.fileName}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">{t.rowCount}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {formatBytes(t.sizeBytes)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">
                      {t.lastModified.slice(0, 19).replace('T', ' ')}
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDownloadTable(t.tableName)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Download CSV
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Available Backup Snapshots */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Backup Snapshots ({backups.length})
          </h2>
          <p className="text-xs text-slate-500">
            Restoring a snapshot automatically creates a safety backup of the current state before replacing CSV files.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Snapshot ID</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Created By</th>
                <th className="px-4 py-3 text-right">Files / Size</th>
                <th className="px-4 py-3 text-right">Recovery</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                    No backup snapshots created yet. Create a manual snapshot above.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.backupId} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900">{b.backupId}</td>
                    <td className="px-4 py-3 text-slate-700">{b.reason}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{b.createdBy}</div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {b.createdAt.slice(0, 19).replace('T', ' ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {b.fileCount} files · {formatBytes(b.totalSizeBytes)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isAdmin ? (
                        <button
                          type="button"
                          onClick={() => setRestoreTarget(b)}
                          className="inline-flex items-center gap-1 rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Restore
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Admin only</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title="Restore Local CSV Database"
        message={
          restoreTarget
            ? `Restoring snapshot "${restoreTarget.backupId}" will replace all current CSV tables with the data from ${restoreTarget.createdAt.slice(0, 19).replace('T', ' ')} UTC. A pre-restore safety snapshot of your current data will be saved automatically.`
            : ''
        }
        confirmLabel="Restore Database"
        destructive
        requireTypedText="RESTORE"
        busy={restoring}
        onConfirm={() => void handleConfirmRestore()}
        onCancel={() => setRestoreTarget(null)}
      />
    </div>
  );
};
