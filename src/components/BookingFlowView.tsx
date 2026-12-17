import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Timer,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMisu } from '../context/MisuContext';
import type { Appointment, Doctor, PaymentOrder, Provider } from '../types/misu';
import {
  formatTime24To12,
  generateDoctorDaySlots,
  getBookingWindowDates,
  toISODate,
} from '../utils/slots';
import { downloadAppointmentLetterPdf, generateQrDataUrl } from '../utils/pdfLetter';

interface BookingFlowViewProps {
  provider: Provider;
  doctor: Doctor;
  onBack: () => void;
  onCompleteNavigateToAccount: () => void;
}

type BookingStep = 'details' | 'slot' | 'payment' | 'confirmed';

export const BookingFlowView: React.FC<BookingFlowViewProps> = ({
  provider,
  doctor,
  onBack,
  onCompleteNavigateToAccount,
}) => {
  const { user, settings, gatewayTestMode, slotOccupancy, holds, apiFetch, refreshAll } = useMisu();

  const [step, setStep] = useState<BookingStep>('details');
  const [bookForOther, setBookForOther] = useState(false);

  const [patientName, setPatientName] = useState(user?.fullName || '');
  const [patientDob, setPatientDob] = useState(user?.dob || '');
  const [patientPhone, setPatientPhone] = useState(user?.phone || '');
  const [reason, setReason] = useState('');

  // Booking window dates (default 30 days)
  const todayISO = toISODate(new Date());
  const windowDates = useMemo(
    () => getBookingWindowDates(todayISO, settings.bookingWindowDays || 30),
    [todayISO, settings.bookingWindowDays]
  );

  const syntheticOccupancy = useMemo(
    () =>
      slotOccupancy.map(
        (s, idx) =>
          ({
            id: `occ_${idx}`,
            doctorId: s.doctorId,
            date: s.date,
            slotNumber: s.slotNumber,
            status: s.status as Appointment['status'],
          }) as Appointment
      ),
    [slotOccupancy]
  );

  const initialDate = useMemo(() => {
    for (const dt of windowDates) {
      const av = generateDoctorDaySlots(doctor, dt, syntheticOccupancy, holds);
      if (av.availableCount > 0) return dt;
    }
    return windowDates[0];
  }, [windowDates, doctor, syntheticOccupancy, holds]);

  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedSlotNumber, setSelectedSlotNumber] = useState<number | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(900); // 15-minute slot hold

  // Gateway checkout order state
  const [paymentOrder, setPaymentOrder] = useState<PaymentOrder | null>(null);
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<'order' | 'upi' | null>(null);

  const [confirmedAppointment, setConfirmedAppointment] = useState<Appointment | null>(null);
  const [confirmedQrUrl, setConfirmedQrUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dayAvailability = useMemo(
    () => generateDoctorDaySlots(doctor, selectedDate, syntheticOccupancy, holds),
    [doctor, selectedDate, syntheticOccupancy, holds]
  );

  const selectedSlotObj = useMemo(
    () => dayAvailability.slots.find((s) => s.slotNumber === selectedSlotNumber) || null,
    [dayAvailability, selectedSlotNumber]
  );

  // Generate dynamic UPI QR data URL from gateway order URI
  useEffect(() => {
    if (!paymentOrder?.upiQrUri) {
      setUpiQrDataUrl('');
      return;
    }
    let mounted = true;
    void generateQrDataUrl(paymentOrder.upiQrUri).then((url) => {
      if (mounted) setUpiQrDataUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [paymentOrder?.upiQrUri]);

  // 15-minute slot hold countdown timer
  useEffect(() => {
    if (!holdExpiresAt || step !== 'payment') return;
    const update = () => {
      const diff = Math.max(0, Math.floor((holdExpiresAt - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [holdExpiresAt, step]);

  const applyConfirmedBooking = async (appt: Appointment) => {
    setConfirmedAppointment(appt);
    const qr = await generateQrDataUrl(
      JSON.stringify({
        appointmentId: appt.id,
        date: appt.date,
        slot: appt.slotNumber,
        paymentId: appt.paymentId,
      })
    );
    setConfirmedQrUrl(qr);
    setStep('confirmed');
    await refreshAll();
  };

  // Automatic status polling while waiting on payment gateway webhook
  useEffect(() => {
    if (step !== 'payment' || !paymentOrder?.orderId || paymentOrder.status !== 'created') {
      return;
    }
    let active = true;
    const poll = async () => {
      try {
        const res = await apiFetch<{ order: PaymentOrder; appointment: Appointment | null }>(
          `/api/payments/orders/${encodeURIComponent(paymentOrder.orderId)}/status`
        );
        if (!active) return;
        setPaymentOrder(res.order);
        if (res.order.status === 'captured' && res.appointment) {
          await applyConfirmedBooking(res.appointment);
        }
      } catch {
        // transient polling error ignored
      }
    };
    const interval = window.setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [step, paymentOrder?.orderId, paymentOrder?.status]);

  const handleToggleBookForOther = (other: boolean) => {
    setBookForOther(other);
    if (!other && user) {
      setPatientName(user.fullName);
      setPatientDob(user.dob);
      setPatientPhone(user.phone);
    } else if (other) {
      setPatientName('');
      setPatientDob('');
    }
  };

  const handleContinueToSlots = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (patientName.trim().length < 2) {
      setError('Please enter patient full name.');
      return;
    }
    if (patientPhone.trim().length < 8) {
      setError('Please enter a valid contact phone number.');
      return;
    }
    setStep('slot');
  };

  const createHoldAndGatewayOrder = async (slotNum: number) => {
    setError(null);
    setLoading(true);
    try {
      const holdRes = await apiFetch<{ hold: { expiresAt: number } }>('/api/slots/hold', {
        method: 'POST',
        body: JSON.stringify({
          providerId: provider.id,
          doctorId: doctor.id,
          date: selectedDate,
          slotNumber: slotNum,
        }),
      });

      const orderRes = await apiFetch<{ order: PaymentOrder }>('/api/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({
          providerId: provider.id,
          doctorId: doctor.id,
          date: selectedDate,
          slotNumber: slotNum,
          patientName: patientName.trim(),
          patientDob,
          patientPhone: patientPhone.trim(),
          reason: reason.trim(),
        }),
      });

      setPaymentOrder(orderRes.order);
      setHoldExpiresAt(orderRes.order.expiresAt || holdRes.hold.expiresAt);
      setStep('payment');
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to hold slot and create payment order.');
    } finally {
      setLoading(false);
    }
  };

  const handleHoldAndProceedToPayment = async () => {
    if (!selectedSlotNumber) {
      setError('Please select an available numbered slot first.');
      return;
    }
    await createHoldAndGatewayOrder(selectedSlotNumber);
  };

  const handleSimulateGateway = async (
    outcome: 'captured' | 'late_conflict' | 'failed',
    method: 'UPI' | 'CARD' | 'NETBANKING' = 'UPI'
  ) => {
    if (!paymentOrder) return;
    setError(null);
    setSimulating(true);
    try {
      const res = await apiFetch<{
        order: PaymentOrder;
        appointment: Appointment | null;
        autoRefunded?: boolean;
      }>('/api/payments/test-simulate', {
        method: 'POST',
        body: JSON.stringify({
          orderId: paymentOrder.orderId,
          outcome,
          method,
        }),
      });
      setPaymentOrder(res.order);
      if (res.order.status === 'captured' && res.appointment) {
        await applyConfirmedBooking(res.appointment);
      } else {
        await refreshAll();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gateway simulation request failed.');
    } finally {
      setSimulating(false);
    }
  };

  const copyText = (text: string, key: 'order' | 'upi') => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const minsRemaining = Math.floor(secondsLeft / 60);
  const secsRemaining = secondsLeft % 60;
  const isHoldExpired =
    step === 'payment' &&
    (secondsLeft === 0 || paymentOrder?.status === 'expired') &&
    paymentOrder?.status === 'created';

  const upiApps = useMemo(() => {
    if (!paymentOrder?.upiQrUri) return [];
    const base = paymentOrder.upiQrUri;
    return [
      { label: 'GPay', href: base.replace(/^upi:\/\/pay\?/, 'tez://upi/pay?') },
      { label: 'PhonePe', href: base.replace(/^upi:\/\/pay\?/, 'phonepe://pay?') },
      { label: 'Paytm', href: base.replace(/^upi:\/\/pay\?/, 'paytmmp://pay?') },
      { label: 'Any UPI App', href: base },
    ];
  }, [paymentOrder?.upiQrUri]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 pb-12 space-y-6">
      {step !== 'confirmed' && (
        <button
          type="button"
          onClick={() => {
            if (step === 'payment') setStep('slot');
            else if (step === 'slot') setStep('details');
            else onBack();
          }}
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-700 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          {step === 'details' ? `Back to ${provider.name}` : 'Previous step'}
        </button>
      )}

      {/* Compact Doctor Summary Header */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 flex items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3.5 min-w-0">
          <img
            src={doctor.photoUrl}
            alt={doctor.name}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-2xl object-cover shrink-0"
          />
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white truncate">
              {doctor.name}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {doctor.specialization} · {provider.name}
            </p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[11px] text-slate-500">Fee (No extra charge)</p>
          <p className="font-mono text-lg font-bold text-teal-700 dark:text-teal-400 tabular-nums">
            ₹{doctor.fee}
          </p>
        </div>
      </div>

      {/* Stepper Indicator */}
      {step !== 'confirmed' && (
        <div className="grid grid-cols-3 gap-2">
          {[
            { id: 'details', label: '1. Patient Details' },
            { id: 'slot', label: '2. Date & Seat Slot' },
            { id: 'payment', label: '3. Gateway Payment' },
          ].map((item, idx) => {
            const order = { details: 0, slot: 1, payment: 2, confirmed: 3 };
            const active = order[step] >= idx;
            return (
              <div
                key={item.id}
                className={`rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-center transition-colors ${
                  active
                    ? 'bg-teal-600 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500'
                }`}
              >
                {item.label}
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* STEP 1: PATIENT DETAILS */}
      {step === 'details' && (
        <form
          onSubmit={handleContinueToSlots}
          className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Who is this appointment for?
            </h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => handleToggleBookForOther(false)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  !bookForOther
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Myself
              </button>
              <button
                type="button"
                onClick={() => handleToggleBookForOther(true)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  bookForOther
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Someone else
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="bk-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Patient Full Name
              </label>
              <input
                id="bk-name"
                type="text"
                required
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Enter patient name"
                className="w-full h-11 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>

            <div>
              <label htmlFor="bk-dob" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Date of Birth
              </label>
              <input
                id="bk-dob"
                type="date"
                required
                value={patientDob}
                onChange={(e) => setPatientDob(e.target.value)}
                className="w-full h-11 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>

            <div>
              <label htmlFor="bk-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Phone Number
              </label>
              <input
                id="bk-phone"
                type="tel"
                required
                value={patientPhone}
                onChange={(e) => setPatientPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full h-11 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>

            <div>
              <label htmlFor="bk-reason" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Reason for Visit (Optional)
              </label>
              <input
                id="bk-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Follow-up, chest checkup, fever"
                className="w-full h-11 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="px-6 py-3 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              Choose Date & Slot
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* STEP 2: DATE CALENDAR + IRCTC SEAT-MAP SLOT PICKER */}
      {step === 'slot' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6 shadow-sm">
          {/* Date Scroller (30-Day Window) */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-5 h-5 text-teal-600" />
                Select Date ({settings.bookingWindowDays}-day window)
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                Hours: {formatTime24To12(dayAvailability.startTime)} – {formatTime24To12(dayAvailability.closingTime)}
              </span>
            </div>

            <div className="flex items-center gap-2.5 overflow-x-auto pb-2">
              {windowDates.map((dateStr) => {
                const av = generateDoctorDaySlots(doctor, dateStr, syntheticOccupancy, holds);
                const dObj = new Date(`${dateStr}T00:00:00`);
                const dayShort = dObj.toLocaleDateString('en-IN', { weekday: 'short' });
                const dayNum = dObj.getDate();
                const monShort = dObj.toLocaleDateString('en-IN', { month: 'short' });
                const isSelected = selectedDate === dateStr;
                const unavailable = !av.isWorkingDay || av.isBlocked || av.isPastClosingToday;

                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => {
                      setSelectedDate(dateStr);
                      setSelectedSlotNumber(null);
                    }}
                    className={`min-w-[84px] p-3 rounded-2xl border text-center transition-all shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-teal-600 text-white border-teal-600 shadow-md shadow-teal-600/20'
                        : unavailable
                        ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800 text-slate-400'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                    }`}
                  >
                    <div className="text-[11px] font-medium opacity-80">{dayShort}</div>
                    <div className="font-display text-lg font-bold tabular-nums leading-tight">
                      {dayNum} {monShort}
                    </div>
                    <div
                      className={`text-[10px] font-semibold mt-1 tabular-nums ${
                        isSelected
                          ? 'text-teal-50'
                          : unavailable || av.isFullyBooked
                          ? 'text-rose-500'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {av.isBlocked
                        ? 'Leave'
                        : !av.isWorkingDay
                        ? 'Off'
                        : av.isPastClosingToday
                        ? 'Closed'
                        : av.isFullyBooked
                        ? 'Full'
                        : `${av.availableCount} left`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Seat-Map Slot Grid */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Pick a Numbered Slot (IRCTC-style Seat Map)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {dayAvailability.availableCount} of {dayAvailability.dailyLimit} slots available on {selectedDate}
                </p>
              </div>

              {dayAvailability.nextAvailableSlot && (
                <button
                  type="button"
                  onClick={() => setSelectedSlotNumber(dayAvailability.nextAvailableSlot!.slotNumber)}
                  className="px-3.5 py-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 text-teal-800 dark:text-teal-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Next available: Slot #{dayAvailability.nextAvailableSlot.slotNumber} (~
                  {dayAvailability.nextAvailableSlot.estimatedTime})
                </button>
              )}
            </div>

            {dayAvailability.slots.length === 0 ? (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-8 text-center text-sm text-slate-500">
                {dayAvailability.isBlocked
                  ? 'Doctor is on leave / holiday on this date. Please select another date.'
                  : !dayAvailability.isWorkingDay
                  ? 'Doctor does not hold clinic hours on this day of the week.'
                  : 'Booking for today has closed. Please choose tomorrow or a future date.'}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-4 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-400" />
                    Available
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-teal-600" />
                    Selected
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-slate-200 dark:bg-slate-700" />
                    Booked / Held
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5 max-h-80 overflow-y-auto pr-1">
                  {dayAvailability.slots.map((slot) => {
                    const isSelected = selectedSlotNumber === slot.slotNumber;
                    const disabled = slot.status !== 'available';
                    return (
                      <button
                        key={slot.slotNumber}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedSlotNumber(slot.slotNumber)}
                        className={`p-3 rounded-2xl border text-left transition-all tabular-nums ${
                          disabled
                            ? 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed line-through'
                            : isSelected
                            ? 'bg-teal-600 border-teal-600 text-white shadow-md shadow-teal-600/20 cursor-pointer'
                            : 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60 text-slate-900 dark:text-slate-100 hover:border-teal-500 cursor-pointer'
                        }`}
                      >
                        <div className="text-xs font-bold">Slot #{slot.slotNumber}</div>
                        <div className={`text-[11px] mt-0.5 ${isSelected ? 'text-teal-50' : 'text-slate-500 dark:text-slate-400'}`}>
                          ~{slot.estimatedTime}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-sm text-slate-700 dark:text-slate-300">
                {selectedSlotObj ? (
                  <span>
                    Selected:{' '}
                    <strong className="text-teal-700 dark:text-teal-400">
                      Slot #{selectedSlotObj.slotNumber} (~{selectedSlotObj.estimatedTime})
                    </strong>{' '}
                    on {selectedDate}
                  </span>
                ) : (
                  <span className="text-slate-400">Tap any available slot to hold it for 15 minutes</span>
                )}
              </div>
              <button
                type="button"
                disabled={!selectedSlotObj || loading}
                onClick={() => void handleHoldAndProceedToPayment()}
                className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? 'Holding slot & creating order...' : `Pay ₹${doctor.fee} (15-min hold)`}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: AUTOMATIC PAYMENT GATEWAY CHECKOUT (15-MIN SLOT HOLD, NO PAY LATER) */}
      {step === 'payment' && selectedSlotObj && paymentOrder && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Gateway Checkout — Pay ₹{paymentOrder.amount}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Your slot is held for 15 minutes. Confirmation is automatic via verified payment gateway webhook — no manual UTR entry needed.
              </p>
            </div>
            <div
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-mono font-bold tabular-nums ${
                isHoldExpired
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
              }`}
            >
              <Timer className="w-4 h-4" />
              {isHoldExpired
                ? 'Hold expired'
                : `Slot held: ${String(minsRemaining).padStart(2, '0')}:${String(secsRemaining).padStart(2, '0')}`}
            </div>
          </div>

          {/* Non-captured order statuses */}
          {paymentOrder.status === 'auto_refunded' && (
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5 text-xs text-amber-900 dark:text-amber-200">
                <p className="font-bold text-sm">
                  Late Payment Conflict — Automatic Full Refund Initiated
                </p>
                <p>
                  {paymentOrder.failureReason ||
                    `The 15-minute slot hold expired and Slot #${paymentOrder.slotNumber} was taken by another patient. Your payment of ₹${paymentOrder.amount} has been automatically refunded in full (${paymentOrder.refundId}).`}
                </p>
                <button
                  type="button"
                  onClick={() => setStep('slot')}
                  className="mt-1 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                >
                  Pick Another Available Slot
                </button>
              </div>
            </div>
          )}

          {paymentOrder.status === 'failed' && (
            <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 p-4 flex items-start gap-3">
              <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5 text-xs text-rose-900 dark:text-rose-200">
                <p className="font-bold text-sm">Payment Not Completed</p>
                <p>{paymentOrder.failureReason || 'The payment gateway reported a failed transaction.'}</p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void createHoldAndGatewayOrder(selectedSlotObj.slotNumber)}
                  className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Create Fresh Payment Order
                </button>
              </div>
            </div>
          )}

          {isHoldExpired && (
            <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                Your 15-minute slot hold expired without payment. Pick a slot again to reserve it.
              </p>
              <button
                type="button"
                onClick={() => setStep('slot')}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                Back to Slots
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Dynamic UPI QR & UPI Intent Buttons */}
            <div className="md:col-span-5 rounded-3xl bg-slate-50 dark:bg-slate-800/70 p-5 text-center space-y-3.5 border border-slate-200/80 dark:border-slate-700">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400">
                <QrCode className="w-4 h-4" />
                Unique Dynamic Gateway QR
              </div>

              {upiQrDataUrl ? (
                <img
                  src={upiQrDataUrl}
                  alt={`Dynamic UPI payment QR code for order ${paymentOrder.orderId}`}
                  className="w-48 h-48 mx-auto rounded-2xl bg-white p-2 border border-slate-200"
                />
              ) : (
                <div className="w-48 h-48 mx-auto rounded-2xl bg-slate-200 animate-pulse" />
              )}

              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Exact Appointment Fee</p>
                <p className="font-mono text-2xl font-extrabold text-teal-700 dark:text-teal-400 tabular-nums">
                  ₹{paymentOrder.amount}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  ₹0 platform surcharge for patients
                </p>
              </div>

              {/* Mobile UPI Intent Buttons */}
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1">
                  <Smartphone className="w-3.5 h-3.5 text-teal-600" />
                  Pay directly with installed UPI app
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {upiApps.map((app) => (
                    <a
                      key={app.label}
                      href={app.href}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-teal-500 text-xs font-semibold text-slate-800 dark:text-slate-100 text-center transition-colors"
                    >
                      {app.label}
                    </a>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl px-3 py-2 border border-slate-200 dark:border-slate-700 text-left">
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-400">Gateway Order ID</p>
                  <p className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {paymentOrder.orderId}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(paymentOrder.orderId, 'order')}
                  className="text-xs font-semibold text-teal-600 hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedKey === 'order' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            {/* Order Summary, Waiting Status & Gateway Test Simulator */}
            <div className="md:col-span-7 space-y-5">
              <div className="space-y-2 text-sm border-b border-slate-100 dark:border-slate-800 pb-4">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Patient</span>
                  <span className="font-semibold text-right">{patientName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Date & Slot</span>
                  <span className="font-semibold tabular-nums text-right">
                    {selectedDate} · Slot #{selectedSlotObj.slotNumber} (~{selectedSlotObj.estimatedTime})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Hospital / Clinic</span>
                  <span className="font-semibold text-right">{provider.name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Cancellation Policy</span>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 text-right">
                    Auto full refund up to 2 hours before slot
                  </span>
                </div>
              </div>

              {/* Automatic Gateway Confirmation Banner */}
              {paymentOrder.status === 'created' && (
                <div className="rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 p-4 flex items-center gap-3">
                  <span className="w-3 h-3 rounded-full bg-sky-500 animate-ping shrink-0" />
                  <div className="text-xs text-sky-900 dark:text-sky-200">
                    <p className="font-bold">Waiting for payment...</p>
                    <p className="mt-0.5 text-sky-700 dark:text-sky-300">
                      Complete UPI, Card, or Netbanking payment. Your appointment letter opens automatically once the gateway confirms via verified webhook.
                    </p>
                  </div>
                </div>
              )}

              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-3.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <CreditCard className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                <span>
                  Cards, Netbanking &amp; UPI carry zero extra charge for patients. Misu deducts its {paymentOrder.commissionPercent}% platform fee from the provider&apos;s settlement share.
                </span>
              </div>

              {/* Gateway Test Mode Simulator (visible only when server gateway is in test mode) */}
              {(gatewayTestMode || paymentOrder.testMode) && paymentOrder.status === 'created' && (
                <div className="rounded-2xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-teal-900 dark:text-teal-200">
                      <ShieldCheck className="w-4 h-4 text-teal-600" />
                      Gateway Test Mode Simulator
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-teal-600 text-white text-[10px] font-bold">
                      SANDBOX
                    </span>
                  </div>
                  <p className="text-[11px] text-teal-800 dark:text-teal-300 leading-relaxed">
                    Trigger a server-verified test payment webhook outcome without real money. All capture, split, and auto-refund checks execute on the backend.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={() => void handleSimulateGateway('captured', 'UPI')}
                      className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                    >
                      {simulating ? 'Processing...' : 'Simulate Payment Captured (UPI)'}
                    </button>
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={() => void handleSimulateGateway('captured', 'CARD')}
                      className="px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                    >
                      Simulate Payment Captured (Card)
                    </button>
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={() => void handleSimulateGateway('late_conflict', 'UPI')}
                      className="px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-slate-950 text-xs font-semibold cursor-pointer"
                    >
                      Simulate Late Conflict (Auto-Refund)
                    </button>
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={() => void handleSimulateGateway('failed', 'UPI')}
                      className="px-3.5 py-2.5 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                    >
                      Simulate Payment Failed
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: BOOKING SUCCESS & APPOINTMENT LETTER */}
      {step === 'confirmed' && confirmedAppointment && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-lg"
        >
          <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white p-7 text-center space-y-2">
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 360, damping: 18 }}
              className="w-16 h-16 rounded-full bg-white/20 flex items-center justify-center mx-auto"
            >
              <UserCheck className="w-9 h-9 text-white" />
            </motion.div>
            <h2 className="font-display text-2xl font-extrabold">Appointment Booked!</h2>
            <p className="text-sm text-emerald-50">
              Slot #{confirmedAppointment.slotNumber} (~{confirmedAppointment.estimatedTime}) on {confirmedAppointment.date}
            </p>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1 text-center sm:text-left">
                <p className="text-xs text-slate-500">Appointment ID</p>
                <p className="font-mono text-xl font-bold text-slate-900 dark:text-white">
                  {confirmedAppointment.id}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Booked on: <span className="font-semibold">{confirmedAppointment.bookedAtIst}</span>
                </p>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold mt-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Fees Paid (₹{confirmedAppointment.fee}) · {confirmedAppointment.paymentMethod || 'UPI'} · Payment ID{' '}
                  {confirmedAppointment.paymentId || confirmedAppointment.upiTransactionId}
                </span>
              </div>

              {confirmedQrUrl && (
                <img
                  src={confirmedQrUrl}
                  alt="Appointment Check-in QR Code"
                  className="w-28 h-28 rounded-2xl border border-slate-200 bg-white p-1.5"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center sm:justify-between gap-3">
              <button
                type="button"
                onClick={() => void downloadAppointmentLetterPdf(confirmedAppointment)}
                className="px-5 py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download PDF Letter
              </button>
              <button
                type="button"
                onClick={onCompleteNavigateToAccount}
                className="px-5 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold cursor-pointer"
              >
                View in My Appointments →
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
};
