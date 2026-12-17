import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';

process.env.MISU_NO_LISTEN = '1';
process.env.NODE_ENV = 'test';

const { createApiRouter } = await import('../server.ts');

let baseUrl = '';
let server: http.Server;

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] || '';
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Auth routes & cookie session lifecycle', () => {
  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('registers via Email OTP, persists HttpOnly cookie session, signs in with password, and logs out', async () => {
    const email = `patient.${Date.now()}@example.com`;

    // 1. Request registration OTP
    const reqOtp = await fetch(`${baseUrl}/api/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, purpose: 'register' }),
    });
    assert.equal(reqOtp.status, 200);
    const reqOtpJson = await reqOtp.json();
    assert.match(String(reqOtpJson.previewOtp), /^\d{6}$/);

    // 2. Verify OTP
    const verOtp = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, otp: reqOtpJson.previewOtp, purpose: 'register' }),
    });
    assert.equal(verOtp.status, 200);
    const verOtpJson = await verOtp.json();
    assert.equal(verOtpJson.status, 'needs_registration');
    assert.ok(verOtpJson.registrationToken);

    // 3. Complete registration
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        registrationToken: verOtpJson.registrationToken,
        fullName: 'Riya Chatterjee',
        dob: '1997-04-12',
        phone: '+91 9876500112',
        password: 'MisuUser@2026',
        confirmPassword: 'MisuUser@2026',
      }),
    });
    assert.equal(reg.status, 201);
    const regJson = await reg.json();
    assert.equal(regJson.user.email, email);
    assert.equal(regJson.user.hasPassword, true);

    const cookie = extractCookie(reg.headers.get('set-cookie'));
    assert.match(cookie, /^misu_session=/);

    // 4. Bootstrap restores user via HttpOnly cookie alone (no Authorization header)
    const bootRes = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { Cookie: cookie },
    });
    assert.equal(bootRes.status, 200);
    const bootJson = await bootRes.json();
    assert.equal(bootJson.user?.email, email);

    // 5. Logout clears session cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(logoutRes.status, 200);
    const clearedCookieHeader = logoutRes.headers.get('set-cookie') || '';
    assert.ok(clearedCookieHeader.includes('misu_session=;'));

    // 6. Login with Email + Password works cleanly
    const wrongPass = await fetch(`${baseUrl}/api/auth/login-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'WrongPassword1' }),
    });
    assert.equal(wrongPass.status, 401);

    const rightPass = await fetch(`${baseUrl}/api/auth/login-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'MisuUser@2026' }),
    });
    assert.equal(rightPass.status, 200);
    const rightPassJson = await rightPass.json();
    assert.equal(rightPassJson.user.email, email);
  });

  it('syncs Google account, guards mismatched JWTs, guides GOOGLE_NO_PASSWORD, and lets user set initial password', async () => {
    const email = `google.${Date.now()}@gmail.com`;
    const uid = `fb_${Date.now()}`;

    // Mismatched idToken must be rejected
    const badTokenRes = await fetch(`${baseUrl}/api/auth/firebase-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid,
        email,
        fullName: 'Ayan Sen',
        idToken: makeFakeJwt({ sub: 'someone_else', email: 'other@gmail.com' }),
      }),
    });
    assert.equal(badTokenRes.status, 401);

    // Valid sync succeeds
    const syncRes = await fetch(`${baseUrl}/api/auth/firebase-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid,
        email,
        fullName: 'Ayan Sen',
        idToken: makeFakeJwt({ sub: uid, email }),
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncJson = await syncRes.json();
    assert.equal(syncJson.user.email, email);
    assert.equal(syncJson.user.hasPassword, false);
    const cookie = extractCookie(syncRes.headers.get('set-cookie'));

    // Password login before setting password gives actionable GOOGLE_NO_PASSWORD without locking out
    for (let i = 0; i < 6; i++) {
      const noPassRes = await fetch(`${baseUrl}/api/auth/login-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'AnyPassword1' }),
      });
      assert.equal(noPassRes.status, 400);
      const noPassJson = await noPassRes.json();
      assert.equal(noPassJson.code, 'GOOGLE_NO_PASSWORD');
    }

    // Setting an initial password via change-password does not require currentPassword
    const setPassRes = await fetch(`${baseUrl}/api/account/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ currentPassword: '', newPassword: 'GooglePass@123' }),
    });
    assert.equal(setPassRes.status, 200);
    const setPassJson = await setPassRes.json();
    assert.ok(setPassJson.token);

    // Now Email + Password login succeeds
    const pwLoginRes = await fetch(`${baseUrl}/api/auth/login-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'GooglePass@123' }),
    });
    assert.equal(pwLoginRes.status, 200);
  });
});
