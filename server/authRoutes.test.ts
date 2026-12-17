import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';

process.env.MISU_NO_LISTEN = '1';
process.env.NODE_ENV = 'test';

const { createBackendApp } = await import('../server.ts');
const { default: vercelHandler } = await import('../api/index.ts');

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
    const app = createBackendApp();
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

  it('always returns JSON on 404/malformed JSON, supports CORS, and rewrites Vercel __misu_path routes', async () => {
    // Unmatched API route returns JSON 404 (never plain text)
    const notFoundRes = await fetch(`${baseUrl}/api/non-existent-endpoint`);
    assert.equal(notFoundRes.status, 404);
    assert.match(notFoundRes.headers.get('content-type') || '', /application\/json/);
    const notFoundJson = await notFoundRes.json();
    assert.equal(notFoundJson.code, 'API_ROUTE_NOT_FOUND');

    // Malformed JSON request body returns JSON 400 (never HTML)
    const badJsonRes = await fetch(`${baseUrl}/api/auth/login-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad-json',
    });
    assert.equal(badJsonRes.status, 400);
    assert.match(badJsonRes.headers.get('content-type') || '', /application\/json/);
    const badJsonBody = await badJsonRes.json();
    assert.ok(badJsonBody.error);

    // CORS preflight allows deployed misuhealthcare.vercel.app origin
    const preflightRes = await fetch(`${baseUrl}/api/auth/login-password`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://misuhealthcare.vercel.app' },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'https://misuhealthcare.vercel.app');
    assert.equal(preflightRes.headers.get('access-control-allow-credentials'), 'true');

    // Vercel serverless handler rewrites ?__misu_path=... cleanly
    const vercelServer = http.createServer((req, res) => vercelHandler(req, res));
    await new Promise<void>((resolve) => vercelServer.listen(0, '127.0.0.1', resolve));
    try {
      const addr = vercelServer.address();
      const vBase = addr && typeof addr === 'object' ? `http://127.0.0.1:${addr.port}` : '';
      const vRes = await fetch(`${vBase}/api/index?__misu_path=bootstrap`);
      assert.equal(vRes.status, 200);
      assert.match(vRes.headers.get('content-type') || '', /application\/json/);
      const vJson = await vRes.json();
      assert.ok(Array.isArray(vJson.providers));
    } finally {
      await new Promise<void>((resolve) => vercelServer.close(() => resolve()));
    }
  });
});
