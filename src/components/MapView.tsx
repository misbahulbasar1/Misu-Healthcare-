import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdvancedMarker, Map as GoogleMap, useMap } from '@vis.gl/react-google-maps';
import L from 'leaflet';
import {
  Building2,
  Check,
  Crosshair,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Search,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';
import type {
  Doctor,
  LocationSelection,
  NearbyPlace,
  PlaceDiscoveryResponse,
  Provider,
  ViewportBounds,
} from '../types/misu';
import { formatLocationLabel } from '../utils/location';
import { getProviderStartingFee, haversineDistanceKm } from '../utils/slots';
import { apiRequest } from '../utils/api';
import { LocationPicker } from './LocationPicker';

interface MapViewProps {
  selectedSpecializations: string[];
  maxFee: number;
  quotaExceeded: boolean;
  onChangeFilters: (specs: string[], maxFee: number) => void;
  onOpenProvider: (provider: Provider) => void;
  onBookProvider: (provider: Provider, doctor: Doctor) => void;
}

type UnifiedMapPin =
  | {
      kind: 'on_misu';
      id: string;
      name: string;
      lat: number;
      lng: number;
      distanceKm: number;
      provider: Provider;
    }
  | {
      kind: 'nearby';
      id: string;
      name: string;
      lat: number;
      lng: number;
      distanceKm: number;
      place: NearbyPlace;
    };

function getFeeRangeText(p: Provider): string {
  if (!p.doctors.length) return 'N/A';
  const fees = p.doctors.map((d) => d.fee);
  const min = Math.min(...fees);
  const max = Math.max(...fees);
  return min === max ? `₹${min}` : `₹${min} – ₹${max}`;
}

interface ClusterBucket {
  id: string;
  lat: number;
  lng: number;
  pins: UnifiedMapPin[];
  hasOnMisu: boolean;
}

function buildUnifiedClusters(items: UnifiedMapPin[], zoom: number): ClusterBucket[] {
  if (zoom >= 13) {
    return items.map((p) => ({
      id: p.id,
      lat: p.lat,
      lng: p.lng,
      pins: [p],
      hasOnMisu: p.kind === 'on_misu',
    }));
  }
  const cellSize = zoom <= 8 ? 0.45 : zoom <= 10 ? 0.14 : 0.045;
  const buckets: Record<string, ClusterBucket> = {};
  for (const pin of items) {
    const key = `${Math.floor(pin.lat / cellSize)}_${Math.floor(pin.lng / cellSize)}`;
    if (!buckets[key]) {
      buckets[key] = {
        id: `cl_${key}`,
        lat: pin.lat,
        lng: pin.lng,
        pins: [],
        hasOnMisu: false,
      };
    }
    buckets[key].pins.push(pin);
    if (pin.kind === 'on_misu') buckets[key].hasOnMisu = true;
  }
  return Object.values(buckets).map((b) => ({
    ...b,
    lat: b.pins.reduce((s, p) => s + p.lat, 0) / b.pins.length,
    lng: b.pins.reduce((s, p) => s + p.lng, 0) / b.pins.length,
  }));
}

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

// Imperatively syncs Google Map camera to viewport bounds (for city searches) or center+zoom (for areas/pins)
const GoogleMapCameraSync: React.FC<{
  center: { lat: number; lng: number };
  zoom: number;
  viewportBounds?: ViewportBounds;
  cameraSyncTick: number;
  onViewportChanged: (center: { lat: number; lng: number }, zoom: number) => void;
}> = ({ center, zoom, viewportBounds, cameraSyncTick, onViewportChanged }) => {
  const map = useMap();
  const onViewportRef = useRef(onViewportChanged);
  useEffect(() => {
    onViewportRef.current = onViewportChanged;
  }, [onViewportChanged]);

  useEffect(() => {
    if (!map) return;
    if (viewportBounds) {
      map.fitBounds({
        north: viewportBounds.north,
        south: viewportBounds.south,
        east: viewportBounds.east,
        west: viewportBounds.west,
      });
    } else {
      map.panTo(center);
      map.setZoom(zoom);
    }
  }, [map, center.lat, center.lng, zoom, viewportBounds, cameraSyncTick]);

  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('idle', () => {
      const c = map.getCenter();
      const z = map.getZoom();
      if (c && typeof z === 'number') {
        onViewportRef.current({ lat: c.lat(), lng: c.lng() }, z);
      }
    });
    return () => {
      listener.remove();
    };
  }, [map]);

  return null;
};

