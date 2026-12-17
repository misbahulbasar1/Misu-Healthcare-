import type { Appointment, Doctor, Provider, RankingMode, SlotHold } from '../types/misu.js';

export interface SlotItem {
  slotNumber: number;
  estimatedTime: string;
  status: 'available' | 'booked' | 'held';
}

export interface DayAvailability {
  date: string;
  dailyLimit: number;
  startTime: string;
  closingTime: string;
  bookedCount: number;
  heldCount: number;
  availableCount: number;
  isWorkingDay: boolean;
  isBlocked: boolean;
  isPastClosingToday: boolean;
  isFullyBooked: boolean;
  nextAvailableSlot: SlotItem | null;
  slots: SlotItem[];
}

export function parseTimeToMinutes(timeStr: string): number {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number.parseInt(hStr ?? '0', 10);
  const m = Number.parseInt(mStr ?? '0', 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const rounded = Math.round(totalMinutes);
  const clamped = ((rounded % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const mins = clamped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function formatTime24To12(timeStr: string): string {
  return formatMinutesToTime(parseTimeToMinutes(timeStr));
}

/**
 * Exact IRCTC-style slot estimated time formula (Section 7.1):
 * interval = (closing time - start time) / daily limit
 * slot N's time = start time + (N - 1) * interval
 */
export function computeSlotEstimatedTime(
  startTime: string,
  closingTime: string,
  dailyLimit: number,
  slotNumber: number
): string {
  const startMin = parseTimeToMinutes(startTime);
  const closeMin = parseTimeToMinutes(closingTime);
  if (dailyLimit <= 0 || closeMin <= startMin) {
    return formatMinutesToTime(startMin);
  }
  const interval = (closeMin - startMin) / dailyLimit;
  const targetMinutes = startMin + (slotNumber - 1) * interval;
  return formatMinutesToTime(targetMinutes);
}

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getBookingWindowDates(todayStr: string, windowDays = 30): string[] {
  const [y, m, d] = todayStr.split('-').map(Number);
  const dates: string[] = [];
  for (let i = 0; i < windowDays; i++) {
    const dt = new Date(y, (m || 1) - 1, (d || 1) + i);
    dates.push(toISODate(dt));
  }
  return dates;
}

export function getDayOfWeekFromISO(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getDay();
}

export function generateDoctorDaySlots(
  doctor: Doctor,
  dateStr: string,
  appointments: Appointment[],
  holds: SlotHold[] = [],
  now: Date = new Date()
): DayAvailability {
  const override = doctor.overrides?.find((o) => o.date === dateStr);
  const dayOfWeek = getDayOfWeekFromISO(dateStr);
  const isWorkingDay = doctor.workingDays.includes(dayOfWeek);
  const isBlocked = Boolean(override?.blocked) || doctor.blockedDates.includes(dateStr);

  const dailyLimit = override?.dailyLimit ?? doctor.dailyLimit;
  const startTime = override?.startTime ?? doctor.startTime;
  const closingTime = override?.closingTime ?? doctor.closingTime;

  const todayStr = toISODate(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const isPastClosingToday = dateStr === todayStr && currentMinutes >= parseTimeToMinutes(closingTime);

  const bookedSet = new Set<number>();
  for (const appt of appointments) {
    if (appt.doctorId === doctor.id && appt.date === dateStr && appt.status !== 'cancelled') {
      bookedSet.add(appt.slotNumber);
    }
  }

  const nowMs = now.getTime();
  const heldSet = new Set<number>();
  for (const hold of holds) {
    if (
      hold.doctorId === doctor.id &&
      hold.date === dateStr &&
      hold.expiresAt > nowMs &&
      !bookedSet.has(hold.slotNumber)
    ) {
      heldSet.add(hold.slotNumber);
    }
  }

  const slots: SlotItem[] = [];
  if (isWorkingDay && !isBlocked && !isPastClosingToday) {
    for (let n = 1; n <= dailyLimit; n++) {
      const estimatedTime = computeSlotEstimatedTime(startTime, closingTime, dailyLimit, n);
      const status: SlotItem['status'] = bookedSet.has(n)
        ? 'booked'
        : heldSet.has(n)
        ? 'held'
        : 'available';
      slots.push({ slotNumber: n, estimatedTime, status });
    }
  }

  const bookedCount = bookedSet.size;
  const heldCount = heldSet.size;
  const availableSlots = slots.filter((s) => s.status === 'available');
  const availableCount = availableSlots.length;
  const isFullyBooked = isWorkingDay && !isBlocked && !isPastClosingToday && availableCount === 0;

  return {
    date: dateStr,
    dailyLimit,
    startTime,
    closingTime,
    bookedCount,
    heldCount,
    availableCount,
    isWorkingDay,
    isBlocked,
    isPastClosingToday,
    isFullyBooked,
    nextAvailableSlot: availableSlots[0] ?? null,
    slots,
  };
}

export function validateScheduleLimitUpdate(
  newDailyLimit: number,
  existingBookedCountForDate: number
): { valid: boolean; error?: string } {
  if (!Number.isInteger(newDailyLimit) || newDailyLimit < 1 || newDailyLimit > 300) {
    return { valid: false, error: 'Daily patient limit must be a whole number between 1 and 300.' };
  }
  if (newDailyLimit < existingBookedCountForDate) {
    return {
      valid: false,
      error: `Limit cannot be set below ${existingBookedCountForDate} (already booked for this date).`,
    };
  }
  return { valid: true };
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function getProviderStartingFee(provider: Provider): number {
  if (!provider.doctors || provider.doctors.length === 0) return 0;
  return Math.min(...provider.doctors.map((d) => d.fee));
}

export function rankProviders(
  providers: Provider[],
  rankingMode: RankingMode,
  userLat: number,
  userLng: number
): Provider[] {
  const approvedOnly = providers.filter((p) => p.status === 'approved');
  return [...approvedOnly].sort((a, b) => {
    if (rankingMode === 'fee_asc') {
      return getProviderStartingFee(a) - getProviderStartingFee(b);
    }
    if (rankingMode === 'distance_asc') {
      return (
        haversineDistanceKm(userLat, userLng, a.lat, a.lng) -
        haversineDistanceKm(userLat, userLng, b.lat, b.lng)
      );
    }
    // Default (Section 6.2): most completed bookings first
    return b.completedBookings - a.completedBookings;
  });
}
