export const SLOT_HOLD_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const CANCELLATION_REFUND_CUTOFF_MS = 2 * 60 * 60 * 1000; // 2 hours

/**
 * Formats an ISO string or Date in Indian Standard Time (Asia/Kolkata), e.g. "16 Dec 2026, 7:23 PM IST"
 */
export function formatIstDateTime(input: string | Date): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${formatted.replace('am', 'AM').replace('pm', 'PM')} IST`;
}

/**
 * Parses an appointment date ("YYYY-MM-DD") and estimated time ("~2:10 PM" or "10:00 AM")
 * into an epoch timestamp in IST (+05:30).
 */
export function parseAppointmentStartIstMs(dateStr: string, estimatedTimeStr: string): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!dateMatch) return null;
  const cleanTime = (estimatedTimeStr || '').replace(/~/g, '').trim();
  const time12 = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(cleanTime);
  const time24 = /^(\d{1,2}):(\d{2})$/.exec(cleanTime);

  let hours = 10;
  let minutes = 0;

  if (time12) {
    hours = Number(time12[1]);
    minutes = Number(time12[2]);
    const meridiem = time12[3].toUpperCase();
    if (meridiem === 'PM' && hours < 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
  } else if (time24) {
    hours = Number(time24[1]);
    minutes = Number(time24[2]);
  } else {
    return null;
  }

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const parsed = new Date(`${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}T${hh}:${mm}:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

export interface CancellationEligibility {
  allowed: boolean;
  refundEligible: boolean;
  cutoffTimeIst: string;
  msUntilAppointment: number;
  reason: string;
}

export function checkCancellationEligibility(
  appt: {
    status: string;
    date: string;
    estimatedTime: string;
    paymentStatus?: string;
  },
  nowMs: number = Date.now()
): CancellationEligibility {
  if (appt.status === 'cancelled' || appt.status === 'completed' || appt.status === 'no_show') {
    return {
      allowed: false,
      refundEligible: false,
      cutoffTimeIst: '—',
      msUntilAppointment: 0,
      reason: `Appointment is already ${appt.status.replace('_', '-')}.`,
    };
  }

  const startMs = parseAppointmentStartIstMs(appt.date, appt.estimatedTime);
  if (startMs === null) {
    return {
      allowed: true,
      refundEligible: true,
      cutoffTimeIst: '2 hours before slot time',
      msUntilAppointment: CANCELLATION_REFUND_CUTOFF_MS + 1,
      reason: 'Eligible for full automatic refund.',
    };
  }

  const cutoffMs = startMs - CANCELLATION_REFUND_CUTOFF_MS;
  const cutoffTimeIst = formatIstDateTime(new Date(cutoffMs));
  const msUntilAppointment = startMs - nowMs;

  if (nowMs <= cutoffMs && appt.paymentStatus === 'fees_paid') {
    return {
      allowed: true,
      refundEligible: true,
      cutoffTimeIst,
      msUntilAppointment,
      reason: `Eligible for an automatic full refund until ${cutoffTimeIst}.`,
    };
  }

  if (nowMs <= cutoffMs) {
    return {
      allowed: true,
      refundEligible: false,
      cutoffTimeIst,
      msUntilAppointment,
      reason: 'Eligible for cancellation.',
    };
  }

  return {
    allowed: true,
    refundEligible: false,
    cutoffTimeIst,
    msUntilAppointment,
    reason: `The 2-hour refund cutoff (${cutoffTimeIst}) has passed. Cancelling now gives no refund.`,
  };
}