// OpenStreetMap + Leaflet Fallback Map supporting clustering + viewport sync
const LeafletFallbackMap: React.FC<{
  center: { lat: number; lng: number };
  zoom: number;
  viewportBounds?: ViewportBounds;
  cameraSyncTick: number;
  userCoords: { lat: number; lng: number };
  pins: UnifiedMapPin[];
  selectedPinId: string | null;
  onSelectPin: (pin: UnifiedMapPin) => void;
  onViewportChanged: (center: { lat: number; lng: number }, zoom: number) => void;
}> = ({
  center,
  zoom,
  viewportBounds,
  cameraSyncTick,
  userCoords,
  pins,
  selectedPinId,
  onSelectPin,
  onViewportChanged,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [leafletZoom, setLeafletZoom] = useState(zoom);
  const onSelectRef = useRef(onSelectPin);
  const onViewportRef = useRef(onViewportChanged);

  useEffect(() => {
    onSelectRef.current = onSelectPin;
    onViewportRef.current = onViewportChanged;
  }, [onSelectPin, onViewportChanged]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { zoomControl: true }).setView(
      [center.lat, center.lng],
      zoom
    );
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on('moveend', () => {
      if (!map.getContainer()?.isConnected) return;
      const c = map.getCenter();
      const z = map.getZoom();
      setLeafletZoom(z);
      onViewportRef.current({ lat: c.lat, lng: c.lng }, z);
    });

    return () => {
      mapRef.current = null;
      layerGroupRef.current = null;
      try {
        map.remove();
      } catch {
        // Ignore duplicate teardown
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getContainer()?.isConnected) return;
    if (viewportBounds) {
      try {
        map.fitBounds(
          [
            [viewportBounds.south, viewportBounds.west],
            [viewportBounds.north, viewportBounds.east],
          ],
          { animate: false }
        );
      } catch {
        map.setView([center.lat, center.lng], zoom, { animate: false });
      }
    } else {
      map.setView([center.lat, center.lng], zoom, { animate: false });
    }
  }, [center.lat, center.lng, zoom, viewportBounds, cameraSyncTick]);

  useEffect(() => {
    const group = layerGroupRef.current;
    const map = mapRef.current;
    if (!group || !map || !map.getContainer()?.isConnected) return;
    group.clearLayers();

    // User location pin
    const userIcon = L.divIcon({
      className: 'misu-user-pin',
      html: `<div style="width:18px;height:18px;border-radius:9999px;background:#4F46E5;border:3px solid #FFFFFF;box-shadow:0 2px 8px rgba(79,70,229,0.55);"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    L.marker([userCoords.lat, userCoords.lng], { icon: userIcon })
      .bindTooltip('Selected location')
      .addTo(group);

    const clusters = buildUnifiedClusters(pins, leafletZoom);
    for (const cluster of clusters) {
      if (cluster.pins.length > 1) {
        const bg = cluster.hasOnMisu ? '#0D9488' : '#D97706';
        const cIcon = L.divIcon({
          className: 'misu-cluster-pin',
          html: `<div style="width:36px;height:36px;border-radius:9999px;background:${bg};color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 4px 10px rgba(15,23,42,0.3);">${cluster.pins.length}</div>`,
          iconSize: [36, 36],
          iconAnchor: [18, 18],
        });
        L.marker([cluster.lat, cluster.lng], { icon: cIcon })
          .on('click', () => {
            map.setView([cluster.lat, cluster.lng], Math.min(15, map.getZoom() + 2));
          })
          .addTo(group);
        continue;
      }

      const pin = cluster.pins[0];
      const isSelected = pin.id === selectedPinId;
      const isOnMisu = pin.kind === 'on_misu';
      const hex = isOnMisu ? '#0D9488' : '#D97706';
      const short = isOnMisu ? 'M' : '+';
      const sz = isSelected ? 38 : 30;
      const icon = L.divIcon({
        className: 'misu-prov-pin',
        html: `<div style="width:${sz}px;height:${sz}px;border-radius:12px;background:${hex};color:#fff;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.28);cursor:pointer;">${short}</div>`,
        iconSize: [sz, sz],
        iconAnchor: [sz / 2, sz / 2],
      });
      L.marker([pin.lat, pin.lng], { icon })
        .on('click', () => onSelectRef.current(pin))
        .addTo(group);
    }
  }, [pins, selectedPinId, leafletZoom, userCoords.lat, userCoords.lng]);

  return (
    <div
      ref={containerRef}
      data-testid="leaflet-map-container"
      className="w-full h-[500px] lg:h-[600px] z-0"
    />
  );
};

export const MapView: React.FC<MapViewProps> = ({
  selectedSpecializations,
  maxFee,
  quotaExceeded,
  onChangeFilters,
  onOpenProvider,
  onBookProvider,
}) => {
  const { providers, settings, location, setLocation } = useMisu();
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  const [useOsmFallback, setUseOsmFallback] = useState<boolean>(!apiKey || quotaExceeded);
  const [cameraCenter, setCameraCenter] = useState({ lat: location.lat, lng: location.lng });
  const [cameraZoom, setCameraZoom] = useState<number>(13);
  const [activeViewport, setActiveViewport] = useState<ViewportBounds | undefined>(
    location.viewportBounds
  );
  const [cameraSyncTick, setCameraSyncTick] = useState(0);

  const [searchCenter, setSearchCenter] = useState({ lat: location.lat, lng: location.lng });
  const [viewportCenter, setViewportCenter] = useState({ lat: location.lat, lng: location.lng });
  const [discovery, setDiscovery] = useState<PlaceDiscoveryResponse | null>(null);
  const [discoverLoading, setDiscoverLoading] = useState(false);

  const [selectedPin, setSelectedPin] = useState<UnifiedMapPin | null>(null);
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [visibleCount, setVisibleCount] = useState(18);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [pickerState, setPickerState] = useState<{
    open: boolean;
    action: 'search' | 'detect' | 'confirm_map';
  }>({ open: false, action: 'search' });

  const panSearchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (quotaExceeded) setUseOsmFallback(true);
  }, [quotaExceeded]);

  const runDiscovery = useCallback(async (lat: number, lng: number, radiusKm = 10) => {
    setDiscoverLoading(true);
    setSearchCenter({ lat, lng });
    try {
      const res = await apiRequest<PlaceDiscoveryResponse>(
        `/api/places/discover?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(
          lng
        )}&radiusKm=${radiusKm}`
      );
      if (res.ok && res.data) {
        setDiscovery(res.data);
        if (res.data.quotaExceeded) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    } catch {
      // Non-fatal fallback
    } finally {
      setDiscoverLoading(false);
    }
  }, []);

  // Re-center and search automatically whenever selected location changes
  useEffect(() => {
    setCameraCenter({ lat: location.lat, lng: location.lng });
    setViewportCenter({ lat: location.lat, lng: location.lng });
    setActiveViewport(location.viewportBounds);
    setCameraZoom(location.area && location.area !== location.city ? 14 : 12);
    setCameraSyncTick((t) => t + 1);
    setVisibleCount(18);
    void runDiscovery(location.lat, location.lng, 10);
  }, [location.lat, location.lng, location.viewportBounds, location.area, location.city, runDiscovery]);

  const handleViewportChanged = useCallback(
    (nextCenter: { lat: number; lng: number }, nextZoom: number) => {
      setViewportCenter(nextCenter);
      setCameraZoom(nextZoom);
      if (panSearchTimerRef.current) window.clearTimeout(panSearchTimerRef.current);
      const movedKm = haversineDistanceKm(
        searchCenter.lat,
        searchCenter.lng,
        nextCenter.lat,
        nextCenter.lng
      );
      if (movedKm >= 2.5) {
        const approxRadius = nextZoom <= 9 ? 40 : nextZoom <= 11 ? 20 : 10;
        panSearchTimerRef.current = window.setTimeout(() => {
          void runDiscovery(nextCenter.lat, nextCenter.lng, approxRadius);
        }, 900);
      }
    },
    [searchCenter.lat, searchCenter.lng, runDiscovery]
  );

  // "On Misu" providers (specialization + fee filters apply ONLY to On Misu)
  const onMisuPins: UnifiedMapPin[] = useMemo(() => {
    return providers
      .filter((p) => {
        if (p.status !== 'approved') return false;
        if (p.payoutAccount && p.payoutAccount.kycStatus !== 'active') return false;
        if (selectedSpecializations.length > 0) {
          const match = selectedSpecializations.some(
            (spec) => p.specialties.includes(spec) || p.doctors.some((d) => d.specialization === spec)
          );
          if (!match) return false;
        }
        if (getProviderStartingFee(p) > maxFee) return false;
        return true;
      })
      .map((p) => ({
        kind: 'on_misu' as const,
        id: `misu_${p.id}`,
        name: p.name,
        lat: p.lat,
        lng: p.lng,
        distanceKm: haversineDistanceKm(location.lat, location.lng, p.lat, p.lng),
        provider: p,
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [providers, selectedSpecializations, maxFee, location.lat, location.lng]);

  const nearbyPins: UnifiedMapPin[] = useMemo(() => {
    return (discovery?.nearby || []).map((place) => ({
      kind: 'nearby' as const,
      id: `nearby_${place.placeId}`,
      name: place.name,
      lat: place.lat,
      lng: place.lng,
      distanceKm: haversineDistanceKm(location.lat, location.lng, place.lat, place.lng),
      place,
    }));
  }, [discovery, location.lat, location.lng]);

  // Combined ordered list: On Misu first, then Nearby
  const allPins = useMemo(() => [...onMisuPins, ...nearbyPins], [onMisuPins, nearbyPins]);

  const clusters = useMemo(
    () => buildUnifiedClusters(allPins, cameraZoom),
    [allPins, cameraZoom]
  );

  const handleConfirmLocation = (nextLoc: LocationSelection) => {
    setLocation(nextLoc, { recordRecent: true });
    setSelectedPin(null);
  };

  const handleInviteNearby = async (place: NearbyPlace) => {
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

  const activeLocationLabel =
    location.displayName || formatLocationLabel(location.area, location.city, location.state);

  const movedAwayKm = haversineDistanceKm(
    searchCenter.lat,
    searchCenter.lng,
    viewportCenter.lat,
    viewportCenter.lng
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-10 space-y-4">
      {/* Map Controls Header (Single Location Search Control; zero Discover scope) */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Live Healthcare Facilities Map
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {onMisuPins.length} On Misu · {nearbyPins.length} Nearby near{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">{activeLocationLabel}</span>
            {location.isApproximate ? ' (Approximate)' : ''}
            {discovery?.widened ? ` · Widened to ${discovery.widenedToKm} km` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPickerState({ open: true, action: 'search' })}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-teal-400 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5 text-teal-600" />
            Search location
          </button>

          <button
            type="button"
            onClick={() => setPickerState({ open: true, action: 'detect' })}
            className="px-3.5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Locate / Near me
          </button>

          <button
            type="button"
            onClick={() => setShowFilterBar((v) => !v)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            On Misu Filters ({selectedSpecializations.length + (maxFee < 2000 ? 1 : 0)})
          </button>

          {apiKey && !quotaExceeded && (
            <button
              type="button"
              onClick={() => setUseOsmFallback((v) => !v)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              {useOsmFallback ? 'Use Google Maps' : 'Use OpenStreetMap'}
            </button>
          )}
        </div>
      </div>

      {/* Expandable On Misu Filters */}
      {showFilterBar && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <label htmlFor="map-fee-slider" className="text-xs font-bold">
                Max Consultation Fee (On Misu):{' '}
                <span className="font-mono text-teal-600 tabular-nums">₹{maxFee}</span>
              </label>
              <input
                id="map-fee-slider"
                type="range"
                min={200}
                max={2000}
                step={50}
                value={maxFee}
                onChange={(e) => onChangeFilters(selectedSpecializations, Number(e.target.value))}
                className="w-40 accent-teal-600"
              />
            </div>
            <button
              type="button"
              onClick={() => onChangeFilters([], 2000)}
              className="text-xs font-semibold text-teal-600 hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {settings.specializations.slice(0, 12).map((spec) => {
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
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    active
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {spec}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Map Surface + Distinct Legend + Floating Card */}
      <div className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        {/* Legend Bar */}
        <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 sm:gap-5">
            <button
              type="button"
              onClick={() => setPickerState({ open: true, action: 'confirm_map' })}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:text-teal-600 cursor-pointer"
            >
              <span className="w-3 h-3 rounded-full bg-indigo-600" />
              <span>You ({activeLocationLabel})</span>
              <span className="text-[11px] text-teal-600 dark:text-teal-400 underline">
                Adjust pin
              </span>
            </button>
            <span className="inline-flex items-center gap-1.5 font-semibold text-teal-700 dark:text-teal-300">
              <span className="w-3 h-3 rounded bg-teal-600" />
              On Misu (Bookable)
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
              <span className="w-3 h-3 rounded bg-amber-600" />
              Nearby (Not on Misu yet)
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            {discoverLoading && (
              <span className="inline-flex items-center gap-1 text-teal-600 font-semibold">
                <Loader2 className="w-3 h-3 animate-spin" />
                Searching a wider area…
              </span>
            )}
            {(discovery?.source === 'osm' || discovery?.source === 'directory' || useOsmFallback) && (
              <span>{discovery?.attribution || '© OpenStreetMap contributors'}</span>
            )}
          </div>
        </div>

        {/* Floating "Search this area" trigger when panned or zoomed */}
        {movedAwayKm >= 1.2 && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20">
            <button
              type="button"
              onClick={() => void runDiscovery(viewportCenter.lat, viewportCenter.lng, 10)}
              className="px-4 py-2 rounded-full bg-slate-900 text-white text-xs font-bold shadow-xl hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {discoverLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              Search this area
            </button>
          </div>
        )}

        {/* Google Maps (@vis.gl/react-google-maps) OR OpenStreetMap + Leaflet Fallback */}
        {!useOsmFallback && apiKey && !quotaExceeded ? (
          <div data-testid="google-map-container" className="w-full h-[500px] lg:h-[600px]">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              defaultCenter={cameraCenter}
              defaultZoom={cameraZoom}
              gestureHandling="greedy"
              style={{ width: '100%', height: '100%' }}
            >
              <GoogleMapCameraSync
                center={cameraCenter}
                zoom={cameraZoom}
                viewportBounds={activeViewport}
                cameraSyncTick={cameraSyncTick}
                onViewportChanged={handleViewportChanged}
              />

              {/* User Location Pin */}
              <AdvancedMarker position={{ lat: location.lat, lng: location.lng }} title="Your location">
                <div className="w-5 h-5 rounded-full bg-indigo-600 border-[3px] border-white shadow-lg" />
              </AdvancedMarker>

              {/* Clustered / Individual Unified Markers */}
              {clusters.map((cluster) => {
                if (cluster.pins.length > 1) {
                  return (
                    <AdvancedMarker
                      key={cluster.id}
                      position={{ lat: cluster.lat, lng: cluster.lng }}
                      onClick={() => {
                        setActiveViewport(undefined);
                        setCameraCenter({ lat: cluster.lat, lng: cluster.lng });
                        setCameraZoom(Math.min(15, cameraZoom + 2));
                        setCameraSyncTick((t) => t + 1);
                      }}
                    >
                      <div
                        className={`w-10 h-10 rounded-full text-white font-bold text-xs flex items-center justify-center border-2 border-white shadow-lg cursor-pointer tabular-nums ${
                          cluster.hasOnMisu ? 'bg-teal-700' : 'bg-amber-600'
                        }`}
                      >
                        {cluster.pins.length}
                      </div>
                    </AdvancedMarker>
                  );
                }

                const pin = cluster.pins[0];
                const isSelected = selectedPin?.id === pin.id;
                const isOnMisu = pin.kind === 'on_misu';
                return (
                  <AdvancedMarker
                    key={pin.id}
                    position={{ lat: pin.lat, lng: pin.lng }}
                    title={pin.name}
                    onClick={() => setSelectedPin(pin)}
                  >
                    <div
                      className={`${
                        isOnMisu ? 'bg-teal-600' : 'bg-amber-600'
                      } text-white rounded-2xl border-2 border-white shadow-lg flex items-center justify-center font-bold transition-transform cursor-pointer ${
                        isSelected ? 'w-11 h-11 scale-110 ring-4 ring-teal-500/30' : 'w-9 h-9 hover:scale-105'
                      }`}
                    >
                      {isOnMisu ? (
                        <Building2 className="w-4 h-4" />
                      ) : (
                        <MapPin className="w-4 h-4" />
                      )}
                    </div>
                  </AdvancedMarker>
                );
              })}
            </GoogleMap>
          </div>
        ) : (
          <LeafletFallbackMap
            center={cameraCenter}
            zoom={cameraZoom}
            viewportBounds={activeViewport}
            cameraSyncTick={cameraSyncTick}
            userCoords={{ lat: location.lat, lng: location.lng }}
            pins={allPins}
            selectedPinId={selectedPin?.id || null}
            onSelectPin={setSelectedPin}
            onViewportChanged={handleViewportChanged}
          />
        )}

        {/* Selected Marker Popup Card (Distinct for On Misu vs Nearby) */}
        {selectedPin && selectedPin.kind === 'on_misu' && (
          <div className="absolute bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:w-96 z-20 bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[10px] font-bold">
                    Book on Misu
                  </span>
                  <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                    {selectedPin.distanceKm} km away
                  </span>
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug mt-1">
                  {selectedPin.provider.name}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close provider card"
                onClick={() => setSelectedPin(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
              {selectedPin.provider.specialties.join(' · ')}
            </p>

            <div className="flex items-center justify-between text-xs pt-1">
              <span className="text-slate-500 flex items-center gap-1 truncate">
                <MapPin className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                {selectedPin.provider.area}, {selectedPin.provider.city}
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums shrink-0 ml-2">
                {getFeeRangeText(selectedPin.provider)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2">
              <button
                type="button"
                onClick={() => onOpenProvider(selectedPin.provider)}
                className="py-2.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                View details
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedPin.provider.doctors[0]) {
                    onBookProvider(selectedPin.provider, selectedPin.provider.doctors[0]);
                  } else {
                    onOpenProvider(selectedPin.provider);
                  }
                }}
                className="py-2.5 px-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Book
              </button>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${selectedPin.lat},${selectedPin.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 px-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Navigation className="w-3 h-3" />
                Directions
              </a>
            </div>
          </div>
        )}

        {selectedPin && selectedPin.kind === 'nearby' && (
          <div className="absolute bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:w-96 z-20 bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-amber-200 dark:border-amber-800 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                    Not on Misu yet
                  </span>
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {selectedPin.place.categoryLabel} · {selectedPin.distanceKm} km away
                  </span>
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug mt-1">
                  {selectedPin.place.name}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close place card"
                onClick={() => setSelectedPin(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
              {selectedPin.place.address}
            </p>

            <div className="flex items-center gap-2 pt-1">
              {selectedPin.place.phone && (
                <a
                  href={`tel:${selectedPin.place.phone.replace(/\s+/g, '')}`}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Call
                </a>
              )}
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${selectedPin.lat},${selectedPin.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-2.5 px-3 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Navigation className="w-3.5 h-3.5" />
                Get directions
              </a>
            </div>

            <button
              type="button"
              onClick={() => void handleInviteNearby(selectedPin.place)}
              className="w-full py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-400 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedInviteId === selectedPin.place.placeId ? (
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
        )}
      </div>

      {/* Unified List Below Map (On Misu first, then Nearby, with Load more) */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {allPins.slice(0, visibleCount).map((pin) => {
            const isSelected = selectedPin?.id === pin.id;
            const isOnMisu = pin.kind === 'on_misu';
            return (
              <button
                key={pin.id}
                type="button"
                onClick={() => {
                  setSelectedPin(pin);
                  setActiveViewport(undefined);
                  setCameraCenter({ lat: pin.lat, lng: pin.lng });
                  setCameraZoom(14);
                  setCameraSyncTick((t) => t + 1);
                }}
                className={`p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-bold ${
                      isOnMisu
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {isOnMisu ? 'On Misu · Bookable' : `${pin.place.categoryLabel} · Not on Misu yet`}
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">{pin.distanceKm} km</span>
                </div>
                <div className="font-display font-bold text-sm text-slate-900 dark:text-white mt-1 truncate">
                  {pin.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-between">
                  <span className="truncate">
                    {isOnMisu ? `${pin.provider.area}, ${pin.provider.city}` : pin.place.address}
                  </span>
                  {isOnMisu && (
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 shrink-0 ml-2">
                      {getFeeRangeText(pin.provider)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {allPins.length > visibleCount && (
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 18)}
              className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-teal-500 cursor-pointer"
            >
              Load more ({allPins.length - visibleCount} more)
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(allPins.length)}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white cursor-pointer"
            >
              Show all ({allPins.length})
            </button>
          </div>
        )}
      </div>

      <p className="text-[11px] text-slate-400 flex items-center justify-between flex-wrap gap-2">
        <span>
          {(discovery?.source === 'osm' || discovery?.source === 'directory' || useOsmFallback)
            ? `${discovery?.attribution || '© OpenStreetMap contributors'} · OpenStreetMap & verified public hospital directory active.`
            : 'Map & place discovery powered by Google Maps Platform (with OpenStreetMap & verified directory fallback).'}
        </span>
        <a
          href="https://cloud.google.com/maps-platform/terms?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 hover:underline"
        >
          Google Maps Terms <ExternalLink className="w-3 h-3" />
        </a>
      </p>

      {/* Shared Google Maps-Style Location Picker Modal */}
      <LocationPicker
        mode="discover"
        variant="modal"
        isOpen={pickerState.open}
        initialAction={pickerState.action}
        value={location}
        forceOsmFallback={useOsmFallback || quotaExceeded}
        onClose={() => setPickerState((prev) => ({ ...prev, open: false }))}
        onConfirm={handleConfirmLocation}
      />
    </div>
  );
};
