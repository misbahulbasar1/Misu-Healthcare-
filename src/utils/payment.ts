import type { Appointment } from '../types/misu.js';

/**
 * Isolated External UPI Payment Module (Section 7.4).
 * Structured so a payment gateway (Razorpay, Cashfree, etc.) can be plugged in later
 * without touching booking or appointment screens.
 */

const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/;
const UPI_TXN_REGEX = /^[A-Za-z0-9]{8,35}$/;

export function validateUpiId(upiId: string): { valid: boolean; error?: string } {
  const trimmed = upiId.trim();
  if (!UPI_ID_REGEX.test(trimmed)) {
    return { valid: false, error: 'Enter a valid UPI ID (e.g. apexcare@icici).' };
  }
  return { valid: true };
}

export function validateUpiTransactionId(
  txnId: string,
  existingAppointments: Appointment[],
  ignoreAppointmentId?: string
): { valid: boolean; normalized?: string; error?: string } {
  const normalized = txnId.trim().toUpperCase();
  if (!UPI_TXN_REGEX.test(normalized)) {
    return {
      valid: false,
      error: 'UPI Transaction ID / UTR must be 8–35 letters or digits (e.g. 429812345678).',
    };
  }

  const duplicate = existingAppointments.find(
    (a) =>
      a.id !== ignoreAppointmentId &&
      a.upiTransactionId &&
      a.upiTransactionId.trim().toUpperCase() === normalized
  );

  if (duplicate) {
    return {
      valid: false,
      error: 'This UPI Transaction ID has already been used for another appointment.',
    };
  }

  return { valid: true, normalized };
}

export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
}): string {
  const search = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: String(params.amount),
    cu: 'INR',
    tn: params.note,
  });
  return `upi://pay?${search.toString()}`;
}
