import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  IndianRupee,
  Landmark,
  Plus,
  Stethoscope,
  Trash2,
  Upload,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';
import type {
  Appointment,
  Doctor,
  Provider,
  ProviderPayoutAccount,
  ReportStatus,
  TestReport,
} from '../types/misu';
import { AppointmentLetterModal } from './AppointmentLetterModal';

interface ProviderDashboardViewProps {
  onBack: () => void;
}

type DashTab = 'appointments' | 'earnings' | 'doctors' | 'reports' | 'facility';

interface DashboardData {
  provider: Provider;
  appointments: Appointment[];
  reports: TestReport[];
  stats: {
    totalBookings: number;
    upcomingCount: number;
    completedCount: number;
    paidRevenue: number;
    platformCommission: number;
    netProviderEarnings: number;
  };
}

interface EarningsRow {
  appointmentId: string;
  date: string;
  bookedAtIst: string;
  patientName: string;
  doctorName: string;
  paymentId: string;
  fee: number;
  commissionPercent: number;
  commissionAmount: number;
  netAmount: number;
  settlementStatus: string;
  status: string;
}

interface EarningsResponse {
  rows: EarningsRow[];
  totals: {
    grossFees: number;
    commission: number;
    netEarnings: number;
  };
  payoutAccount: ProviderPayoutAccount;
}

