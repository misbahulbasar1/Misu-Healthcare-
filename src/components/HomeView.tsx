import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Crosshair,
  Globe,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useMisu } from '../context/MisuContext';
import type {
  Doctor,
  LocationSelection,
  NearbyPlace,
  PlaceDiscoveryResponse,
  Provider,
} from '../types/misu';
import { getProviderStartingFee, haversineDistanceKm, rankProviders } from '../utils/slots';
import { formatLocationLabel } from '../utils/location';
import { apiRequest } from '../utils/api';
import { LocationPicker } from './LocationPicker';

interface HomeViewProps {
  selectedSpecializations: string[];
  maxFee: number;
  quotaExceeded?: boolean;
  onChangeFilters: (specs: string[], maxFee: number) => void;
  onOpenProvider: (provider: Provider, preselectedDoctor?: Doctor) => void;
}

const PROVIDER_TYPE_LABELS: Record<Provider['type'], string> = {
  hospital: 'Hospital',
  clinic: 'Clinic',
  individual: 'Individual Doctor',
};

function buildInviteUrl(place: NearbyPlace): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const params = new URLSearchParams({
    invite: place.name,
    placeId: place.placeId,
    lat: String(place.lat),
    lng: String(place.lng),
    address: place.address,
  });
  return `${origin}/?${params.toString()}`;
}

