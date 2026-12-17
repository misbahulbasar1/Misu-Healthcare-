import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  HeartPulse,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  Sparkles,
  User,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ASSET_IMAGES } from '../data/seed';
import { useMisu } from '../context/MisuContext';
import { isValidEmail, normalizeEmail, validatePasswordPolicy } from '../utils/authValidation';
import { apiRequest } from '../utils/api';
import type { UserProfile } from '../types/misu';
import { PasswordStrengthFields } from './PasswordStrengthFields';

type AuthStep = 'entry' | 'otp' | 'register' | 'forgot';
type LoginMethod = 'password' | 'otp';
type ForgotSubStep = 'email' | 'otp' | 'new_password';

interface AuthScreenProps {
  onOpenSuperAdmin: () => void;
}

const GoogleLogo: React.FC = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const AuthScreen: React.FC<AuthScreenProps> = ({ onOpenSuperAdmin }) => {
  const { setSession, loginWithGoogle, loginDemo, seedDemoEnabled } = useMisu();

  const [step, setStep] = useState<AuthStep>('entry');
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');
  const [isNewAccountMode, setIsNewAccountMode] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpPurpose, setOtpPurpose] = useState<'register' | 'login'>('login');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);

  // Registration fields (unlocked ONLY after OTP verification)
  const [registrationToken, setRegistrationToken] = useState('');
  const [regFields, setRegFields] = useState({
    fullName: '',
    dob: '',
    phone: '',
    password: '',
    confirmPassword: '',
  });

  // Forgot password multi-step state (email -> verify OTP -> 10m single-use reset token -> new password)
  const [forgotSubStep, setForgotSubStep] = useState<ForgotSubStep>('email');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const clearFeedback = () => {
    setError(null);
    setErrorCode(null);
    setInfo(null);
  };

  const switchEntryMode = (newAccount: boolean) => {
    setIsNewAccountMode(newAccount);
    setStep('entry');
    clearFeedback();
  };

  const requestOtp = async (purpose: 'register' | 'login' | 'forgot_password') => {
    clearFeedback();
    const trimmed = normalizeEmail(email);
    if (!isValidEmail(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        code?: string;
        error?: string;
        resendAfterSec?: number;
        previewOtp?: string | null;
      }>('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email: trimmed, purpose }),
      });
      const data = res.data || {};

      if (!res.ok) {
        if (purpose === 'register' && (res.code === 'EMAIL_ALREADY_REGISTERED' || data.code === 'EMAIL_ALREADY_REGISTERED')) {
          setIsNewAccountMode(false);
          setLoginMethod('password');
          setStep('entry');
          setInfo('This email is already registered. Sign in with your password, Email OTP, or Google.');
          return;
        }
        if (purpose === 'login' && (res.code === 'EMAIL_NOT_REGISTERED' || data.code === 'EMAIL_NOT_REGISTERED')) {
          setErrorCode('EMAIL_NOT_REGISTERED');
          setError(res.error || data.error || 'No account found with this email.');
          return;
        }
        setErrorCode(res.code || (typeof data.code === 'string' ? data.code : null));
        throw new Error(res.error || data.error || 'Could not send OTP email. Please try again.');
      }

      setResendSeconds(data.resendAfterSec || 30);
      setPreviewOtp(data.previewOtp || null);
      setOtp('');

      if (purpose === 'forgot_password') {
        setForgotSubStep('otp');
        setInfo('If this email is registered, an OTP has been sent.');
      } else {
        setOtpPurpose(purpose);
        setStep('otp');
        setInfo(
          purpose === 'register'
            ? 'We sent a 6-digit verification code to verify your email before registration.'
            : 'We sent a 6-digit sign-in code to your email.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Server not reachable. Failed to send OTP email.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const trimmed = normalizeEmail(email);
    if (!isValidEmail(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile; code?: string; error?: string }>(
        '/api/auth/login-password',
        {
          method: 'POST',
          body: JSON.stringify({ email: trimmed, password }),
        }
      );
      if (!res.ok || !res.data?.token) {
        setErrorCode(res.code || (typeof res.data?.code === 'string' ? res.data.code : null));
        throw new Error(res.error || 'Invalid email or password.');
      }
      setSession(res.data.token, res.data.user, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAuthOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    if (otp.trim().length !== 6) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        status?: string;
        token?: string;
        user?: UserProfile;
        registrationToken?: string;
        code?: string;
        error?: string;
      }>('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizeEmail(email),
          otp: otp.trim(),
          purpose: otpPurpose,
        }),
      });
      if (!res.ok || !res.data) {
        setErrorCode(res.code || (typeof res.data?.code === 'string' ? res.data.code : null));
        throw new Error(res.error || 'OTP verification failed.');
      }
      const data = res.data;

      if (data.status === 'logged_in' && data.token && data.user) {
        setSession(data.token, data.user, false);
      } else if (data.status === 'needs_registration' && data.registrationToken) {
        setRegistrationToken(data.registrationToken);
        setStep('register');
        setInfo('Email verified! Complete your profile details and create a password.');
      } else {
        throw new Error('Unexpected response while verifying OTP.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);

    if (regFields.fullName.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (regFields.password !== regFields.confirmPassword) {
      setError('Create password and Confirm password do not match.');
      return;
    }
    const policy = validatePasswordPolicy(regFields.password);
    if (!policy.valid) {
      setError(`Please satisfy all password rules: ${policy.errors.join(', ')}.`);
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile; code?: string; error?: string }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            registrationToken,
            fullName: regFields.fullName.trim(),
            dob: regFields.dob,
            phone: regFields.phone.trim(),
            password: regFields.password,
            confirmPassword: regFields.confirmPassword,
          }),
        }
      );
      if (!res.ok || !res.data?.token) {
        setErrorCode(res.code || (typeof res.data?.code === 'string' ? res.data.code : null));
        throw new Error(res.error || 'Registration failed.');
      }
      setSession(res.data.token, res.data.user, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    if (otp.trim().length !== 6) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ resetToken?: string; error?: string }>('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizeEmail(email),
          otp: otp.trim(),
          purpose: 'forgot_password',
        }),
      });
      if (!res.ok || !res.data?.resetToken) {
        throw new Error(res.error || 'Invalid or expired OTP.');
      }

      setResetToken(res.data.resetToken);
      setOtp('');
      setPreviewOtp(null);
      setForgotSubStep('new_password');
      setInfo('OTP verified! Choose a new password within 10 minutes.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }
    const policy = validatePasswordPolicy(newPassword);
    if (!policy.valid) {
      setError(`Please satisfy all password rules: ${policy.errors.join(', ')}.`);
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ success?: boolean; error?: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          resetToken,
          newPassword,
          confirmPassword: confirmNewPassword,
        }),
      });
      if (!res.ok) throw new Error(res.error || 'Password reset failed.');

      setStep('entry');
      setIsNewAccountMode(false);
      setLoginMethod('password');
      setForgotSubStep('email');
      setResetToken('');
      setPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setInfo('Your password was saved and all other sessions were signed out. You can sign in now.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    clearFeedback();
    setGoogleLoading(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      const cancelled =
        typeof err === 'object' && err !== null && 'cancelled' in err && Boolean((err as { cancelled?: boolean }).cancelled);
      const message =
        err instanceof Error
          ? err.message
          : 'Google Sign-In could not be completed. You can use Email OTP or Password login.';
      if (cancelled) {
        setInfo(message);
      } else {
        setError(message);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleDemo = async (persona: 'patient' | 'provider') => {
    clearFeedback();
    setLoading(true);
    try {
      await loginDemo(persona);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    } finally {
      setLoading(false);
    }
  };

  const openForgotPassword = () => {
    setStep('forgot');
    setForgotSubStep('email');
    setResetToken('');
    setOtp('');
    setPreviewOtp(null);
    setNewPassword('');
    setConfirmNewPassword('');
    clearFeedback();
  };

  const busy = loading || googleLoading;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col lg:flex-row">
      {/* Left Brand & Editorial Showcase */}
      <div className="relative lg:w-[52%] xl:w-[55%] bg-gradient-to-br from-teal-700 via-teal-600 to-sky-700 text-white p-7 sm:p-8 lg:p-14 flex flex-col justify-between overflow-hidden">
        <div className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-24 right-8 w-80 h-80 rounded-full bg-emerald-300/15 blur-2xl" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center shadow-inner">
              <HeartPulse className="w-6 h-6 text-white" />
            </div>
            <span className="font-display text-2xl font-extrabold tracking-tight">Misu</span>
          </div>
          <button
            type="button"
            onClick={onOpenSuperAdmin}
            className="text-xs font-medium text-teal-50/90 hover:text-white underline underline-offset-4 cursor-pointer whitespace-nowrap"
          >
            Owner Super Admin
          </button>
        </div>

        <div className="relative z-10 my-7 lg:my-10 space-y-5">
          <h1 className="font-display text-3xl sm:text-4xl xl:text-5xl font-extrabold leading-tight tracking-tight text-balance max-w-xl">
            Verified doctors, numbered slots, zero all-day waiting.
          </h1>
          <p className="text-teal-50/90 text-sm sm:text-base lg:text-lg max-w-lg leading-relaxed">
            Discover trusted nearby hospitals, clinics, and independent specialists. Reserve your exact arrival slot, pay fees securely via gateway UPI, and download lab reports on your phone.
          </p>

          <div className="rounded-3xl overflow-hidden shadow-2xl shadow-teal-950/30 border border-white/20 max-w-xl hidden sm:block">
            <img
              src={ASSET_IMAGES.heroBanner}
              alt="Bright modern Misu healthcare partner clinic lounge"
              referrerPolicy="no-referrer"
              className="w-full h-52 lg:h-64 object-cover"
            />
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm text-teal-100/90">
          <span>Verified Providers Only</span>
          <span aria-hidden="true">·</span>
          <span>Live Seat-Map Slots</span>
          <span aria-hidden="true">·</span>
          <span>Gateway Split Settlement</span>
          <span aria-hidden="true">·</span>
          <span>Encrypted Test Reports</span>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-10 lg:p-12">
        <div className="w-full max-w-md">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${step}-${isNewAccountMode ? 'reg' : 'login'}-${forgotSubStep}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 shadow-xl shadow-slate-200/70 dark:shadow-none border border-slate-200/80 dark:border-slate-800"
            >
              {step === 'entry' && (
                <div>
                  {/* Animated Sign In / Create Account mode switcher */}
                  <div
                    role="tablist"
                    aria-label="Authentication mode"
                    className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl mb-6"
                  >
                    {[
                      { id: 'signin', label: 'Sign In', isNew: false },
                      { id: 'signup', label: 'Create Account', isNew: true },
                    ].map((tab) => {
                      const active = isNewAccountMode === tab.isNew;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => switchEntryMode(tab.isNew)}
                          className={`relative py-2.5 text-xs font-bold rounded-xl transition-colors cursor-pointer z-10 whitespace-nowrap ${
                            active
                              ? 'text-slate-900 dark:text-white'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="auth-mode-pill"
                              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                              className="absolute inset-0 bg-white dark:bg-slate-900 rounded-xl shadow-sm -z-10"
                            />
                          )}
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mb-5">
                    <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                      {isNewAccountMode ? 'Create your Misu account' : 'Welcome back to Misu'}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                      {isNewAccountMode
                        ? 'Step 1 of 2: Verify your email with a 6-digit OTP before setting up your password.'
                        : 'Sign in quickly with Password, Email OTP, or Google.'}
                    </p>
                  </div>

                  {!isNewAccountMode && (
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100/80 dark:bg-slate-800/80 rounded-2xl mb-5">
                      {[
                        { id: 'password' as const, label: 'Password' },
                        { id: 'otp' as const, label: 'Email OTP' },
                      ].map((tab) => {
                        const active = loginMethod === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              setLoginMethod(tab.id);
                              clearFeedback();
                            }}
                            className={`relative py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap z-10 ${
                              active
                                ? 'text-teal-700 dark:text-teal-300'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="login-method-pill"
                                transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                                className="absolute inset-0 bg-white dark:bg-slate-900 rounded-xl shadow-sm -z-10"
                              />
                            )}
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="mb-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300 space-y-2.5"
                    >
                      <p>{error}</p>
                      {errorCode === 'GOOGLE_NO_PASSWORD' && (
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => void handleGoogleSignIn()}
                            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 cursor-pointer"
                          >
                            Continue with Google
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setLoginMethod('otp');
                              clearFeedback();
                            }}
                            className="px-3 py-1.5 rounded-xl bg-teal-600 text-[11px] font-semibold text-white hover:bg-teal-700 cursor-pointer"
                          >
                            Use Email OTP
                          </button>
                          <button
                            type="button"
                            onClick={openForgotPassword}
                            className="px-3 py-1.5 rounded-xl bg-rose-100 dark:bg-rose-900/50 text-[11px] font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-200 cursor-pointer"
                          >
                            Set password
                          </button>
                        </div>
                      )}
                      {errorCode === 'EMAIL_NOT_REGISTERED' && (
                        <div>
                          <button
                            type="button"
                            onClick={() => switchEntryMode(true)}
                            className="px-3 py-1.5 rounded-xl bg-teal-600 text-[11px] font-semibold text-white hover:bg-teal-700 cursor-pointer"
                          >
                            Create account with this email
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {info && (
                    <div
                      role="status"
                      className="mb-4 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 px-4 py-3 text-xs font-medium text-teal-800 dark:text-teal-200"
                    >
                      {info}
                    </div>
                  )}

                  {isNewAccountMode || loginMethod === 'otp' ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void requestOtp(isNewAccountMode ? 'register' : 'login');
                      }}
                      className="space-y-4"
                    >
                      <div>
                        <label
                          htmlFor="auth-email"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Email Address
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="auth-email"
                            type="email"
                            autoComplete="email"
                            required
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              if (error) {
                                setError(null);
                                setErrorCode(null);
                              }
                            }}
                            placeholder="name@example.com"
                            className="w-full h-12 pl-10 pr-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-shadow"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full h-12 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-teal-600/20 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
                      >
                        {loading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Sending OTP...
                          </>
                        ) : (
                          <>
                            Send OTP
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>

                      {!isNewAccountMode && (
                        <div className="text-right">
                          <button
                            type="button"
                            onClick={openForgotPassword}
                            className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        </div>
                      )}
                    </form>
                  ) : (
                    <form onSubmit={handlePasswordLogin} className="space-y-4">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="login-email"
                            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                          >
                            Email Address
                          </label>
                          {seedDemoEnabled && (
                            <button
                              type="button"
                              onClick={() => {
                                setEmail('aarav.mehta@example.com');
                                setPassword('Patient@123');
                                clearFeedback();
                              }}
                              className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              Fill demo credentials
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="login-email"
                            type="email"
                            autoComplete="email"
                            required
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              if (error) {
                                setError(null);
                                setErrorCode(null);
                              }
                            }}
                            placeholder="name@example.com"
                            className="w-full h-12 pl-10 pr-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-shadow"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="login-password"
                            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                          >
                            Password
                          </label>
                          <button
                            type="button"
                            onClick={openForgotPassword}
                            className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        </div>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="login-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (error) {
                                setError(null);
                                setErrorCode(null);
                              }
                            }}
                            placeholder="Enter your password"
                            className="w-full h-12 pl-10 pr-11 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-shadow"
                          />
                          <button
                            type="button"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full h-12 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-teal-600/20 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
                      >
                        {loading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Signing in...
                          </>
                        ) : (
                          <>
                            Sign In
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </form>
                  )}

                  <div className="mt-4 text-center">
                    <button
                      type="button"
                      onClick={() => switchEntryMode(!isNewAccountMode)}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      {isNewAccountMode
                        ? 'Already have an account? Sign in'
                        : 'New here? Create an account'}
                    </button>
                  </div>

                  <div className="relative my-5">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white dark:bg-slate-900 px-3 text-slate-400">
                        or continue with
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      disabled={busy}
                      className="w-full h-11 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/70 text-slate-800 dark:text-slate-100 font-semibold text-sm flex items-center justify-center gap-2.5 transition-all active:scale-[0.99] cursor-pointer disabled:opacity-60"
                    >
                      {googleLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                          Connecting to Google...
                        </>
                      ) : (
                        <>
                          <GoogleLogo />
                          Continue with Google
                        </>
                      )}
                    </button>

                    {seedDemoEnabled && (
                      <div className="grid grid-cols-2 gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleDemo('patient')}
                          disabled={busy}
                          className="h-10 rounded-2xl bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-800 dark:text-teal-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap px-3 disabled:opacity-60"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Demo Patient
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDemo('provider')}
                          disabled={busy}
                          className="h-10 rounded-2xl bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-800 dark:text-sky-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap px-3 disabled:opacity-60"
                        >
                          <User className="w-3.5 h-3.5" />
                          Demo Hospital
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {step === 'otp' && (
                <form onSubmit={handleVerifyAuthOtp} className="space-y-4">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('entry');
                      clearFeedback();
                      setOtp('');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Change email
                  </button>

                  <div>
                    <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                      {otpPurpose === 'register' ? 'Verify Your Email' : 'Verify Sign-In OTP'}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Sent to <span className="font-semibold text-slate-800 dark:text-slate-200">{normalizeEmail(email)}</span> · Expires in 5 minutes · Max 5 wrong attempts
                    </p>
                  </div>

                  {info && (
                    <div
                      role="status"
                      className="rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 px-4 py-3 text-xs font-medium text-teal-800 dark:text-teal-200"
                    >
                      {info}
                    </div>
                  )}

                  {previewOtp && (
                    <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold">Dev Preview OTP:</span>{' '}
                        <span className="font-mono text-sm font-bold tracking-widest ml-1">{previewOtp}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOtp(previewOtp)}
                        className="px-2.5 py-1 rounded-lg bg-amber-200/70 dark:bg-amber-800/60 font-semibold text-[11px] hover:bg-amber-200 cursor-pointer shrink-0"
                      >
                        Fill OTP
                      </button>
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300"
                    >
                      {error}
                    </div>
                  )}

                  <div>
                    <label htmlFor="otp-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      6-Digit Verification Code
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="otp-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        value={otp}
                        onChange={(e) => {
                          setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                          if (error) setError(null);
                        }}
                        placeholder="000000"
                        className="w-full h-12 pl-10 pr-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-lg tracking-[0.35em] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-12 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      'Verify OTP'
                    )}
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      disabled={resendSeconds > 0 || busy}
                      onClick={() => void requestOtp(otpPurpose)}
                      className="text-xs font-semibold text-teal-600 dark:text-teal-400 disabled:text-slate-400 hover:underline cursor-pointer"
                    >
                      {resendSeconds > 0 ? `Resend OTP in ${resendSeconds}s` : 'Resend OTP'}
                    </button>
                  </div>
                </form>
              )}

              {step === 'register' && (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      Email verified via OTP
                    </span>
                    <span className="font-semibold text-slate-400">Step 2 of 2</span>
                  </div>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    Complete Registration
                  </h2>

                  {error && (
                    <div
                      role="alert"
                      className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300"
                    >
                      {error}
                    </div>
                  )}

                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Email (Verified & Read-Only)
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      value={normalizeEmail(email)}
                      readOnly
                      className="w-full h-11 px-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-500 cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-name"
                        type="text"
                        autoComplete="name"
                        required
                        value={regFields.fullName}
                        onChange={(e) => setRegFields((f) => ({ ...f, fullName: e.target.value }))}
                        placeholder="e.g. Ananya Verma"
                        className="w-full h-11 pl-10 pr-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="reg-dob" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Date of Birth
                      </label>
                      <div className="relative">
                        <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="reg-dob"
                          type="date"
                          autoComplete="bday"
                          required
                          value={regFields.dob}
                          onChange={(e) => setRegFields((f) => ({ ...f, dob: e.target.value }))}
                          className="w-full h-11 pl-10 pr-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Phone (Optional)
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="reg-phone"
                          type="tel"
                          autoComplete="tel"
                          value={regFields.phone}
                          onChange={(e) => setRegFields((f) => ({ ...f, phone: e.target.value }))}
                          placeholder="+91 98765 43210"
                          className="w-full h-11 pl-10 pr-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>
                  </div>

                  <PasswordStrengthFields
                    passwordId="reg-pass"
                    confirmId="reg-confirm-pass"
                    passwordLabel="Create Password"
                    confirmLabel="Confirm Password"
                    password={regFields.password}
                    confirmPassword={regFields.confirmPassword}
                    onPasswordChange={(val) => setRegFields((f) => ({ ...f, password: val }))}
                    onConfirmPasswordChange={(val) => setRegFields((f) => ({ ...f, confirmPassword: val }))}
                  />

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-12 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Creating account...
                      </>
                    ) : (
                      'Create Account & Enter Misu'
                    )}
                  </button>
                </form>
              )}

              {step === 'forgot' && (
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('entry');
                      setForgotSubStep('email');
                      setResetToken('');
                      clearFeedback();
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Sign In
                  </button>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    Reset Password
                  </h2>

                  {error && (
                    <div
                      role="alert"
                      className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300"
                    >
                      {error}
                    </div>
                  )}
                  {info && (
                    <div
                      role="status"
                      className="rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 px-4 py-3 text-xs font-medium text-teal-800 dark:text-teal-200"
                    >
                      {info}
                    </div>
                  )}
                  {previewOtp && forgotSubStep === 'otp' && (
                    <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                      <div>
                        Dev Preview Reset OTP:{' '}
                        <span className="font-mono font-bold tracking-widest ml-1">{previewOtp}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOtp(previewOtp)}
                        className="px-2.5 py-1 rounded-lg bg-amber-200/70 dark:bg-amber-800/60 font-semibold text-[11px] hover:bg-amber-200 cursor-pointer shrink-0"
                      >
                        Fill OTP
                      </button>
                    </div>
                  )}

                  {forgotSubStep === 'email' && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void requestOtp('forgot_password');
                      }}
                      className="space-y-4"
                    >
                      <div>
                        <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Email Address
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="forgot-email"
                            type="email"
                            autoComplete="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@example.com"
                            className="w-full h-11 pl-10 pr-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full h-11 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {loading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Sending...
                          </>
                        ) : (
                          'Send Reset OTP'
                        )}
                      </button>
                    </form>
                  )}

                  {forgotSubStep === 'otp' && (
                    <form onSubmit={handleVerifyForgotOtp} className="space-y-4">
                      <div>
                        <label htmlFor="reset-otp" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          6-Digit OTP (Expires in 5 minutes · Max 5 wrong attempts)
                        </label>
                        <input
                          id="reset-otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          required
                          value={otp}
                          onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="000000"
                          className="w-full h-11 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-base tracking-[0.35em]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full h-11 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
                      >
                        {loading ? 'Verifying...' : 'Verify OTP'}
                      </button>
                      <div className="text-center">
                        <button
                          type="button"
                          disabled={resendSeconds > 0 || busy}
                          onClick={() => void requestOtp('forgot_password')}
                          className="text-xs font-semibold text-teal-600 dark:text-teal-400 disabled:text-slate-400 hover:underline cursor-pointer"
                        >
                          {resendSeconds > 0 ? `Resend OTP in ${resendSeconds}s` : 'Resend OTP'}
                        </button>
                      </div>
                    </form>
                  )}

                  {forgotSubStep === 'new_password' && (
                    <form onSubmit={handleResetPassword} className="space-y-4">
                      <PasswordStrengthFields
                        passwordId="reset-new-pass"
                        confirmId="reset-confirm-pass"
                        passwordLabel="New Password"
                        confirmLabel="Confirm New Password"
                        password={newPassword}
                        confirmPassword={confirmNewPassword}
                        onPasswordChange={setNewPassword}
                        onConfirmPasswordChange={setConfirmNewPassword}
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full h-11 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
                      >
                        {loading ? 'Updating...' : 'Save New Password'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center mt-5 leading-relaxed">
            Misu connects patients with verified healthcare providers and does not provide medical advice. Protected under India DPDP Act, 2023 principles.
          </p>
        </div>
      </div>
    </div>
  );
};
