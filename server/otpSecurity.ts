import crypto from 'node:crypto';

export type OtpPurpose = 'register' | 'login' | 'forgot_password' | 'super_admin_2fa';

export const OTP_EXPIRY_MS = 5 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
export const OTP_MAX_WRONG_ATTEMPTS = 5;
export const RESET_TOKEN_EXPIRY_MS = 10 * 60 * 1000;
export const LOGIN_MAX_FAILED_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

export interface HashedOtpRecord {
  otpHash: string;
  purpose: OtpPurpose;
  email: string;
  expiresAt: number;
  wrongAttempts: number;
  lastSentAt: number;
  used: boolean;
}

export interface HashedResetTokenRecord {
  tokenHash: string;
  email: string;
  expiresAt: number;
  used: boolean;
}

export interface LoginLockRecord {
  failedAttempts: number;
  lockedUntil: number;
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpValue(pepper: string, purpose: OtpPurpose, email: string, code: string): string {
  return crypto
    .createHmac('sha256', pepper)
    .update(`otp:${purpose}:${email.trim().toLowerCase()}:${code.trim()}`)
    .digest('hex');
}

export function hashResetToken(pepper: string, rawToken: string): string {
  return crypto
    .createHmac('sha256', pepper)
    .update(`reset:${rawToken.trim()}`)
    .digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class OtpSecurityStore {
  private readonly records = new Map<string, HashedOtpRecord>();
  private readonly resetTokens = new Map<string, HashedResetTokenRecord>();
  private readonly loginLocks = new Map<string, LoginLockRecord>();
  private readonly pepper: string;

  constructor(pepper?: string) {
    this.pepper = pepper || crypto.randomBytes(32).toString('hex');
  }

  private otpKey(purpose: OtpPurpose, email: string): string {
    return `${purpose}:${email.trim().toLowerCase()}`;
  }

  canSendOtp(purpose: OtpPurpose, email: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
    const rec = this.records.get(this.otpKey(purpose, email));
    if (!rec || rec.used) return { allowed: true, retryAfterSec: 0 };
    const elapsed = now - rec.lastSentAt;
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      return {
        allowed: false,
        retryAfterSec: Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  issueOtp(purpose: OtpPurpose, email: string, now = Date.now()): { code: string; expiresAt: number } {
    const normalizedEmail = email.trim().toLowerCase();
    const code = generateOtpCode();
    const expiresAt = now + OTP_EXPIRY_MS;
    this.records.set(this.otpKey(purpose, normalizedEmail), {
      otpHash: hashOtpValue(this.pepper, purpose, normalizedEmail, code),
      purpose,
      email: normalizedEmail,
      expiresAt,
      wrongAttempts: 0,
      lastSentAt: now,
      used: false,
    });
    return { code, expiresAt };
  }

  clearOtp(purpose: OtpPurpose, email: string): void {
    this.records.delete(this.otpKey(purpose, email));
  }

  getRecordForAudit(purpose: OtpPurpose, email: string): HashedOtpRecord | undefined {
    return this.records.get(this.otpKey(purpose, email));
  }

  verifyOtp(
    purpose: OtpPurpose,
    email: string,
    candidateCode: string,
    now = Date.now()
  ):
    | { ok: true }
    | { ok: false; status: number; code: 'NOT_FOUND' | 'EXPIRED' | 'MAX_ATTEMPTS' | 'INVALID'; error: string; remainingAttempts?: number } {
    const normalizedEmail = email.trim().toLowerCase();
    const key = this.otpKey(purpose, normalizedEmail);
    const rec = this.records.get(key);

    if (!rec || rec.used) {
      return {
        ok: false,
        status: 400,
        code: 'NOT_FOUND',
        error: 'No active OTP found or code was already used. Please request a new OTP.',
      };
    }

    if (now > rec.expiresAt) {
      this.records.delete(key);
      return {
        ok: false,
        status: 400,
        code: 'EXPIRED',
        error: 'This OTP has expired (5-minute limit). Please request a new code.',
      };
    }

    if (rec.wrongAttempts >= OTP_MAX_WRONG_ATTEMPTS) {
      this.records.delete(key);
      return {
        ok: false,
        status: 429,
        code: 'MAX_ATTEMPTS',
        error: 'This OTP has been invalidated after 5 wrong attempts. Please request a new OTP.',
      };
    }

    const candidateHash = hashOtpValue(this.pepper, purpose, normalizedEmail, candidateCode);
    if (!timingSafeEqualHex(candidateHash, rec.otpHash)) {
      rec.wrongAttempts += 1;
      const remaining = OTP_MAX_WRONG_ATTEMPTS - rec.wrongAttempts;
      if (remaining <= 0) {
        // Immediately invalidate OTP on the 5th wrong attempt
        this.records.delete(key);
        return {
          ok: false,
          status: 429,
          code: 'MAX_ATTEMPTS',
          remainingAttempts: 0,
          error: '5 incorrect OTP attempts reached. This OTP has been invalidated — please request a new code.',
        };
      }
      return {
        ok: false,
        status: 400,
        code: 'INVALID',
        remainingAttempts: remaining,
        error: `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      };
    }

    // Single-use consumption
    rec.used = true;
    this.records.delete(key);
    return { ok: true };
  }

  // --- 10-minute Single-Use Password Reset Token ---
  issueResetToken(email: string, now = Date.now()): { resetToken: string; expiresAt: number } {
    const normalizedEmail = email.trim().toLowerCase();
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashResetToken(this.pepper, rawToken);
    const expiresAt = now + RESET_TOKEN_EXPIRY_MS;

    // Invalidate any older unused reset tokens for the same email
    for (const [k, v] of this.resetTokens.entries()) {
      if (v.email === normalizedEmail) this.resetTokens.delete(k);
    }

    this.resetTokens.set(tokenHash, {
      tokenHash,
      email: normalizedEmail,
      expiresAt,
      used: false,
    });
    return { resetToken: rawToken, expiresAt };
  }

  consumeResetToken(
    rawToken: string,
    now = Date.now()
  ): { ok: true; email: string } | { ok: false; error: string } {
    const tokenHash = hashResetToken(this.pepper, rawToken);
    const rec = this.resetTokens.get(tokenHash);
    if (!rec || rec.used) {
      return { ok: false, error: 'Invalid or already-used password reset token. Please verify OTP again.' };
    }
    if (now > rec.expiresAt) {
      this.resetTokens.delete(tokenHash);
      return { ok: false, error: 'Password reset token expired (10-minute limit). Please verify OTP again.' };
    }
    rec.used = true;
    this.resetTokens.delete(tokenHash);
    return { ok: true, email: rec.email };
  }

  // --- 15-minute Lockout after 5 Failed Password Attempts ---
  checkLoginLock(email: string, now = Date.now()): { locked: boolean; retryAfterSec: number; message?: string } {
    const key = email.trim().toLowerCase();
    const rec = this.loginLocks.get(key);
    if (!rec) return { locked: false, retryAfterSec: 0 };
    if (rec.lockedUntil > now) {
      const remainingSec = Math.ceil((rec.lockedUntil - now) / 1000);
      const mins = Math.floor(remainingSec / 60);
      const secs = remainingSec % 60;
      const timeLabel = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
      return {
        locked: true,
        retryAfterSec: remainingSec,
        message: `Too many failed password attempts. Account locked for 15 minutes (try again in ${timeLabel}).`,
      };
    }
    // Lock expired -> reset counter
    if (rec.lockedUntil > 0 && rec.lockedUntil <= now) {
      this.loginLocks.delete(key);
    }
    return { locked: false, retryAfterSec: 0 };
  }

  recordFailedLogin(
    email: string,
    now = Date.now()
  ): { locked: boolean; attemptsRemaining: number; message: string } {
    const key = email.trim().toLowerCase();
    const existing = this.loginLocks.get(key);
    const nextCount = (existing ? existing.failedAttempts : 0) + 1;

    if (nextCount >= LOGIN_MAX_FAILED_ATTEMPTS) {
      this.loginLocks.set(key, {
        failedAttempts: nextCount,
        lockedUntil: now + LOGIN_LOCKOUT_MS,
      });
      return {
        locked: true,
        attemptsRemaining: 0,
        message: 'Too many failed password attempts (5/5). This account is locked for 15 minutes.',
      };
    }

    this.loginLocks.set(key, {
      failedAttempts: nextCount,
      lockedUntil: 0,
    });
    const remaining = LOGIN_MAX_FAILED_ATTEMPTS - nextCount;
    return {
      locked: false,
      attemptsRemaining: remaining,
      message: `Incorrect email or password. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before a 15-minute lock.`,
    };
  }

  clearLoginLock(email: string): void {
    this.loginLocks.delete(email.trim().toLowerCase());
  }
}
