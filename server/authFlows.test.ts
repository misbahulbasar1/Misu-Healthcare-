import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';

process.env.MISU_NO_LISTEN = '1';
process.env.NODE_ENV = 'development';
delete process.env.SMTP_HOST;
delete process.env.SMTP_USER;
delete process.env.SMTP_PASS;
delete process.env.RESEND_API_KEY;
delete process.env.BREVO_API_KEY;
delete process.env.SENDGRID_API_KEY;

const { createApiRouter } = await import('../server.ts');

async function startTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl };
}

test('Full Email OTP auth flows: registration, duplicate check, password lockout, OTP login, forgot password & session invalidation', async (t) => {
  const { server, baseUrl } = await startTestApp();
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const post = async (p: string, body: Record<string, unknown>, token?: string) => {
    const res = await fetch(`${baseUrl}${p}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json()) as Record<string, any> };
  };

  // 1. Register with already-registered email -> 409 EMAIL_ALREADY_REGISTERED
  const dup = await post('/api/auth/request-otp', { email: 'aarav.mehta@example.com', purpose: 'register' });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.code, 'EMAIL_ALREADY_REGISTERED');

  // 2. Register fresh email -> OTP first -> 30s cooldown enforced
  const freshEmail = 'priya.sharma.test@example.com';
  const reqReg = await post('/api/auth/request-otp', { email: freshEmail, purpose: 'register' });
  assert.equal(reqReg.status, 200);
  assert.match(reqReg.data.previewOtp, /^\d{6}$/);

  const resendTooSoon = await post('/api/auth/request-otp', { email: freshEmail, purpose: 'register' });
  assert.equal(resendTooSoon.status, 429);

  // 3. Wrong OTP decrements remaining, and valid OTP unlocks registrationToken
  const wrongOtp = reqReg.data.previewOtp === '111111' ? '222222' : '111111';
  const badVerify = await post('/api/auth/verify-otp', { email: freshEmail, otp: wrongOtp, purpose: 'register' });
  assert.equal(badVerify.status, 400);
  assert.equal(badVerify.data.remainingAttempts, 4);

  const okVerify = await post('/api/auth/verify-otp', {
    email: freshEmail,
    otp: reqReg.data.previewOtp,
    purpose: 'register',
  });
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.data.status, 'needs_registration');
  assert.ok(okVerify.data.registrationToken);

  // 4. Weak password rejected, strong matching password accepted
  const weakReg = await post('/api/auth/register', {
    registrationToken: okVerify.data.registrationToken,
    fullName: 'Priya Sharma',
    dob: '1993-04-15',
    password: 'weak',
    confirmPassword: 'weak',
  });
  assert.equal(weakReg.status, 400);

  const goodReg = await post('/api/auth/register', {
    registrationToken: okVerify.data.registrationToken,
    fullName: 'Priya Sharma',
    dob: '1993-04-15',
    password: 'MisuStrong9',
    confirmPassword: 'MisuStrong9',
  });
  assert.equal(goodReg.status, 201);
  const initialToken = goodReg.data.token as string;
  assert.ok(initialToken);

  // 5. 5 failed password attempts -> 15-minute lockout (423)
  for (let i = 1; i <= 4; i++) {
    const fail = await post('/api/auth/login-password', { email: freshEmail, password: `WrongPass${i}` });
    assert.equal(fail.status, 401);
  }
  const lockedRes = await post('/api/auth/login-password', { email: freshEmail, password: 'WrongPass5' });
  assert.equal(lockedRes.status, 423);
  assert.equal(lockedRes.data.locked, true);

  // Even the valid password is blocked while locked
  const lockedEvenRight = await post('/api/auth/login-password', { email: freshEmail, password: 'MisuStrong9' });
  assert.equal(lockedEvenRight.status, 423);

  // 6. Forgot password: non-registered email returns same neutral message (no enumeration)
  const forgotGhost = await post('/api/auth/request-otp', {
    email: 'ghost.nonexistent@example.com',
    purpose: 'forgot_password',
  });
  assert.equal(forgotGhost.status, 200);
  assert.equal(forgotGhost.data.message, 'If this email is registered, an OTP has been sent.');
  assert.equal(forgotGhost.data.previewOtp, undefined);

  // 7. Forgot password on real user -> verify OTP -> 10m single-use resetToken -> resets password & revokes old token
  const forgotReal = await post('/api/auth/request-otp', { email: freshEmail, purpose: 'forgot_password' });
  assert.equal(forgotReal.status, 200);
  assert.equal(forgotReal.data.message, 'If this email is registered, an OTP has been sent.');

  const resetVerify = await post('/api/auth/verify-otp', {
    email: freshEmail,
    otp: forgotReal.data.previewOtp,
    purpose: 'forgot_password',
  });
  assert.equal(resetVerify.status, 200);
  assert.ok(resetVerify.data.resetToken);

  const resetDone = await post('/api/auth/reset-password', {
    resetToken: resetVerify.data.resetToken,
    newPassword: 'MisuReset2026',
    confirmPassword: 'MisuReset2026',
  });
  assert.equal(resetDone.status, 200);

  // Reset token is single-use
  const reuseReset = await post('/api/auth/reset-password', {
    resetToken: resetVerify.data.resetToken,
    newPassword: 'MisuReset2027',
    confirmPassword: 'MisuReset2027',
  });
  assert.equal(reuseReset.status, 401);

  // Old session token is immediately invalidated (401)
  const meOld = await fetch(`${baseUrl}/api/account/me`, {
    headers: { Authorization: `Bearer ${initialToken}` },
  });
  assert.equal(meOld.status, 401);

  // New password logs in cleanly
  const newLogin = await post('/api/auth/login-password', { email: freshEmail, password: 'MisuReset2026' });
  assert.equal(newLogin.status, 200);
  assert.ok(newLogin.data.token);

  // 8. Login with OTP works without password
  const otpLoginReq = await post('/api/auth/request-otp', { email: freshEmail, purpose: 'login' });
  assert.equal(otpLoginReq.status, 200);
  const otpLoginVerify = await post('/api/auth/verify-otp', {
    email: freshEmail,
    otp: otpLoginReq.data.previewOtp,
    purpose: 'login',
  });
  assert.equal(otpLoginVerify.status, 200);
  assert.equal(otpLoginVerify.data.status, 'logged_in');
  assert.ok(otpLoginVerify.data.token);
});
