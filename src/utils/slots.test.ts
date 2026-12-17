import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSlotEstimatedTime,
  generateDoctorDaySlots,
  getBookingWindowDates,
  haversineDistanceKm,
  rankProviders,
  validateScheduleLimitUpdate,
} from './slots';
import { validateUpiId, validateUpiTransactionId } from './payment';
import type { Appointment, Doctor, Provider } from '../types/misu';

const sampleDoctor: Doctor = {
  id: 'doc_1',
  providerId: 'prov_1',
  name: 'Dr. Priya Sharma',
  qualification: 'MD, DM (Cardiology)',
  specialization: 'Cardiologist',
  experienceYears: 14,
  languages: ['English', 'Hindi'],
  fee: 700,
  photoUrl: '',
  dailyLimit: 50,
  startTime: '10:00',
  closingTime: '18:00',
  workingDays: [1, 2, 3, 4, 5, 6],
  blockedDates: ['2026-12-25'],
};

const makeAppointment = (overrides: Partial<Appointment> = {}): Appointment => ({
  id: 'APT-001',
  patientUserId: 'u1',
  providerId: 'prov_1',
  providerName: 'Apex Hospital',
  providerAddress: 'Indiranagar, Bengaluru',
  providerLat: 12.97,
  providerLng: 77.64,
  doctorId: 'doc_1',
  doctorName: 'Dr. Priya Sharma',
  doctorQualification: 'MD, DM',
  doctorSpecialization: 'Cardiologist',
  date: '2026-12-16',
  slotNumber: 1,
  estimatedTime: '10:00 AM',
  bookedAtIst: '14 Dec 2026, 3:30 PM IST',
  patientName: 'Aarav Mehta',
  patientDob: '1994-05-12',
  patientPhone: '9876543210',
  fee: 700,
  commissionPercent: 5,
  commissionAmount: 35,
  providerShareAmount: 665,
  settlementStatus: 'pending_settlement',
  upiId: 'apex@icici',
  upiPayeeName: 'Apex Hospital',
  paymentStatus: 'fees_paid',
  paymentId: 'pay_test_001',
  upiTransactionId: '429812345678',
  refundStatus: 'none',
  status: 'confirmed',
  createdAt: '2026-12-14T10:00:00Z',
  updatedAt: '2026-12-14T10:00:00Z',
  ...overrides,
});

test('computeSlotEstimatedTime follows exact IRCTC interval formula (10:00-18:00, 50 slots)', () => {
  // 480 mins / 50 = 9.6 mins per slot
  assert.equal(computeSlotEstimatedTime('10:00', '18:00', 50, 1), '10:00 AM');
  // Slot 25 => 600 + 24 * 9.6 = 830.4 mins => 1:50 PM
  assert.equal(computeSlotEstimatedTime('10:00', '18:00', 50, 25), '1:50 PM');
  // Slot 26 => 600 + 25 * 9.6 = 840 mins => 2:00 PM
  assert.equal(computeSlotEstimatedTime('10:00', '18:00', 50, 26), '2:00 PM');
});

test('generateDoctorDaySlots decrements on booking, blocks when full, and restores on cancel', () => {
  const smallDoc: Doctor = { ...sampleDoctor, dailyLimit: 2 };
  const booked = [
    makeAppointment({ id: 'a1', slotNumber: 1, status: 'booked' }),
    makeAppointment({ id: 'a2', slotNumber: 2, status: 'booked' }),
  ];

  const fullDay = generateDoctorDaySlots(smallDoc, '2026-12-16', booked, [], new Date('2026-12-14T09:00:00'));
  assert.equal(fullDay.availableCount, 0);
  assert.equal(fullDay.isFullyBooked, true);
  assert.equal(fullDay.nextAvailableSlot, null);

  // Cancel slot 1 -> restores 1 available slot
  const afterCancel = generateDoctorDaySlots(
    smallDoc,
    '2026-12-16',
    [{ ...booked[0], status: 'cancelled' }, booked[1]],
    [],
    new Date('2026-12-14T09:00:00')
  );
  assert.equal(afterCancel.availableCount, 1);
  assert.equal(afterCancel.isFullyBooked, false);
  assert.equal(afterCancel.nextAvailableSlot?.slotNumber, 1);
});

test('generateDoctorDaySlots respects blocked dates and 30-day booking window', () => {
  const blockedDay = generateDoctorDaySlots(sampleDoctor, '2026-12-25', [], [], new Date('2026-12-14T09:00:00'));
  assert.equal(blockedDay.isBlocked, true);
  assert.equal(blockedDay.availableCount, 0);

  const windowDates = getBookingWindowDates('2026-12-14', 30);
  assert.equal(windowDates.length, 30);
  assert.equal(windowDates[0], '2026-12-14');
});

test('validateScheduleLimitUpdate blocks lowering limit below existing bookings', () => {
  assert.equal(validateScheduleLimitUpdate(8, 10).valid, false);
  assert.equal(validateScheduleLimitUpdate(10, 10).valid, true);
  assert.equal(validateScheduleLimitUpdate(0, 0).valid, false);
});

test('rankProviders hides suspended/banned providers and sorts by completed bookings desc by default', () => {
  const makeProv = (id: string, status: Provider['status'], bookings: number): Provider => ({
    id,
    ownerUserId: 'o1',
    type: 'hospital',
    name: id,
    registrationNumber: 'REG',
    contactPerson: 'Admin',
    phone: '9999999999',
    email: 'a@b.com',
    address: 'Addr',
    area: 'Area',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    pincode: '560038',
    lat: 12.97,
    lng: 77.64,
    openingHours: '9-6',
    about: 'About',
    photoUrl: '',
    specialties: ['Cardiologist'],
    facilities: [],
    upiId: 'h@upi',
    upiPayeeName: id,
    payoutAccount: {
      accountHolderName: id,
      maskedAccountNumber: 'XXXXXX1234',
      ifscCode: 'HDFC0001234',
      maskedPan: 'ABCDEXXXXF',
      linkedAccountId: `acc_${id}`,
      kycStatus: 'active',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    status,
    completedBookings: bookings,
    doctors: [sampleDoctor],
    createdAt: '2026-01-01T00:00:00Z',
  });

  const ranked = rankProviders(
    [
      makeProv('low', 'approved', 120),
      makeProv('banned_high', 'banned', 9999),
      makeProv('susp_high', 'suspended', 8888),
      makeProv('top', 'approved', 1420),
    ],
    'bookings_desc',
    12.97,
    77.64
  );

  assert.deepEqual(
    ranked.map((p) => p.id),
    ['top', 'low']
  );
  assert.ok(haversineDistanceKm(12.9716, 77.5946, 12.9784, 77.6408) > 4);
});

test('UPI payment module validates format and blocks duplicate transaction IDs', () => {
  assert.equal(validateUpiId('apexcare@icici').valid, true);
  assert.equal(validateUpiId('invalid-upi').valid, false);

  const existing = [makeAppointment({ upiTransactionId: '429812345678' })];
  assert.equal(validateUpiTransactionId('123', existing).valid, false);
  assert.equal(validateUpiTransactionId('429812345678', existing).valid, false);
  assert.equal(validateUpiTransactionId('429899887766', existing).valid, true);
});
