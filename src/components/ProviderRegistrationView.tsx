import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  Landmark,
  MapPin,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';
import type { Doctor, LocationSelection, ProviderType, UploadedDocument } from '../types/misu';
import { formatLocationLabel } from '../utils/location';
import { LocationPicker } from './LocationPicker';

export interface ProviderRegistrationPrefill {
  name?: string;
  address?: string;
  lat?: number;
  lng?: number;
  googlePlaceId?: string;
  specialization?: string;
  district?: string;
  state?: string;
  city?: string;
  area?: string;
}

interface ProviderRegistrationViewProps {
  quotaExceeded?: boolean;
  prefill?: ProviderRegistrationPrefill;
  onBack: () => void;
}

type DraftDoctor = Omit<Doctor, 'id' | 'providerId'>;

const ALLOWED_DOC_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const MAX_DOC_BYTES = 5 * 1024 * 1024;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export const ProviderRegistrationView: React.FC<ProviderRegistrationViewProps> = ({
  quotaExceeded = false,
  prefill,
  onBack,
}) => {
  const { user, settings, apiFetch, refreshAll } = useMisu();

  const [type, setType] = useState<ProviderType>('clinic');
  const [name, setName] = useState(prefill?.name || '');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [contactPerson, setContactPerson] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [email, setEmail] = useState(user?.email || '');

  const [address, setAddress] = useState(prefill?.address || '');
  const [area, setArea] = useState(prefill?.area || '');
  const [city, setCity] = useState(prefill?.city || 'Bengaluru');
  const [district, setDistrict] = useState(prefill?.district || 'Bengaluru Urban');
  const [stateName, setStateName] = useState(prefill?.state || 'Karnataka');
  const [pincode, setPincode] = useState('');
  const [lat, setLat] = useState(
    typeof prefill?.lat === 'number' && Number.isFinite(prefill.lat) ? prefill.lat : 12.9716
  );
  const [lng, setLng] = useState(
    typeof prefill?.lng === 'number' && Number.isFinite(prefill.lng) ? prefill.lng : 77.5946
  );
  const [googlePlaceId, setGooglePlaceId] = useState(prefill?.googlePlaceId || '');

  const [openingHours, setOpeningHours] = useState('Mon – Sat: 9:00 AM – 8:00 PM');
  const [about, setAbout] = useState('');
  const [specialties, setSpecialties] = useState<string[]>(
    prefill?.specialization ? [prefill.specialization] : ['General Physician']
  );
  const [facilitiesText, setFacilitiesText] = useState('OPD Consultation, Digital Reports, Pharmacy');

  // Payout Bank & PAN KYC details (encrypted server-side; never displayed plain)
  const [accountHolderName, setAccountHolderName] = useState(prefill?.name || '');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [showAccountNumber, setShowAccountNumber] = useState(false);
  const [ifscCode, setIfscCode] = useState('');
  const [panNumber, setPanNumber] = useState('');

  const [docLabel, setDocLabel] = useState('Medical Council / Clinical Establishment Certificate');
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);

  const [doctors, setDoctors] = useState<DraftDoctor[]>([
    {
      name: '',
      qualification: 'MBBS, MD',
      specialization: prefill?.specialization || 'General Physician',
      experienceYears: 8,
      languages: ['English', 'Hindi'],
      fee: 500,
      photoUrl: '/src/assets/images/doctor_male_general_1797261528219.jpg',
      dailyLimit: 40,
      startTime: '10:00',
      closingTime: '18:00',
      workingDays: [1, 2, 3, 4, 5, 6],
      blockedDates: [],
    },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [pinConfirmed, setPinConfirmed] = useState(Boolean(prefill?.lat && prefill?.lng));

  const pickerValue = useMemo<LocationSelection>(
    () => ({
      displayName: formatLocationLabel(area || city, city, stateName),
      area,
      address,
      city,
      district,
      state: stateName,
      pincode,
      lat,
      lng,
      placeId: googlePlaceId || undefined,
      source: 'pin',
    }),
    [area, address, city, district, stateName, pincode, lat, lng, googlePlaceId]
  );

  const handleLocationConfirmed = (loc: LocationSelection) => {
    setLat(Number(loc.lat.toFixed(6)));
    setLng(Number(loc.lng.toFixed(6)));
    if (loc.placeId) setGooglePlaceId(loc.placeId);
    if (loc.address) setAddress(loc.address);
    if (loc.area) setArea(loc.area);
    if (loc.city) setCity(loc.city);
    if (loc.district) setDistrict(loc.district);
    if (loc.state) setStateName(loc.state);
    if (loc.pincode) setPincode(loc.pincode);
    setPinConfirmed(true);
  };

  const toggleSpecialty = (spec: string) => {
    setSpecialties((prev) =>
      prev.includes(spec) ? prev.filter((s) => s !== spec) : [...prev, spec]
    );
  };

  const handleDocUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (!ALLOWED_DOC_TYPES.includes(file.type)) {
      setError('Unsupported file format. Please upload PDF, PNG, JPEG, or WebP.');
      return;
    }
    if (file.size > MAX_DOC_BYTES) {
      setError('Document size exceeds the 5 MB limit.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setDocuments((prev) => [
        ...prev,
        {
          id: `doc_up_${Date.now()}`,
          label: docLabel.trim() || 'Government Verification Document',
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          dataUrl: typeof reader.result === 'string' ? reader.result : undefined,
        },
      ]);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const updateDoctorField = <K extends keyof DraftDoctor>(
    idx: number,
    key: K,
    value: DraftDoctor[K]
  ) => {
    setDoctors((prev) => prev.map((d, i) => (i === idx ? { ...d, [key]: value } : d)));
  };

  const addDoctorRow = () => {
    setDoctors((prev) => [
      ...prev,
      {
        name: '',
        qualification: 'MBBS',
        specialization: specialties[0] || 'General Physician',
        experienceYears: 5,
        languages: ['English', 'Hindi'],
        fee: 500,
        photoUrl: '/src/assets/images/doctor_female_cardio_1797261631541.jpg',
        dailyLimit: 30,
        startTime: '10:00',
        closingTime: '18:00',
        workingDays: [1, 2, 3, 4, 5, 6],
        blockedDates: [],
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Please enter your hospital, clinic, or doctor name.');
      return;
    }
    if (!registrationNumber.trim()) {
      setError('Please enter your official government registration or medical council number.');
      return;
    }

    const cleanAcct = accountNumber.replace(/\s+/g, '');
    const cleanConfirmAcct = confirmAccountNumber.replace(/\s+/g, '');
    const cleanIfsc = ifscCode.trim().toUpperCase();
    const cleanPan = panNumber.trim().toUpperCase();

    if (accountHolderName.trim().length < 2) {
      setError('Payout bank account holder name is required.');
      return;
    }
    if (!/^\d{9,18}$/.test(cleanAcct)) {
      setError('Bank account number must be 9 to 18 digits.');
      return;
    }
    if (cleanAcct !== cleanConfirmAcct) {
      setError('Bank account number and Confirm account number do not match.');
      return;
    }
    if (!IFSC_REGEX.test(cleanIfsc)) {
      setError('Invalid IFSC code format (e.g. HDFC0001234).');
      return;
    }
    if (!PAN_REGEX.test(cleanPan)) {
      setError('Invalid PAN format (e.g. ABCDE1234F).');
      return;
    }
    if (documents.length === 0) {
      setError('Please upload at least one government-verified registration document (PDF or image).');
      return;
    }

    const validDoctors = doctors.filter((d) => d.name.trim().length >= 2);
    if (validDoctors.length === 0) {
      setError('Please enter at least one doctor with a valid name and slot limit.');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/provider-applications', {
        method: 'POST',
        body: JSON.stringify({
          type,
          name: name.trim(),
          registrationNumber: registrationNumber.trim(),
          contactPerson: contactPerson.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          area: area.trim() || city,
          city,
          district,
          state: stateName,
          pincode: pincode.trim(),
          lat,
          lng,
          googlePlaceId: googlePlaceId.trim() || undefined,
          openingHours: openingHours.trim(),
          about: about.trim(),
          specialties: specialties.length > 0 ? specialties : ['General Physician'],
          facilities: facilitiesText
            .split(',')
            .map((f) => f.trim())
            .filter(Boolean),
          payoutAccount: {
            accountHolderName: accountHolderName.trim(),
            accountNumber: cleanAcct,
            ifscCode: cleanIfsc,
            panNumber: cleanPan,
          },
          documents,
          doctors: validDoctors,
        }),
      });
      await refreshAll();
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit provider application.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12 text-center">
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 shadow-sm">
          <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <h2 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white mt-4">
            Application Submitted for Verification
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
            Your government registration documents and encrypted gateway payout KYC details for{' '}
            <strong>{name}</strong> have been sent to the Misu Super Admin panel. Once approved and
            your linked payout account is active, your facility goes live on Misu and{' '}
            <strong>Provider dashboard</strong> will unlock in your More tab.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-6 min-h-[44px] px-6 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm cursor-pointer"
          >
            Return to More
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 pb-12 space-y-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to More"
          className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
            Provider Registration &amp; Gateway KYC
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Super Admin approval and active gateway payout KYC are required before accepting patient bookings.
          </p>
        </div>
      </div>

      {prefill?.name && (
        <div className="p-4 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200 text-xs flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-teal-600" />
          <span>
            Pre-filled from invite / public listing for <strong>{prefill.name}</strong>. Please complete your official registration number, government verification documents, and payout KYC details below.
          </span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* 1. Facility Identity */}
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="w-5 h-5 text-teal-600" />
            1. Organization / Doctor Details
          </h2>

          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                { id: 'hospital', label: 'Hospital' },
                { id: 'clinic', label: 'Clinic' },
                { id: 'individual', label: 'Individual Doctor' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setType(opt.id)}
                className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-sm font-bold border transition-colors cursor-pointer ${
                  type === opt.id
                    ? 'bg-teal-600 border-teal-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Hospital / Clinic / Doctor Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Sunrise Specialty Clinic"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Govt. Registration / Council Number *
              </label>
              <input
                type="text"
                required
                value={registrationNumber}
                onChange={(e) => setRegistrationNumber(e.target.value)}
                placeholder="e.g., WB-CEA-2026-49201"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Contact Person *
              </label>
              <input
                type="text"
                required
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Phone Number *
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 00000"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Official Email *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Opening Hours
              </label>
              <input
                type="text"
                value={openingHours}
                onChange={(e) => setOpeningHours(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
              About your facility
            </label>
            <textarea
              rows={2}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="Describe departments, patient care philosophy, and key services..."
              className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
              Facilities (comma separated)
            </label>
            <input
              type="text"
              value={facilitiesText}
              onChange={(e) => setFacilitiesText(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
              Specialties Offered
            </p>
            <div className="flex flex-wrap gap-2">
              {settings.specializations.slice(0, 14).map((spec) => {
                const active = specialties.includes(spec);
                return (
                  <button
                    key={spec}
                    type="button"
                    onClick={() => toggleSpecialty(spec)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-500 text-teal-700 dark:text-teal-300'
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {spec}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 2. Address & Shared Map Pin Drop */}
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <MapPin className="w-5 h-5 text-sky-600" />
                2. Address &amp; Map Location (Pin Drop)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Search your clinic/hospital address or detect GPS, drag the pin to the exact entrance, and click Confirm location.
              </p>
            </div>
            {pinConfirmed && (
              <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Pin confirmed ({lat}, {lng})
              </span>
            )}
          </div>

          <LocationPicker
            mode="provider"
            variant="inline"
            value={pickerValue}
            forceOsmFallback={quotaExceeded}
            onConfirm={handleLocationConfirmed}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Full Street Address *
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Building, Road, Landmark"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Locality / Area
              </label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="e.g., Indiranagar"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                City *
              </label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                District *
              </label>
              <input
                type="text"
                required
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  State *
                </label>
                <input
                  type="text"
                  required
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  Pincode *
                </label>
                <input
                  type="text"
                  required
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="733101"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 3. Authentic Government-Verified Documents */}
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileCheck2 className="w-5 h-5 text-emerald-600" />
            3. Government-Verified Documents (Required)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Upload Medical Council Certificate, Clinical Establishment Registration, GST/PAN, ID
            Proof, or Address Proof. PDF, PNG, JPEG, or WebP up to 5 MB each.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Document Type Label
              </label>
              <select
                value={docLabel}
                onChange={(e) => setDocLabel(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option>Medical Council / Clinical Establishment Certificate</option>
                <option>Doctor Registration Certificate (NMC / State Council)</option>
                <option>GST / PAN Registration</option>
                <option>Authorized Signatory Government ID Proof</option>
                <option>Clinic / Hospital Address Proof</option>
              </select>
            </div>
            <label className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-teal-600 hover:bg-slate-800 dark:hover:bg-teal-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" />
              Upload File
              <input
                type="file"
                accept=".pdf,image/png,image/jpeg,image/webp"
                onChange={handleDocUpload}
                className="hidden"
              />
            </label>
          </div>

          {documents.length > 0 && (
            <ul className="space-y-2">
              {documents.map((doc) => (
                <li
                  key={doc.id}
                  className="px-4 py-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {doc.label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {doc.fileName} · {(doc.sizeBytes / 1024).toFixed(1)} KB
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDocuments((prev) => prev.filter((d) => d.id !== doc.id))}
                    aria-label={`Remove ${doc.fileName}`}
                    className="p-2 rounded-lg text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 4. Payout Bank Account & PAN for Gateway KYC */}
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Landmark className="w-5 h-5 text-indigo-600" />
            4. Payout Bank Account &amp; PAN (Gateway KYC)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Used to create your Razorpay Route linked settlement account. Your full bank account number and PAN are encrypted server-side and only masked values are ever shown in the interface. Misu deducts its {settings.commissionPercentage}% commission from the provider share; patients pay ₹0 extra.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="kyc-holder" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Bank Account Holder / Legal Entity Name *
              </label>
              <input
                id="kyc-holder"
                type="text"
                required
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                placeholder="Name registered on bank account"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label htmlFor="kyc-acct" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Bank Account Number *
              </label>
              <div className="relative">
                <input
                  id="kyc-acct"
                  type={showAccountNumber ? 'text' : 'password'}
                  required
                  inputMode="numeric"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                  placeholder="9–18 digits"
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
                <button
                  type="button"
                  aria-label={showAccountNumber ? 'Hide account number' : 'Show account number'}
                  onClick={() => setShowAccountNumber((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showAccountNumber ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="kyc-acct-confirm" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Confirm Bank Account Number *
              </label>
              <input
                id="kyc-acct-confirm"
                type={showAccountNumber ? 'text' : 'password'}
                required
                inputMode="numeric"
                value={confirmAccountNumber}
                onChange={(e) => setConfirmAccountNumber(e.target.value.replace(/\D/g, ''))}
                placeholder="Re-enter account number"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>

            <div>
              <label htmlFor="kyc-ifsc" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                IFSC Code *
              </label>
              <input
                id="kyc-ifsc"
                type="text"
                required
                maxLength={11}
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                placeholder="e.g., HDFC0001234"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
              />
            </div>

            <div>
              <label htmlFor="kyc-pan" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                PAN Number *
              </label>
              <input
                id="kyc-pan"
                type="text"
                required
                maxLength={10}
                value={panNumber}
                onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                placeholder="e.g., ABCDE1234F"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
              />
            </div>
          </div>
        </section>

        {/* 5. Initial Doctors List */}
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                5. Doctors &amp; Daily Slot Limits
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                You can also add or edit doctors anytime after approval.
              </p>
            </div>
            <button
              type="button"
              onClick={addDoctorRow}
              className="min-h-[40px] px-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Doctor
            </button>
          </div>

          <div className="space-y-4">
            {doctors.map((doc, idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Doctor #{idx + 1}
                  </span>
                  {doctors.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setDoctors((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={doc.name}
                    onChange={(e) => updateDoctorField(idx, 'name', e.target.value)}
                    placeholder="Doctor Full Name *"
                    className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <input
                    type="text"
                    value={doc.qualification}
                    onChange={(e) => updateDoctorField(idx, 'qualification', e.target.value)}
                    placeholder="Qualification (e.g. MBBS, MD)"
                    className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <select
                    value={doc.specialization}
                    onChange={(e) => updateDoctorField(idx, 'specialization', e.target.value)}
                    className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {settings.specializations.map((sp) => (
                      <option key={sp} value={sp}>
                        {sp}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Fee (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={doc.fee}
                      onChange={(e) => updateDoctorField(idx, 'fee', Number(e.target.value))}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Daily Slot Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={doc.dailyLimit}
                      onChange={(e) => updateDoctorField(idx, 'dailyLimit', Number(e.target.value))}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Start Time
                    </label>
                    <input
                      type="time"
                      value={doc.startTime}
                      onChange={(e) => updateDoctorField(idx, 'startTime', e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Closing Time
                    </label>
                    <input
                      type="time"
                      value={doc.closingTime}
                      onChange={(e) => updateDoctorField(idx, 'closingTime', e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[46px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[46px] px-7 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm font-bold shadow-sm cursor-pointer"
          >
            {submitting ? 'Submitting Application...' : 'Submit for Super Admin & KYC Verification'}
          </button>
        </div>
      </form>
    </div>
  );
};
