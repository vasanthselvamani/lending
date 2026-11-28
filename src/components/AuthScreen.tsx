import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { StaffUser } from '../types/lending';

interface AuthScreenProps {
  needsSetup: boolean;
  envPasscodeActive: boolean;
  institutionName: string;
  branchName: string;
  onAuthenticated: (payload: { user: StaffUser; token: string; expiresAt: number }) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  needsSetup,
  envPasscodeActive,
  institutionName,
  branchName,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [fullName, setFullName] = useState(needsSetup ? 'Office Administrator' : '');
  const [email, setEmail] = useState(needsSetup ? 'admin@meridianlending.local' : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Administrator password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiRequest<{ user: StaffUser; token: string; expiresAt: number }>('/api/auth/bootstrap', {
        method: 'POST',
        body: { username, fullName, email, password, branchName },
      });
      onAuthenticated(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete administrator setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiRequest<{ user: StaffUser; token: string; expiresAt: number }>('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      onAuthenticated(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid username or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Left Institutional Panel */}
      <div className="hidden w-[44%] flex-col justify-between bg-slate-900 p-12 text-white lg:flex">
        <div>
          <div className="flex items-center gap-3">
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <rect width="36" height="36" rx="6" fill="#1D4ED8" />
              <path d="M9 25V11H13.2L18 19.2L22.8 11H27V25H23.6V16.6L19.4 23.6H16.6L12.4 16.6V25H9Z" fill="white" />
            </svg>
            <span className="font-display text-lg font-semibold tracking-tight text-white">
              {institutionName}
            </span>
          </div>

          <div className="mt-16 max-w-md space-y-5">
            <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-white [text-wrap:balance]">
              Internal Lending Office Management System
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Centralized internal operations desk for Home Loan (HL), Loan Against Property (LAP),
              Salary LAP, and Business LAP workflows. Built with local CSV storage, financial
              calculation engine, PDFKit document generation, and full audit trails.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-2 gap-6 border-t border-slate-800 pt-8 text-xs text-slate-300">
            <div>
              <p className="font-semibold text-white">Supported Facilities</p>
              <p className="mt-1 leading-relaxed text-slate-400">
                Home Loan (HL) · LAP · Salary LAP · Business LAP
              </p>
            </div>
            <div>
              <p className="font-semibold text-white">Office Controls</p>
              <p className="mt-1 leading-relaxed text-slate-400">
                Role-based staff access · Scrypt password hashing · Local CSV backups
              </p>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          {branchName} · Internal Office Use Only · No Public Data Exposure
        </p>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <p className="font-display text-xl font-semibold text-slate-900">{institutionName}</p>
            <p className="mt-1 text-sm text-slate-500">Internal Lending Office Management System</p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-8">
            <div className="mb-6">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md bg-blue-50 text-blue-700">
                {needsSetup ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
              </div>
              <h2 className="font-display text-xl font-semibold text-slate-900">
                {needsSetup ? 'First-Run Administrator Setup' : 'Staff Sign In'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {needsSetup
                  ? 'Create the initial office administrator account to unlock the lending workspace.'
                  : 'Enter your staff credentials to access the lending office ledger.'}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            {needsSetup ? (
              <form onSubmit={handleBootstrap} className="space-y-4">
                <div>
                  <label htmlFor="setup-fullname" className="block text-sm font-medium text-slate-700">
                    Administrator Full Name
                  </label>
                  <input
                    id="setup-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="setup-username" className="block text-sm font-medium text-slate-700">
                      Username
                    </label>
                    <input
                      id="setup-username"
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-email" className="block text-sm font-medium text-slate-700">
                      Work Email
                    </label>
                    <input
                      id="setup-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="setup-password" className="block text-sm font-medium text-slate-700">
                    Create Password (min. 8 characters)
                  </label>
                  <input
                    id="setup-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter strong password"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div>
                  <label htmlFor="setup-confirm" className="block text-sm font-medium text-slate-700">
                    Confirm Password
                  </label>
                  <input
                    id="setup-confirm"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 w-full rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                >
                  {submitting ? 'Configuring Office Account...' : 'Create Administrator Account'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="login-username" className="block text-sm font-medium text-slate-700">
                    Username or Email
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. admin"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div>
                  <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                {envPasscodeActive && (
                  <p className="text-xs text-slate-500">
                    Server administrator passcode override is active for username <span className="font-mono">admin</span>.
                  </p>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 w-full rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                >
                  {submitting ? 'Signing In...' : 'Sign In to Lending Desk'}
                </button>
              </form>
            )}
          </div>

          <p className="mt-5 text-center text-xs text-slate-500">
            Internal compliance notice: All session activity and document exports are recorded in the office audit log.
          </p>
        </div>
      </div>
    </div>
  );
};
