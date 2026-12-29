import React, { useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Building2,
  CalendarClock,
  Timer,
  Wallet,
  ShieldAlert,
  MessageSquare,
  SlidersHorizontal,
  Menu,
  X,
  UserCheck,
} from 'lucide-react';
import { ClinicProvider, useClinic } from './store/clinicStore';
import type { UserRole } from './types/clinic';
import { FeedbackBanner, type ToastNotice } from './components/ui/FeedbackBanner';
import { OverviewView } from './components/views/OverviewView';
import { BranchesDevicesView } from './components/views/BranchesDevicesView';
import { PatientsBookingsView } from './components/views/PatientsBookingsView';
import { TimerOperationsView } from './components/views/TimerOperationsView';
import { FinancePayrollView } from './components/views/FinancePayrollView';
import { AnomalyAuditView } from './components/views/AnomalyAuditView';
import { ChatSettingsView } from './components/views/ChatSettingsView';
import { PatientPortalView } from './components/views/PatientPortalView';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

const ROLE_LABELS: Record<UserRole, { title: string; person: string; scope: string }> = {
  OWNER: {
    title: 'Owner',
    person: 'dr. Hendra Wijaya',
    scope: 'Semua Cabang',
  },
  ADMIN: {
    title: 'Admin Cabang',
    person: 'Rina Kusuma',
    scope: 'Cabang Jakarta Selatan',
  },
  EMPLOYEE: {
    title: 'Karyawan',
    person: 'Siti Rahma',
    scope: 'Cabang Jakarta Selatan',
  },
  PATIENT: {
    title: 'Pasien',
    person: 'Agus Setiawan',
    scope: 'Portal Pasien & Profil',
  },
};

