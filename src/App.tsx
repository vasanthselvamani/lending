import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  BarChart3,
  CheckSquare,
  FileCheck2,
  FileSpreadsheet,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { ApplicationsView } from './components/ApplicationsView';
import { BackupRestoreView } from './components/BackupRestoreView';
import { CustomersView } from './components/CustomersView';
import { DashboardView } from './components/DashboardView';
import { DocumentsView } from './components/DocumentsView';
import { KfsGeneratorView } from './components/KfsGeneratorView';
import { ReportsView } from './components/ReportsView';
import { SanctionLetterView } from './components/SanctionLetterView';
import { SettingsView } from './components/SettingsView';
import { UsersView } from './components/UsersView';
import { apiRequest, setAuthToken } from './lib/api';
import type { OfficeSettings, StaffUser } from './types/lending';

type NavKey =
  | 'dashboard'
  | 'customers'
  | 'applications'
  | 'documents'
  | 'sanctions'
  | 'kfs'
  | 'reports'
  | 'users'
  | 'settings'
  | 'backups';

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'applications', label: 'Loan Applications', icon: FolderKanban },
  { key: 'documents', label: 'Document Checklist', icon: CheckSquare },
  { key: 'sanctions', label: 'Sanction Letter', icon: FileCheck2 },
  { key: 'kfs', label: 'KFS Generator', icon: FileSpreadsheet },
  { key: 'reports', label: 'Reports & Export', icon: BarChart3 },
  { key: 'users', label: 'User Management', icon: Shield },
  { key: 'settings', label: 'Settings', icon: Settings },
  { key: 'backups', label: 'Backup & Restore', icon: Archive },
];

interface AuthStatusResponse {
  needsSetup: boolean;
  envPasscodeActive: boolean;
  institutionName: string;
  institutionSubtitle: string;
  branchName: string;
  sessionTimeoutMinutes: number;
}

