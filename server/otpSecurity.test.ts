import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOGIN_LOCKOUT_MS,
  OTP_EXPIRY_MS,
  OTP_RESEND_COOLDOWN_MS,
  OtpSecurityStore,
  RESET_TOKEN_EXPIRY_MS,
} from './otpSecurity';

test('OTP is stored strictly as a hash, never in plain text', () => {
  const store = new OtpSecurityStore('test-pepper');
  const { code } = store.issueOtp('register', 'Alice@Example.com', 1000);
  assert.match(code, /^\d{6}$/);

  const stored = store.getRecordForAudit('register', 'alice@example.com');
  assert.ok(stored);
  assert.notEqual(stored.otpHash, code);
  assert.equal(stored.otpHash.includes(code), false);
});

test('OTP is single-use and invalidated immediately after success', () => {
  const store = new OtpSecurityStore('test-pepper');
  const { code } = store.issueOtp('login', 'user@example.com', 1000);

  const first = store.verifyOtp('login', 'user@example.com', code, 2000);
  assert.equal(first.ok, true);

  const second = store.verifyOtp('login', 'user@example.com', code, 3000);
  assert.equal(second.ok, false);
});

test('OTP expires after 5 minutes', () => {
  const store = new OtpSecurityStore('test-pepper');
  const { code } = store.issueOtp('register', 'user@example.com', 10_000);

  const expired = store.verifyOtp('register', 'user@example.com', code, 10_000 + OTP_EXPIRY_MS + 1);
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, 'EXPIRED');
  }
});

test('OTP invalidates immediately on the 5th wrong attempt', () => {
  const store = new OtpSecurityStore('test-pepper');
  const { code } = store.issueOtp('login', 'user@example.com', 1000);
  const wrong = code === '111111' ? '222222' : '111111';

  for (let i = 1; i <= 4; i++) {
    const res = store.verifyOtp('login', 'user@example.com', wrong, 2000 + i);
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, 'INVALID');
  }

  // 5th wrong attempt invalidates the OTP
  const fifth = store.verifyOtp('login', 'user@example.com', wrong, 3000);
  assert.equal(fifth.ok, false);
  if (!fifth.ok) assert.equal(fifth.code, 'MAX_ATTEMPTS');

  // Even the real code no longer works afterwards
  const retryCorrect = store.verifyOtp('login', 'user@example.com', code, 4000);
  assert.equal(retryCorrect.ok, false);
});

test('OTP enforces 30-second resend cooldown', () => {
  const store = new OtpSecurityStore('test-pepper');
  store.issueOtp('register', 'user@example.com', 10_000);

  const tooSoon = store.canSendOtp('register', 'user@example.com', 25_000);
  assert.equal(tooSoon.allowed, false);
  assert.equal(tooSoon.retryAfterSec, 15);

  const afterCooldown = store.canSendOtp('register', 'user@example.com', 10_000 + OTP_RESEND_COOLDOWN_MS);
  assert.equal(afterCooldown.allowed, true);
});

test('Password reset token expires in 10 minutes and is single use', () => {
  const store = new OtpSecurityStore('test-pepper');
  const { resetToken } = store.issueResetToken('user@example.com', 1000);

  const ok = store.consumeResetToken(resetToken, 2000);
  assert.equal(ok.ok, true);

  const reuse = store.consumeResetToken(resetToken, 3000);
  assert.equal(reuse.ok, false);

  const { resetToken: t2 } = store.issueResetToken('user@example.com', 10_000);
  const expired = store.consumeResetToken(t2, 10_000 + RESET_TOKEN_EXPIRY_MS + 1);
  assert.equal(expired.ok, false);
});

test('Account locks for 15 minutes after 5 failed password attempts and clears on success', () => {
  const store = new OtpSecurityStore('test-pepper');
  const email = 'patient@example.com';

  for (let i = 1; i <= 4; i++) {
    const res = store.recordFailedLogin(email, 1000 + i);
    assert.equal(res.locked, false);
  }
  const fifth = store.recordFailedLogin(email, 2000);
  assert.equal(fifth.locked, true);

  const checkLocked = store.checkLoginLock(email, 3000);
  assert.equal(checkLocked.locked, true);

  const after15Min = store.checkLoginLock(email, 2000 + LOGIN_LOCKOUT_MS + 1);
  assert.equal(after15Min.locked, false);

  store.recordFailedLogin(email, 5000);
  store.clearLoginLock(email);
  assert.equal(store.checkLoginLock(email, 6000).locked, false);
});
