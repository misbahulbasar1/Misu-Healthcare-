import React from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Clock,
  ExternalLink,
  Languages,
  MapPin,
  Phone,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';
import type { Appointment, Doctor, Provider } from '../types/misu';
import {
  formatTime24To12,
  generateDoctorDaySlots,
  haversineDistanceKm,
  toISODate,
} from '../utils/slots';

interface ProviderDetailViewProps {
  provider: Provider;
  onBack: () => void;
  onBookDoctor: (provider: Provider, doctor: Doctor) => void;
}

export const ProviderDetailView: React.FC<ProviderDetailViewProps> = ({
  provider,
  onBack,
  onBookDoctor,
}) => {
  const { location, slotOccupancy, holds } = useMisu();
  const distanceKm = haversineDistanceKm(location.lat, location.lng, provider.lat, provider.lng);
  const todayISO = toISODate(new Date());

  // Build lightweight appointment array from public slotOccupancy for live slot count calculation
  const syntheticOccupancy = slotOccupancy.map(
    (s, idx) =>
      ({
        id: `occ_${idx}`,
        doctorId: s.doctorId,
        date: s.date,
        slotNumber: s.slotNumber,
        status: s.status as Appointment['status'],
      }) as Appointment
  );

  const mapsNavUrl = `https://www.google.com/maps/dir/?api=1&destination=${provider.lat},${provider.lng}`;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-12 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to providers
      </button>

      {/* Provider Hero Header */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 relative min-h-[220px] bg-slate-100 dark:bg-slate-800">
            <img
              src={provider.photoUrl}
              alt={provider.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-5">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-teal-400 mb-2">
                <ShieldCheck className="w-4 h-4" />
                <span>Verified {provider.type === 'individual' ? 'Individual Doctor' : provider.type === 'hospital' ? 'Hospital' : 'Clinic'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{provider.completedBookings.toLocaleString('en-IN')} bookings</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight">
                {provider.name}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-3 leading-relaxed">
                {provider.about}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-300 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                <span>
                  {provider.address}, {provider.pincode} ({distanceKm} km away)
                </span>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                <span>{provider.openingHours}</span>
              </div>
              <div className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="tabular-nums">{provider.phone}</span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={mapsNavUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  Open directions in Google Maps
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {provider.facilities.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Facilities:</span>{' '}
                {provider.facilities.join(' · ')}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Doctors List with Live Slot Counts */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Doctors & Live Availability ({provider.doctors.length})
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            IRCTC-style numbered slots · Instant booking
          </span>
        </div>

        <div className="space-y-4">
          {provider.doctors.map((doctor) => {
            const todayAvail = generateDoctorDaySlots(doctor, todayISO, syntheticOccupancy, holds);
            const tomorrow = new Date();
            tomorrow.setDate(tomorrow.getDate() + 1);
            const tomorrowAvail = generateDoctorDaySlots(
              doctor,
              toISODate(tomorrow),
              syntheticOccupancy,
              holds
            );

            const showTomorrow = !todayAvail.isWorkingDay || todayAvail.isPastClosingToday;
            const activeAvail = showTomorrow ? tomorrowAvail : todayAvail;
            const dayLabel = showTomorrow ? 'tomorrow' : 'today';

            return (
              <div
                key={doctor.id}
                className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-sm"
              >
                <div className="flex items-start gap-4">
                  <img
                    src={doctor.photoUrl}
                    alt={doctor.name}
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-2xl object-cover shrink-0 bg-slate-100 dark:bg-slate-800"
                  />
                  <div className="space-y-1.5">
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      {doctor.name}
                    </h3>
                    <p className="text-xs font-medium text-teal-700 dark:text-teal-400 flex items-center gap-1.5">
                      <Stethoscope className="w-3.5 h-3.5" />
                      {doctor.specialization} · {doctor.qualification}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {doctor.experienceYears} years experience ·{' '}
                      <span className="inline-flex items-center gap-1">
                        <Languages className="w-3 h-3" />
                        {doctor.languages.join(', ')}
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs">
                      <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium tabular-nums">
                        <CalendarClock className="w-3.5 h-3.5 text-sky-600" />
                        {formatTime24To12(doctor.startTime)} – {formatTime24To12(doctor.closingTime)}
                      </span>
                      <span
                        className={`font-semibold tabular-nums ${
                          activeAvail.isFullyBooked
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {activeAvail.isFullyBooked
                          ? `Fully booked (${dayLabel})`
                          : `${activeAvail.availableCount} of ${activeAvail.dailyLimit} slots available ${dayLabel}`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-3 pt-4 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800 shrink-0">
                  <div className="text-left sm:text-right">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Consultation Fee</div>
                    <div className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                      ₹{doctor.fee}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onBookDoctor(provider, doctor)}
                    className="px-5 py-3 rounded-2xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-700 hover:to-sky-700 text-white text-sm font-semibold shadow-md shadow-teal-600/20 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    Book appointment
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
