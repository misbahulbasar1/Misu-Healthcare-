import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseSafeResponse, resolveApiUrl } from './api.ts';

describe('API URL resolution & safe response parsing', () => {
  it('resolves relative API URLs by default and external base URLs without trailing slash duplication', () => {
    assert.equal(resolveApiUrl('/api/auth/login-password', ''), '/api/auth/login-password');
    assert.equal(resolveApiUrl('api/auth/register', ''), '/api/auth/register');
    assert.equal(
      resolveApiUrl('/api/auth/login-password', 'https://misu-backend.onrender.com/'),
      'https://misu-backend.onrender.com/api/auth/login-password'
    );
  });

  it('returns friendly Server not reachable error on plain-text Vercel 404 without throwing SyntaxError', async () => {
    const res = new Response('The page could not be found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
    const parsed = await parseSafeResponse(res);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.status, 404);
    assert.equal(parsed.code, 'API_ROUTE_NOT_FOUND');
    assert.match(String(parsed.error), /Server not reachable/i);
  });

  it('returns friendly error on HTML 502 gateway pages', async () => {
    const res = new Response('<!doctype html><html><body>502 Bad Gateway</body></html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    });
    const parsed = await parseSafeResponse(res);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.status, 502);
    assert.match(String(parsed.error), /Server not reachable/i);
  });

  it('preserves structured JSON error message and code on 4xx/5xx API JSON errors', async () => {
    const res = new Response(
      JSON.stringify({
        error: 'This email is linked to Google Sign-In.',
        code: 'GOOGLE_NO_PASSWORD',
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
    const parsed = await parseSafeResponse(res);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.status, 400);
    assert.equal(parsed.code, 'GOOGLE_NO_PASSWORD');
    assert.equal(parsed.error, 'This email is linked to Google Sign-In.');
  });
});
