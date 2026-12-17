export interface PasswordChecks {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
}

export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
  checks: PasswordChecks;
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too weak' | 'Weak' | 'Fair' | 'Good' | 'Strong';
}

export function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  const email = normalizeEmail(raw);
  if (email.length < 5 || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function validatePasswordPolicy(password: string): PasswordValidationResult {
  const value = String(password || '');
  const checks: PasswordChecks = {
    minLength: value.length >= 8,
    hasUppercase: /[A-Z]/.test(value),
    hasLowercase: /[a-z]/.test(value),
    hasNumber: /[0-9]/.test(value),
  };

  const errors: string[] = [];
  if (!checks.minLength) errors.push('At least 8 characters');
  if (!checks.hasUppercase) errors.push('At least one uppercase letter (A-Z)');
  if (!checks.hasLowercase) errors.push('At least one lowercase letter (a-z)');
  if (!checks.hasNumber) errors.push('At least one number (0-9)');

  const passedCount = [
    checks.minLength,
    checks.hasUppercase,
    checks.hasLowercase,
    checks.hasNumber,
  ].filter(Boolean).length;

  const hasExtraStrength = value.length >= 12 || /[^A-Za-z0-9]/.test(value);

  let score: PasswordValidationResult['score'] = 0;
  if (value.length === 0) {
    score = 0;
  } else if (passedCount <= 1) {
    score = 1;
  } else if (passedCount === 2 || passedCount === 3) {
    score = 2;
  } else if (passedCount === 4 && !hasExtraStrength) {
    score = 3;
  } else {
    score = 4;
  }

  const labelMap: Record<PasswordValidationResult['score'], PasswordValidationResult['label']> = {
    0: 'Too weak',
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };

  return {
    valid: errors.length === 0,
    errors,
    checks,
    score,
    label: labelMap[score],
  };
}
