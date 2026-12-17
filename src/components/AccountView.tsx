import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  LogOut,
  Save,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';
import type { Appointment } from '../types/misu';
import { validatePasswordPolicy } from '../utils/authValidation';
import { AppointmentLetterModal } from './AppointmentLetterModal';
import { PasswordStrengthFields } from './PasswordStrengthFields';

export const AccountView: React.FC = () => {
  const { user, myAppointments, apiFetch, refreshAll, logout, setSession, superAdminVerified } = useMisu();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [dob, setDob] = useState(user?.dob || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [apptFilter, setApptFilter] = useState<'upcoming' | 'past'>('upcoming');
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);

  const [showPasswordBox, setShowPasswordBox] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passMsg, setPassMsg] = useState<string | null>(null);
  const [passErr, setPassErr] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName || '');
    setDob(user.dob || '');
    setPhone(user.phone || '');
  }, [user]);

  if (!user) return null;

  const requiresCurrentPassword = user.hasPassword !== false;

  const upcomingAppointments = myAppointments.filter(
    (a) => a.status === 'confirmed' || a.status === 'booked'
  );
  const pastAppointments = myAppointments.filter(
    (a) => a.status !== 'confirmed' && a.status !== 'booked'
  );
  const displayedAppointments = apptFilter === 'upcoming' ? upcomingAppointments : pastAppointments;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileError(null);
    setSavingProfile(true);
    try {
      await apiFetch('/api/account/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName, dob, phone }),
      });
      await refreshAll();
      setProfileMsg('Profile details saved.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMsg(null);
    setPassErr(null);
    if (newPassword !== confirmNewPassword) {
      setPassErr('New password and Confirm password do not match.');
      return;
    }
    const check = validatePasswordPolicy(newPassword);
    if (!check.valid) {
      setPassErr(`Password must meet all rules: ${check.errors.join(', ')}.`);
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiFetch<{ success: boolean; token?: string }>('/api/account/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: requiresCurrentPassword ? currentPassword : '',
          newPassword,
        }),
      });
      if (res.token && user) {
        setSession(res.token, { ...user, hasPassword: true }, superAdminVerified);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPassMsg(
        requiresCurrentPassword
          ? 'Password updated securely and other active sessions signed out.'
          : 'Account password set! You can now sign in with Email + Password as well as Google.'
      );
    } catch (err) {
      setPassErr(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await apiFetch('/api/account', { method: 'DELETE' });
      await logout();
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not delete account.');
      setShowDeleteConfirm(false);
    } finally {
      setDeleting(false);
    }
  };

  const renderStatusBadge = (appt: Appointment) => {
    if (appt.status === 'cancelled') {
      if (appt.refundStatus === 'refunded') {
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            Cancelled · Refunded
          </span>
        );
      }
      if (appt.refundStatus === 'refund_initiated') {
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400">
            <Clock className="w-4 h-4" />
            Cancelled · Refund Initiated
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 dark:text-rose-400">
          <XCircle className="w-4 h-4" />
          Cancelled (No refund)
        </span>
      );
    }
    if (appt.status === 'no_show') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400">
          <AlertTriangle className="w-4 h-4" />
          No-show
        </span>
      );
    }
    if (appt.status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4" />
          Completed · Fees Paid
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="w-4 h-4" />
        Fees Paid
      </span>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            Account & My Appointments
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Manage your profile, open official appointment letters with gateway receipts, or cancel upcoming slots up to 2 hours before arrival.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void logout()}
          className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4 text-rose-500" />
          Logout
        </button>
      </div>

      {/* MY APPOINTMENTS SECTION (Confirmed Decision A1: Lives inside Account) */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <CalendarCheck2 className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                My Appointments
              </h2>
              <p className="text-xs text-slate-500">
                Tap any booking to view, download, or share its Appointment Letter &amp; refund status
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setApptFilter('upcoming')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer tabular-nums ${
                apptFilter === 'upcoming'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Upcoming ({upcomingAppointments.length})
            </button>
            <button
              type="button"
              onClick={() => setApptFilter('past')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer tabular-nums ${
                apptFilter === 'past'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Past & Cancelled ({pastAppointments.length})
            </button>
          </div>
        </div>

        {displayedAppointments.length === 0 ? (
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-8 text-center">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              No {apptFilter} appointments yet
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Find a verified doctor in Home or Map to book your numbered appointment slot.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {displayedAppointments.map((appt) => (
              <button
                key={appt.id}
                type="button"
                onClick={() => setSelectedAppointment(appt)}
                className="w-full text-left p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 bg-slate-50/50 dark:bg-slate-800/30 hover:bg-teal-50/30 dark:hover:bg-slate-800/70 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-slate-500">{appt.id}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                      {appt.date} · Slot #{appt.slotNumber} (~{appt.estimatedTime})
                    </span>
                  </div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {appt.doctorName} — {appt.providerName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Patient: {appt.patientName} · Fee: ₹{appt.fee} · Payment ID:{' '}
                    <span className="font-mono">
                      {appt.paymentId || appt.upiTransactionId || 'Verified'}
                    </span>
                  </p>
                  {appt.bookedAtIst && (
                    <p className="text-[11px] text-slate-400">Booked on: {appt.bookedAtIst}</p>
                  )}
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                  {renderStatusBadge(appt)}
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 dark:text-teal-400">
                    <FileText className="w-3.5 h-3.5" />
                    Open Letter
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* PROFILE DETAILS FORM (Email strictly read-only) */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-5">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center">
            <User className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Personal Details
            </h2>
            <p className="text-xs text-slate-500">
              Your registered Email ID is permanent and cannot be modified.
            </p>
          </div>
        </div>

        {profileMsg && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {profileMsg}
          </div>
        )}
        {profileError && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
            {profileError}
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="acc-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Email ID (Read-only)
            </label>
            <input
              id="acc-email"
              type="email"
              value={user.email}
              readOnly
              className="w-full h-11 px-4 rounded-2xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-500 cursor-not-allowed"
            />
          </div>

          <div>
            <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Full Name
            </label>
            <input
              id="acc-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>

          <div>
            <label htmlFor="acc-dob" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Date of Birth
            </label>
            <input
              id="acc-dob"
              type="date"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>

          <div>
            <label htmlFor="acc-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Phone Number
            </label>
            <input
              id="acc-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="w-full h-11 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>

          <div className="sm:col-span-2 flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </section>

      {/* PASSWORD & ACCOUNT DELETION */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setShowPasswordBox((v) => !v);
              setPassMsg(null);
              setPassErr(null);
            }}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:text-teal-600 cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-sky-600" />
            {requiresCurrentPassword ? 'Change Password' : 'Set Account Password'}
          </button>

          {user.role !== 'super_admin' && (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Delete Account
            </button>
          )}
        </div>

        {showPasswordBox && (
          <form onSubmit={handleChangePassword} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3.5 max-w-md">
            {!requiresCurrentPassword && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                You signed in with Google. Set a password here if you also want to sign in with Email + Password.
              </p>
            )}
            {requiresCurrentPassword && (
              <div>
                <label htmlFor="acc-curr-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Current Password
                </label>
                <div className="relative">
                  <input
                    id="acc-curr-pass"
                    type={showCurrentPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    placeholder="Enter current password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full h-11 pl-3.5 pr-11 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                    onClick={() => setShowCurrentPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}
            <PasswordStrengthFields
              passwordId="acc-new-pass"
              confirmId="acc-confirm-pass"
              passwordLabel="New Password"
              confirmLabel="Confirm New Password"
              password={newPassword}
              confirmPassword={confirmNewPassword}
              onPasswordChange={setNewPassword}
              onConfirmPasswordChange={setConfirmNewPassword}
            />
            <button
              type="submit"
              disabled={savingPassword}
              className="h-11 px-5 rounded-2xl bg-slate-900 dark:bg-teal-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingPassword
                ? 'Saving...'
                : requiresCurrentPassword
                ? 'Update Password'
                : 'Set Password'}
            </button>
            {passMsg && <p className="text-xs text-emerald-600 font-semibold">{passMsg}</p>}
            {passErr && <p className="text-xs text-rose-600 font-semibold">{passErr}</p>}
          </form>
        )}

        {showDeleteConfirm && (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-4 space-y-3">
            <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
              Delete your Misu account permanently? Under India&apos;s DPDP Act 2023, your profile will be removed and active appointments cancelled.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteAccount()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete Account'}
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {selectedAppointment && (
        <AppointmentLetterModal
          appointment={selectedAppointment}
          onClose={() => setSelectedAppointment(null)}
          onUpdated={(updated) => setSelectedAppointment(updated)}
        />
      )}
    </div>
  );
};
