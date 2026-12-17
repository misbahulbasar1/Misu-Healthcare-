import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  APIProviderContext,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import L from 'leaflet';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Briefcase,
  Check,
  Clock,
  Crosshair,
  Home,
  Loader2,
  MapPin,
  Navigation,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { INDIA_LOCATIONS } from '../data/seed';
import { useMisu } from '../context/MisuContext';
import type { LocationSelection, SavedPlaceLabel } from '../types/misu';
import {
  detectDeviceCoordinates,
  formatLocationLabel,
  parseGoogleAddressComponents,
  type GoogleAddressComponentLike,
  type PlacePredictionItem,
} from '../utils/location';
import { apiRequest } from '../utils/api';

export interface LocationPickerProps {
  /** 'discover' for Home/Map patient discovery, 'provider' for clinic/hospital registration */
  mode?: 'discover' | 'provider';
  /** 'modal' renders an overlay dialog (Home/Map), 'inline' renders embedded card (Provider Registration) */
  variant?: 'modal' | 'inline';
  /** Modal visibility when variant === 'modal' */
  isOpen?: boolean;
  onClose?: () => void;
  /** Optional initial step or auto-trigger GPS detect on open */
  initialAction?: 'search' | 'detect' | 'confirm_map';
  /** Current/initial location for confirm map or provider editing */
  value?: LocationSelection;
  /** Force OpenStreetMap Photon + Leaflet fallback (e.g. quota exceeded or user toggle) */
  forceOsmFallback?: boolean;
  /** Called when user clicks Confirm location or picks a saved/recent/city location */
  onConfirm: (location: LocationSelection) => void;
}

const ConfirmCameraSync: React.FC<{ center: { lat: number; lng: number } }> = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    map.panTo(center);
  }, [map, center.lat, center.lng]);
  return null;
};

interface GoogleViewportLike {
  getNorthEast?: () => { lat: () => number; lng: () => number };
  getSouthWest?: () => { lat: () => number; lng: () => number };
  low?: { latitude?: number; longitude?: number };
  high?: { latitude?: number; longitude?: number };
}

interface GooglePlaceLike {
  id?: string;
  displayName?: string;
  formattedAddress?: string;
  location?: { lat: () => number; lng: () => number };
  viewport?: GoogleViewportLike;
  addressComponents?: GoogleAddressComponentLike[];
  fetchFields: (opts: { fields: string[] }) => Promise<void>;
}

interface GoogleAutocompleteSuggestionLike {
  placePrediction?: {
    placeId?: string;
    text: { text: string };
    mainText?: { text: string };
    secondaryText?: { text: string };
    toPlace?: () => GooglePlaceLike;
  };
}

interface GooglePlacesLibraryLike {
  AutocompleteSessionToken: new () => unknown;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (request: Record<string, unknown>) => Promise<{
      suggestions?: GoogleAutocompleteSuggestionLike[];
    }>;
  };
}

let latchedGooglePlacesBlocked = false;