const FALLBACK_SETTINGS: OfficeSettings = {
  institutionName: 'Meridian Housing & Property Finance',
  institutionSubtitle: 'Internal Lending Operations Desk',
  registrationNumber: '',
  branchName: 'Head Office — Mumbai',
  branchCode: 'MH-001',
  branchAddress: '',
  branchPhone: '',
  branchEmail: '',
  authorizedSignatoryName: '',
  authorizedSignatoryTitle: '',
  grievanceOfficerName: '',
  grievanceOfficerContact: '',
  grievanceEscalationEmail: '',
  defaultCalculationMethod: 'Reducing Balance',
  allowFlatRateCalculation: true,
  defaultProcessingFeePercent: 1.0,
  defaultSanctionValidityDays: 30,
  defaultPenalChargesPolicy: '',
  defaultPrepaymentTerms: '',
  defaultSanctionConditions: '',
  defaultBorrowerDisclosures: '',
  sessionTimeoutMinutes: 30,
  currencySymbol: '₹',
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(null);
  const [settings, setSettings] = useState<OfficeSettings>(FALLBACK_SETTINGS);

  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [preselectedCustomerId, setPreselectedCustomerId] = useState<string | null>(null);
  const [checklistAppId, setChecklistAppId] = useState<string | null>(null);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<AuthStatusResponse>('/api/auth/status');
      setAuthStatus(status);
      setBootError(null);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Unable to connect to lending server.');
    }
  }, []);

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  const handleLogout = useCallback(
    async (reason?: string) => {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST' });
      } catch {
        // Ignore network errors during logout
      } finally {
        setAuthToken(null);
        setCurrentUser(null);
        setActiveNav('dashboard');
        await fetchAuthStatus();
        if (reason) {
          notify('error', reason);
        }
      }
    },
    [fetchAuthStatus, notify],
  );

  const handleUnauthorized = useCallback(() => {
    setAuthToken(null);
    setCurrentUser(null);
    void fetchAuthStatus();
    notify('error', 'Your session has expired. Please sign in again.');
  }, [fetchAuthStatus, notify]);

  const handleAuthenticated = async (payload: { user: StaffUser; token: string; expiresAt: number }) => {
    setAuthToken(payload.token);
    setCurrentUser(payload.user);
    try {
      const sRes = await apiRequest<{ settings: OfficeSettings }>('/api/settings', {
        onUnauthorized: handleUnauthorized,
      });
      setSettings(sRes.settings);
    } catch {
      // Keep fallback settings if load fails
    }
    notify('success', `Signed in as ${payload.user.fullName} (${payload.user.role}).`);
  };

  // Automatic inactivity logout timer
  useEffect(() => {
    if (!currentUser) return;
    const timeoutMs = Math.max(5, settings.sessionTimeoutMinutes || 30) * 60 * 1000;

    const resetIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
      idleTimerRef.current = window.setTimeout(() => {
        void handleLogout('You were automatically signed out due to inactivity.');
      }, timeoutMs);
    };

    resetIdleTimer();
    const events: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'click', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetIdleTimer, { passive: true }));

    return () => {
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
    };
  }, [currentUser, settings.sessionTimeoutMinutes, handleLogout]);

  if (bootError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-lg border border-red-200 bg-white p-6 text-center">
          <h1 className="font-display text-lg font-semibold text-slate-900">Server Unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">{bootError}</p>
          <button
            type="button"
            onClick={() => void fetchAuthStatus()}
            className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Initializing lending office workspace...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        needsSetup={authStatus.needsSetup}
        envPasscodeActive={authStatus.envPasscodeActive}
        institutionName={authStatus.institutionName}
        branchName={authStatus.branchName}
        onAuthenticated={(p) => void handleAuthenticated(p)}
      />
    );
  }

  const activeNavMeta = NAV_ITEMS.find((item) => item.key === activeNav) || NAV_ITEMS[0];

  const handleNavigate = (section: string) => {
    if (NAV_ITEMS.some((n) => n.key === section)) {
      setActiveNav(section as NavKey);
      setMobileMenuOpen(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col bg-slate-900 text-slate-200 lg:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-slate-800 px-5">
          <svg width="26" height="26" viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <rect width="36" height="36" rx="5" fill="#1D4ED8" />
            <path d="M9 25V11H13.2L18 19.2L22.8 11H27V25H23.6V16.6L19.4 23.6H16.6L12.4 16.6V25H9Z" fill="white" />
          </svg>
          <span
            title={settings.institutionName}
            className="truncate font-display text-sm font-semibold tracking-tight text-white"
          >
            Meridian Lending
          </span>
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavigate(item.key)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4 text-xs text-slate-400">
          <p className="truncate font-medium text-slate-200">{currentUser.fullName}</p>
          <p className="mt-0.5 truncate">
            {currentUser.role} · {currentUser.branchName}
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative flex w-64 flex-col bg-slate-900 text-slate-200 shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-800 px-4">
              <span className="truncate font-display text-sm font-semibold text-white">
                {settings.institutionName}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeNav === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavigate(item.key)}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                      isActive ? 'bg-blue-700 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline">Lending Office</span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="truncate font-semibold text-slate-900">{activeNavMeta.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden text-right text-xs sm:block">
              <p className="font-medium text-slate-800">{currentUser.fullName}</p>
              <p className="text-slate-500">
                {currentUser.role} · {settings.branchCode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </header>

        {/* Global Toast Feedback */}
        {toast && (
          <div className="no-print fixed bottom-5 right-5 z-50 max-w-md">
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-md border px-4 py-3 text-sm shadow-lg ${
                toast.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss message"
                className="rounded p-0.5 opacity-70 hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 lg:px-8">
          {activeNav === 'dashboard' && (
            <DashboardView
              settings={settings}
              onNavigate={handleNavigate}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'customers' && (
            <CustomersView
              settings={settings}
              currentUserFullName={currentUser.fullName}
              onNotify={notify}
              onStartApplicationForCustomer={(cid) => {
                setPreselectedCustomerId(cid);
                setActiveNav('applications');
              }}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'applications' && (
            <ApplicationsView
              settings={settings}
              userRole={currentUser.role}
              currentUserFullName={currentUser.fullName}
              preselectedCustomerId={preselectedCustomerId}
              onClearPreselectedCustomer={() => setPreselectedCustomerId(null)}
              onNotify={notify}
              onOpenChecklist={(appId) => {
                setChecklistAppId(appId);
                setActiveNav('documents');
              }}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'documents' && (
            <DocumentsView
              initialApplicationId={checklistAppId}
              onNotify={notify}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'sanctions' && (
            <SanctionLetterView
              settings={settings}
              onNotify={notify}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'kfs' && (
            <KfsGeneratorView
              settings={settings}
              onNotify={notify}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'reports' && (
            <ReportsView
              settings={settings}
              onNotify={notify}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'users' && (
            <UsersView
              currentUser={currentUser}
              defaultBranch={settings.branchName}
              onNotify={notify}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'settings' && (
            <SettingsView
              settings={settings}
              userRole={currentUser.role}
              onSettingsUpdated={setSettings}
              onNotify={notify}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeNav === 'backups' && (
            <BackupRestoreView
              userRole={currentUser.role}
              onNotify={notify}
              onUnauthorized={handleUnauthorized}
            />
          )}
        </main>
      </div>
    </div>
  );
}
