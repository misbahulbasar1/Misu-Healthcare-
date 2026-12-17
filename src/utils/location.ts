import type { LocationSelection, SavedPlace, SavedPlaceLabel, ViewportBounds } from '../types/misu.js';
import { INDIA_LOCATIONS } from '../data/seed.js';
import { haversineDistanceKm } from './slots.js';

export interface PlacePredictionItem {
  id: string;
  source: 'google' | 'osm';
  primaryText: string;
  secondaryText: string;
  fullText: string;
  placeId?: string;
  resolvedLocation?: LocationSelection;
  rawGoogleSuggestion?: unknown;
}

export interface GoogleAddressComponentLike {
  longText?: string | null;
  shortText?: string | null;
  long_name?: string | null;
  short_name?: string | null;
  types?: string[];
}

const CITY_ALIASES: Record<string, string> = {
  bangalore: 'Bengaluru',
  'bangalore urban': 'Bengaluru',
  'bengaluru urban': 'Bengaluru',
  mysore: 'Mysuru',
  bombay: 'Mumbai',
  'mumbai suburban': 'Mumbai',
  calcutta: 'Kolkata',
  delhi: 'New Delhi',
  'south delhi': 'New Delhi',
  'new delhi': 'New Delhi',
  gurgaon: 'Gurugram',
  madras: 'Chennai',
  poona: 'Pune',
  baroda: 'Vadodara',
  trivandrum: 'Thiruvananthapuram',
  cochin: 'Kochi',
  benares: 'Varanasi',
  allahabad: 'Prayagraj',
};

export function normalizeIndianCityName(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  const key = cleaned.toLowerCase();
  return CITY_ALIASES[key] || cleaned;
}

