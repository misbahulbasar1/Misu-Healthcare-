import React, { useState } from 'react';
import {
  Building2,
  ChevronRight,
  Clock,
  Globe,
  HelpCircle,
  Info,
  MapPinned,
  Moon,
  Shield,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Sun,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';

interface MoreViewProps {
  onOpenProviderRegistration: () => void;
  onOpenProviderDashboard: () => void;
  onOpenDirectory: () => void;
  onOpenSuperAdmin: () => void;
}

type ModalTopic = 'about' | 'privacy' | 'terms' | 'help' | null;

export const MoreView: React.FC<MoreViewProps> = ({
  onOpenProviderRegistration,
  onOpenProviderDashboard,
  onOpenDirectory,
  onOpenSuperAdmin,
}) => {
  const { user, settings, myApplications, darkMode, toggleDarkMode, language, setLanguage } =
    useMisu();
  const [modalTopic, setModalTopic] = useState<ModalTopic>(null);

  const latestApp = myApplications[0] || null;
  const isApprovedProvider = user?.role === 'provider_admin' || Boolean(user?.providerId);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-10 space-y-5">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          More
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Provider onboarding, public health directory, preferences, and legal policies.
        </p>
      </div>

      {/* Primary Provider Portal Card */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-5 bg-gradient-to-br from-teal-600 via-teal-600 to-sky-600 text-white">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-teal-100">
                For Healthcare Providers
              </p>
              <h2 className="font-display text-xl font-extrabold mt-1">
                {isApprovedProvider
                  ? 'Manage your verified facility'
                  : 'Register as Admin / Hospital / Clinic / Doctor'}
              </h2>
              <p className="text-sm text-teal-50/90 mt-1.5 max-w-xl">
                {isApprovedProvider
                  ? 'Add doctors, configure IRCTC-style daily slot limits, inspect Gateway Bank/PAN KYC settlements in Earnings & Payouts, and upload lab reports.'
                  : 'Submit your government medical registration documents and encrypted payout bank/PAN details for gateway KYC and Super Admin verification.'}
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-sm flex items-center justify-center shrink-0">
              <Stethoscope className="w-6 h-6 text-white" />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {isApprovedProvider ? (
              <button
                type="button"
                onClick={onOpenProviderDashboard}
                className="min-h-[44px] px-5 rounded-xl bg-white text-teal-700 hover:bg-teal-50 font-bold text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
              >
                <Building2 className="w-4 h-4" />
                Open Provider Dashboard
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenProviderRegistration}
                className="min-h-[44px] px-5 rounded-xl bg-white text-teal-700 hover:bg-teal-50 font-bold text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
              >
                <Building2 className="w-4 h-4" />
                {latestApp?.status === 'rejected'
                  ? 'Fix & Resubmit Application'
                  : 'Register as Admin / Hospital / Clinic / Doctor'}
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Application Status Banner if submitted */}
        {latestApp && !isApprovedProvider && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40">
            <div className="flex items-start gap-3">
              {latestApp.status === 'pending' && (
                <Clock className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              )}
              {latestApp.status === 'approved' && (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
              )}
              {latestApp.status === 'rejected' && (
                <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Latest Application: {latestApp.name}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Status:{' '}
                  <span className="font-semibold capitalize">{latestApp.status}</span> · Submitted{' '}
                  {new Date(latestApp.createdAt).toLocaleDateString('en-IN')}
                </p>
                {latestApp.status === 'rejected' && latestApp.rejectionReason && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 mt-1.5 font-medium">
                    Reviewer note: {latestApp.rejectionReason}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Main Menu Items */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-sm overflow-hidden">
        {/* Dakshin Dinajpur Public Health Directory */}
        <button
          type="button"
          onClick={onOpenDirectory}
          className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-400 flex items-center justify-center shrink-0">
              <MapPinned className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Dakshin Dinajpur Public Health Directory &amp; Coverage
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Public-source hospital, PHC &amp; doctor roster across all 11 blocks, claim profiles &amp; coverage report
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        {/* About the Developer */}
        <button
          type="button"
          onClick={() => setModalTopic('about')}
          className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Info className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                About the developer
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {settings.aboutDeveloperTitle} · {settings.developerName}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        {/* Provider Dashboard shortcut (if approved provider or super_admin) */}
        {isApprovedProvider && (
          <button
            type="button"
            onClick={onOpenProviderDashboard}
            className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Provider dashboard
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage doctors, slot limits, appointments, Earnings &amp; Payouts, Bank/PAN KYC, and lab reports
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        )}

        {/* Register as Provider shortcut if not already approved */}
        {!isApprovedProvider && (
          <button
            type="button"
            onClick={onOpenProviderRegistration}
            className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Register as Admin / Hospital / Clinic / Doctor
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Submit registration documents &amp; Gateway Bank/PAN KYC for Super Admin approval
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        )}

        {/* Owner Super Admin Protected Route */}
        <button
          type="button"
          onClick={onOpenSuperAdmin}
          className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Owner Super Admin panel (/super-admin)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Restricted to platform owner with Password + Email OTP 2FA
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      </section>

      {/* Preferences: Dark Mode & Language */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-sm overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
              {darkMode ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Appearance</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {darkMode ? 'Dark mode enabled' : 'Light mode enabled'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label="Toggle dark mode"
            className={`min-h-[40px] px-4 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              darkMode
                ? 'bg-slate-800 border-slate-700 text-amber-300'
                : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
            }`}
          >
            {darkMode ? 'Switch to Light' : 'Switch to Dark'}
          </button>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                App Language (i18n Ready)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                English primary, structured for Hindi &amp; regional expansion
              </p>
            </div>
          </div>
          <div className="flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                language === 'en'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLanguage('hi')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                language === 'hi'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              हिंदी
            </button>
          </div>
        </div>
      </section>

      {/* Legal, DPDP Compliance & Help */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setModalTopic('privacy')}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <Shield className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Privacy Policy (DPDP Act, 2023)
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => setModalTopic('terms')}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <Info className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Terms of Service &amp; Medical Disclaimer
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => setModalTopic('help')}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <HelpCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Help &amp; Contact Support
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </section>

      {/* Clear Platform Medical Disclaimer Footer (Section 15) */}
      <p className="text-xs text-slate-500 dark:text-slate-400 text-center leading-relaxed px-4">
        Medical Disclaimer: Misu only connects patients with verified hospitals, clinics, and
        doctors for appointment scheduling and lab report retrieval. Misu does not provide medical
        advice, diagnosis, or emergency services. Map data: Google Maps &amp; © OpenStreetMap contributors.
      </p>

      {/* Topic Info Modal */}
      {modalTopic && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-6 shadow-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                {modalTopic === 'about' && settings.aboutDeveloperTitle}
                {modalTopic === 'privacy' && 'Privacy Policy (DPDP Act, 2023)'}
                {modalTopic === 'terms' && 'Terms of Service & Medical Disclaimer'}
                {modalTopic === 'help' && 'Help & Contact Support'}
              </h3>
              <button
                type="button"
                onClick={() => setModalTopic(null)}
                aria-label="Close modal"
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {modalTopic === 'about' && (
                <>
                  <p>{settings.aboutDeveloperBody}</p>
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Platform Maintainer
                    </p>
                    <p className="font-bold text-slate-900 dark:text-white">
                      {settings.developerName}
                    </p>
                    <p className="text-xs text-teal-700 dark:text-teal-400">
                      {settings.developerContact}
                    </p>
                  </div>
                </>
              )}

              {modalTopic === 'privacy' && (
                <>
                  <p>
                    Misu follows India&apos;s{' '}
                    <strong>Digital Personal Data Protection Act, 2023 (DPDP Act)</strong>{' '}
                    principles:
                  </p>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      <strong>Explicit Consent &amp; Purpose Limitation:</strong> Your email, name,
                      date of birth, and phone number are used strictly for appointment booking,
                      OTP authentication, and lab report identity verification.
                    </li>
                    <li>
                      <strong>Sensitive Health Data Protection:</strong> Medical reports require
                      a unique hard-to-guess test code plus matching patient name &amp; DOB while
                      logged in, with rate-limited lookups and signed short-lived download tokens.
                    </li>
                    <li>
                      <strong>Payout Bank &amp; PAN Encryption:</strong> Provider payout bank
                      numbers and PAN are encrypted server-side and displayed only in masked form.
                    </li>
                    <li>
                      <strong>Right to Erasure:</strong> You can permanently delete your account
                      at any time from <em>Account → Delete account</em>.
                    </li>
                  </ul>
                </>
              )}

              {modalTopic === 'terms' && (
                <>
                  <p>
                    <strong>Medical Disclaimer:</strong> Misu acts solely as a digital scheduling
                    and document delivery bridge between patients and verified healthcare
                    providers. Misu does not give medical advice, diagnose conditions, or
                    prescribe treatments. For medical emergencies, please contact emergency
                    services or visit the nearest hospital immediately.
                  </p>
                  <p>
                    <strong>Gateway Split Payments &amp; 15-Minute Holds:</strong> When booking, a
                    slot is held for 15 minutes while payment is completed via dynamic UPI QR, UPI
                    intent apps, or cards/netbanking through Razorpay Route. Patients pay only the
                    doctor&apos;s consultation fee (₹0 extra surcharge); the{' '}
                    {settings.commissionPercentage}% platform fee is deducted from the
                    provider&apos;s settlement share.
                  </p>
                  <p>
                    <strong>Automatic 2-Hour Cutoff Refunds:</strong> Cancelling at least 2 hours
                    before the slot&apos;s estimated IST time (or any provider cancellation)
                    triggers an automatic full refund to your original payment method. Cancellations
                    after the 2-hour cutoff or no-shows are non-refundable.
                  </p>
                  <p>
                    <strong>Map Services &amp; Directory Attribution:</strong> Location search and
                    nearby discovery use Google Maps Platform (subject to the{' '}
                    <a
                      href="https://cloud.google.com/maps-platform/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-semibold text-teal-700 dark:text-teal-400"
                    >
                      Google Maps Platform Terms of Service
                    </a>
                    ) with OpenStreetMap fallback (© OpenStreetMap contributors).
                  </p>
                </>
              )}

              {modalTopic === 'help' && (
                <>
                  <p>
                    Need help with an appointment booking, automatic refund status, lab test code,
                    or provider KYC onboarding?
                  </p>
                  <p>
                    <strong>Support Email:</strong> {settings.developerContact}
                  </p>
                  <p>
                    <strong>Tip:</strong> For appointment timing changes or hospital queries,
                    check your Appointment Letter inside <em>Account → My appointments</em>. To
                    cancel before the 2-hour cutoff for an automatic full refund, open the letter
                    and select Cancel appointment.
                  </p>
                </>
              )}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setModalTopic(null)}
                className="min-h-[42px] px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
