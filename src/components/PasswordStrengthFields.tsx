import React, { useState } from 'react';
import { Check, Eye, EyeOff, Lock, X } from 'lucide-react';
import { validatePasswordPolicy } from '../utils/authValidation';

interface PasswordStrengthFieldsProps {
  passwordId?: string;
  confirmId?: string;
  passwordLabel?: string;
  confirmLabel?: string;
  password: string;
  confirmPassword: string;
  onPasswordChange: (val: string) => void;
  onConfirmPasswordChange: (val: string) => void;
  passwordPlaceholder?: string;
  confirmPlaceholder?: string;
}

export const PasswordStrengthFields: React.FC<PasswordStrengthFieldsProps> = ({
  passwordId = 'new-password',
  confirmId = 'confirm-password',
  passwordLabel = 'Create Password',
  confirmLabel = 'Confirm Password',
  password,
  confirmPassword,
  onPasswordChange,
  onConfirmPasswordChange,
  passwordPlaceholder = 'Min 8 chars, upper, lower & number',
  confirmPlaceholder = 'Re-enter your password',
}) => {
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const policy = validatePasswordPolicy(password);
  const hasConfirm = confirmPassword.length > 0;
  const matches = password === confirmPassword;

  const barColors: Record<number, string> = {
    0: 'bg-slate-200 dark:bg-slate-700',
    1: 'bg-rose-500',
    2: 'bg-amber-500',
    3: 'bg-teal-500',
    4: 'bg-emerald-500',
  };

  const labelColors: Record<number, string> = {
    0: 'text-slate-400',
    1: 'text-rose-600 dark:text-rose-400',
    2: 'text-amber-600 dark:text-amber-400',
    3: 'text-teal-600 dark:text-teal-400',
    4: 'text-emerald-600 dark:text-emerald-400',
  };

  return (
    <div className="space-y-3.5">
      <div>
        <div className="flex items-center justify-between mb-1">
          <label
            htmlFor={passwordId}
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            {passwordLabel}
          </label>
          {password.length > 0 && (
            <span className={`text-[11px] font-bold ${labelColors[policy.score]}`}>
              {policy.label}
            </span>
          )}
        </div>
        <div className="relative">
          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id={passwordId}
            type={showPass ? 'text' : 'password'}
            required
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            placeholder={passwordPlaceholder}
            className="w-full h-11 pl-10 pr-11 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <button
            type="button"
            aria-label={showPass ? `Hide ${passwordLabel}` : `Show ${passwordLabel}`}
            onClick={() => setShowPass((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
          >
            {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>

        {/* Strength meter */}
        <div className="mt-2 grid grid-cols-4 gap-1.5" aria-label="Password strength indicator">
          {[1, 2, 3, 4].map((segment) => (
            <div
              key={segment}
              className={`h-1.5 rounded-full transition-colors ${
                policy.score >= segment ? barColors[policy.score] : 'bg-slate-200 dark:bg-slate-800'
              }`}
            />
          ))}
        </div>

        <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          {[
            { ok: policy.checks.minLength, text: '8+ characters' },
            { ok: policy.checks.hasUppercase, text: '1 uppercase (A-Z)' },
            { ok: policy.checks.hasLowercase, text: '1 lowercase (a-z)' },
            { ok: policy.checks.hasNumber, text: '1 number (0-9)' },
          ].map((rule) => (
            <li
              key={rule.text}
              className={`flex items-center gap-1 ${
                rule.ok
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {rule.ok ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0 opacity-60" />}
              <span>{rule.text}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <label
          htmlFor={confirmId}
          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
        >
          {confirmLabel}
        </label>
        <div className="relative">
          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id={confirmId}
            type={showConfirm ? 'text' : 'password'}
            required
            value={confirmPassword}
            onChange={(e) => onConfirmPasswordChange(e.target.value)}
            placeholder={confirmPlaceholder}
            className={`w-full h-11 pl-10 pr-11 rounded-2xl bg-slate-50 dark:bg-slate-800 border text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
              hasConfirm && !matches
                ? 'border-rose-400 focus:ring-rose-500'
                : 'border-slate-200 dark:border-slate-700 focus:ring-teal-500'
            }`}
          />
          <button
            type="button"
            aria-label={showConfirm ? `Hide ${confirmLabel}` : `Show ${confirmLabel}`}
            onClick={() => setShowConfirm((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
          >
            {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        {hasConfirm && (
          <p
            className={`mt-1 text-[11px] font-semibold ${
              matches ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {matches ? 'Passwords match' : 'Passwords do not match'}
          </p>
        )}
      </div>
    </div>
  );
};
