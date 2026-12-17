import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildDynamicUpiUri,
  calculateCommissionSplit,
  decryptBankDetailsVault,
  encryptBankDetailsVault,
  maskAccountNumber,
  maskPan,
  validateBankDetails,
  verifyRazorpayWebhookSignature,
} from './paymentGateway.ts';

test('calculates exact 5% commission deducted from provider share with zero extra charge to patient', () => {
  const split = calculateCommissionSplit(500, 5);
  assert.equal(split.amountInr, 500);
  assert.equal(split.commissionAmountInr, 25);
  assert.equal(split.providerShareInr, 475);
  assert.equal(split.commissionPaise + split.providerSharePaise, split.amountPaise);

  const oddSplit = calculateCommissionSplit(555, 5);
  assert.equal(oddSplit.amountPaise, 55500);
  assert.equal(oddSplit.commissionPaise, 2775);
  assert.equal(oddSplit.providerSharePaise, 52725);
  assert.equal(
    Number((oddSplit.commissionAmountInr + oddSplit.providerShareInr).toFixed(2)),
    555
  );
});

test('masks bank account numbers and PAN and encrypts/decrypts vault payload securely', () => {
  assert.equal(maskAccountNumber('123456789012'), 'XXXXXXXX9012');
  assert.equal(maskPan('abcde1234f'), 'ABXXXXXX4F');

  const input = {
    accountHolderName: 'Sunrise Multi-Specialty Clinic',
    accountNumber: '123456789012',
    ifscCode: 'hdfc0001234',
    panNumber: 'abcde1234f',
  };
  assert.equal(validateBankDetails(input), null);

  const blob = encryptBankDetailsVault(input, 'test-vault-secret-123');
  assert.ok(!blob.includes('123456789012'));
  assert.ok(!blob.includes('ABCDE1234F'));

  const decoded = decryptBankDetailsVault(blob, 'test-vault-secret-123');
  assert.deepEqual(decoded, {
    accountHolderName: 'Sunrise Multi-Specialty Clinic',
    accountNumber: '123456789012',
    ifscCode: 'HDFC0001234',
    panNumber: 'ABCDE1234F',
  });
  assert.equal(decryptBankDetailsVault(blob, 'wrong-secret'), null);
});

test('rejects invalid IFSC or PAN or short bank account numbers', () => {
  assert.ok(
    validateBankDetails({
      accountHolderName: 'Clinic',
      accountNumber: '1234',
      ifscCode: 'HDFC0001234',
      panNumber: 'ABCDE1234F',
    })
  );
  assert.ok(
    validateBankDetails({
      accountHolderName: 'Clinic',
      accountNumber: '1234567890',
      ifscCode: 'INVALID',
      panNumber: 'ABCDE1234F',
    })
  );
  assert.ok(
    validateBankDetails({
      accountHolderName: 'Clinic',
      accountNumber: '1234567890',
      ifscCode: 'HDFC0001234',
      panNumber: 'BADPAN',
    })
  );
});

test('verifies Razorpay webhook HMAC-SHA256 signatures strictly', () => {
  const secret = 'misu_whsec_test_999';
  const payload = JSON.stringify({ event: 'payment.captured', order_id: 'order_misu_123' });
  const validSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(verifyRazorpayWebhookSignature(payload, validSig, secret), true);
  assert.equal(verifyRazorpayWebhookSignature(payload, validSig.replace(/^./, '0'), secret), false);
  assert.equal(verifyRazorpayWebhookSignature(payload, undefined, secret), false);
  assert.equal(verifyRazorpayWebhookSignature(payload, validSig, ''), false);
});

test('builds dynamic UPI intent URI containing exact fee and gateway order ref', () => {
  const uri = buildDynamicUpiUri({
    payeeName: 'Misu Healthcare',
    orderId: 'order_misu_abc',
    amountInr: 600,
    note: 'Slot #4 Booking',
  });
  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('tr=order_misu_abc'));
  assert.ok(uri.includes('am=600'));
  assert.ok(uri.includes('cu=INR'));
});