export function cityMatches(providerCity: string, selectedCity: string): boolean {
  const a = normalizeIndianCityName(providerCity).toLowerCase();
  const b = normalizeIndianCityName(selectedCity).toLowerCase();
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export function districtMatches(
  providerDistrict: string,
  selectedDistrict: string,
  selectedCity?: string
): boolean {
  const a = normalizeIndianCityName(providerDistrict).toLowerCase();
  const b = normalizeIndianCityName(selectedDistrict).toLowerCase();
  const c = selectedCity ? normalizeIndianCityName(selectedCity).toLowerCase() : '';
  if (a && b && (a === b || a.includes(b) || b.includes(a))) return true;
  if (a && c && (a === c || a.includes(c) || c.includes(a))) return true;
  return false;
}

export function stateMatches(providerState: string, selectedState: string): boolean {
  const a = providerState.trim().toLowerCase();
  const b = selectedState.trim().toLowerCase();
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export function formatLocationLabel(area: string | undefined, city: string, state: string): string {
  const cleanArea = (area || '').trim();
  const cleanCity = city.trim();
  const cleanState = state.trim();
  if (cleanArea && cleanCity && cleanArea.toLowerCase() !== cleanCity.toLowerCase()) {
    return `${cleanArea}, ${cleanCity}`;
  }
  if (cleanCity && cleanState && cleanCity.toLowerCase() !== cleanState.toLowerCase()) {
    return `${cleanCity}, ${cleanState}`;
  }
  return cleanArea || cleanCity || cleanState || 'Selected Location';
}

export function findNearestSeedLocation(lat: number, lng: number): LocationSelection {
  let nearest = INDIA_LOCATIONS[0];
  let bestDist = Infinity;
  for (const loc of INDIA_LOCATIONS) {
    const d = haversineDistanceKm(lat, lng, loc.lat, loc.lng);
    if (d < bestDist) {
      bestDist = d;
      nearest = loc;
    }
  }
  return nearest;
}

export function parseGoogleAddressComponents(
  components: GoogleAddressComponentLike[] | undefined | null,
  formattedAddress: string,
  displayName: string | undefined,
  lat: number,
  lng: number,
  placeId?: string,
  source: LocationSelection['source'] = 'search',
  viewportBounds?: ViewportBounds
): LocationSelection {
  const list = Array.isArray(components) ? components : [];
  const getComp = (...targetTypes: string[]): string => {
    for (const target of targetTypes) {
      const found = list.find((c) => Array.isArray(c.types) && c.types.includes(target));
      if (found) {
        const val = (found.longText ?? found.long_name ?? found.shortText ?? found.short_name ?? '').trim();
        if (val) return val;
      }
    }
    return '';
  };

  const sublocality = getComp(
    'sublocality_level_1',
    'sublocality',
    'neighborhood',
    'sublocality_level_2',
    'sublocality_level_3'
  );
  const locality = getComp('locality', 'postal_town', 'administrative_area_level_3');
  const rawDistrict = getComp('administrative_area_level_2', 'administrative_area_level_3');
  const state = getComp('administrative_area_level_1');
  const pincode = getComp('postal_code');
  const landmarkOrPoi = getComp('point_of_interest', 'establishment', 'premise', 'route');

  const normalizedCity = normalizeIndianCityName(locality || rawDistrict || sublocality);
  const fallbackSeed = findNearestSeedLocation(lat, lng);

  const city = normalizedCity || fallbackSeed.city;
  const district = rawDistrict || normalizedCity || fallbackSeed.district;
  const finalState = state || fallbackSeed.state;
  const area =
    sublocality ||
    (displayName && displayName.toLowerCase() !== city.toLowerCase() ? displayName : '') ||
    landmarkOrPoi ||
    city;

  return {
    level: 'city',
    displayName: formatLocationLabel(area, city, finalState),
    area,
    address: formattedAddress || formatLocationLabel(area, city, finalState),
    city,
    district,
    state: finalState,
    pincode,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    viewportBounds,
    source,
    placeId,
    updatedAt: new Date().toISOString(),
  };
}

export interface PhotonGeoFeature {
  geometry?: {
    coordinates?: [number, number]; // [lng, lat]
  };
  properties?: {
    osm_id?: number | string;
    osm_type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    suburb?: string;
    district?: string;
    locality?: string;
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
    osm_value?: string;
  };
}

export function parseOsmPhotonFeature(
  feature: PhotonGeoFeature,
  source: LocationSelection['source'] = 'search'
): LocationSelection | null {
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const [lng, lat] = coords;
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return null;
  }

  const p = feature.properties || {};
  const rawCity = p.city || p.town || p.village || p.locality || p.county || '';
  const city = normalizeIndianCityName(rawCity) || findNearestSeedLocation(lat, lng).city;
  const area =
    p.suburb ||
    p.locality ||
    p.district ||
    (p.name && p.name.toLowerCase() !== city.toLowerCase() ? p.name : '') ||
    p.street ||
    city;
  const district = p.county || p.district || city;
  const state = p.state || findNearestSeedLocation(lat, lng).state;
  const pincode = p.postcode || '';

  const addressParts = [
    p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street || p.name,
    area !== p.name ? area : '',
    city,
    state,
    pincode,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  const uniqueParts: string[] = [];
  for (const part of addressParts) {
    if (!uniqueParts.some((u) => u.toLowerCase() === part.toLowerCase())) {
      uniqueParts.push(part);
    }
  }

  return {
    level: 'city',
    displayName: formatLocationLabel(area, city, state),
    area,
    address: uniqueParts.join(', ') || formatLocationLabel(area, city, state),
    city,
    district,
    state,
    pincode,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    source,
    placeId: p.osm_id ? `osm_${p.osm_type || 'n'}_${p.osm_id}` : undefined,
    updatedAt: new Date().toISOString(),
  };
}

export interface NominatimReversePayload {
  display_name?: string;
  lat?: string | number;
  lon?: string | number;
  place_id?: string | number;
  address?: {
    house_number?: string;
    road?: string;
    neighbourhood?: string;
    suburb?: string;
    city_district?: string;
    locality?: string;
    village?: string;
    town?: string;
    city?: string;
    state_district?: string;
    county?: string;
    state?: string;
    postcode?: string;
  };
}

export function parseOsmNominatimResult(
  payload: NominatimReversePayload,
  fallbackLat: number,
  fallbackLng: number,
  source: LocationSelection['source'] = 'gps'
): LocationSelection {
  const lat = Number(payload.lat ?? fallbackLat);
  const lng = Number(payload.lon ?? fallbackLng);
  const a = payload.address || {};
  const rawCity = a.city || a.town || a.village || a.state_district || a.county || '';
  const fallback = findNearestSeedLocation(lat, lng);
  const city = normalizeIndianCityName(rawCity) || fallback.city;
  const area =
    a.suburb ||
    a.neighbourhood ||
    a.locality ||
    a.city_district ||
    a.village ||
    a.road ||
    city;
  const district = a.state_district || a.county || a.city_district || city;
  const state = a.state || fallback.state;
  const pincode = a.postcode || '';

  return {
    level: 'city',
    displayName: formatLocationLabel(area, city, state),
    area,
    address: payload.display_name || formatLocationLabel(area, city, state),
    city,
    district,
    state,
    pincode,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    source,
    placeId: payload.place_id ? `nom_${payload.place_id}` : undefined,
    updatedAt: new Date().toISOString(),
  };
}

export function detectIsDesktopPlatform(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0
): boolean {
  const ua = userAgent.toLowerCase();
  if (/android|iphone|ipad|ipod|mobile|iemobile|opera mini/.test(ua)) {
    return false;
  }
  if (maxTouchPoints > 1 && /macintosh/.test(ua)) {
    // iPadOS Safari in desktop mode
    return false;
  }
  return true;
}

export function addRecentLocationList(
  existing: LocationSelection[],
  next: LocationSelection,
  maxItems = 6
): LocationSelection[] {
  const label = (next.displayName || formatLocationLabel(next.area, next.city, next.state)).toLowerCase();
  const roundedLat = next.lat.toFixed(3);
  const roundedLng = next.lng.toFixed(3);

  const normalizedNext: LocationSelection = {
    ...next,
    displayName: next.displayName || formatLocationLabel(next.area, next.city, next.state),
    updatedAt: new Date().toISOString(),
  };

  const filtered = existing.filter((item) => {
    const itemLabel = (item.displayName || formatLocationLabel(item.area, item.city, item.state)).toLowerCase();
    const sameLabel = itemLabel === label;
    const sameCoords = item.lat.toFixed(3) === roundedLat && item.lng.toFixed(3) === roundedLng;
    return !sameLabel && !sameCoords;
  });

  return [normalizedNext, ...filtered].slice(0, maxItems);
}

export function toSavedPlace(label: SavedPlaceLabel, loc: LocationSelection): SavedPlace {
  const area = loc.area || loc.city;
  return {
    label,
    displayName: loc.displayName || formatLocationLabel(area, loc.city, loc.state),
    area,
    address: loc.address || formatLocationLabel(area, loc.city, loc.state),
    city: loc.city,
    district: loc.district,
    state: loc.state,
    pincode: loc.pincode || '',
    lat: loc.lat,
    lng: loc.lng,
    viewportBounds: loc.viewportBounds,
    placeId: loc.placeId,
    updatedAt: new Date().toISOString(),
  };
}

export function upsertSavedPlaceList(existing: SavedPlace[], nextPlace: SavedPlace): SavedPlace[] {
  const rest = existing.filter((p) => p.label !== nextPlace.label);
  const merged = [nextPlace, ...rest];
  // Always keep Home before Work for predictable UI
  return merged.sort((a, b) => (a.label === 'Home' ? -1 : b.label === 'Home' ? 1 : 0));
}

export interface DetectedCoordinates {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  isCapacitorNative: boolean;
  isDesktopApproximate: boolean;
}

interface CapacitorGeolocationPluginLike {
  requestPermissions?: () => Promise<{ location?: string; coarseLocation?: string }>;
  getCurrentPosition: (opts: {
    enableHighAccuracy?: boolean;
    timeout?: number;
    maximumAge?: number;
  }) => Promise<{ coords: { latitude: number; longitude: number; accuracy?: number } }>;
}

/**
 * Uses @capacitor/geolocation when running inside the Android Capacitor shell,
 * and browser navigator.geolocation with enableHighAccuracy on web.
 */
export async function detectDeviceCoordinates(): Promise<DetectedCoordinates> {
  const win = typeof window !== 'undefined' ? (window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: { Geolocation?: CapacitorGeolocationPluginLike };
    };
  }) : undefined;

  const capGeo = win?.Capacitor?.Plugins?.Geolocation;
  const isCapacitorNative = Boolean(win?.Capacitor?.isNativePlatform?.() && capGeo);

  if (isCapacitorNative && capGeo) {
    if (typeof capGeo.requestPermissions === 'function') {
      const perm = await capGeo.requestPermissions();
      if (perm.location === 'denied' && perm.coarseLocation === 'denied') {
        throw new Error('PERMISSION_DENIED');
      }
    }
    const pos = await capGeo.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0,
    });
    return {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracyMeters: typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy) : undefined,
      isCapacitorNative: true,
      isDesktopApproximate: false,
    };
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('GEOLOCATION_UNAVAILABLE');
  }

  return new Promise<DetectedCoordinates>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const accuracy =
          typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy) : undefined;
        const isDesktop = detectIsDesktopPlatform();
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: accuracy,
          isCapacitorNative: false,
          // On desktop browsers (Wi-Fi/IP-based location), always label Approximate
          isDesktopApproximate: isDesktop || (typeof accuracy === 'number' && accuracy > 250),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('PERMISSION_DENIED'));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('POSITION_TIMEOUT'));
        } else {
          reject(new Error('POSITION_UNAVAILABLE'));
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  });
}
