import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesContent = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));

test('firestore.rules starts with default-deny catch-all rule', () => {
  assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules covers every collection declared in firebase-blueprint.json', () => {
  for (const collectionPath of Object.keys(blueprint.firestore)) {
    const baseCollection = collectionPath.split('/')[1];
    assert.ok(
      rulesContent.includes(`match /${baseCollection}/`),
      `Missing match block for collection /${baseCollection}`
    );
  }
});

test('firestore.rules enforces email_verified on admin and write operations', () => {
  assert.ok(rulesContent.includes('request.auth.token.email_verified == true'));
  assert.ok(rulesContent.includes("request.auth.token.email == 'misbahulbasar1@gmail.com'"));
});

test('firestore.rules blocks blanket signed-in list queries and enforces schema helpers', () => {
  assert.ok(!/allow (read|list):\s*if isSignedIn\(\);/.test(rulesContent));
  for (const helper of [
    'isValidUserProfile',
    'isValidProvider',
    'isValidProviderApplication',
    'isValidAppointment',
    'isValidTestReport',
    'isValidAuditLog',
    'isValidPlatformSettings',
    'isValidUserLocationState',
  ]) {
    assert.ok(rulesContent.includes(`function ${helper}(data)`), `Missing helper ${helper}`);
  }
});

test('firestore.rules permits viewportBounds inside UserLocationState entries', () => {
  assert.ok(rulesContent.includes("'viewportBounds'"));
  assert.ok(rulesContent.includes('isValidLocationEntry'));
});

