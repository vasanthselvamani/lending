import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldAlert, UserPlus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuditLogEntry, StaffUser, UserRole } from '../types/lending';
import { ConfirmDialog } from './ConfirmDialog';

interface UsersViewProps {
  currentUser: StaffUser;
  defaultBranch: string;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onUnauthorized: () => void;
}

export const UsersView: React.FC<UsersViewProps> = ({
  currentUser,
  defaultBranch,
  onNotify,
  onUnauthorized,
}) => {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [auditSearch, setAuditSearch] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    username: '',
    fullName: '',
    email: '',
    role: 'Loan Officer' as UserRole,
    branchName: defaultBranch,
    password: '',
  });
  const [saving, setSaving] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<StaffUser | null>(null);
  const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  const isAdmin = currentUser.role === 'Admin';

  const loadData = async () => {
    setLoading(true);
    try {
      const logsRes = await apiRequest<{ auditLogs: AuditLogEntry[] }>('/api/audit-logs', { onUnauthorized });
      setAuditLogs(logsRes.auditLogs);
      if (isAdmin) {
        const usersRes = await apiRequest<{ users: StaffUser[] }>('/api/users', { onUnauthorized });
        setUsers(usersRes.users);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load user data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [isAdmin]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: newUser,
        onUnauthorized,
      });
      onNotify('success', `Staff account "${newUser.username}" created.`);
      setAddOpen(false);
      setNewUser({
        username: '',
        fullName: '',
        email: '',
        role: 'Loan Officer',
        branchName: defaultBranch,
        password: '',
      });
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to create staff account.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!toggleTarget) return;
    const nextStatus = toggleTarget.status === 'Active' ? 'Disabled' : 'Active';
    setSaving(true);
    try {
      await apiRequest(`/api/users/${encodeURIComponent(toggleTarget.userId)}`, {
        method: 'PUT',
        body: { status: nextStatus },
        onUnauthorized,
      });
      onNotify('success', `User ${toggleTarget.username} marked ${nextStatus}.`);
      setToggleTarget(null);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update user status.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSaving(true);
    try {
      await apiRequest(`/api/users/${encodeURIComponent(resetTarget.userId)}`, {
        method: 'PUT',
        body: { newPassword: resetPasswordVal },
        onUnauthorized,
      });
      onNotify('success', `Password updated for ${resetTarget.username}.`);
      setResetTarget(null);
      setResetPasswordVal('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSaving(false);
    }
  };

  const filteredLogs = auditLogs.filter((entry) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return `${entry.action} ${entry.username} ${entry.entityType} ${entry.entityId} ${entry.details}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            User Management & Audit Trail
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Manage Administrator and Loan Officer access with scrypt password hashing and full activity audit logs.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Add Staff User
          </button>
        )}
      </div>

      {!isAdmin ? (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <p className="font-semibold">Role-Based Access Notice</p>
            <p className="mt-0.5 text-xs">
              You are signed in as a <strong>Loan Officer</strong>. Creating or modifying staff accounts requires Administrator privileges. Your personal activity audit logs are shown below.
            </p>
          </div>
        </div>
      ) : (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Office Staff Accounts ({users.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">User ID</th>
                  <th className="px-4 py-3">Staff Member</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Sign In</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                      Loading staff directory...
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.userId} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{u.userId}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{u.fullName}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {u.username} · {u.email}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800">{u.role}</td>
                      <td className="px-4 py-3 text-slate-700">{u.branchName}</td>
                      <td
                        className={`px-4 py-3 text-xs font-semibold ${
                          u.status === 'Active' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {u.status}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">
                        {u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setResetPasswordVal('');
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                            Reset Password
                          </button>
                          {u.userId !== currentUser.userId && (
                            <button
                              type="button"
                              onClick={() => setToggleTarget(u)}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              {u.status === 'Active' ? 'Disable' : 'Enable'}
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
        </section>
      )}

      {/* Audit Logs */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              System Audit Logs ({filteredLogs.length})
            </h2>
            <p className="text-xs text-slate-500">Recorded in local data/audit_logs.csv</p>
          </div>
          <input
            type="search"
            aria-label="Filter audit logs"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Filter by action, user, entity..."
            className="w-64 rounded-md border border-slate-300 px-3 py-1.5 text-xs"
          />
        </div>
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 font-semibold text-slate-600">
              <tr className="border-b border-slate-200">
                <th className="px-4 py-2.5">Timestamp (UTC)</th>
                <th className="px-4 py-2.5">User</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Entity</th>
                <th className="px-4 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredLogs.map((log) => (
                <tr key={log.logId} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                    {log.timestamp.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className="font-medium text-slate-900">{log.username}</span>{' '}
                    <span className="text-slate-400">({log.role})</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono font-medium text-slate-800">
                    {log.action}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">
                    {log.entityType} · {log.entityId}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add User Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-user-title"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 id="add-user-title" className="font-display text-base font-semibold text-slate-900">
                Create Staff Account
              </h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label="Close modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="space-y-3.5 px-5 py-4">
              <div>
                <label htmlFor="u-full" className="block text-xs font-medium text-slate-700">
                  Full Name *
                </label>
                <input
                  id="u-full"
                  type="text"
                  required
                  value={newUser.fullName}
                  onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="u-name" className="block text-xs font-medium text-slate-700">
                    Username *
                  </label>
                  <input
                    id="u-name"
                    type="text"
                    required
                    value={newUser.username}
                    onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="u-role" className="block text-xs font-medium text-slate-700">
                    Role *
                  </label>
                  <select
                    id="u-role"
                    value={newUser.role}
                    onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="Loan Officer">Loan Officer</option>
                    <option value="Admin">Admin</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="u-email" className="block text-xs font-medium text-slate-700">
                  Work Email *
                </label>
                <input
                  id="u-email"
                  type="email"
                  required
                  value={newUser.email}
                  onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="u-branch" className="block text-xs font-medium text-slate-700">
                  Branch
                </label>
                <input
                  id="u-branch"
                  type="text"
                  value={newUser.branchName}
                  onChange={(e) => setNewUser({ ...newUser, branchName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="u-pass" className="block text-xs font-medium text-slate-700">
                  Initial Password (min. 8 characters) *
                </label>
                <input
                  id="u-pass"
                  type="password"
                  required
                  minLength={8}
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {saving ? 'Creating...' : 'Create Staff User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-pass-title"
        >
          <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <h2 id="reset-pass-title" className="font-display text-base font-semibold text-slate-900">
              Reset Password for {resetTarget.username}
            </h2>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="new-pass-val" className="block text-xs font-medium text-slate-700">
                  New Password (min. 8 characters)
                </label>
                <input
                  id="new-pass-val"
                  type="password"
                  required
                  minLength={8}
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-blue-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.status === 'Active' ? 'Disable Staff Account' : 'Enable Staff Account'}
        message={
          toggleTarget
            ? `Are you sure you want to ${toggleTarget.status === 'Active' ? 'disable' : 're-enable'} ${toggleTarget.fullName} (${toggleTarget.username})? Disabling immediately revokes active sessions.`
            : ''
        }
        confirmLabel={toggleTarget?.status === 'Active' ? 'Disable Account' : 'Enable Account'}
        destructive={toggleTarget?.status === 'Active'}
        busy={saving}
        onConfirm={() => void handleToggleStatus()}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
};