const ClinicShell: React.FC = () => {
  const {
    state,
    activeRole,
    setActiveRole,
    selectedBranchId,
    setSelectedBranchId,
  } = useClinic();

  const [activeTab, setActiveTab] = useState<string>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notice, setNotice] = useState<ToastNotice | null>(null);

  const notify = (type: 'success' | 'error', message: string) => {
    setNotice({ id: String(Date.now()), type, message });
  };

  const openCriticalCount = state.anomalyEvents.filter(
    (a) =>
      a.status !== 'RESOLVED' &&
      a.severity === 'CRITICAL' &&
      (selectedBranchId === 'ALL' || a.branchId === selectedBranchId)
  ).length;

  const navItems: NavItem[] = useMemo(() => {
    if (activeRole === 'OWNER') {
      return [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'branches', label: 'Cabang & Perangkat', icon: Building2 },
        { id: 'bookings', label: 'Pasien & Booking', icon: CalendarClock },
        { id: 'timer', label: 'Timer & Absensi', icon: Timer },
        { id: 'finance', label: 'Keuangan & Payroll', icon: Wallet },
        { id: 'anomalies', label: 'Anomaly & Audit', icon: ShieldAlert, badge: openCriticalCount },
        { id: 'chat', label: 'Chat Owner', icon: MessageSquare },
        { id: 'settings', label: 'Pricing & Pengaturan', icon: SlidersHorizontal },
      ];
    }
    if (activeRole === 'ADMIN') {
      return [
        { id: 'overview', label: 'Overview Cabang', icon: LayoutDashboard },
        { id: 'branches', label: 'Perangkat & Sholat', icon: Building2 },
        { id: 'bookings', label: 'Pasien & Booking', icon: CalendarClock },
        { id: 'timer', label: 'Timer & Absensi', icon: Timer },
        { id: 'finance', label: 'Keuangan Cabang', icon: Wallet },
        { id: 'anomalies', label: 'Anomaly & Audit', icon: ShieldAlert, badge: openCriticalCount },
        { id: 'chat', label: 'Chat Cabang', icon: MessageSquare },
      ];
    }
    if (activeRole === 'EMPLOYEE') {
      return [
        { id: 'timer', label: 'Timer & Absensi', icon: Timer },
        { id: 'bookings', label: 'Walk-in & Pasien', icon: CalendarClock },
        { id: 'finance', label: 'Kasir & Top-Up QRIS', icon: Wallet },
        { id: 'chat', label: 'Chat Cabang', icon: MessageSquare },
      ];
    }
    return [{ id: 'patient', label: 'Portal Pasien', icon: UserCheck }];
  }, [activeRole, openCriticalCount]);

  // Ensure current tab exists in the selected role's navigation
  const resolvedTab = navItems.some((item) => item.id === activeTab)
    ? activeTab
    : navItems[0].id;

  const currentNavLabel =
    navItems.find((item) => item.id === resolvedTab)?.label ?? 'Overview';

  const handleRoleChange = (role: UserRole) => {
    setActiveRole(role);
    setNotice(null);
    if (role === 'PATIENT') {
      setActiveTab('patient');
    } else if (role === 'EMPLOYEE') {
      setActiveTab('timer');
    } else {
      setActiveTab('overview');
    }
    setMobileMenuOpen(false);
  };

  const handleNavigate = (tab: string) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const roleInfo = ROLE_LABELS[activeRole];

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-[#14201E] flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Workspace Navigation (260px desktop) */}
      <aside
        aria-label="Navigasi Utama"
        className={`fixed inset-y-0 left-0 z-50 flex w-[264px] shrink-0 flex-col border-r border-[#DFE6E2] bg-[#EFF3F1] transition-transform duration-150 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Wordmark */}
        <div className="flex h-16 items-center justify-between border-b border-[#DFE6E2] px-5">
          <span className="font-display text-base font-bold tracking-tight text-[#0F5C52] whitespace-nowrap">
            Ayo Sehat Abadi
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup menu navigasi"
            className="rounded p-1.5 text-[#526561] hover:bg-black/5 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = resolvedTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex w-full items-center justify-between rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#0F5C52] text-white'
                    : 'text-[#374B47] hover:bg-[#E4EBE7] hover:text-[#14201E]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`font-mono text-xs font-bold tabular-nums ${
                      isActive ? 'text-white' : 'text-[#B91C1C]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* RBAC Role Switcher Panel */}
        <div className="border-t border-[#DFE6E2] p-4 space-y-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wide text-[#526561]">
              PERAN AKTIF (RBAC)
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[#14201E]">{roleInfo.person}</p>
            <p className="text-xs text-[#526561]">
              {roleInfo.title} · {roleInfo.scope}
            </p>
          </div>

          <div
            role="group"
            aria-label="Ganti peran pengguna"
            className="grid grid-cols-2 gap-1.5"
          >
            {(['OWNER', 'ADMIN', 'EMPLOYEE', 'PATIENT'] as UserRole[]).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => handleRoleChange(role)}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeRole === role
                    ? 'border-[#0F5C52] bg-white text-[#0F5C52] font-semibold'
                    : 'border-transparent bg-[#E4EBE7] text-[#374B47] hover:bg-[#DAE3DE]'
                }`}
              >
                {ROLE_LABELS[role].title}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Top Header Bar (Contextual Breadcrumb + Branch Scope Selector) */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E2E8E5] bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="rounded-md border border-[#D1DCD7] p-2 text-[#14201E] hover:bg-[#F3F6F4] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm truncate">
              <span className="hidden text-[#526561] sm:inline">{roleInfo.title}</span>
              <span className="hidden text-[#9AA8A4] sm:inline" aria-hidden="true">/</span>
              <h1 className="font-display text-base font-semibold text-[#14201E] truncate">
                {currentNavLabel}
              </h1>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeRole !== 'PATIENT' && (
              <div className="flex items-center gap-2">
                <label htmlFor="branch-scope-select" className="sr-only">
                  Pilih cakupan cabang
                </label>
                <select
                  id="branch-scope-select"
                  value={selectedBranchId}
                  disabled={activeRole !== 'OWNER'}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="max-w-[148px] truncate rounded-md border border-[#D1DCD7] bg-white px-2.5 py-1.5 text-xs font-medium text-[#14201E] disabled:bg-[#F3F6F4] disabled:text-[#526561] sm:max-w-none sm:px-3"
                >
                  {activeRole === 'OWNER' && <option value="ALL">Semua Cabang (3)</option>}
                  {state.branches
                    .filter((b) => activeRole === 'OWNER' || b.id === 'br-jkt')
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branchCode} — {b.branchName}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <span className="hidden font-mono text-xs text-[#526561] tabular-nums md:inline whitespace-nowrap">
              {state.currentDate}
            </span>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <FeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

          {resolvedTab === 'overview' && (
            <OverviewView onNavigate={handleNavigate} onNotify={notify} />
          )}
          {resolvedTab === 'branches' && <BranchesDevicesView onNotify={notify} />}
          {resolvedTab === 'bookings' && <PatientsBookingsView onNotify={notify} />}
          {resolvedTab === 'timer' && <TimerOperationsView onNotify={notify} />}
          {resolvedTab === 'finance' && <FinancePayrollView onNotify={notify} />}
          {resolvedTab === 'anomalies' && (
            <AnomalyAuditView onNavigate={handleNavigate} onNotify={notify} />
          )}
          {resolvedTab === 'chat' && <ChatSettingsView mode="chat" onNotify={notify} />}
          {resolvedTab === 'settings' && <ChatSettingsView mode="settings" onNotify={notify} />}
          {resolvedTab === 'patient' && <PatientPortalView onNotify={notify} />}
        </main>
      </div>
    </div>
  );
};

export function App() {
  return (
    <ClinicProvider>
      <ClinicShell />
    </ClinicProvider>
  );
}

export default App;
