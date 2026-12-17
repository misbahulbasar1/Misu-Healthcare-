import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  IndianRupee,
  KeyRound,
  Landmark,
  Lock,
  PauseCircle,
  Plus,
  RotateCcw,
  Settings,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';
import { apiRequest } from '../utils/api';
import type {
  Appointment,
  AuditLog,
  PayerKycStatus,
  PaymentOrder,
  PlatformSettings,
  Provider,
  ProviderApplication,
  RankingMode,
  RefundTransaction,
  TestReport,
  UserProfile,
} from '../types/misu';

interface SuperAdminViewProps {
  onExit: () => void;
}

type AdminTab = 'approvals' | 'providers' | 'activity' | 'settings' | 'audit';

interface SuperAdminOverview {
  providers: Provider[];
  applications: ProviderApplication[];
  users: UserProfile[];
  appointments: Appointment[];
  paymentOrders?: PaymentOrder[];
  refunds?: RefundTransaction[];
  financialSummary?: {
    totalGrossPaid: number;
    totalCommissionEarned: number;
    totalProviderShare: number;
    totalRefunded: number;
    commissionPercentage: number;
  };
  reports: TestReport[];
  auditLogs: AuditLog[];
  settings: PlatformSettings;
}

export const SuperAdminView: React.FC<SuperAdminViewProps> = ({ onExit }) => {
  const { superAdminVerified, setSession, apiFetch, refreshAll } = useMisu();

  // Bootstrap & 2FA state
  const [ownerEmail, setOwnerEmail] = useState('misbahulbasar1@gmail.com');
  const [needsFirstRunClaim, setNeedsFirstRunClaim] = useState(false);
  const [bootLoading, setBootLoading] = useState(true);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpStep, setOtpStep] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Console data state
  const [tab, setTab] = useState<AdminTab>('approvals');
  const [overview, setOverview] = useState<SuperAdminOverview | null>(null);
  const [consoleError, setConsoleError] = useState<string | null>(null);
  const [consoleNotice, setConsoleNotice] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [activateKycMap, setActivateKycMap] = useState<Record<string, boolean>>({});

  // Settings editor state
  const [rankingMode, setRankingMode] = useState<RankingMode>('bookings_desc');
  const [bookingWindowDays, setBookingWindowDays] = useState(30);
  const [commissionPercentage, setCommissionPercentage] = useState(5);
  const [aboutTitle, setAboutTitle] = useState('');
  const [aboutBody, setAboutBody] = useState('');
  const [devName, setDevName] = useState('');
  const [specList, setSpecList] = useState<string[]>([]);
  const [newSpec, setNewSpec] = useState('');

  const fetchBootstrapStatus = useCallback(async () => {
    setBootLoading(true);
    try {
      const res = await apiRequest<{ ownerEmail?: string; needsFirstRunClaim?: boolean }>(
        '/api/super-admin/bootstrap-status'
      );
      if (res.ok && res.data) {
        if (res.data.ownerEmail) setOwnerEmail(res.data.ownerEmail);
        setNeedsFirstRunClaim(Boolean(res.data.needsFirstRunClaim));
      }
    } finally {
      setBootLoading(false);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setConsoleError(null);
    try {
      const d = await apiFetch<SuperAdminOverview>('/api/super-admin/overview');
      setOverview(d);
      setRankingMode(d.settings.rankingMode);
      setBookingWindowDays(d.settings.bookingWindowDays);
      setCommissionPercentage(d.settings.commissionPercentage ?? 5);
      setAboutTitle(d.settings.aboutDeveloperTitle);
      setAboutBody(d.settings.aboutDeveloperBody);
      setDevName(d.settings.developerName);
      setSpecList(d.settings.specializations);
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Unable to load Super Admin overview.');
    }
  }, [apiFetch]);

  useEffect(() => {
    void fetchBootstrapStatus();
  }, [fetchBootstrapStatus]);

  useEffect(() => {
    if (superAdminVerified) {
      void loadOverview();
    }
  }, [superAdminVerified, loadOverview]);

  const notify = (msg: string) => {
    setConsoleNotice(msg);
    setTimeout(() => setConsoleNotice(null), 4000);
  };

  const handleFirstRunClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (password.length < 8) {
      setAuthError('Super Admin password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const claimRes = await apiRequest<{ error?: string }>('/api/super-admin/claim-password', {
        method: 'POST',
        body: JSON.stringify({ email: ownerEmail, password }),
      });
      if (!claimRes.ok) throw new Error(claimRes.error || 'Unable to set Super Admin password.');
      setNeedsFirstRunClaim(false);
      setConfirmPassword('');
      const step1 = await apiRequest<{ previewOtp?: string | null; error?: string }>(
        '/api/super-admin/login-step1',
        {
          method: 'POST',
          body: JSON.stringify({ email: ownerEmail, password }),
        }
      );
      if (!step1.ok) throw new Error(step1.error || '2FA initiation failed.');
      setPreviewOtp(step1.data?.previewOtp || null);
      setOtpStep(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePasswordStep = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ previewOtp?: string | null; error?: string }>(
        '/api/super-admin/login-step1',
        {
          method: 'POST',
          body: JSON.stringify({ email: ownerEmail, password }),
        }
      );
      if (!res.ok) throw new Error(res.error || 'Authentication failed.');
      setPreviewOtp(res.data?.previewOtp || null);
      setOtpStep(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleOtpStep = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ token?: string; user?: UserProfile; error?: string }>(
        '/api/auth/verify-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            email: ownerEmail,
            otp: otpCode.trim(),
            purpose: 'super_admin_2fa',
          }),
        }
      );
      if (!res.ok || !res.data?.token || !res.data?.user) {
        throw new Error(res.error || 'Invalid 2FA OTP.');
      }
      setSession(res.data.token, res.data.user, true);
      setOtpStep(false);
      setPassword('');
      setOtpCode('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : '2FA verification failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleReviewApplication = async (appId: string, decision: 'approve' | 'reject') => {
    setConsoleError(null);
    const reason = rejectReasons[appId]?.trim() || '';
    if (decision === 'reject' && !reason) {
      setConsoleError('Please enter a rejection reason before rejecting an application.');
      return;
    }
    const activateKyc = activateKycMap[appId] ?? true;
    try {
      await apiFetch(`/api/super-admin/applications/${appId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason, activateKyc }),
      });
      await loadOverview();
      await refreshAll();
      notify(
        decision === 'approve'
          ? `Provider approved${activateKyc ? ' with Active Payout KYC!' : ' (KYC set to pending).'} `
          : 'Application rejected and applicant notified with reason.'
      );
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Review action failed.');
    }
  };

  const handleProviderStatus = async (
    providerId: string,
    status: Provider['status'],
    note: string
  ) => {
    setConsoleError(null);
    try {
      await apiFetch(`/api/super-admin/providers/${providerId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
      });
      await loadOverview();
      await refreshAll();
      notify(`Provider status updated to ${status}.`);
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Unable to update provider status.');
    }
  };

  const handleProviderKyc = async (providerId: string, kycStatus: PayerKycStatus) => {
    setConsoleError(null);
    try {
      await apiFetch(`/api/super-admin/providers/${providerId}/kyc`, {
        method: 'PATCH',
        body: JSON.stringify({ kycStatus }),
      });
      await loadOverview();
      await refreshAll();
      notify(`Provider payout KYC set to ${kycStatus}.`);
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Unable to update KYC status.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setConsoleError(null);
    try {
      await apiFetch('/api/super-admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          rankingMode,
          bookingWindowDays,
          commissionPercentage,
          aboutDeveloperTitle: aboutTitle,
          aboutDeveloperBody: aboutBody,
          developerName: devName,
          specializations: specList,
        }),
      });
      await loadOverview();
      await refreshAll();
      notify('Global platform settings saved and logged.');
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  // --- GATE: Password + 2FA Email OTP ---
  if (!superAdminVerified) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                  Protected Route /super-admin
                </p>
                <h1 className="font-display text-xl font-extrabold text-white">
                  Misu Super Admin
                </h1>
              </div>
            </div>
            <button
              type="button"
              onClick={onExit}
              className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
            >
              Exit
            </button>
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {bootLoading ? (
            <p className="text-sm text-slate-400 py-6 text-center">Checking owner security...</p>
          ) : needsFirstRunClaim ? (
            <form onSubmit={handleFirstRunClaim} className="space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                First-run owner setup: Create the private Super Admin password for{' '}
                <strong className="text-white">{ownerEmail}</strong>. You will then complete
                mandatory Email OTP 2FA.
              </p>
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  Platform Owner Email (Locked)
                </label>
                <input
                  type="email"
                  readOnly
                  value={ownerEmail}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-400"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  Create Owner Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  Confirm Owner Password
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                {authBusy ? 'Setting Password...' : 'Set Password & Send 2FA OTP'}
              </button>
            </form>
          ) : !otpStep ? (
            <form onSubmit={handlePasswordStep} className="space-y-4">
              <p className="text-xs text-slate-400 leading-relaxed">
                Step 1 of 2: Enter the platform owner password. A mandatory 6-digit Email OTP will
                be sent next.
              </p>
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">Owner Email</label>
                <input
                  type="email"
                  required
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Super Admin password"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                {authBusy ? 'Verifying...' : 'Continue to 2FA Email OTP'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleOtpStep} className="space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                Step 2 of 2: Enter the <strong className="text-white">6-digit one-time 2FA code</strong>{' '}
                (this is separate from your Super Admin password) generated for{' '}
                <strong className="text-white">{ownerEmail}</strong>.
              </p>
              {previewOtp ? (
                <div className="p-3.5 rounded-xl bg-indigo-950/80 border border-indigo-500/60 text-indigo-100 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-indigo-300 font-bold">
                        Your 6-Digit 2FA Code (Preview Mode)
                      </p>
                      <strong className="font-mono text-2xl tracking-[0.25em] text-white block mt-0.5">
                        {previewOtp}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOtpCode(previewOtp)}
                      className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shrink-0 cursor-pointer"
                    >
                      Auto-fill
                    </button>
                  </div>
                  <p className="text-[11px] text-indigo-200/80 leading-relaxed">
                    No SMTP email server is configured yet, so your code is shown directly here.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Check the inbox for <strong className="text-white">{ownerEmail}</strong> to find
                  your 6-digit verification code.
                </p>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  6-Digit 2FA Verification Code (OTP)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full h-12 px-4 rounded-xl bg-slate-950 border border-slate-700 text-center font-mono text-xl tracking-[0.4em] text-white"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold cursor-pointer"
              >
                {authBusy ? 'Unlocking Console...' : 'Verify 2FA & Open Owner Console'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOtpStep(false);
                  setOtpCode('');
                  setPreviewOtp(null);
                  setAuthError(null);
                }}
                className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
              >
                ← Back to password step
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // --- VERIFIED OWNER CONSOLE ---
  const pendingApps = overview?.applications.filter((a) => a.status === 'pending') || [];
  const fin = overview?.financialSummary;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExit}
              className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to App
            </button>
            <div>
              <h1 className="font-display text-lg font-extrabold flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                Misu Super Admin Console
              </h1>
              <p className="text-[11px] text-slate-400">Owner: {ownerEmail} · 2FA Verified</p>
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {consoleNotice && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            {consoleNotice}
          </div>
        )}
        {consoleError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            {consoleError}
          </div>
        )}

        {/* Financial KPIs */}
        {fin && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <IndianRupee className="w-3.5 h-3.5 text-sky-600" /> Gross Fee Volume
              </p>
              <p className="font-display text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                ₹{fin.totalGrossPaid.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">
                Platform Commission ({fin.commissionPercentage}%)
              </p>
              <p className="font-display text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">
                ₹{fin.totalCommissionEarned.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Provider Settlement Share</p>
              <p className="font-display text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                ₹{fin.totalProviderShare.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Total Refunded</p>
              <p className="font-display text-2xl font-extrabold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                ₹{fin.totalRefunded.toLocaleString('en-IN')}
              </p>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'approvals', label: `Pending Approvals (${pendingApps.length})`, icon: FileCheck2 },
              { id: 'providers', label: `All Providers (${overview?.providers.length || 0})`, icon: Building2 },
              { id: 'activity', label: 'Payments, Users & Bookings', icon: Users },
              { id: 'settings', label: 'Platform Settings', icon: Settings },
              { id: 'audit', label: `Audit Logs (${overview?.auditLogs.length || 0})`, icon: ClipboardList },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer ${
                  tab === t.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: PENDING APPROVALS */}
        {tab === 'approvals' && overview && (
          <div className="space-y-4">
            {overview.applications.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
                No provider applications yet.
              </div>
            ) : (
              overview.applications.map((app) => (
                <div
                  key={app.id}
                  className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                          {app.name}
                        </h3>
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-xs font-bold capitalize ${
                            app.status === 'pending'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : app.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {app.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Type: <span className="capitalize font-semibold">{app.type}</span> · Reg
                        No: <strong className="font-mono">{app.registrationNumber}</strong> ·
                        Applicant: {app.applicantEmail}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        {app.address}, {app.city}, {app.district}, {app.state} {app.pincode}
                      </p>
                    </div>
                  </div>

                  {/* Masked Payout KYC */}
                  {app.payoutAccount && (
                    <div className="p-3.5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 text-xs flex flex-wrap items-center gap-x-5 gap-y-1.5">
                      <span className="inline-flex items-center gap-1.5 font-bold text-indigo-800 dark:text-indigo-300">
                        <Landmark className="w-4 h-4" />
                        Gateway KYC ({app.payoutAccount.linkedAccountId})
                      </span>
                      <span>Holder: <strong>{app.payoutAccount.accountHolderName}</strong></span>
                      <span>Acct: <strong className="font-mono">{app.payoutAccount.maskedAccountNumber}</strong></span>
                      <span>IFSC: <strong className="font-mono">{app.payoutAccount.ifscCode}</strong></span>
                      <span>PAN: <strong className="font-mono">{app.payoutAccount.maskedPan}</strong></span>
                    </div>
                  )}

                  {/* Documents */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Uploaded Verification Documents ({app.documents.length})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {app.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        >
                          <p className="font-bold text-slate-900 dark:text-white">{doc.label}</p>
                          <p className="text-slate-500">
                            {doc.fileName} ({(doc.sizeBytes / 1024).toFixed(0)} KB)
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {app.status === 'pending' && (
                    <div className="space-y-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activateKycMap[app.id] ?? true}
                          onChange={(e) =>
                            setActivateKycMap((prev) => ({ ...prev, [app.id]: e.target.checked }))
                          }
                          className="w-4 h-4 accent-emerald-600 rounded"
                        />
                        Activate Gateway Payout KYC immediately on approval (required to accept bookings)
                      </label>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                        <input
                          type="text"
                          value={rejectReasons[app.id] || ''}
                          onChange={(e) =>
                            setRejectReasons((prev) => ({ ...prev, [app.id]: e.target.value }))
                          }
                          placeholder="Rejection reason (required only if rejecting)..."
                          className="flex-1 h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => void handleReviewApplication(app.id, 'reject')}
                          className="min-h-[44px] px-4 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 hover:bg-rose-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" />
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewApplication(app.id, 'approve')}
                          className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Approve &amp; Publish
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 2: ALL PROVIDERS (Suspend / Ban / Reinstate / KYC) */}
        {tab === 'providers' && overview && (
          <div className="space-y-3">
            {overview.providers.map((prov) => {
              const kyc = prov.payoutAccount?.kycStatus || 'pending';
              return (
                <div
                  key={prov.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-slate-900 dark:text-white">{prov.name}</h3>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-xs font-bold capitalize ${
                          prov.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : prov.status === 'suspended'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {prov.status}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-xs font-bold capitalize ${
                          kyc === 'active'
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        KYC: {kyc}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {prov.city}, {prov.state} · {prov.doctors.length} doctor(s) ·{' '}
                      {prov.completedBookings} completed bookings
                    </p>
                    {prov.payoutAccount && (
                      <p className="text-[11px] text-slate-500 font-mono">
                        Linked: {prov.payoutAccount.linkedAccountId} · Acct {prov.payoutAccount.maskedAccountNumber} · IFSC {prov.payoutAccount.ifscCode} · PAN {prov.payoutAccount.maskedPan}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleProviderKyc(prov.id, kyc === 'active' ? 'pending' : 'active')
                      }
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold cursor-pointer ${
                        kyc === 'active'
                          ? 'border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-50'
                          : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      }`}
                    >
                      {kyc === 'active' ? 'Set KYC Pending' : 'Activate KYC'}
                    </button>

                    {prov.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleProviderStatus(prov.id, 'approved', 'Reinstated by Super Admin')
                        }
                        className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reinstate
                      </button>
                    )}
                    {prov.status !== 'suspended' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleProviderStatus(prov.id, 'suspended', 'Suspended by Super Admin')
                        }
                        className="min-h-[38px] px-3.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                        Suspend
                      </button>
                    )}
                    {prov.status !== 'banned' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleProviderStatus(prov.id, 'banned', 'Banned by Super Admin')
                        }
                        className="min-h-[38px] px-3.5 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 hover:bg-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Ban
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: PAYMENTS, REFUNDS, USERS & BOOKINGS */}
        {tab === 'activity' && overview && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-sm">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Gateway Payment Orders ({overview.paymentOrders?.length || 0})
                </h3>
                {!overview.paymentOrders?.length ? (
                  <p className="text-xs text-slate-500">No gateway payment orders recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                    {overview.paymentOrders.map((po) => (
                      <div key={po.orderId} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-slate-900 dark:text-white truncate">
                            {po.orderId} {po.paymentId ? `→ ${po.paymentId}` : ''}
                          </p>
                          <p className="text-slate-500 truncate">
                            {po.providerName} · {po.doctorName} · Fee ₹{po.amount} (Comm ₹{po.commissionAmount} / Share ₹{po.providerShareAmount})
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold capitalize shrink-0">
                          {po.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-sm">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Refunds Ledger ({overview.refunds?.length || 0})
                </h3>
                {!overview.refunds?.length ? (
                  <p className="text-xs text-slate-500">No refunds issued yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                    {overview.refunds.map((ref) => (
                      <div key={ref.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-slate-900 dark:text-white truncate">
                            {ref.id} · Pay {ref.paymentId}
                          </p>
                          <p className="text-slate-500 truncate">{ref.reason}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono font-bold text-rose-600 dark:text-rose-400">
                            ₹{ref.amount}
                          </p>
                          <span className="text-[10px] font-bold uppercase text-emerald-600">
                            {ref.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-sm">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Registered Users ({overview.users.length})
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {overview.users.map((u) => (
                    <div key={u.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{u.fullName}</p>
                        <p className="text-slate-500">{u.email}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold capitalize">
                        {u.role.replace('_', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-sm">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Recent Platform Bookings ({overview.appointments.length})
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {overview.appointments.slice(0, 12).map((a) => (
                    <div key={a.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">
                          {a.patientName} → {a.doctorName}
                        </p>
                        <p className="text-slate-500">
                          {a.providerName} · {a.date} · Slot #{a.slotNumber} · {a.status}
                        </p>
                      </div>
                      <span className="font-bold text-teal-700 dark:text-teal-400">₹{a.fee}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: PLATFORM SETTINGS */}
        {tab === 'settings' && overview && (
          <form
            onSubmit={handleSaveSettings}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-sm max-w-3xl"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">
                  Home Ranking Formula
                </label>
                <select
                  value={rankingMode}
                  onChange={(e) => setRankingMode(e.target.value as RankingMode)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="bookings_desc">Most Completed Bookings First (Default)</option>
                  <option value="distance_asc">Nearest Distance First</option>
                  <option value="fee_asc">Lowest Starting Fee First</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">
                  Booking Window (Days, default 30)
                </label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={bookingWindowDays}
                  onChange={(e) => setBookingWindowDays(Number(e.target.value))}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">
                  Platform Commission (% of fee, 0–30)
                </label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  step={0.5}
                  value={commissionPercentage}
                  onChange={(e) => setCommissionPercentage(Number(e.target.value))}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-slate-500 mb-2">
                Extendable Specialization List ({specList.length})
              </p>
              <div className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={newSpec}
                  onChange={(e) => setNewSpec(e.target.value)}
                  placeholder="Add new specialization (e.g., Rheumatology)"
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = newSpec.trim();
                    if (trimmed && !specList.includes(trimmed)) {
                      setSpecList((prev) => [...prev, trimmed]);
                      setNewSpec('');
                    }
                  }}
                  className="px-4 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {specList.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setSpecList((prev) => prev.filter((x) => x !== sp))}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
                  >
                    {sp} ×
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                &quot;About the Developer&quot; Page Content
              </p>
              <input
                type="text"
                value={aboutTitle}
                onChange={(e) => setAboutTitle(e.target.value)}
                placeholder="Page Title"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <input
                type="text"
                value={devName}
                onChange={(e) => setDevName(e.target.value)}
                placeholder="Developer Name"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <textarea
                rows={3}
                value={aboutBody}
                onChange={(e) => setAboutBody(e.target.value)}
                className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="min-h-[44px] px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer"
              >
                Save Platform Settings
              </button>
            </div>
          </form>
        )}

        {/* TAB 5: AUDIT LOGS */}
        {tab === 'audit' && overview && (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {overview.auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-indigo-700 dark:text-indigo-400">
                      {log.action}
                    </span>{' '}
                    · <strong className="text-slate-900 dark:text-white">{log.targetName}</strong>
                    {log.note && <p className="text-slate-500 mt-0.5">{log.note}</p>}
                  </div>
                  <div className="text-slate-400 shrink-0">
                    {log.actorEmail} · {new Date(log.createdAt).toLocaleString('en-IN')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
