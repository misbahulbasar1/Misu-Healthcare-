import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  MapPin,
  Share2,
  X,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMisu } from '../context/MisuContext';
import type { Appointment } from '../types/misu';
import { checkCancellationEligibility, formatIstDateTime } from '../utils/cancellation';
import { downloadAppointmentLetterPdf, generateQrDataUrl } from '../utils/pdfLetter';

interface AppointmentLetterModalProps {
  appointment: Appointment;
  onClose: () => void;
  onUpdated?: (updated: Appointment) => void;
  canManagePaymentAndCancel?: boolean;
}

export const AppointmentLetterModal: React.FC<AppointmentLetterModalProps> = ({
  appointment,
  onClose,
  onUpdated,
  canManagePaymentAndCancel = true,
}) => {
  const { apiFetch, refreshAll } = useMisu();
  const [qrUrl, setQrUrl] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [confirmCancelMode, setConfirmCancelMode] = useState<'none' | 'refund_eligible' | 'forfeit'>('none');

  useEffect(() => {
    let mounted = true;
    void generateQrDataUrl(
      JSON.stringify({
        appointmentId: appointment.id,
        date: appointment.date,
        slotNumber: appointment.slotNumber,
        doctor: appointment.doctorName,
        paymentId: appointment.paymentId || appointment.upiTransactionId,
        status: appointment.status,
      })
    ).then((url) => {
      if (mounted) setQrUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [appointment]);

  const eligibility = useMemo(() => checkCancellationEligibility(appointment), [appointment]);

  const executeCancel = async (forfeitAfterCutoff: boolean) => {
    setError(null);
    setSubmitting(true);
    try {
      const data = await apiFetch<{ appointment: Appointment; refundEligible: boolean }>(
        `/api/appointments/${appointment.id}/cancel`,
        {
          method: 'PATCH',
          body: JSON.stringify({ forfeitAfterCutoff }),
        }
      );
      setConfirmCancelMode('none');
      await refreshAll();
      onUpdated?.(data.appointment);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to cancel appointment.';
      if (msg.toLowerCase().includes('2-hour') && !forfeitAfterCutoff) {
        setConfirmCancelMode('forfeit');
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleShare = async () => {
    const paymentRef = appointment.paymentId || appointment.upiTransactionId || 'Verified';
    const summary = `Misu Appointment ${appointment.id}: ${appointment.doctorName} at ${appointment.providerName} on ${appointment.date}, Slot #${appointment.slotNumber} (~${appointment.estimatedTime}). Booked on: ${appointment.bookedAtIst}. Status: Fees Paid (Payment ID ${paymentRef}).`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Misu Appointment ${appointment.id}`, text: summary });
      } else {
        await navigator.clipboard.writeText(summary);
        setShareMsg('Appointment details copied to clipboard.');
        window.setTimeout(() => setShareMsg(null), 2500);
      }
    } catch {
      // ignore cancel
    }
  };

  const isActiveBooking = appointment.status === 'confirmed' || appointment.status === 'booked';
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${appointment.providerLat},${appointment.providerLng}`;

  const topBadge = (() => {
    if (appointment.status === 'cancelled') {
      if (appointment.refundStatus === 'refunded') {
        return { label: 'Cancelled · Refunded', cls: 'bg-emerald-500 text-white', Icon: CheckCircle2 };
      }
      if (appointment.refundStatus === 'refund_initiated') {
        return { label: 'Cancelled · Refund Initiated', cls: 'bg-amber-500 text-slate-950', Icon: Clock };
      }
      return { label: 'Cancelled · No Refund', cls: 'bg-rose-500 text-white', Icon: XCircle };
    }
    if (appointment.status === 'no_show') {
      return { label: 'No-show', cls: 'bg-amber-500 text-slate-950', Icon: AlertTriangle };
    }
    if (appointment.status === 'completed') {
      return { label: 'Completed · Paid', cls: 'bg-emerald-500 text-white', Icon: CheckCircle2 };
    }
    return { label: 'Fees Paid', cls: 'bg-emerald-500 text-white', Icon: CheckCircle2 };
  })();

  const BadgeIcon = topBadge.Icon;
  const bookedIst = appointment.bookedAtIst || formatIstDateTime(appointment.createdAt);
  const paidIst =
    appointment.paidAtIst ||
    (appointment.paidAt ? formatIstDateTime(appointment.paidAt) : bookedIst);
  const paymentRefId = appointment.paymentId || appointment.upiTransactionId || 'Gateway Verified';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] overflow-y-auto"
      >
        {/* Top Letter Banner */}
        <div className="bg-gradient-to-r from-teal-600 to-sky-600 text-white px-6 py-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-teal-100 font-medium">Misu Official Appointment Letter</p>
            <h2 className="font-mono text-xl font-bold tracking-tight mt-0.5">
              {appointment.id}
            </h2>
            <p className="text-[11px] text-teal-50/90 mt-1">
              Booked on: {bookedIst}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${topBadge.cls}`}
            >
              <BadgeIcon className="w-3.5 h-3.5" />
              {topBadge.label}
            </span>
            <button
              type="button"
              aria-label="Close appointment letter"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {appointment.status === 'cancelled' && (
            <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-300 space-y-1">
              <div className="flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>
                  This appointment was cancelled{appointment.cancellationReason ? ` (${appointment.cancellationReason})` : ''} and the slot was returned to the pool.
                </span>
              </div>
              {appointment.refundStatus !== 'none' && (
                <p className="pl-6 text-[11px] text-emerald-700 dark:text-emerald-300">
                  {appointment.refundStatus === 'refunded'
                    ? `Full refund of ₹${appointment.fee} processed (${appointment.refundId || 'Gateway Refund'}).`
                    : `Full refund of ₹${appointment.fee} initiated (${appointment.refundId || 'Pending'}). Banks may take 3–5 business days to credit.`}
                </p>
              )}
            </div>
          )}

          {appointment.status === 'no_show' && (
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-4 py-3 text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Marked as No-show by provider. Appointment fee is non-refundable for missed visits.
            </div>
          )}

          {/* Slot & QR Check-in Row */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-5 pb-5 border-b border-slate-100 dark:border-slate-800">
            <div className="space-y-2 text-center sm:text-left">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Scheduled Slot & Estimated Arrival
              </p>
              <div className="font-display text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                Slot #{appointment.slotNumber} · ~{appointment.estimatedTime}
              </div>
              <p className="text-sm font-medium text-teal-700 dark:text-teal-400 tabular-nums">
                Appointment Date: {appointment.date}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Booked on (IST):{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200">{bookedIst}</span>
              </p>
            </div>

            {qrUrl && (
              <div className="flex flex-col items-center shrink-0">
                <img
                  src={qrUrl}
                  alt={`Check-in QR code for appointment ${appointment.id}`}
                  className="w-28 h-28 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white p-1.5"
                />
                <span className="text-[11px] text-slate-500 mt-1">Scan at check-in</span>
              </div>
            )}
          </div>

          {/* Details Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-sm">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Doctor</p>
              <p className="font-bold text-slate-900 dark:text-white">{appointment.doctorName}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {appointment.doctorQualification} · {appointment.doctorSpecialization}
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Hospital / Clinic</p>
              <p className="font-bold text-slate-900 dark:text-white">{appointment.providerName}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-1">
                <MapPin className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                <span>{appointment.providerAddress}</span>
              </p>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline pt-0.5"
              >
                Open on Google Maps
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Patient Details</p>
              <p className="font-bold text-slate-900 dark:text-white">{appointment.patientName}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                DOB: {appointment.patientDob || 'Not provided'} · {appointment.patientPhone}
              </p>
              {appointment.reason && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Reason: {appointment.reason}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Gateway Payment Receipt
              </p>
              <p className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                ₹{appointment.fee} · Fees Paid
              </p>
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 font-mono break-all">
                Payment ID: {paymentRefId}
              </p>
              {appointment.paymentGatewayOrderId && (
                <p className="text-[11px] text-slate-500 font-mono break-all">
                  Order ID: {appointment.paymentGatewayOrderId}
                </p>
              )}
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Method: {appointment.paymentMethod || 'UPI'} · Paid {paidIst}
              </p>
            </div>
          </div>

          {/* 2-hour refund cutoff notice */}
          {canManagePaymentAndCancel && isActiveBooking && (
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
              {eligibility.reason}
            </div>
          )}

          {/* Inline cancellation confirmation (never window.confirm) */}
          {confirmCancelMode !== 'none' && (
            <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-4 space-y-3">
              <p className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                {confirmCancelMode === 'forfeit'
                  ? `Past 2-hour cutoff (${eligibility.cutoffTimeIst}) — cancelling now gives ₹0 refund. Confirm cancel anyway?`
                  : `Cancel this appointment now and trigger an automatic full refund of ₹${appointment.fee} to your original payment method?`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void executeCancel(confirmCancelMode === 'forfeit')}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {submitting
                    ? 'Cancelling...'
                    : confirmCancelMode === 'forfeit'
                    ? 'Confirm Cancel (No Refund)'
                    : 'Yes, Cancel & Full Refund'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCancelMode('none')}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                >
                  Keep Appointment
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {shareMsg && (
            <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 px-4 py-2.5 text-xs font-medium text-teal-800 dark:text-teal-200">
              {shareMsg}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void downloadAppointmentLetterPdf(appointment)}
                className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download PDF
              </button>
              <button
                type="button"
                onClick={() => void handleShare()}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                Share
              </button>
            </div>

            {canManagePaymentAndCancel && isActiveBooking && confirmCancelMode === 'none' && (
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  setConfirmCancelMode(eligibility.refundEligible ? 'refund_eligible' : 'forfeit')
                }
                className="px-4 py-2.5 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer"
              >
                Cancel appointment
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
