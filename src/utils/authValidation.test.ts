import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidEmail, normalizeEmail, validatePasswordPolicy } from './authValidation';

test('normalizeEmail trims and lowercases email addresses', () => {
  assert.equal(normalizeEmail('  Patient.User@Example.COM '), 'patient.user@example.com');
  assert.equal(isValidEmail('patient@misu.health'), true);
  assert.equal(isValidEmail('invalid-email'), false);
});

test('validatePasswordPolicy enforces min 8 chars, uppercase, lowercase, and number', () => {
  const empty = validatePasswordPolicy('');
  assert.equal(empty.valid, false);
  assert.equal(empty.score, 0);

  const missingUpper = validatePasswordPolicy('password1');
  assert.equal(missingUpper.valid, false);
  assert.equal(missingUpper.checks.hasUppercase, false);

  const missingLower = validatePasswordPolicy('PASSWORD1');
  assert.equal(missingLower.valid, false);
  assert.equal(missingLower.checks.hasLowercase, false);

  const missingNumber = validatePasswordPolicy('PasswordOnly');
  assert.equal(missingNumber.valid, false);
  assert.equal(missingNumber.checks.hasNumber, false);

  const tooShort = validatePasswordPolicy('Abc1234');
  assert.equal(tooShort.valid, false);
  assert.equal(tooShort.checks.minLength, false);

  const good = validatePasswordPolicy('MisuCare9');
  assert.equal(good.valid, true);
  assert.equal(good.score, 3);
  assert.equal(good.label, 'Good');

  const strong = validatePasswordPolicy('MisuCare@2026!');
  assert.equal(strong.valid, true);
  assert.equal(strong.score, 4);
  assert.equal(strong.label, 'Strong');
});