/** Google Places (New) Autocomplete bridge — safely mounted only inside APIProvider */
const GooglePlacesSearchBridge: React.FC<{
  query: string;
  biasCenter: { lat: number; lng: number };
  onSuggestions: (items: PlacePredictionItem[]) => void;
  onFallbackRequired: (reason: string) => void;
  onLoadingChange: (loading: boolean) => void;
  resetTokenTrigger: number;
}> = ({
  query,
  biasCenter,
  onSuggestions,
  onFallbackRequired,
  onLoadingChange,
  resetTokenTrigger,
}) => {
  const placesLib = useMapsLibrary('places') as unknown as GooglePlacesLibraryLike | null;
  const sessionTokenRef = useRef<unknown>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const onSuggestionsRef = useRef(onSuggestions);
  const onFallbackRequiredRef = useRef(onFallbackRequired);
  const onLoadingChangeRef = useRef(onLoadingChange);
  useEffect(() => {
    onSuggestionsRef.current = onSuggestions;
    onFallbackRequiredRef.current = onFallbackRequired;
    onLoadingChangeRef.current = onLoadingChange;
  }, [onSuggestions, onFallbackRequired, onLoadingChange]);

  useEffect(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
  }, [resetTokenTrigger]);

  useEffect(() => {
    if (latchedGooglePlacesBlocked) {
      onFallbackRequiredRef.current('Latched Places fallback active');
      return;
    }

    const trimmed = query.trim();
    if (!placesLib || trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      onLoadingChangeRef.current(false);
      return;
    }

    const reqKey = `${trimmed}::${biasCenter.lat.toFixed(2)},${biasCenter.lng.toFixed(2)}`;
    if (lastFetchedKeyRef.current === reqKey) return;

    let cancelled = false;
    let finished = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = reqKey;
      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }
      onLoadingChangeRef.current(true);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
        includedRegionCodes: ['in'],
        language: 'en',
        region: 'in',
        locationBias: {
          center: { lat: biasCenter.lat, lng: biasCenter.lng },
          radius: 50000,
        },
      })
        .then((res: { suggestions?: GoogleAutocompleteSuggestionLike[] }) => {
          if (cancelled) return;
          finished = true;
          onLoadingChangeRef.current(false);
          const mapped: PlacePredictionItem[] = (res.suggestions || [])
            .filter((s: GoogleAutocompleteSuggestionLike) => Boolean(s.placePrediction))
            .map((s: GoogleAutocompleteSuggestionLike) => {
              const pred = s.placePrediction!;
              const mainText = pred.mainText?.text || pred.text.text;
              const secondaryText = pred.secondaryText?.text || '';
              return {
                id: `gp_${pred.placeId || pred.text.text}`,
                source: 'google',
                primaryText: mainText,
                secondaryText,
                fullText: pred.text.text,
                placeId: pred.placeId,
                rawGoogleSuggestion: s,
              };
            });
          onSuggestionsRef.current(mapped);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          finished = true;
          latchedGooglePlacesBlocked = true;
          onLoadingChangeRef.current(false);
          const msg = err instanceof Error ? err.message : String(err);
          if (/429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|quota/i.test(msg)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          onFallbackRequiredRef.current(msg);
        });
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (!finished) {
        lastFetchedKeyRef.current = null;
        onLoadingChangeRef.current(false);
      }
    };
  }, [placesLib, query, biasCenter.lat, biasCenter.lng]);

  return null;
};

