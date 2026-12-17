import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  HeartPulse,
  KeyRound,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ASSET_IMAGES } from '../data/seed';
import { useMisu } from '../context/MisuContext';
import { isValidEmail, normalizeEmail, validatePasswordPolicy } from '../utils/authValidation';
import { PasswordStrengthFields } from './PasswordStrengthFields';

type AuthStep = 'entry' | 'otp' | 'register' | 'forgot';
type LoginMethod = 'password' | 'otp';
type ForgotSubStep = 'email' | 'otp' | 'new_password';

interface AuthScreenProps {
  onOpenSuperAdmin: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onOpenSuperAdmin }) => {
  const { setSession, loginWithGoogle, loginDemo } = useMisu();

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
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const requestOtp = async (purpose: 'register' | 'login' | 'forgot_password') => {
    setError(null);
    setInfo(null);
    const trimmed = normalizeEmail(email);
    if (!isValidEmail(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed, purpose }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (purpose === 'register' && data.code === 'EMAIL_ALREADY_REGISTERED') {
          setIsNewAccountMode(false);
          setLoginMethod('password');
          setStep('entry');
          setInfo('This email is already registered. Please sign in with your password or Email OTP.');
          return;
        }
        if (purpose === 'login' && data.code === 'EMAIL_NOT_REGISTERED') {
          setError(data.error || 'No account found with this email. Tap "New here? Create an account" below.');
          return;
        }
        throw new Error(data.error || 'Could not send OTP email. Please try again.');
      }

      setResendSeconds(data.resendAfterSec || 30);
      setPreviewOtp(data.previewOtp || null);
      setOtp('');

      if (purpose === 'forgot_password') {
        setForgotSubStep('otp');
        // Always show neutral non-enumerating message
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
      setError(err instanceof Error ? err.message : 'Failed to send OTP email.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizeEmail(email), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Invalid email or password.');
      setSession(data.token, data.user, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAuthOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (otp.trim().length !== 6) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizeEmail(email),
          otp: otp.trim(),
          purpose: otpPurpose,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'OTP verification failed.');

      if (data.status === 'logged_in') {
        setSession(data.token, data.user, false);
      } else if (data.status === 'needs_registration') {
        setRegistrationToken(data.registrationToken);
        setStep('register');
        setInfo('Email verified! Now complete your details and create a strong password.');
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
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registrationToken,
          fullName: regFields.fullName,
          dob: regFields.dob,
          phone: regFields.phone,
          password: regFields.password,
          confirmPassword: regFields.confirmPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      setSession(data.token, data.user, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (otp.trim().length !== 6) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizeEmail(email),
          otp: otp.trim(),
          purpose: 'forgot_password',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Invalid or expired OTP.');

      setResetToken(data.resetToken);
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
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken,
          newPassword,
          confirmPassword: confirmNewPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Password reset failed.');

      setStep('entry');
      setIsNewAccountMode(false);
      setLoginMethod('password');
      setForgotSubStep('email');
      setResetToken('');
      setPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setInfo('Your password was changed and all other sessions were signed out. You can sign in now.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google Sign-In popup was closed or blocked. You can use Email OTP or Password login.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async (persona: 'patient' | 'provider') => {
    setError(null);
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
    setError(null);
    setInfo(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col lg:flex-row">
      {/* Left Brand & Editorial Showcase */}
      <div className="relative lg:w-[52%] xl:w-[56%] bg-gradient-to-br from-teal-700 via-teal-600 to-sky-700 text-white p-8 lg:p-14 flex flex-col justify-between overflow-hidden">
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

        <div className="relative z-10 my-8 lg:my-10 space-y-6">
          <h1 className="font-display text-3xl sm:text-4xl xl:text-5xl font-extrabold leading-tight tracking-tight text-balance max-w-xl">
            Verified doctors, numbered slots, zero all-day waiting.
          </h1>
          <p className="text-teal-50/90 text-base sm:text-lg max-w-lg leading-relaxed">
            Discover trusted nearby hospitals, clinics, and independent specialists. Reserve your exact arrival slot, pay fees directly via UPI, and download lab reports on your phone.
          </p>

          <div className="rounded-3xl overflow-hidden shadow-2xl shadow-teal-950/30 border border-white/20 max-w-xl hidden sm:block">
            <img
              src={ASSET_IMAGES.heroBanner}
              alt="Bright modern Misu healthcare partner clinic lounge"
              referrerPolicy="no-referrer"
              className="w-full h-56 lg:h-64 object-cover"
            />
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-teal-100/90">
          <span>Verified Providers Only</span>
          <span aria-hidden="true">·</span>
          <span>Live Seat-Map Slots</span>
          <span aria-hidden="true">·</span>
          <span>Direct Hospital UPI</span>
          <span aria-hidden="true">·</span>
          <span>Encrypted Test Reports</span>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${step}-${isNewAccountMode ? 'reg' : 'login'}-${forgotSubStep}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18 }}
              className="bg-white dark:bg-slate-900 rounded-3xl p-7 sm:p-8 shadow-xl shadow-slate-200/60 dark:shadow-none border border-slate-200/80 dark:border-slate-800"
            >
              {step === 'entry' && (
                <div>
                  <div className="mb-6">
                    <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                      {isNewAccountMode ? 'Create your Misu account' : 'Welcome back to Misu'}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                      {isNewAccountMode
                        ? 'Step 1: Verify your email with a 6-digit OTP before setting up your password.'
                        : 'Sign in with your password, Email OTP, or Google.'}
                    </p>
                  </div>

                  {!isNewAccountMode && (
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl mb-5">
                      <button
                        type="button"
                        onClick={() => {
                          setLoginMethod('password');
                          setError(null);
                          setInfo(null);
                        }}
                        className={`py-2.5 text-xs font-semibold rounded-xl transition-all cursor-pointer whitespace-nowrap ${
                          loginMethod === 'password'
                            ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                      >
                        Login with Password
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLoginMethod('otp');
                          setError(null);
                          setInfo(null);
                        }}
                        className={`py-2.5 text-xs font-semibold rounded-xl transition-all cursor-pointer whitespace-nowrap ${
                          loginMethod === 'otp'
                            ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                      >
                        Login with OTP
                      </button>
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="mb-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300"
                    >
                      {error}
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
                          Email ID
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="auth-email"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@example.com"
                            className="w-full h-12 pl-10 pr-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-12 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-teal-600/20 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
                      >
                        {loading ? 'Sending OTP...' : 'Send OTP'}
                        <ArrowRight className="w-4 h-4" />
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
                        <label
                          htmlFor="login-email"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Email ID
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="login-email"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="aarav.mehta@example.com"
                            className="w-full h-12 pl-10 pr-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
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
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter your password"
                            className="w-full h-12 pl-10 pr-11 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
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
                        disabled={loading}
                        className="w-full h-12 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-teal-600/20 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
                      >
                        {loading ? 'Signing in...' : 'Sign In'}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </form>
                  )}

                  <div className="mt-4 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewAccountMode((prev) => !prev);
                        setError(null);
                        setInfo(null);
                      }}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      {isNewAccountMode
                        ? 'Already have an account? Sign in'
                        : 'New here? Create an account'}
                    </button>
                  </div>

                  <div className="relative my-6">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white dark:bg-slate-900 px-3 text-slate-400">
                        or continue instantly
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={loading}
                      className="w-full h-11 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/70 text-slate-800 dark:text-slate-100 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4 text-sky-600" />
                      Continue with Google (Cloud Sync)
                    </button>

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleDemo('patient')}
                        disabled={loading}
                        className="h-11 rounded-2xl bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-800 dark:text-teal-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap px-3"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Demo Patient
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDemo('provider')}
                        disabled={loading}
                        className="h-11 rounded-2xl bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-800 dark:text-sky-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap px-3"
                      >
                        <User className="w-3.5 h-3.5" />
                        Demo Hospital
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {step === 'otp' && (
                <form onSubmit={handleVerifyAuthOtp} className="space-y-4">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('entry');
                      setError(null);
                      setInfo(null);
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
                    <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-900 dark:text-amber-200">
                      <span className="font-semibold">Dev Preview OTP (also in server console):</span>{' '}
                      <span className="font-mono text-sm font-bold tracking-widest ml-1">{previewOtp}</span>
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
                        maxLength={6}
                        required
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full h-12 pl-10 pr-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-lg tracking-[0.35em] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 text-white font-semibold text-sm transition-all cursor-pointer disabled:opacity-60"
                  >
                    {loading ? 'Verifying...' : 'Verify OTP'}
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      disabled={resendSeconds > 0 || loading}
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
                  <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    Email verified via OTP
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
                        required
                        value={regFields.fullName}
                        onChange={(e) => setRegFields((f) => ({ ...f, fullName: e.target.value }))}
                        placeholder="e.g. Ananya Verma"
                        className="w-full h-11 pl-10 pr-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-dob" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Date of Birth
                    </label>
                    <div className="relative">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="reg-dob"
                        type="date"
                        required
                        value={regFields.dob}
                        onChange={(e) => setRegFields((f) => ({ ...f, dob: e.target.value }))}
                        className="w-full h-11 pl-10 pr-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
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
                    disabled={loading}
                    className="w-full h-12 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white font-semibold text-sm transition-all cursor-pointer disabled:opacity-60"
                  >
                    {loading ? 'Creating account...' : 'Create Account & Enter Misu'}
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
                      setError(null);
                      setInfo(null);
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
                    <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200">
                      Dev Preview Reset OTP (also in server console):{' '}
                      <span className="font-mono font-bold tracking-widest ml-1">{previewOtp}</span>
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
                          Email ID
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="forgot-email"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@example.com"
                            className="w-full h-11 pl-10 pr-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-11 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
                      >
                        {loading ? 'Sending...' : 'Send Reset OTP'}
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
                        disabled={loading}
                        className="w-full h-11 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
                      >
                        {loading ? 'Verifying...' : 'Verify OTP'}
                      </button>
                      <div className="text-center">
                        <button
                          type="button"
                          disabled={resendSeconds > 0 || loading}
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
                        disabled={loading}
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