const WEEKDAYS = [
  { id: 0, label: 'Sun' },
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
];

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export const ProviderDashboardView: React.FC<ProviderDashboardViewProps> = ({ onBack }) => {
  const { settings, apiFetch, refreshAll } = useMisu();
  const [tab, setTab] = useState<DashTab>('appointments');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedLetter, setSelectedLetter] = useState<Appointment | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('Doctor unavailable / clinic schedule adjustment');

  // Earnings & Payouts tab state
  const [earningsData, setEarningsData] = useState<EarningsResponse | null>(null);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Add Doctor form state
  const [showAddDoc, setShowAddDoc] = useState(false);
  const [docName, setDocName] = useState('');
  const [docQual, setDocQual] = useState('MBBS, MD');
  const [docSpec, setDocSpec] = useState('General Physician');
  const [docExp, setDocExp] = useState(6);
  const [docFee, setDocFee] = useState(500);
  const [docLimit, setDocLimit] = useState(40);
  const [docStart, setDocStart] = useState('10:00');
  const [docClose, setDocClose] = useState('18:00');

  // Edit doctor schedule inline state
  const [editingDoc, setEditingDoc] = useState<Doctor | null>(null);
  const [newBlockedDate, setNewBlockedDate] = useState('');

  // Generate Test Code form state
  const [repPatientName, setRepPatientName] = useState('');
  const [repPatientDob, setRepPatientDob] = useState('');
  const [repTestName, setRepTestName] = useState('');
  const [repCategory, setRepCategory] = useState('Blood Test');
  const [repStatus, setRepStatus] = useState<ReportStatus>('not_ready');
  const [repExpected, setRepExpected] = useState('Today, 6:00 PM');

  // Facility details form state
  const [facName, setFacName] = useState('');
  const [facPhone, setFacPhone] = useState('');
  const [facHours, setFacHours] = useState('');
  const [facAddress, setFacAddress] = useState('');
  const [facAbout, setFacAbout] = useState('');

  // Payout Bank KYC update state
  const [bankHolder, setBankHolder] = useState('');
  const [bankAccountNo, setBankAccountNo] = useState('');
  const [bankConfirmNo, setBankConfirmNo] = useState('');
  const [showBankAcct, setShowBankAcct] = useState(false);
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankPan, setBankPan] = useState('');
  const [savingBank, setSavingBank] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardData>('/api/provider/dashboard');
      setData(res);
      setFacName(res.provider.name);
      setFacPhone(res.provider.phone);
      setFacHours(res.provider.openingHours);
      setFacAddress(res.provider.address);
      setFacAbout(res.provider.about);
      setBankHolder(res.provider.payoutAccount?.accountHolderName || res.provider.name);
      setBankIfsc(res.provider.payoutAccount?.ifscCode || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load provider dashboard.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  const loadEarnings = useCallback(
    async (from = fromDate, to = toDate) => {
      setEarningsLoading(true);
      try {
        const qs = new URLSearchParams();
        if (from) qs.set('from', from);
        if (to) qs.set('to', to);
        const query = qs.toString();
        const res = await apiFetch<EarningsResponse>(
          `/api/provider/earnings${query ? `?${query}` : ''}`
        );
        setEarningsData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load earnings.');
      } finally {
        setEarningsLoading(false);
      }
    },
    [apiFetch, fromDate, toDate]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (tab === 'earnings') {
      void loadEarnings();
    }
  }, [tab, loadEarnings]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleAppointmentAction = async (
    apptId: string,
    action: 'complete' | 'no_show' | 'cancel',
    reason?: string
  ) => {
    setError(null);
    try {
      await apiFetch(`/api/provider/appointments/${apptId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ action, reason }),
      });
      setCancelTargetId(null);
      await loadDashboard();
      if (tab === 'earnings') await loadEarnings();
      await refreshAll();
      showToast(
        action === 'complete'
          ? `Appointment ${apptId} marked completed.`
          : action === 'no_show'
          ? `Appointment ${apptId} marked No-show (non-refundable).`
          : `Appointment ${apptId} cancelled and automatic full refund initiated.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleExportEarningsCsv = () => {
    if (!earningsData?.rows.length) return;
    const headers = [
      'Appointment ID',
      'Appointment Date',
      'Booked On IST',
      'Doctor',
      'Patient',
      'Payment ID',
      'Fee (INR)',
      'Commission %',
      'Commission (INR)',
      'Net Provider Share (INR)',
      'Settlement Status',
      'Appointment Status',
    ];
    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const lines = [
      headers.map(escapeCsv).join(','),
      ...earningsData.rows.map((r) =>
        [
          r.appointmentId,
          r.date,
          r.bookedAtIst,
          r.doctorName,
          r.patientName,
          r.paymentId,
          r.fee,
          r.commissionPercent,
          r.commissionAmount,
          r.netAmount,
          r.settlementStatus,
          r.status,
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Misu-Earnings-${data?.provider.id || 'provider'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/provider/doctors', {
        method: 'POST',
        body: JSON.stringify({
          name: docName,
          qualification: docQual,
          specialization: docSpec,
          experienceYears: docExp,
          fee: docFee,
          dailyLimit: docLimit,
          startTime: docStart,
          closingTime: docClose,
        }),
      });
      setShowAddDoc(false);
      setDocName('');
      await loadDashboard();
      await refreshAll();
      showToast('Doctor added successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add doctor.');
    }
  };

  const handleUpdateDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc) return;
    setError(null);
    try {
      await apiFetch(`/api/provider/doctors/${editingDoc.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editingDoc.name,
          qualification: editingDoc.qualification,
          specialization: editingDoc.specialization,
          fee: editingDoc.fee,
          dailyLimit: editingDoc.dailyLimit,
          startTime: editingDoc.startTime,
          closingTime: editingDoc.closingTime,
          workingDays: editingDoc.workingDays,
          blockedDates: editingDoc.blockedDates,
        }),
      });
      setEditingDoc(null);
      await loadDashboard();
      await refreshAll();
      showToast('Doctor schedule and fee updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update doctor.');
    }
  };

  const handleDeleteDoctor = async (doctorId: string) => {
    setError(null);
    try {
      await apiFetch(`/api/provider/doctors/${doctorId}`, { method: 'DELETE' });
      await loadDashboard();
      await refreshAll();
      showToast('Doctor removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove doctor.');
    }
  };

  const handleGenerateTestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ report: TestReport }>('/api/provider/reports', {
        method: 'POST',
        body: JSON.stringify({
          patientName: repPatientName,
          patientDob: repPatientDob,
          testName: repTestName,
          testCategory: repCategory,
          status: repStatus,
          expectedTime: repExpected,
        }),
      });
      setRepPatientName('');
      setRepTestName('');
      await loadDashboard();
      showToast(`Generated unique test code: ${res.report.testCode}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate test code.');
    }
  };

  const handleUpdateReportStatus = async (
    reportId: string,
    status: ReportStatus,
    extra?: { reportFileName?: string; reportMimeType?: string; reportDataUrl?: string; reportSummary?: string }
  ) => {
    setError(null);
    try {
      await apiFetch(`/api/provider/reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, ...extra }),
      });
      await loadDashboard();
      showToast(
        status === 'ready'
          ? 'Report marked Ready to download & linked patient notified.'
          : 'Report status updated.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update report.');
    }
  };

  const handleUploadReportFile = (reportId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void handleUpdateReportStatus(reportId, 'ready', {
          reportFileName: file.name,
          reportMimeType: file.type,
          reportDataUrl: reader.result,
          reportSummary: `Uploaded official lab document: ${file.name}`,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/provider/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: facName,
          phone: facPhone,
          openingHours: facHours,
          address: facAddress,
          about: facAbout,
        }),
      });
      await loadDashboard();
      await refreshAll();
      showToast('Facility profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update facility profile.');
    }
  };

  const handleUpdatePayoutBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanAcct = bankAccountNo.replace(/\s+/g, '');
    const cleanConfirm = bankConfirmNo.replace(/\s+/g, '');
    const cleanIfsc = bankIfsc.trim().toUpperCase();
    const cleanPan = bankPan.trim().toUpperCase();

    if (!/^\d{9,18}$/.test(cleanAcct)) {
      setError('Bank account number must be 9 to 18 digits.');
      return;
    }
    if (cleanAcct !== cleanConfirm) {
      setError('Bank account number confirmation does not match.');
      return;
    }
    if (!IFSC_REGEX.test(cleanIfsc)) {
      setError('Invalid IFSC code format.');
      return;
    }
    if (!PAN_REGEX.test(cleanPan)) {
      setError('Invalid PAN format.');
      return;
    }

    setSavingBank(true);
    try {
      await apiFetch('/api/provider/payout-bank', {
        method: 'PUT',
        body: JSON.stringify({
          accountHolderName: bankHolder.trim(),
          accountNumber: cleanAcct,
          ifscCode: cleanIfsc,
          panNumber: cleanPan,
        }),
      });
      setBankAccountNo('');
      setBankConfirmNo('');
      setBankPan('');
      await loadDashboard();
      await refreshAll();
      showToast('Payout bank updated — submitted for gateway KYC re-verification.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payout bank account.');
    } finally {
      setSavingBank(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-12 text-center text-sm text-slate-500">
        Loading Provider Dashboard...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12 text-center space-y-4">
        <p className="text-sm text-rose-600">{error || 'Provider profile not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-bold cursor-pointer"
        >
          Back to More
        </button>
      </div>
    );
  }

  const { provider, appointments, reports, stats } = data;
  const kycStatus = provider.payoutAccount?.kycStatus || 'pending';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-12 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to More"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              Verified Provider Admin
            </p>
            <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
              {provider.name}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-500 dark:text-slate-400">
            Reg: {provider.registrationNumber}
          </span>
          <span
            className={`px-2.5 py-1 rounded-lg font-bold capitalize ${
              kycStatus === 'active'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
            }`}
          >
            Gateway KYC: {kycStatus}
          </span>
        </div>
      </div>

      {kycStatus !== 'active' && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            Your payout KYC is currently <strong>{kycStatus}</strong>. Patient bookings remain paused until Super Admin activates your gateway linked account.
          </span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {notice}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-teal-600" /> Bookings ({stats.upcomingCount} upcoming)
          </p>
          <p className="font-display text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            {stats.totalBookings}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <IndianRupee className="w-3.5 h-3.5 text-sky-600" /> Gross Patient Fees
          </p>
          <p className="font-display text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            ₹{stats.paidRevenue.toLocaleString('en-IN')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-amber-600" /> Platform Fee ({settings.commissionPercentage}%)
          </p>
          <p className="font-display text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            -₹{(stats.platformCommission || 0).toLocaleString('en-IN')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Net Provider Earnings
          </p>
          <p className="font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            ₹{(stats.netProviderEarnings || 0).toLocaleString('en-IN')}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(
          [
            { id: 'appointments', label: `Appointments (${appointments.length})`, icon: CalendarClock },
            { id: 'earnings', label: 'Earnings & Payouts', icon: Wallet },
            { id: 'doctors', label: `Doctors & Slots (${provider.doctors.length})`, icon: Stethoscope },
            { id: 'reports', label: `Test Codes & Reports (${reports.length})`, icon: FileText },
            { id: 'facility', label: 'Facility & Bank KYC', icon: Landmark },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: APPOINTMENTS */}
      {tab === 'appointments' && (
        <div className="space-y-3">
          {appointments.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              No appointments booked yet for your facility.
            </div>
          ) : (
            appointments.map((appt) => {
              const isActionable = appt.status === 'confirmed' || appt.status === 'booked';
              return (
                <div
                  key={appt.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-sm"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {appt.id}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-bold text-teal-700 dark:text-teal-400">
                          Slot #{appt.slotNumber} ({appt.estimatedTime})
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600 dark:text-slate-300">{appt.date}</span>
                        <span
                          className={`px-2 py-0.5 rounded-lg font-bold ${
                            appt.status === 'cancelled'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                              : appt.status === 'no_show'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                          }`}
                        >
                          {appt.status === 'cancelled'
                            ? appt.refundStatus === 'refunded'
                              ? 'Cancelled · Refunded'
                              : appt.refundStatus === 'refund_initiated'
                              ? 'Cancelled · Refund Initiated'
                              : 'Cancelled'
                            : appt.status === 'no_show'
                            ? 'No-show'
                            : 'Fees Paid'}
                        </span>
                      </div>
                      <p className="text-base font-bold text-slate-900 dark:text-white">
                        {appt.patientName}{' '}
                        <span className="text-sm font-normal text-slate-500">
                          ({appt.patientPhone}) · {appt.doctorName}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Fee: ₹{appt.fee} (Your share: ₹{appt.providerShareAmount}) · Payment ID:{' '}
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                          {appt.paymentId || appt.upiTransactionId || 'Verified'}
                        </span>
                        {appt.bookedAtIst ? ` · Booked on: ${appt.bookedAtIst}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedLetter(appt)}
                        className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        View Letter
                      </button>
                      {isActionable && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleAppointmentAction(appt.id, 'complete')}
                            className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Mark Completed
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAppointmentAction(appt.id, 'no_show')}
                            className="min-h-[40px] px-3.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            No-show
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancelTargetId(appt.id)}
                            className="min-h-[40px] px-3.5 rounded-xl bg-rose-100 dark:bg-rose-950/60 hover:bg-rose-200 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Cancel &amp; Refund
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {cancelTargetId === appt.id && (
                    <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <input
                        type="text"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Cancellation reason sent to patient..."
                        className="flex-1 h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-700 text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleAppointmentAction(appt.id, 'cancel', cancelReason)}
                          className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          Confirm Cancel &amp; Auto-Refund ₹{appt.fee}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancelTargetId(null)}
                          className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: EARNINGS & PAYOUTS */}
      {tab === 'earnings' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Earnings &amp; Split Settlements
                </h2>
                <p className="text-xs text-slate-500">
                  Misu keeps {settings.commissionPercentage}% platform commission; 95% provider share settles per gateway schedule to{' '}
                  <span className="font-mono font-semibold">
                    {provider.payoutAccount?.maskedAccountNumber} ({provider.payoutAccount?.ifscCode})
                  </span>
                  .
                </p>
              </div>
              <button
                type="button"
                disabled={!earningsData?.rows.length}
                onClick={handleExportEarningsCsv}
                className="min-h-[40px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Export CSV
              </button>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor="earn-from" className="block text-[11px] font-bold text-slate-500 mb-1">
                  From Date
                </label>
                <input
                  id="earn-from"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label htmlFor="earn-to" className="block text-[11px] font-bold text-slate-500 mb-1">
                  To Date
                </label>
                <input
                  id="earn-to"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadEarnings(fromDate, toDate)}
                className="h-10 px-4 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                Apply Range
              </button>
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                    void loadEarnings('', '');
                  }}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            {earningsData && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5">
                  <p className="text-[11px] text-slate-500">Filtered Gross Fees</p>
                  <p className="font-mono text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                    ₹{earningsData.totals.grossFees.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5">
                  <p className="text-[11px] text-slate-500">Filtered Platform Commission</p>
                  <p className="font-mono text-lg font-extrabold text-amber-700 dark:text-amber-400 tabular-nums">
                    -₹{earningsData.totals.commission.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 p-3.5">
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">Filtered Net Share</p>
                  <p className="font-mono text-lg font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    ₹{earningsData.totals.netEarnings.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-x-auto shadow-sm">
            {earningsLoading ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading earnings ledger...</div>
            ) : !earningsData?.rows.length ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No earnings entries match the selected date range.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Booking / Date</th>
                    <th className="px-4 py-3">Doctor &amp; Patient</th>
                    <th className="px-4 py-3">Payment ID</th>
                    <th className="px-4 py-3 text-right">Fee</th>
                    <th className="px-4 py-3 text-right">Commission</th>
                    <th className="px-4 py-3 text-right">Net Share</th>
                    <th className="px-4 py-3">Settlement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {earningsData.rows.map((row) => (
                    <tr key={row.appointmentId}>
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-slate-900 dark:text-white">
                          {row.appointmentId}
                        </p>
                        <p className="text-slate-500 tabular-nums">{row.date}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-white">{row.doctorName}</p>
                        <p className="text-slate-500">{row.patientName}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                        {row.paymentId}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                        ₹{row.fee}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-amber-700 dark:text-amber-400 tabular-nums">
                        -₹{row.commissionAmount} ({row.commissionPercent}%)
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        ₹{row.netAmount}
                      </td>
                      <td className="px-4 py-3 capitalize">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold ${
                            row.settlementStatus === 'reversed'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              : row.settlementStatus === 'settled'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          }`}
                        >
                          {row.settlementStatus.replace(/_/g, ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: DOCTORS & SLOT LIMITS */}
      {tab === 'doctors' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Configure individual fees, IRCTC-style daily slot limits, working hours, and blocked
              holiday dates.
            </p>
            <button
              type="button"
              onClick={() => setShowAddDoc((v) => !v)}
              className="min-h-[42px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Doctor
            </button>
          </div>

          {showAddDoc && (
            <form
              onSubmit={handleAddDoctor}
              className="bg-white dark:bg-slate-900 rounded-3xl border border-teal-200 dark:border-teal-800 p-5 space-y-4 shadow-sm"
            >
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Add New Doctor
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={docName}
                  onChange={(e) => setDocName(e.target.value)}
                  placeholder="Doctor Full Name *"
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <input
                  type="text"
                  value={docQual}
                  onChange={(e) => setDocQual(e.target.value)}
                  placeholder="Qualification"
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <select
                  value={docSpec}
                  onChange={(e) => setDocSpec(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {settings.specializations.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Fee (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={docFee}
                    onChange={(e) => setDocFee(Number(e.target.value))}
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
                    value={docLimit}
                    onChange={(e) => setDocLimit(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Experience (Yrs)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={docExp}
                    onChange={(e) => setDocExp(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Start Time
                  </label>
                  <input
                    type="time"
                    value={docStart}
                    onChange={(e) => setDocStart(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Closing Time
                  </label>
                  <input
                    type="time"
                    value={docClose}
                    onChange={(e) => setDocClose(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDoc(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold cursor-pointer"
                >
                  Save Doctor
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {provider.doctors.map((doc) => (
              <div
                key={doc.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="font-bold text-slate-900 dark:text-white">{doc.name}</h4>
                    <p className="text-xs text-slate-500">
                      {doc.qualification} · {doc.specialization}
                    </p>
                  </div>
                  <span className="font-display font-extrabold text-teal-700 dark:text-teal-400">
                    ₹{doc.fee}
                  </span>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <p>
                    <strong>Daily Limit:</strong> {doc.dailyLimit} slots ·{' '}
                    <strong>Hours:</strong> {doc.startTime} – {doc.closingTime}
                  </p>
                  <p>
                    <strong>Working Days:</strong>{' '}
                    {doc.workingDays.map((d) => WEEKDAYS[d]?.label).join(', ')}
                  </p>
                  {doc.blockedDates.length > 0 && (
                    <p>
                      <strong>Blocked Holidays:</strong> {doc.blockedDates.join(', ')}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingDoc({ ...doc })}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Edit Schedule &amp; Fee
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteDoctor(doc.id)}
                    aria-label={`Remove ${doc.name}`}
                    className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Edit Doctor Modal */}
          {editingDoc && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
              <form
                onSubmit={handleUpdateDoctor}
                className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 max-w-lg w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
              >
                <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  Edit {editingDoc.name}
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Fee (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingDoc.fee}
                      onChange={(e) => setEditingDoc({ ...editingDoc, fee: Number(e.target.value) })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">
                      Daily Slot Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={editingDoc.dailyLimit}
                      onChange={(e) =>
                        setEditingDoc({ ...editingDoc, dailyLimit: Number(e.target.value) })
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">
                      Start Time
                    </label>
                    <input
                      type="time"
                      value={editingDoc.startTime}
                      onChange={(e) => setEditingDoc({ ...editingDoc, startTime: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">
                      Closing Time
                    </label>
                    <input
                      type="time"
                      value={editingDoc.closingTime}
                      onChange={(e) =>
                        setEditingDoc({ ...editingDoc, closingTime: e.target.value })
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <p className="text-xs font-bold text-slate-500 mb-1.5">Working Days</p>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((day) => {
                      const on = editingDoc.workingDays.includes(day.id);
                      return (
                        <button
                          key={day.id}
                          type="button"
                          onClick={() =>
                            setEditingDoc({
                              ...editingDoc,
                              workingDays: on
                                ? editingDoc.workingDays.filter((d) => d !== day.id)
                                : [...editingDoc.workingDays, day.id].sort(),
                            })
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                            on
                              ? 'bg-teal-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-bold text-slate-500 mb-1.5">
                    Block Leave / Holiday Dates
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={newBlockedDate}
                      onChange={(e) => setNewBlockedDate(e.target.value)}
                      className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newBlockedDate && !editingDoc.blockedDates.includes(newBlockedDate)) {
                          setEditingDoc({
                            ...editingDoc,
                            blockedDates: [...editingDoc.blockedDates, newBlockedDate],
                          });
                          setNewBlockedDate('');
                        }
                      }}
                      className="px-3.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Block Date
                    </button>
                  </div>
                  {editingDoc.blockedDates.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {editingDoc.blockedDates.map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            setEditingDoc({
                              ...editingDoc,
                              blockedDates: editingDoc.blockedDates.filter((x) => x !== d),
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                        >
                          {d} ×
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingDoc(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: TEST CODES & REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-5">
          <form
            onSubmit={handleGenerateTestCode}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-sm"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Generate Unique Patient Test Code
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={repPatientName}
                onChange={(e) => setRepPatientName(e.target.value)}
                placeholder="Patient Full Name *"
                className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <input
                type="date"
                required
                value={repPatientDob}
                onChange={(e) => setRepPatientDob(e.target.value)}
                className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <input
                type="text"
                required
                value={repTestName}
                onChange={(e) => setRepTestName(e.target.value)}
                placeholder="Test Name (e.g. Thyroid Panel) *"
                className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <select
                value={repCategory}
                onChange={(e) => setRepCategory(e.target.value)}
                className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option>Blood Test</option>
                <option>Urine Test</option>
                <option>MRI</option>
                <option>CT Scan</option>
                <option>X-Ray</option>
                <option>ECG / Echo</option>
              </select>
              <select
                value={repStatus}
                onChange={(e) => setRepStatus(e.target.value as ReportStatus)}
                className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="not_ready">Not ready yet</option>
                <option value="in_progress">In progress</option>
                <option value="ready">Ready to download</option>
              </select>
              <input
                type="text"
                value={repExpected}
                onChange={(e) => setRepExpected(e.target.value)}
                placeholder="Expected time (e.g. Today, 6 PM)"
                className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
              >
                Generate Cryptographic Test Code
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {reports.map((rep) => (
              <div
                key={rep.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm"
              >
                <div>
                  <p className="font-mono text-sm font-extrabold text-teal-700 dark:text-teal-400">
                    {rep.testCode}
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                    {rep.testName} · <span className="font-normal">{rep.patientName}</span> (DOB:{' '}
                    {rep.patientDob})
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Category: {rep.testCategory}{' '}
                    {rep.reportFileName ? `· File: ${rep.reportFileName}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Status for ${rep.testCode}`}
                    value={rep.status}
                    onChange={(e) =>
                      void handleUpdateReportStatus(rep.id, e.target.value as ReportStatus)
                    }
                    className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                  >
                    <option value="not_ready">Not ready yet</option>
                    <option value="in_progress">In progress</option>
                    <option value="ready">Ready to download</option>
                  </select>

                  <label className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Report
                    <input
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp"
                      onChange={(e) => handleUploadReportFile(rep.id, e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: FACILITY DETAILS & PAYOUT BANK KYC */}
      {tab === 'facility' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveFacility}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm"
          >
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-teal-600" />
              Facility Public Details
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Facility Name</label>
                <input
                  type="text"
                  value={facName}
                  onChange={(e) => setFacName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Phone</label>
                <input
                  type="text"
                  value={facPhone}
                  onChange={(e) => setFacPhone(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Opening Hours</label>
                <input
                  type="text"
                  value={facHours}
                  onChange={(e) => setFacHours(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Address</label>
                <input
                  type="text"
                  value={facAddress}
                  onChange={(e) => setFacAddress(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-500 mb-1">About</label>
                <textarea
                  rows={2}
                  value={facAbout}
                  onChange={(e) => setFacAbout(e.target.value)}
                  className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="min-h-[44px] px-6 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold cursor-pointer"
              >
                Save Facility Details
              </button>
            </div>
          </form>

          {/* Payout Bank Account & Gateway KYC Section */}
          <form
            onSubmit={handleUpdatePayoutBank}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Landmark className="w-5 h-5 text-indigo-600" />
                Payout Bank Account &amp; Gateway KYC
              </h3>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize ${
                  kycStatus === 'active'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                }`}
              >
                KYC Status: {kycStatus}
              </span>
            </div>

            {provider.payoutAccount && (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-slate-500">Linked Account ID</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {provider.payoutAccount.linkedAccountId}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Masked Account</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {provider.payoutAccount.maskedAccountNumber}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">IFSC Code</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {provider.payoutAccount.ifscCode}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Masked PAN</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {provider.payoutAccount.maskedPan}
                  </p>
                </div>
              </div>
            )}

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Update payout bank account below if needed. Any change re-creates the gateway linked account and resets KYC status to <strong>pending</strong> until re-verified.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-500 mb-1">
                  Account Holder Name *
                </label>
                <input
                  type="text"
                  required
                  value={bankHolder}
                  onChange={(e) => setBankHolder(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">
                  New Bank Account Number *
                </label>
                <div className="relative">
                  <input
                    type={showBankAcct ? 'text' : 'password'}
                    required
                    inputMode="numeric"
                    value={bankAccountNo}
                    onChange={(e) => setBankAccountNo(e.target.value.replace(/\D/g, ''))}
                    placeholder="9–18 digits"
                    className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                  <button
                    type="button"
                    aria-label={showBankAcct ? 'Hide account number' : 'Show account number'}
                    onClick={() => setShowBankAcct((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showBankAcct ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">
                  Confirm Bank Account Number *
                </label>
                <input
                  type={showBankAcct ? 'text' : 'password'}
                  required
                  inputMode="numeric"
                  value={bankConfirmNo}
                  onChange={(e) => setBankConfirmNo(e.target.value.replace(/\D/g, ''))}
                  placeholder="Re-enter account number"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">IFSC Code *</label>
                <input
                  type="text"
                  required
                  maxLength={11}
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                  placeholder="HDFC0001234"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">PAN Number *</label>
                <input
                  type="text"
                  required
                  maxLength={10}
                  value={bankPan}
                  onChange={(e) => setBankPan(e.target.value.toUpperCase())}
                  placeholder="ABCDE1234F"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingBank}
                className="min-h-[44px] px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
              >
                {savingBank ? 'Submitting KYC...' : 'Update Payout Bank & Re-verify KYC'}
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedLetter && (
        <AppointmentLetterModal
          appointment={selectedLetter}
          onClose={() => setSelectedLetter(null)}
          canManagePaymentAndCancel={false}
        />
      )}
    </div>
  );
};
