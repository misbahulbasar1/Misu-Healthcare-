import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Building2,
  CheckCircle2,
  ExternalLink,
  Flag,
  MapPin,
  Navigation,
  Phone,
  Search,
  ShieldAlert,
  Stethoscope,
  UserPlus,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';
import type {
  DirectoryCoverageReport,
  DirectoryDoctor,
  DirectoryFacility,
} from '../types/misu';
import type { ProviderRegistrationPrefill } from './ProviderRegistrationView';

interface DakshinDinajpurDirectoryViewProps {
  onBack: () => void;
  onClaimProfile: (prefill: ProviderRegistrationPrefill) => void;
}

interface DirectoryApiResponse {
  facilities: DirectoryFacility[];
  doctors: DirectoryDoctor[];
  coverage: DirectoryCoverageReport;
}

type DirectoryTab = 'facilities' | 'doctors' | 'coverage';
type FacilityTypeFilter = 'all' | 'govt' | 'private';

const GOVT_FACILITY_TYPES = new Set([
  'District Hospital',
  'Sub-Divisional Hospital',
  'Rural Hospital',
  'BPHC / CHC',
  'PHC',
]);

export const DakshinDinajpurDirectoryView: React.FC<DakshinDinajpurDirectoryViewProps> = ({
  onBack,
  onClaimProfile,
}) => {
  const { user, apiFetch } = useMisu();

  const [facilities, setFacilities] = useState<DirectoryFacility[]>([]);
  const [doctors, setDoctors] = useState<DirectoryDoctor[]>([]);
  const [coverage, setCoverage] = useState<DirectoryCoverageReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionBanner, setActionBanner] = useState('');

  const [activeTab, setActiveTab] = useState<DirectoryTab>('facilities');
  const [subdivisionFilter, setSubdivisionFilter] = useState<'all' | 'Balurghat' | 'Gangarampur'>(
    'all'
  );
  const [blockFilter, setBlockFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<FacilityTypeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Inline correction/removal state
  const [correctionTarget, setCorrectionTarget] = useState<{
    targetType: 'facility' | 'doctor';
    targetId: string;
    targetName: string;
  } | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionEmail, setCorrectionEmail] = useState(user?.email || '');
  const [correctionSubmitting, setCorrectionSubmitting] = useState(false);
  const [correctionError, setCorrectionError] = useState('');

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<DirectoryApiResponse>('/api/directory/dakshin-dinajpur');
      setFacilities(data.facilities || []);
      setDoctors(data.doctors || []);
      setCoverage(data.coverage || null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load the Dakshin Dinajpur public health directory.'
      );
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const facilityMap = useMemo(() => {
    const map = new Map<string, DirectoryFacility>();
    for (const f of facilities) {
      map.set(f.id, f);
    }
    return map;
  }, [facilities]);

  const availableBlocks = useMemo(() => {
    const blocks = coverage?.blocks || [];
    if (subdivisionFilter === 'all') return blocks;
    return blocks.filter((b) => b.subdivision === subdivisionFilter);
  }, [coverage, subdivisionFilter]);

  useEffect(() => {
    if (blockFilter !== 'all' && !availableBlocks.some((b) => b.blockOrTown === blockFilter)) {
      setBlockFilter('all');
    }
  }, [availableBlocks, blockFilter]);

  const filteredFacilities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return facilities.filter((f) => {
      if (subdivisionFilter !== 'all' && f.subdivision !== subdivisionFilter) return false;
      if (blockFilter !== 'all' && f.blockOrTown !== blockFilter) return false;
      if (typeFilter === 'govt' && !GOVT_FACILITY_TYPES.has(f.type)) return false;
      if (typeFilter === 'private' && GOVT_FACILITY_TYPES.has(f.type)) return false;
      if (q) {
        const hay = `${f.name} ${f.type} ${f.fullAddress} ${f.blockOrTown} ${f.subdivision}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [facilities, subdivisionFilter, blockFilter, typeFilter, searchQuery]);

  const filteredDoctors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return doctors.filter((doc) => {
      const parentFac = facilityMap.get(doc.facilityId);
      if (subdivisionFilter !== 'all') {
        const docSub = parentFac?.subdivision;
        if (docSub && docSub !== subdivisionFilter) return false;
      }
      if (blockFilter !== 'all' && doc.blockOrTown !== blockFilter) return false;
      if (q) {
        const hay = `${doc.name} ${doc.department} ${doc.facilityName} ${doc.blockOrTown} ${doc.qualification || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [doctors, facilityMap, subdivisionFilter, blockFilter, searchQuery]);

  const openCorrectionForm = (
    targetType: 'facility' | 'doctor',
    targetId: string,
    targetName: string
  ) => {
    setCorrectionTarget({ targetType, targetId, targetName });
    setCorrectionReason('');
    setCorrectionError('');
    setCorrectionEmail((prev) => prev || user?.email || '');
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionTarget) return;
    if (correctionReason.trim().length < 4) {
      setCorrectionError('Please describe the correction or removal request (at least 4 characters).');
      return;
    }
    setCorrectionSubmitting(true);
    setCorrectionError('');
    try {
      const res = await apiFetch<{ removed: boolean; message: string }>(
        '/api/directory/correction-request',
        {
          method: 'POST',
          body: JSON.stringify({
            targetType: correctionTarget.targetType,
            targetId: correctionTarget.targetId,
            reason: correctionReason.trim(),
            contactEmail: correctionEmail.trim() || undefined,
          }),
        }
      );
      setActionBanner(
        res.message || `"${correctionTarget.targetName}" has been removed promptly on request.`
      );
      setCorrectionTarget(null);
      setCorrectionReason('');
      await loadDirectory();
    } catch (err) {
      setCorrectionError(
        err instanceof Error ? err.message : 'Unable to submit correction/removal request.'
      );
    } finally {
      setCorrectionSubmitting(false);
    }
  };

  const renderCorrectionForm = (targetType: 'facility' | 'doctor', targetId: string) => {
    if (
      !correctionTarget ||
      correctionTarget.targetType !== targetType ||
      correctionTarget.targetId !== targetId
    ) {
      return null;
    }
    return (
      <form
        onSubmit={(e) => void handleSubmitCorrection(e)}
        className="mt-3 p-3.5 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
            Request correction or immediate removal
          </p>
          <button
            type="button"
            onClick={() => setCorrectionTarget(null)}
            className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 underline cursor-pointer"
          >
            Cancel
          </button>
        </div>
        <input
          type="text"
          value={correctionReason}
          onChange={(e) => setCorrectionReason(e.target.value)}
          placeholder="Reason (e.g., outdated unit name, remove listing)"
          className="w-full px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
        />
        <input
          type="email"
          value={correctionEmail}
          onChange={(e) => setCorrectionEmail(e.target.value)}
          placeholder="Optional contact email"
          className="w-full px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
        />
        {correctionError && (
          <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">{correctionError}</p>
        )}
        <div className="flex items-center justify-end gap-2">
          <button
            type="submit"
            disabled={correctionSubmitting}
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
          >
            {correctionSubmitting ? 'Submitting...' : 'Submit removal request'}
          </button>
        </div>
      </form>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-12 space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200 hover:text-teal-600 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to More
        </button>

        <span className="px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold">
          Informational Directory Only · Not Verified by Misu
        </span>
      </div>

      {/* Header Card */}
      <section className="rounded-3xl bg-gradient-to-br from-teal-700 via-sky-700 to-indigo-700 text-white p-6 shadow-md space-y-2">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-100">
              West Bengal Public Health Directory · Pilot District
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold mt-1">
              Dakshin Dinajpur Public Health Directory
            </h1>
            <p className="text-sm text-sky-50/95 mt-1.5 max-w-2xl leading-relaxed">
              Compiled strictly from official government sources (WB Dept. of Health &amp; Family
              Welfare, National Health Mission, Dakshin Dinajpur District Portal) and OpenStreetMap.
              These listings are informational only and cannot be booked until a facility or doctor
              registers and passes Super Admin verification.
            </p>
          </div>
          {coverage && (
            <div className="grid grid-cols-2 gap-2.5 shrink-0">
              <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-xs">
                <p className="text-[11px] text-teal-100 font-semibold">Public Facilities</p>
                <p className="text-2xl font-extrabold">{coverage.totalFacilities}</p>
              </div>
              <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-xs">
                <p className="text-[11px] text-teal-100 font-semibold">Public Roster Entries</p>
                <p className="text-2xl font-extrabold">{coverage.totalPublicDoctors}</p>
              </div>
            </div>
          )}
        </div>
      </section>

      {actionBanner && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-sm flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="font-medium">{actionBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner('')}
            className="text-xs font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-sm flex items-center gap-2.5">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabs + Filters */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setActiveTab('facilities')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'facilities'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <Building2 className="w-4 h-4" />
              Facilities ({filteredFacilities.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('doctors')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'doctors'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <Stethoscope className="w-4 h-4" />
              Public-Source Doctors ({filteredDoctors.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('coverage')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'coverage'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              Coverage Report ({coverage?.blocks.length || 11} Blocks)
            </button>
          </div>
        </div>

        {activeTab !== 'coverage' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search hospital, block, dept..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
              />
            </div>

            <select
              value={subdivisionFilter}
              onChange={(e) =>
                setSubdivisionFilter(e.target.value as 'all' | 'Balurghat' | 'Gangarampur')
              }
              aria-label="Filter by subdivision"
              className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
            >
              <option value="all">All Subdivisions (Balurghat &amp; Gangarampur)</option>
              <option value="Balurghat">Balurghat Subdivision</option>
              <option value="Gangarampur">Gangarampur Subdivision</option>
            </select>

            <select
              value={blockFilter}
              onChange={(e) => setBlockFilter(e.target.value)}
              aria-label="Filter by block or municipality"
              className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
            >
              <option value="all">All {availableBlocks.length} Blocks &amp; Municipalities</option>
              {availableBlocks.map((b) => (
                <option key={b.blockOrTown} value={b.blockOrTown}>
                  {b.blockOrTown} ({b.subdivision})
                </option>
              ))}
            </select>

            {activeTab === 'facilities' ? (
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as FacilityTypeFilter)}
                aria-label="Filter by facility type"
                className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
              >
                <option value="all">All Facility Types</option>
                <option value="govt">Government Hospitals &amp; PHCs</option>
                <option value="private">Private / Nursing / Diagnostic</option>
              </select>
            ) : (
              <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Public roster only · No fees/slots shown
              </div>
            )}
          </div>
        )}
      </section>

      {loading ? (
        <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
          Loading Dakshin Dinajpur public health directory...
        </div>
      ) : null}

      {/* TAB 1: FACILITIES */}
      {!loading && activeTab === 'facilities' && (
        <section className="space-y-4">
          {filteredFacilities.length === 0 ? (
            <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
              No facilities match your current block or search filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredFacilities.map((fac) => (
                <article
                  key={fac.id}
                  className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold">
                        {fac.type}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold">
                        {fac.status === 'on_misu' ? 'On Misu' : 'Not on Misu yet'}
                      </span>
                    </div>

                    <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                      {fac.name}
                    </h2>

                    <div className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          {fac.blockOrTown} · {fac.subdivision} Subdivision
                        </p>
                        <p className="mt-0.5">{fac.fullAddress}</p>
                      </div>
                    </div>

                    {fac.phone && (
                      <p className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>Official contact: {fac.phone}</span>
                      </p>
                    )}

                    <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 space-y-1 border-t border-slate-100 dark:border-slate-800">
                      <p className="flex items-center gap-1.5 flex-wrap">
                        <span>Source:</span>
                        <a
                          href={fac.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-teal-700 dark:text-teal-400 font-semibold hover:underline inline-flex items-center gap-1"
                        >
                          {fac.sourceName}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </p>
                      <p>Last verified: {fac.lastVerifiedDate}</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${fac.lat},${fac.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-w-[120px] py-2 px-3 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        Directions
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          onClaimProfile({
                            name: fac.name,
                            address: fac.fullAddress,
                            lat: fac.lat,
                            lng: fac.lng,
                            area: fac.blockOrTown,
                            city: fac.subdivision,
                            district: 'Dakshin Dinajpur',
                            state: 'West Bengal',
                          })
                        }
                        className="flex-1 min-w-[160px] py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Claim / Register this facility
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => openCorrectionForm('facility', fac.id, fac.name)}
                      className="w-full py-1.5 px-3 rounded-xl text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 hover:bg-rose-50/60 dark:hover:bg-rose-950/30 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Flag className="w-3 h-3" />
                      Request correction or removal
                    </button>

                    {renderCorrectionForm('facility', fac.id)}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: PUBLIC-SOURCE DOCTORS */}
      {!loading && activeTab === 'doctors' && (
        <section className="space-y-4">
          <div
            role="note"
            className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100 text-xs sm:text-sm flex items-start gap-3"
          >
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Information from public sources. Not verified by Misu.
              </p>
              <p className="mt-0.5 text-amber-800 dark:text-amber-200">
                Public-source doctor and duty-unit listings never show invented consultation fees,
                slots, timings, personal phones, photos, or ratings, and cannot be booked until
                the doctor registers with document verification and receives Super Admin approval.
              </p>
            </div>
          </div>

          {filteredDoctors.length === 0 ? (
            <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
              No public-source doctor entries match the current filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredDoctors.map((doc) => {
                const parentFac = facilityMap.get(doc.facilityId);
                return (
                  <article
                    key={doc.id}
                    className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <span className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 text-[11px] font-bold">
                          {doc.department}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold">
                          {doc.status === 'claimed' ? 'Claimed' : 'Not on Misu yet'}
                        </span>
                      </div>

                      <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                        {doc.name}
                      </h2>

                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Facility: {doc.facilityName} ({doc.blockOrTown})
                      </p>

                      {doc.qualification && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Qualification: {doc.qualification}
                        </p>
                      )}

                      <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 rounded-xl">
                        Information from public sources. Not verified by Misu.
                      </p>

                      <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 space-y-1 border-t border-slate-100 dark:border-slate-800">
                        <p className="flex items-center gap-1.5 flex-wrap">
                          <span>Source:</span>
                          <a
                            href={doc.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-teal-700 dark:text-teal-400 font-semibold hover:underline inline-flex items-center gap-1"
                          >
                            {doc.sourceName}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </p>
                        <p>Verified date: {doc.verifiedDate}</p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          onClaimProfile({
                            name: doc.facilityName,
                            address: parentFac?.fullAddress || `${doc.blockOrTown}, Dakshin Dinajpur`,
                            lat: parentFac?.lat ?? 25.2216,
                            lng: parentFac?.lng ?? 88.7783,
                            specialization: doc.department,
                            area: doc.blockOrTown,
                            city: parentFac?.subdivision || 'Balurghat',
                            district: 'Dakshin Dinajpur',
                            state: 'West Bengal',
                          })
                        }
                        className="w-full py-2.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Claim this profile
                      </button>

                      <button
                        type="button"
                        onClick={() => openCorrectionForm('doctor', doc.id, doc.name)}
                        className="w-full py-1.5 px-3 rounded-xl text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 hover:bg-rose-50/60 dark:hover:bg-rose-950/30 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Flag className="w-3 h-3" />
                        Request correction or removal
                      </button>

                      {renderCorrectionForm('doctor', doc.id)}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: COVERAGE REPORT */}
      {!loading && activeTab === 'coverage' && coverage && (
        <section className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-extrabold text-slate-900 dark:text-white">
                  District Coverage Report ({coverage.district}, {coverage.state})
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed max-w-3xl">
                  {coverage.completenessNote}
                </p>
              </div>
            </div>

            {coverage.lowCoverageBlocks.length > 0 && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-100 space-y-1">
                <p className="font-bold">Blocks with low public-source facility counts:</p>
                <p>{coverage.lowCoverageBlocks.join(' · ')}</p>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {Object.entries(coverage.byType).map(([kind, count]) => (
                <div
                  key={kind}
                  className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                >
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {kind}
                  </p>
                  <p className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {count}
                  </p>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-bold">Block / Municipality</th>
                    <th className="px-4 py-3 font-bold">Subdivision</th>
                    <th className="px-4 py-3 font-bold">Listed</th>
                    <th className="px-4 py-3 font-bold">Breakdown</th>
                    <th className="px-4 py-3 font-bold">Coverage Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {coverage.blocks.map((b) => (
                    <tr key={b.blockOrTown} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                        {b.blockOrTown}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {b.subdivision}
                      </td>
                      <td className="px-4 py-3 font-extrabold text-teal-700 dark:text-teal-400">
                        {b.totalFacilities}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {Object.entries(b.byType)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(', ') || 'None'}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                        {b.coverageNote}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Mandatory Attribution Footer */}
      <footer className="text-center text-xs text-slate-500 dark:text-slate-400 pt-2">
        {coverage?.attribution ||
          'Sources: WB Health, Dakshin Dinajpur District Portal, NHM, © OpenStreetMap contributors'}
      </footer>
    </div>
  );
};
