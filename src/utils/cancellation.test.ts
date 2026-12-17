import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CANCELLATION_REFUND_CUTOFF_MS,
  SLOT_HOLD_DURATION_MS,
  checkCancellationEligibility,
  formatIstDateTime,
  parseAppointmentStartIstMs,
} from './cancellation.js';

test('exposes 15-minute hold and 2-hour cancellation refund constants', () => {
  assert.equal(SLOT_HOLD_DURATION_MS, 15 * 60 * 1000);
  assert.equal(CANCELLATION_REFUND_CUTOFF_MS, 2 * 60 * 60 * 1000);
});

test('formats timestamp clearly in IST', () => {
  // 2026-12-16T13:53:00Z = 16 Dec 2026, 7:23 PM IST
  const formatted = formatIstDateTime('2026-12-16T13:53:00.000Z');
  assert.ok(formatted.includes('16 Dec 2026'));
  assert.ok(formatted.includes('7:23 PM IST'));
});

test('grants automatic full refund when cancelled >= 2 hours before appointment IST time', () => {
  const startMs = parseAppointmentStartIstMs('2026-12-20', '~2:00 PM')!;
  const beforeCutoff = startMs - 2 * 60 * 60 * 1000 - 60_000; // 2h01m before
  const res = checkCancellationEligibility(
    {
      status: 'confirmed',
      date: '2026-12-20',
      estimatedTime: '~2:00 PM',
      paymentStatus: 'fees_paid',
    },
    beforeCutoff
  );
  assert.equal(res.allowed, true);
  assert.equal(res.refundEligible, true);
});

test('denies refund when cancelled less than 2 hours before appointment IST time', () => {
  const startMs = parseAppointmentStartIstMs('2026-12-20', '~2:00 PM')!;
  const afterCutoff = startMs - 60 * 60 * 1000; // 1h before
  const res = checkCancellationEligibility(
    {
      status: 'confirmed',
      date: '2026-12-20',
      estimatedTime: '~2:00 PM',
      paymentStatus: 'fees_paid',
    },
    afterCutoff
  );
  assert.equal(res.allowed, true);
  assert.equal(res.refundEligible, false);
  assert.ok(res.reason.toLowerCase().includes('no refund'));
});

test('blocks cancellation on completed or no_show appointments', () => {
  const res = checkCancellationEligibility({
    status: 'no_show',
    date: '2026-12-20',
    estimatedTime: '~2:00 PM',
    paymentStatus: 'fees_paid',
  });
  assert.equal(res.allowed, false);
  assert.equal(res.refundEligible, false);
});