export const HomeView: React.FC<HomeViewProps> = ({
  selectedSpecializations,
  maxFee,
  quotaExceeded = false,
  onChangeFilters,
  onOpenProvider,
}) => {
  const { providers, settings, location, homeSortMode, setLocation, setHomeSortMode } = useMisu();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [pickerState, setPickerState] = useState<{
    open: boolean;
    action: 'search' | 'detect' | 'confirm_map';
  }>({ open: false, action: 'search' });
  const [showFilterSheet, setShowFilterSheet] = useState(false);

  // Live Google Places / OpenStreetMap Overpass facility discovery
  const [discovery, setDiscovery] = useState<PlaceDiscoveryResponse | null>(null);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [nearbyVisibleCount, setNearbyVisibleCount] = useState(12);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  // Local filter draft inside Flipkart/Amazon-style filter sheet
  const [draftSpecs, setDraftSpecs] = useState<string[]>(selectedSpecializations);
  const [draftMaxFee, setDraftMaxFee] = useState<number>(maxFee);

  const openFilterSheet = () => {
    setDraftSpecs(selectedSpecializations);
    setDraftMaxFee(maxFee);
    setShowFilterSheet(true);
  };

  useEffect(() => {
    const controller = new AbortController();
    setDiscoverLoading(true);
    setNearbyVisibleCount(12);

    apiRequest<PlaceDiscoveryResponse>(
      `/api/places/discover?lat=${encodeURIComponent(location.lat)}&lng=${encodeURIComponent(
        location.lng
      )}&radiusKm=10`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (!controller.signal.aborted && res.ok && res.data) {
          setDiscovery(res.data);
          if (res.data.quotaExceeded) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        }
      })
      .catch(() => {
        // Non-blocking fallback
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setDiscoverLoading(false);
        }
      });

    return () => controller.abort();
  }, [location.lat, location.lng]);

  const activeRankingMode =
    homeSortMode === 'near_me' ? 'distance_asc' : settings.rankingMode;

  // "On Misu" registered, approved & active-KYC providers (specialization + fee filters apply ONLY here)
  const onMisuProviders = useMemo(() => {
    const bookable = providers.filter(
      (p) =>
        p.status === 'approved' &&
        (!p.payoutAccount || p.payoutAccount.kycStatus === 'active')
    );
    const ranked = rankProviders(bookable, activeRankingMode, location.lat, location.lng);
    return ranked.filter((p) => {
      if (selectedSpecializations.length > 0) {
        const hasSpec = selectedSpecializations.some(
          (spec) =>
            p.specialties.includes(spec) || p.doctors.some((d) => d.specialization === spec)
        );
        if (!hasSpec) return false;
      }
      return getProviderStartingFee(p) <= maxFee;
    });
  }, [providers, activeRankingMode, location.lat, location.lng, selectedSpecializations, maxFee]);

  // Live preview count for Filter sheet before clicking Apply
  const draftResultCount = useMemo(() => {
    const bookable = providers.filter(
      (p) =>
        p.status === 'approved' &&
        (!p.payoutAccount || p.payoutAccount.kycStatus === 'active')
    );
    const ranked = rankProviders(bookable, activeRankingMode, location.lat, location.lng);
    return ranked.filter((p) => {
      if (draftSpecs.length > 0) {
        const hasSpec = draftSpecs.some(
          (spec) => p.specialties.includes(spec) || p.doctors.some((d) => d.specialization === spec)
        );
        if (!hasSpec) return false;
      }
      return getProviderStartingFee(p) <= draftMaxFee;
    }).length;
  }, [providers, activeRankingMode, location.lat, location.lng, draftSpecs, draftMaxFee]);

  const nearbyPlaces = useMemo(() => discovery?.nearby || [], [discovery]);

  // Live search suggestions across "On Misu" hospitals, clinics, doctors + "Nearby" real places
  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { onMisu: [], nearby: [] as NearbyPlace[] };

    const onMisu: {
      key: string;
      title: string;
      subtitle: string;
      provider: Provider;
      doctor?: Doctor;
    }[] = [];

    for (const p of providers) {
      if (p.status !== 'approved') continue;
      if (
        p.name.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        p.specialties.some((s) => s.toLowerCase().includes(q))
      ) {
        onMisu.push({
          key: `p_${p.id}`,
          title: p.name,
          subtitle: `${PROVIDER_TYPE_LABELS[p.type]} · ${p.area}, ${p.city}`,
          provider: p,
        });
      }
      for (const doc of p.doctors) {
        if (
          doc.name.toLowerCase().includes(q) ||
          doc.specialization.toLowerCase().includes(q)
        ) {
          onMisu.push({
            key: `d_${doc.id}`,
            title: doc.name,
            subtitle: `${doc.specialization} · ${p.name} · ₹${doc.fee}`,
            provider: p,
            doctor: doc,
          });
        }
      }
    }

    const nearbyMatches = nearbyPlaces
      .filter(
        (n) =>
          n.name.toLowerCase().includes(q) ||
          n.address.toLowerCase().includes(q) ||
          n.area.toLowerCase().includes(q) ||
          n.categoryLabel.toLowerCase().includes(q)
      )
      .slice(0, 10);

    return { onMisu: onMisu.slice(0, 6), nearby: nearbyMatches };
  }, [searchQuery, providers, nearbyPlaces]);

  const activeFilterCount = selectedSpecializations.length + (maxFee < 2000 ? 1 : 0);

  const locationSummary =
    location.displayName || formatLocationLabel(location.area, location.city, location.state);

  const handleConfirmLocation = (confirmed: LocationSelection) => {
    setLocation(confirmed, { recordRecent: true });
    if (confirmed.source === 'gps' || confirmed.source === 'search' || confirmed.source === 'pin') {
      setHomeSortMode('near_me');
    }
  };

  const handleInvitePlace = async (place: NearbyPlace) => {
    const inviteUrl = buildInviteUrl(place);
    try {
      await navigator.clipboard.writeText(
        `Join Misu Healthcare so patients near ${place.name} can book slots online: ${inviteUrl}`
      );
      setCopiedInviteId(place.placeId);
      window.setTimeout(() => setCopiedInviteId(null), 2600);
    } catch {
      setCopiedInviteId(place.placeId);
      window.setTimeout(() => setCopiedInviteId(null), 2600);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-10 space-y-6">
      {/* Top Location + Detect + Search + Filter Bar (Single location control; zero Discover Scope) */}
      <section className="bg-gradient-to-br from-teal-600 via-teal-600 to-sky-700 rounded-3xl p-5 sm:p-7 text-white shadow-lg shadow-teal-900/10 relative overflow-visible">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setPickerState({ open: true, action: 'search' })}
                className="inline-flex items-center gap-2.5 text-left group cursor-pointer"
              >
                <span className="w-9 h-9 rounded-2xl bg-white/15 backdrop-blur-sm flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4 text-amber-300" />
                </span>
                <div>
                  <div className="flex items-center gap-1.5 text-base sm:text-lg font-display font-bold flex-wrap">
                    <span>{locationSummary}</span>
                    {location.isApproximate && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-300 text-slate-950 text-[10px] font-extrabold uppercase tracking-wide">
                        Approximate
                      </span>
                    )}
                    <ChevronDown className="w-4 h-4 text-teal-100 group-hover:translate-y-0.5 transition-transform" />
                  </div>
                  <p className="text-xs text-teal-100/90">
                    {location.district}, {location.state}
                    {location.isApproximate ? ' · Tap to refine pin' : ' · Automatic radius discovery'}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPickerState({ open: true, action: 'detect' })}
                className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Crosshair className="w-3.5 h-3.5 text-amber-300" />
                Use my current location
              </button>
            </div>
          </div>

          {/* Search & Filter Row */}
          <div className="flex items-center gap-2.5 w-full lg:max-w-xl">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search hospitals, clinics, or doctors"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search hospital, clinic, or doctor name..."
                className="w-full h-12 pl-10 pr-4 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
              />

              {/* Live Search Suggestions Dropdown */}
              {searchFocused && searchQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-14 z-50 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {searchSuggestions.onMisu.length === 0 && searchSuggestions.nearby.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                      No hospital, clinic, or doctor matched &ldquo;{searchQuery}&rdquo;.
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                      {searchSuggestions.onMisu.map((item) => (
                        <li key={item.key}>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSearchQuery('');
                              setSearchFocused(false);
                              onOpenProvider(item.provider, item.doctor);
                            }}
                            className="w-full px-4 py-3 text-left hover:bg-teal-50/70 dark:hover:bg-slate-800 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                                {item.doctor ? (
                                  <Stethoscope className="w-4 h-4" />
                                ) : (
                                  <Building2 className="w-4 h-4" />
                                )}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                  {item.title}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                  {item.subtitle}
                                </div>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-[10px] font-bold shrink-0">
                              Book on Misu
                            </span>
                          </button>
                        </li>
                      ))}
                      {searchSuggestions.nearby.map((np) => (
                        <li key={np.placeId} className="px-4 py-3 bg-slate-50/60 dark:bg-slate-950/50 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {np.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {np.categoryLabel} · {np.distanceKm} km away · Not on Misu yet
                            </div>
                          </div>
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${np.lat},${np.lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onMouseDown={(e) => e.stopPropagation()}
                            className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-[11px] font-semibold shrink-0"
                          >
                            Directions
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={openFilterSheet}
              className="h-12 px-4 rounded-2xl bg-white/15 hover:bg-white/25 backdrop-blur-sm border border-white/25 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="w-5 h-5 rounded-full bg-amber-400 text-slate-950 text-[11px] font-bold flex items-center justify-center tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Interactive Specialty Quick-Filter Strip (applies to On Misu providers) */}
      <section aria-label="Specialty quick filters" className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
        <button
          type="button"
          onClick={() => onChangeFilters([], maxFee)}
          className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            selectedSpecializations.length === 0
              ? 'bg-teal-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-teal-300'
          }`}
        >
          All Specialties
        </button>
        {settings.specializations.slice(0, 10).map((spec) => {
          const active = selectedSpecializations.includes(spec);
          return (
            <button
              key={spec}
              type="button"
              onClick={() => {
                const next = active
                  ? selectedSpecializations.filter((s) => s !== spec)
                  : [...selectedSpecializations, spec];
                onChangeFilters(next, maxFee);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-teal-300'
              }`}
            >
              {spec}
            </button>
          );
        })}
      </section>

      {/* Automatic Radius Widening & Discovery Notice */}
      {(discoverLoading || discovery?.widened || discovery?.notice) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/60 text-xs text-sky-900 dark:text-sky-200">
          <div className="flex items-center gap-2">
            {discoverLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600 shrink-0" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            )}
            <span>
              {discoverLoading
                ? `Searching hospitals & clinics near ${locationSummary} (auto-widening if sparse)…`
                : discovery?.widened
                ? `Searching a wider area (expanded to ${discovery.widenedToKm} km so nearby facilities around ${locationSummary} always appear).`
                : discovery?.notice}
            </span>
          </div>
          {(discovery?.source === 'osm' || discovery?.source === 'directory') && discovery?.attribution && (
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {discovery.attribution}
            </span>
          )}
        </div>
      )}

      {/* SECTION 1: ON MISU (Bookable Verified Providers with Active Gateway KYC) */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                On Misu
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-xs font-bold inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Book on Misu
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {onMisuProviders.length} approved, KYC-active provider
              {onMisuProviders.length === 1 ? '' : 's'} · Sorted by{' '}
              {activeRankingMode === 'distance_asc'
                ? `distance from ${locationSummary}`
                : activeRankingMode === 'fee_asc'
                ? 'lowest starting fee'
                : 'most completed bookings'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setHomeSortMode('recommended')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  homeSortMode === 'recommended'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Recommended
              </button>
              <button
                type="button"
                onClick={() => setHomeSortMode('near_me')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  homeSortMode === 'near_me'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Navigation className="w-3 h-3" />
                Near me
              </button>
            </div>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => onChangeFilters([], 2000)}
                className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Clear active filters
              </button>
            )}
          </div>
        </div>

        {onMisuProviders.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center mx-auto mb-3">
              <Building2 className="w-6 h-6" />
            </div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {activeFilterCount > 0
                ? 'No On Misu providers match your active specialization or fee filter'
                : 'No registered “On Misu” providers live in this view yet'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              {activeFilterCount > 0
                ? 'Clear your filters to view bookable providers, or browse real hospitals & clinics discovered below under “Nearby”.'
                : 'Approved hospitals and clinics with active payout KYC will appear here for instant booking. Browse real hospitals, clinics & medical colleges below under Nearby.'}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => onChangeFilters([], 2000)}
                className="mt-4 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {onMisuProviders.map((provider) => {
              const distanceKm = haversineDistanceKm(
                location.lat,
                location.lng,
                provider.lat,
                provider.lng
              );
              const startingFee = getProviderStartingFee(provider);

              return (
                <motion.article
                  key={provider.id}
                  whileHover={{ y: -3 }}
                  transition={{ duration: 0.16 }}
                  className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-sm hover:shadow-xl hover:shadow-slate-200/60 dark:hover:shadow-none transition-shadow flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProvider(provider)}
                    className="text-left flex-1 flex flex-col cursor-pointer group"
                  >
                    <div className="relative h-48 bg-gradient-to-br from-teal-50 to-sky-100 dark:from-slate-800 dark:to-slate-800 overflow-hidden">
                      <img
                        src={provider.photoUrl}
                        alt={provider.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />
                      <div className="absolute top-3 left-3">
                        <span className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[10px] font-bold uppercase tracking-wide shadow">
                          Book on Misu
                        </span>
                      </div>
                      <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2 text-white">
                        <span className="text-xs font-semibold tracking-wide">
                          {PROVIDER_TYPE_LABELS[provider.type]} · {distanceKm} km away
                        </span>
                        <span className="text-xs font-mono tabular-nums font-semibold">
                          From ₹{startingFee}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-400 transition-colors leading-snug">
                          {provider.name}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {provider.area}, {provider.city} · {provider.doctors.length} doctor
                          {provider.doctors.length === 1 ? '' : 's'}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 line-clamp-2 leading-relaxed">
                          {provider.specialties.join(' · ')}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          {provider.completedBookings.toLocaleString('en-IN')} completed bookings
                        </span>
                        <span className="font-semibold text-teal-600 dark:text-teal-400">
                          View doctors &amp; slots →
                        </span>
                      </div>
                    </div>
                  </button>
                </motion.article>
              );
            })}
          </div>
        )}
      </div>

      {/* SECTION 2: NEARBY (Live Real Hospitals, Clinics, Nursing Homes & Medical Colleges NOT on Misu yet) */}
      <section className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Nearby Hospitals, Clinics &amp; Medical Colleges
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold">
                Not on Misu yet
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Showing {Math.min(nearbyVisibleCount, nearbyPlaces.length)} of {nearbyPlaces.length} hospitals near{' '}
              {locationSummary} (radius {discovery?.widenedToKm || 10} km, sorted by distance). Online slot booking requires the hospital to join &amp; verify on Misu.
            </p>
          </div>

          {discovery?.attribution && (
            <span className="text-[11px] font-medium text-slate-400">
              Source: {discovery.attribution}
            </span>
          )}
        </div>

        {discoverLoading && nearbyPlaces.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-44 rounded-3xl bg-slate-100 dark:bg-slate-800/60 animate-pulse border border-slate-200 dark:border-slate-800"
              />
            ))}
          </div>
        ) : nearbyPlaces.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No additional external hospitals or clinics were returned around {locationSummary}. Try searching another town or city above.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {nearbyPlaces.slice(0, nearbyVisibleCount).map((place) => (
                <article
                  key={place.placeId}
                  className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold">
                        {place.categoryLabel}
                      </span>
                      <span className="font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                        {place.distanceKm} km away
                      </span>
                    </div>

                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug">
                      {place.name}
                    </h3>

                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {place.address}
                    </p>

                    <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                      <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                        Not on Misu yet
                      </span>
                      {place.website && (
                        <a
                          href={place.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                        >
                          <Globe className="w-3 h-3" />
                          Website
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Call, Get directions & Invite (Strictly NO Book button) */}
                  <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      {place.phone && (
                        <a
                          href={`tel:${place.phone.replace(/\s+/g, '')}`}
                          className="flex-1 py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          Call
                        </a>
                      )}
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 py-2 px-3 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        Get directions
                      </a>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleInvitePlace(place)}
                      className="w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-teal-400 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {copiedInviteId === place.placeId ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Invite link copied!
                        </>
                      ) : (
                        <>
                          <Share2 className="w-3.5 h-3.5 text-teal-600" />
                          Invite this hospital to join Misu
                        </>
                      )}
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {nearbyPlaces.length > nearbyVisibleCount && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setNearbyVisibleCount((c) => c + 18)}
                  className="px-6 py-2.5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-500 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  Load more ({nearbyPlaces.length - nearbyVisibleCount} remaining)
                </button>
                <button
                  type="button"
                  onClick={() => setNearbyVisibleCount(nearbyPlaces.length)}
                  className="px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white cursor-pointer"
                >
                  Show all ({nearbyPlaces.length})
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* ONE Shared LocationPicker Component (Search, Detect GPS, Confirm on Map, Saved Home/Work, Recent Searches) */}
      <LocationPicker
        mode="discover"
        variant="modal"
        isOpen={pickerState.open}
        onClose={() => setPickerState((prev) => ({ ...prev, open: false }))}
        initialAction={pickerState.action}
        value={location}
        forceOsmFallback={quotaExceeded}
        onConfirm={handleConfirmLocation}
      />

      {/* Flipkart/Amazon-Style Filter Bottom Sheet / Panel (applies to On Misu providers) */}
      <AnimatePresence>
        {showFilterSheet && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[85vh]"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    Filter On Misu Providers
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {draftResultCount} matching bookable provider{draftResultCount === 1 ? '' : 's'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close filters"
                  onClick={() => setShowFilterSheet(false)}
                  className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-6">
                {/* Fee Range Slider */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      htmlFor="fee-slider"
                      className="text-sm font-bold text-slate-900 dark:text-white"
                    >
                      Maximum Consultation Fee
                    </label>
                    <span className="font-mono text-sm font-bold text-teal-700 dark:text-teal-300 tabular-nums">
                      Up to ₹{draftMaxFee}
                    </span>
                  </div>
                  <input
                    id="fee-slider"
                    type="range"
                    min={200}
                    max={2000}
                    step={50}
                    value={draftMaxFee}
                    onChange={(e) => setDraftMaxFee(Number(e.target.value))}
                    className="w-full accent-teal-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400 font-mono mt-1">
                    <span>₹200</span>
                    <span>₹1,000</span>
                    <span>₹2,000+</span>
                  </div>
                </div>

                {/* Specialization Multi-Select */}
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                    Specialization ({draftSpecs.length} selected)
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {settings.specializations.map((spec) => {
                      const checked = draftSpecs.includes(spec);
                      return (
                        <button
                          key={spec}
                          type="button"
                          onClick={() =>
                            setDraftSpecs((prev) =>
                              checked ? prev.filter((s) => s !== spec) : [...prev, spec]
                            )
                          }
                          className={`px-3 py-2.5 rounded-xl text-xs font-semibold text-left border transition-colors cursor-pointer truncate ${
                            checked
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                          }`}
                        >
                          {spec}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setDraftSpecs([]);
                    setDraftMaxFee(2000);
                  }}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeFilters(draftSpecs, draftMaxFee);
                    setShowFilterSheet(false);
                  }}
                  className="px-6 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-sm cursor-pointer tabular-nums"
                >
                  Apply ({draftResultCount})
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