/** Draggable pin Confirm Map supporting Google Maps AdvancedMarker and OpenStreetMap Leaflet */
const DraggablePinMapSurface: React.FC<{
  lat: number;
  lng: number;
  useGoogleMaps: boolean;
  onPinMoved: (lat: number, lng: number) => void;
  heightClass?: string;
}> = ({ lat, lng, useGoogleMaps, onPinMoved, heightClass = 'h-64 sm:h-72' }) => {
  const leafletElRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<L.Map | null>(null);
  const leafletMarkerRef = useRef<L.Marker | null>(null);
  const onPinMovedRef = useRef(onPinMoved);
  useEffect(() => {
    onPinMovedRef.current = onPinMoved;
  }, [onPinMoved]);

  // Mount/cleanup Leaflet map when in OSM fallback mode
  useEffect(() => {
    if (useGoogleMaps) {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletMarkerRef.current = null;
      }
      return;
    }
    if (!leafletElRef.current || leafletMapRef.current) return;

    const map = L.map(leafletElRef.current, { zoomControl: true }).setView([lat, lng], 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const pinIcon = L.divIcon({
      className: 'misu-draggable-pin',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-92%);">
        <div style="background:#0f172a;color:#fff;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.3);margin-bottom:3px;">Drag pin</div>
        <div style="width:28px;height:28px;border-radius:9999px;background:#0D9488;border:3px solid #fff;box-shadow:0 4px 12px rgba(13,148,136,0.5);"></div>
      </div>`,
      iconSize: [28, 44],
      iconAnchor: [14, 42],
    });

    const marker = L.marker([lat, lng], { draggable: true, icon: pinIcon }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onPinMovedRef.current(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      const nextLat = Number(e.latlng.lat.toFixed(6));
      const nextLng = Number(e.latlng.lng.toFixed(6));
      marker.setLatLng([nextLat, nextLng]);
      onPinMovedRef.current(nextLat, nextLng);
    });

    leafletMapRef.current = map;
    leafletMarkerRef.current = marker;

    // Ensure proper tile dimensions after modal enter animation
    const invalidateTimer = window.setTimeout(() => {
      if (leafletMapRef.current === map && map.getContainer()?.isConnected) {
        try {
          map.invalidateSize();
        } catch {
          // Ignore if Leaflet panes were already torn down
        }
      }
    }, 150);

    return () => {
      window.clearTimeout(invalidateTimer);
      leafletMapRef.current = null;
      leafletMarkerRef.current = null;
      try {
        map.remove();
      } catch {
        // Ignore duplicate teardown
      }
    };
  }, [useGoogleMaps]);

  useEffect(() => {
    const map = leafletMapRef.current;
    const marker = leafletMarkerRef.current;
    if (!useGoogleMaps && map && marker && map.getContainer()?.isConnected) {
      marker.setLatLng([lat, lng]);
      map.panTo([lat, lng], { animate: false });
    }
  }, [lat, lng, useGoogleMaps]);

  if (useGoogleMaps) {
    return (
      <div
        data-testid="confirm-pin-google-map"
        className={`w-full ${heightClass} rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700`}
      >
        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={{ lat, lng }}
          defaultZoom={15}
          gestureHandling="greedy"
          onClick={(ev) => {
            if (ev.detail.latLng) {
              onPinMoved(
                Number(ev.detail.latLng.lat.toFixed(6)),
                Number(ev.detail.latLng.lng.toFixed(6))
              );
            }
          }}
          style={{ width: '100%', height: '100%' }}
        >
          <ConfirmCameraSync center={{ lat, lng }} />
          <AdvancedMarker
            position={{ lat, lng }}
            draggable={true}
            title="Drag pin to confirm exact location"
            onDragEnd={(ev) => {
              const pos = ev.latLng;
              if (pos) {
                const nextLat = typeof pos.lat === 'function' ? pos.lat() : Number(pos.lat);
                const nextLng = typeof pos.lng === 'function' ? pos.lng() : Number(pos.lng);
                onPinMoved(Number(nextLat.toFixed(6)), Number(nextLng.toFixed(6)));
              }
            }}
          >
            <div className="flex flex-col items-center -translate-y-2 cursor-grab active:cursor-grabbing">
              <div className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold shadow-md mb-1 whitespace-nowrap">
                Drag pin to adjust
              </div>
              <div className="w-8 h-8 rounded-full bg-teal-600 border-[3px] border-white shadow-xl flex items-center justify-center text-white">
                <MapPin className="w-4 h-4" />
              </div>
            </div>
          </AdvancedMarker>
        </GoogleMap>
      </div>
    );
  }

  return (
    <div
      ref={leafletElRef}
      data-testid="confirm-pin-leaflet-map"
      className={`w-full ${heightClass} rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 z-0`}
    />
  );
};

export const LocationPicker: React.FC<LocationPickerProps> = ({
  mode = 'discover',
  variant = 'modal',
  isOpen = true,
  onClose,
  initialAction = 'search',
  value,
  forceOsmFallback = false,
  onConfirm,
}) => {
  const {
    location: globalLocation,
    recentSearches,
    savedPlaces,
    savePlace,
    removeSavedPlace,
    clearRecentSearches,
  } = useMisu();

  const apiProviderCtx = useContext(APIProviderContext);
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  const [googlePlacesDisabled, setGooglePlacesDisabled] = useState(latchedGooglePlacesBlocked);
  const useGoogleMaps = Boolean(apiProviderCtx && apiKey && !forceOsmFallback);
  const useGooglePlaces = Boolean(useGoogleMaps && !googlePlacesDisabled);

  const [step, setStep] = useState<'search' | 'confirm_map'>(
    variant === 'inline' && mode === 'provider' ? 'confirm_map' : 'search'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [predictions, setPredictions] = useState<PlacePredictionItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchSourceLabel, setSearchSourceLabel] = useState<'google' | 'osm'>(
    useGooglePlaces ? 'google' : 'osm'
  );
  const [resetTokenTrigger, setResetTokenTrigger] = useState(0);

  const [detectingGps, setDetectingGps] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [draftLocation, setDraftLocation] = useState<LocationSelection>(value || globalLocation);
  const [reversingPin, setReversingPin] = useState(false);
  const [savingPlaceTarget, setSavingPlaceTarget] = useState<SavedPlaceLabel | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const autoDetectTriggeredRef = useRef(false);

  // Sync draft when opening modal or external value updates
  useEffect(() => {
    if (variant === 'modal' && !isOpen) {
      autoDetectTriggeredRef.current = false;
      return;
    }
    setDraftLocation(value || globalLocation);
    if (variant === 'modal') {
      setStatusMessage(null);
      setSearchQuery('');
      setPredictions([]);
      setSavingPlaceTarget(null);
      if (initialAction === 'detect' && !autoDetectTriggeredRef.current) {
        autoDetectTriggeredRef.current = true;
        setStep('search');
        void handleDetectMyLocation();
      } else if (initialAction === 'confirm_map') {
        setStep('confirm_map');
      } else {
        setStep('search');
        window.setTimeout(() => searchInputRef.current?.focus(), 120);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialAction, variant]);

  useEffect(() => {
    if (variant === 'inline' && value) {
      setDraftLocation(value);
    }
  }, [variant, value]);

  // Reverse geocode coordinates via server proxy (Google Geocoding v4 -> OSM Nominatim/Photon fallback)
  const reverseGeocodeCoordinates = useCallback(
    async (
      lat: number,
      lng: number,
      opts?: { source?: LocationSelection['source']; isApproximate?: boolean; accuracyMeters?: number }
    ): Promise<LocationSelection> => {
      setReversingPin(true);
      try {
        const res = await apiRequest<{ quotaExceeded?: boolean; location?: LocationSelection }>(
          `/api/location/reverse-geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
        );
        if (res.data?.quotaExceeded) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (res.ok && res.data?.location) {
          return {
            ...res.data.location,
            level: draftLocation.level || 'city',
            source: opts?.source || 'pin',
            isApproximate: opts?.isApproximate,
            accuracyMeters: opts?.accuracyMeters,
          };
        }
      } catch {
        // graceful fallback below
      } finally {
        setReversingPin(false);
      }
      return {
        ...draftLocation,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        source: opts?.source || 'pin',
        isApproximate: opts?.isApproximate,
        accuracyMeters: opts?.accuracyMeters,
        displayName:
          draftLocation.displayName ||
          formatLocationLabel(draftLocation.area, draftLocation.city, draftLocation.state),
      };
    },
    [draftLocation]
  );

  // Detect My Location via @capacitor/geolocation (Android) or navigator.geolocation (Web, enableHighAccuracy)
  const handleDetectMyLocation = async () => {
    setDetectingGps(true);
    setStatusMessage({
      kind: 'info',
      text: 'Requesting precise location access so we can measure clinic distances and center the map near you…',
    });

    try {
      const coords = await detectDeviceCoordinates();
      const resolved = await reverseGeocodeCoordinates(coords.lat, coords.lng, {
        source: 'gps',
        isApproximate: coords.isDesktopApproximate,
        accuracyMeters: coords.accuracyMeters,
      });

      setDraftLocation(resolved);
      setStep('confirm_map');
      if (coords.isDesktopApproximate) {
        setStatusMessage({
          kind: 'warning',
          text: 'Detected location is labeled Approximate on desktop (Wi-Fi/network GPS). Drag the pin or search to refine your exact spot.',
        });
      } else {
        setStatusMessage(null);
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      // Never block the app: open Place Search with clear guidance
      setStep('search');
      if (code === 'PERMISSION_DENIED') {
        setStatusMessage({
          kind: 'warning',
          text: 'Location permission was denied. No problem — search your village, town, colony, pincode, or hospital below.',
        });
      } else {
        setStatusMessage({
          kind: 'warning',
          text: 'Could not detect GPS coordinates automatically. Use the Place Search box below to choose your area.',
        });
      }
      window.setTimeout(() => searchInputRef.current?.focus(), 100);
    } finally {
      setDetectingGps(false);
    }
  };

  // Fallback OSM Photon search whenever Google Places is disabled/unavailable or errored
  useEffect(() => {
    if (useGooglePlaces) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setPredictions([]);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    const delayMs = googlePlacesDisabled ? 0 : 200;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      setSearchLoading(true);
      setSearchSourceLabel('osm');
      try {
        const res = await apiRequest<{ quotaExceeded?: boolean; results?: LocationSelection[] }>(
          `/api/location/search?q=${encodeURIComponent(trimmed)}&lat=${draftLocation.lat}&lng=${draftLocation.lng}`
        );
        if (res.data?.quotaExceeded) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (!cancelled && res.ok && Array.isArray(res.data?.results)) {
          const items: PlacePredictionItem[] = res.data.results.map((loc, idx) => ({
            id: loc.placeId || `osm_${idx}_${loc.lat}_${loc.lng}`,
            source: 'osm',
            primaryText: loc.area && loc.area !== loc.city ? loc.area : loc.city,
            secondaryText: loc.address || `${loc.district}, ${loc.state}`,
            fullText: loc.displayName || formatLocationLabel(loc.area, loc.city, loc.state),
            placeId: loc.placeId,
            resolvedLocation: loc,
          }));
          setPredictions(items);
        }
      } catch {
        if (!cancelled) setPredictions([]);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [useGooglePlaces, googlePlacesDisabled, searchQuery, draftLocation.lat, draftLocation.lng]);

  const handleSelectPrediction = async (item: PlacePredictionItem) => {
    setStatusMessage(null);
    let chosen: LocationSelection | null = item.resolvedLocation || null;

    if (item.source === 'google' && item.rawGoogleSuggestion) {
      try {
        const suggestion = item.rawGoogleSuggestion as GoogleAutocompleteSuggestionLike;
        const place = suggestion.placePrediction?.toPlace?.();
        if (place) {
          await place.fetchFields({
            fields: ['id', 'displayName', 'formattedAddress', 'location', 'viewport', 'addressComponents'],
          });
          setResetTokenTrigger((c) => c + 1);
          const locLat = place.location?.lat();
          const locLng = place.location?.lng();
          let viewportBounds: LocationSelection['viewportBounds'] | undefined;
          const vp = place.viewport;
          if (vp?.getNorthEast && vp?.getSouthWest) {
            const ne = vp.getNorthEast();
            const sw = vp.getSouthWest();
            viewportBounds = {
              north: ne.lat(),
              east: ne.lng(),
              south: sw.lat(),
              west: sw.lng(),
            };
          } else if (
            vp?.high &&
            vp?.low &&
            typeof vp.high.latitude === 'number' &&
            typeof vp.low.latitude === 'number' &&
            typeof vp.high.longitude === 'number' &&
            typeof vp.low.longitude === 'number'
          ) {
            viewportBounds = {
              north: vp.high.latitude,
              east: vp.high.longitude,
              south: vp.low.latitude,
              west: vp.low.longitude,
            };
          }
          if (typeof locLat === 'number' && typeof locLng === 'number') {
            chosen = parseGoogleAddressComponents(
              place.addressComponents as unknown as GoogleAddressComponentLike[],
              place.formattedAddress || item.fullText,
              place.displayName || item.primaryText,
              locLat,
              locLng,
              place.id || item.placeId,
              'search',
              viewportBounds
            );
          }
        }
      } catch {
        // Fall back to server Photon/Places lookup for the text
        try {
          const res = await apiRequest<{ results?: LocationSelection[] }>(
            `/api/location/search?q=${encodeURIComponent(item.fullText)}&lat=${draftLocation.lat}&lng=${draftLocation.lng}`
          );
          if (res.ok && Array.isArray(res.data?.results) && res.data.results[0]) {
            chosen = res.data.results[0];
          }
        } catch {
          // ignore
        }
      }
    }

    if (!chosen) return;

    const prepared: LocationSelection = {
      ...chosen,
      level: draftLocation.level || 'city',
      isApproximate: false,
    };

    if (savingPlaceTarget && mode === 'discover') {
      savePlace(savingPlaceTarget, prepared);
      setSavedToast(`Saved "${prepared.displayName}" as ${savingPlaceTarget}`);
      setSavingPlaceTarget(null);
      window.setTimeout(() => setSavedToast(null), 3000);
    }

    setDraftLocation(prepared);
    setPredictions([]);
    setSearchQuery('');
    setStep('confirm_map');
  };

  const handlePinMoved = useCallback(
    async (nextLat: number, nextLng: number) => {
      setDraftLocation((prev) => ({
        ...prev,
        lat: nextLat,
        lng: nextLng,
        source: 'pin',
        isApproximate: false,
      }));
      const reversed = await reverseGeocodeCoordinates(nextLat, nextLng, {
        source: 'pin',
        isApproximate: false,
      });
      setDraftLocation(reversed);
    },
    [reverseGeocodeCoordinates]
  );

  const handleConfirmLocation = () => {
    const finalLoc: LocationSelection = {
      ...draftLocation,
      displayName:
        draftLocation.displayName ||
        formatLocationLabel(draftLocation.area, draftLocation.city, draftLocation.state),
      updatedAt: new Date().toISOString(),
    };
    onConfirm(finalLoc);
    if (variant === 'modal' && onClose) {
      onClose();
    }
  };

  if (variant === 'modal' && !isOpen) {
    return null;
  }

  const content = (
    <div className={variant === 'modal' ? 'space-y-4' : 'space-y-4'}>
      {/* Google Places API (New) headless suggestion fetcher when active */}
      {useGooglePlaces && (
        <GooglePlacesSearchBridge
          query={searchQuery}
          biasCenter={{ lat: draftLocation.lat, lng: draftLocation.lng }}
          onSuggestions={(items) => {
            setSearchSourceLabel('google');
            setPredictions(items);
          }}
          onFallbackRequired={() => {
            latchedGooglePlacesBlocked = true;
            setGooglePlacesDisabled(true);
            setSearchSourceLabel('osm');
          }}
          onLoadingChange={setSearchLoading}
          resetTokenTrigger={resetTokenTrigger}
        />
      )}

      {/* Modal Header */}
      {variant === 'modal' && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {step === 'confirm_map' && (
              <button
                type="button"
                aria-label="Back to place search"
                onClick={() => setStep('search')}
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {step === 'confirm_map'
                  ? 'Confirm Location on Map'
                  : savingPlaceTarget
                  ? `Set Your ${savingPlaceTarget} Address`
                  : 'Choose Your Location'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {step === 'confirm_map'
                  ? 'Drag the pin or tap anywhere on the map to adjust your exact spot.'
                  : 'Search any village, town, city, district, colony, pincode, or hospital.'}
              </p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              aria-label="Close location picker"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      )}

      {/* Status / Permission / Desktop Approximate Banner */}
      {statusMessage && (
        <div
          role="status"
          className={`rounded-2xl px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
            statusMessage.kind === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : statusMessage.kind === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {savedToast && (
        <div className="rounded-xl px-3.5 py-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
          <Check className="w-4 h-4" />
          <span>{savedToast}</span>
        </div>
      )}

      {/* Place Search Bar + Detect Current Location CTA (Always accessible in search & inline provider mode) */}
      {(step === 'search' || variant === 'inline') && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Search village, town, city, colony, street, pincode or hospital"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search area, colony, village, pincode, or hospital..."
                className="w-full h-11 pl-10 pr-9 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              {searchLoading && (
                <Loader2 className="w-4 h-4 text-teal-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>

            <button
              type="button"
              disabled={detectingGps}
              onClick={handleDetectMyLocation}
              className="h-11 px-4 rounded-2xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              {detectingGps ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Crosshair className="w-4 h-4" />
              )}
              <span>{detectingGps ? 'Detecting...' : 'Use my current location'}</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap">
            <span>
              Permission notice: GPS coordinates are only used to measure clinic distances &amp; show doctors near you.
            </span>
            <span className="font-medium text-slate-400">
              {useGooglePlaces && searchSourceLabel === 'google'
                ? 'Powered by Google Places'
                : 'OpenStreetMap (Photon) search'}
            </span>
          </p>

          {/* Live Autocomplete Predictions List */}
          {searchQuery.trim().length >= 2 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
              {searchLoading && predictions.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                  Searching places matching &ldquo;{searchQuery}&rdquo;...
                </div>
              ) : predictions.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                  No places found for &ldquo;{searchQuery}&rdquo;. Try another nearby landmark, city, or 6-digit pincode.
                </div>
              ) : (
                <ul className="divide-y divide-slate-200/70 dark:divide-slate-800 max-h-60 overflow-y-auto">
                  {predictions.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => void handleSelectPrediction(item)}
                        className="w-full px-4 py-3 text-left hover:bg-white dark:hover:bg-slate-900 flex items-start gap-3 transition-colors cursor-pointer"
                      >
                        <span className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0 mt-0.5">
                          <MapPin className="w-4 h-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {item.primaryText}
                          </div>
                          {item.secondaryText && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {item.secondaryText}
                            </div>
                          )}
                        </div>
                        <span className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 shrink-0 self-center">
                          Pin on map →
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* DISCOVERY SEARCH VIEW: Saved Places (Home/Work), Recent Searches, Scope Selector, Popular Cities */}
      {step === 'search' && mode === 'discover' && (
        <div className="space-y-4 pt-1">
          {/* Saved Places: Home & Work */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-teal-600" />
                Saved Places
              </p>
              {savingPlaceTarget && (
                <button
                  type="button"
                  onClick={() => setSavingPlaceTarget(null)}
                  className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                >
                  Cancel setting {savingPlaceTarget}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(['Home', 'Work'] as SavedPlaceLabel[]).map((label) => {
                const saved = savedPlaces.find((p) => p.label === label);
                const Icon = label === 'Home' ? Home : Briefcase;
                if (saved) {
                  return (
                    <div
                      key={label}
                      className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const nextLoc: LocationSelection = {
                            displayName: saved.displayName,
                            area: saved.area,
                            address: saved.address,
                            city: saved.city,
                            district: saved.district,
                            state: saved.state,
                            pincode: saved.pincode,
                            lat: saved.lat,
                            lng: saved.lng,
                            viewportBounds: saved.viewportBounds,
                            source: 'manual',
                            placeId: saved.placeId,
                          };
                          setDraftLocation(nextLoc);
                          setStep('confirm_map');
                        }}
                        className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            {label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {saved.displayName}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove saved ${label} place`}
                        onClick={() => removeSavedPlace(label)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }

                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setSavingPlaceTarget(label);
                      setStatusMessage({
                        kind: 'info',
                        text: `Search or detect a location above to save it as your ${label} address.`,
                      });
                      searchInputRef.current?.focus();
                    }}
                    className={`p-3 rounded-2xl border border-dashed text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                      savingPlaceTarget === label
                        ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/30'
                        : 'border-slate-300 dark:border-slate-700 hover:border-teal-400'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div>
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        + Add {label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Quick one-tap access
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recent Searches */}
          {recentSearches.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-600" />
                  Recent Searches
                </p>
                <button
                  type="button"
                  onClick={clearRecentSearches}
                  className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <div className="space-y-1.5">
                {recentSearches.map((rec, idx) => (
                  <button
                    key={`${rec.lat}_${rec.lng}_${idx}`}
                    type="button"
                    onClick={() => {
                      setDraftLocation({ ...rec });
                      setStep('confirm_map');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {rec.displayName || formatLocationLabel(rec.area, rec.city, rec.state)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {rec.district} · {rec.state}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 shrink-0">
                      Select
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Popular Indian Cities */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Popular Cities
            </p>
            <div className="grid grid-cols-2 gap-2">
              {INDIA_LOCATIONS.map((loc) => {
                const selected = loc.city === globalLocation.city && !globalLocation.area;
                return (
                  <button
                    key={loc.city}
                    type="button"
                    onClick={() => {
                      const nextLoc: LocationSelection = {
                        ...loc,
                        displayName: formatLocationLabel(loc.city, loc.city, loc.state),
                        area: loc.city,
                      };
                      setDraftLocation(nextLoc);
                      setStep('confirm_map');
                    }}
                    className={`p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {loc.city}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {loc.district} · {loc.state}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM ON MAP VIEW (Used after search/detect in modal, or always visible in inline provider registration) */}
      {(step === 'confirm_map' || variant === 'inline') && (
        <div className="space-y-3">
          <DraggablePinMapSurface
            lat={draftLocation.lat}
            lng={draftLocation.lng}
            useGoogleMaps={useGoogleMaps}
            onPinMoved={(nextLat, nextLng) => void handlePinMoved(nextLat, nextLng)}
            heightClass={variant === 'inline' ? 'h-60 sm:h-64' : 'h-64 sm:h-72'}
          />

          {/* Resolved Address Preview Card */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {draftLocation.displayName ||
                      formatLocationLabel(
                        draftLocation.area,
                        draftLocation.city,
                        draftLocation.state
                      )}
                  </span>
                  {draftLocation.isApproximate && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                      Approximate
                    </span>
                  )}
                  {reversingPin && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-teal-600 font-medium">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Updating address…
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                  {draftLocation.address ||
                    `${draftLocation.city}, ${draftLocation.district}, ${draftLocation.state}`}
                </p>
                <p className="text-[11px] font-mono text-slate-400 mt-1">
                  {draftLocation.city} · {draftLocation.district} · {draftLocation.state}
                  {draftLocation.pincode ? ` · ${draftLocation.pincode}` : ''} ({draftLocation.lat},{' '}
                  {draftLocation.lng})
                </p>
              </div>
            </div>

            {/* Save as Home / Work quick actions */}
            {mode === 'discover' && (
              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(['Home', 'Work'] as SavedPlaceLabel[]).map((lbl) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => {
                        savePlace(lbl, draftLocation);
                        setSavedToast(`Saved as ${lbl}`);
                        window.setTimeout(() => setSavedToast(null), 2500);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-400 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {lbl === 'Home' ? (
                        <Home className="w-3 h-3 text-teal-600" />
                      ) : (
                        <Briefcase className="w-3 h-3 text-sky-600" />
                      )}
                      Save as {lbl}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Action Footer */}
          <div className="flex items-center justify-between gap-2 pt-1">
            {variant === 'modal' ? (
              <button
                type="button"
                onClick={() => {
                  setStep('search');
                  window.setTimeout(() => searchInputRef.current?.focus(), 80);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Search another place
              </button>
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                Click Confirm location to auto-fill address fields
              </span>
            )}

            <button
              type="button"
              onClick={handleConfirmLocation}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" />
              Confirm location
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (variant === 'inline') {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-4">
        {content}
      </div>
    );
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-sm p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            role="dialog"
            aria-modal="true"
            aria-label="Choose location"
            className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto"
          >
            {content}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
