import { INITIAL_DAKSHIN_DINAJPUR_FACILITIES } from '../src/data/dakshinDinajpurDirectory.js';
import { INDIAN_MAJOR_HOSPITALS } from '../src/data/indianHospitalsDirectory.js';
import type {
  DirectoryFacility,
  FacilityKind,
  NearbyPlace,
  PlaceDiscoveryResponse,
  Provider,
} from '../src/types/misu.js';

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.shortFormattedAddress',
  'places.location',
  'places.types',
  'places.primaryType',
  'places.nationalPhoneNumber',
  'places.websiteUri',
  'places.googleMapsUri',
].join(',');

interface CellCacheEntry {
  expiresAt: number;
  response: Omit<PlaceDiscoveryResponse, 'matchedProviderIds'>;
  places: NearbyPlace[];
}

const discoveryCache = new Map<string, CellCacheEntry>();
const CELL_CACHE_TTL_MS = 5 * 60 * 1000;
let googlePlacesCircuitBrokenUntil = 0;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

function classifyGoogleTypes(types: string[] = [], name = ''): NearbyPlace['categoryLabel'] {
  const lowerName = name.toLowerCase();
  if (lowerName.includes('medical college')) return 'Medical College';
  if (lowerName.includes('nursing home')) return 'Nursing Home';
  if (lowerName.includes('diagnostic') || lowerName.includes('pathology') || lowerName.includes('scan')) {
    return 'Diagnostic Centre';
  }
  if (types.includes('hospital')) return 'Hospital';
  if (types.includes('medical_lab')) return 'Diagnostic Centre';
  if (types.includes('doctor') || lowerName.includes('dr.')) return 'Doctor Clinic';
  return 'Clinic';
}

function classifyOsmTag(amenity = '', name = ''): NearbyPlace['categoryLabel'] {
  const lowerName = name.toLowerCase();
  if (lowerName.includes('medical college')) return 'Medical College';
  if (lowerName.includes('nursing home')) return 'Nursing Home';
  if (lowerName.includes('diagnostic') || lowerName.includes('pathology')) return 'Diagnostic Centre';
  if (amenity === 'hospital') return 'Hospital';
  if (amenity === 'doctors') return 'Doctor Clinic';
  return 'Clinic';
}

function mapFacilityKindToCategory(kind: FacilityKind, name: string): NearbyPlace['categoryLabel'] {
  if (name.toLowerCase().includes('medical college')) return 'Medical College';
  switch (kind) {
    case 'District Hospital':
    case 'Sub-Divisional Hospital':
    case 'Rural Hospital':
      return 'Hospital';
    case 'Private Hospital / Nursing Home':
      return 'Nursing Home';
    case 'Diagnostic Centre':
      return 'Diagnostic Centre';
    case 'BPHC / CHC':
    case 'PHC':
    case 'Clinic':
    default:
      return 'Clinic';
  }
}

function normalizeName(s: string): string {
  return s
    .split('|')[0]
    .toLowerCase()
    .replace(/institute of post graduate medical education\s*(?:&|and)?\s*research/g, 'ipgmer')
    .replace(/\b(and|the|of)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function matchesRegisteredProvider(place: NearbyPlace, providers: Provider[]): Provider | undefined {
  for (const prov of providers) {
    if (prov.googlePlaceId && prov.googlePlaceId === place.placeId) {
      return prov;
    }
    const dist = haversineKm(prov.lat, prov.lng, place.lat, place.lng);
    if (dist <= 0.25 && normalizeName(prov.name) === normalizeName(place.name)) {
      return prov;
    }
  }
  return undefined;
}

function buildDirectoryPlaces(directoryFacilities?: DirectoryFacility[]): NearbyPlace[] {
  const ddList = (
    directoryFacilities && directoryFacilities.length > 0
      ? directoryFacilities
      : INITIAL_DAKSHIN_DINAJPUR_FACILITIES
  ).filter((f) => f.status !== 'on_misu');

  const ddPlaces: NearbyPlace[] = ddList.map((f) => ({
    placeId: f.id,
    name: f.name,
    categoryLabel: mapFacilityKindToCategory(f.type, f.name),
    address: f.fullAddress,
    area: `${f.blockOrTown}, Dakshin Dinajpur`,
    lat: f.lat,
    lng: f.lng,
    distanceKm: 0,
    phone: f.phone || undefined,
    website: f.sourceUrl,
    source: 'directory',
  }));

  const nationalPlaces: NearbyPlace[] = INDIAN_MAJOR_HOSPITALS.map((h) => ({
    placeId: h.placeId,
    name: h.name,
    categoryLabel: h.categoryLabel,
    address: h.address,
    area: h.area || h.city,
    lat: h.lat,
    lng: h.lng,
    distanceKm: 0,
    phone: h.phone,
    website: h.website,
    googleMapsUri: h.googleMapsUri,
    source: 'directory',
  }));

  return [...ddPlaces, ...nationalPlaces];
}

async function queryGooglePlacesNearbyAndText(
  apiKey: string,
  lat: number,
  lng: number,
  radiusMeters: number,
  includeTextSearch: boolean
): Promise<{ places: NearbyPlace[]; fatalStatus?: number }> {
  const cappedRadius = Math.min(50000, Math.max(1000, Math.round(radiusMeters)));
  const collected = new Map<string, NearbyPlace>();

  const headers = {
    'Content-Type': 'application/json',
    'X-Goog-Api-Key': apiKey,
    'X-Goog-FieldMask': FIELD_MASK,
    'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
  };

  // 1. Places API (New) Nearby Search
  const nearbyRes = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      includedTypes: ['hospital', 'doctor', 'medical_lab'],
      maxResultCount: 20,
      locationRestriction: {
        circle: {
          center: { latitude: lat, longitude: lng },
          radius: cappedRadius,
        },
      },
    }),
    signal: AbortSignal.timeout(4500),
  });

  if (nearbyRes.status === 429 || nearbyRes.status === 403 || nearbyRes.status === 400) {
    return { places: [], fatalStatus: nearbyRes.status };
  }

  if (nearbyRes.ok) {
    const data = (await nearbyRes.json()) as { places?: Array<Record<string, any>> };
    for (const p of data.places || []) {
      const pLat = p.location?.latitude;
      const pLng = p.location?.longitude;
      const pName = p.displayName?.text || '';
      if (!p.id || typeof pLat !== 'number' || typeof pLng !== 'number' || !pName) continue;
      collected.set(p.id, {
        placeId: p.id,
        name: pName,
        categoryLabel: classifyGoogleTypes(p.types, pName),
        address: p.shortFormattedAddress || p.formattedAddress || 'Address available on Maps',
        area: p.shortFormattedAddress || p.formattedAddress || '',
        lat: pLat,
        lng: pLng,
        distanceKm: 0,
        phone: p.nationalPhoneNumber || undefined,
        website: p.websiteUri || undefined,
        googleMapsUri: p.googleMapsUri || undefined,
        source: 'google',
      });
    }
  }

  // 2. Places API (New) Text Search to also capture nursing homes & medical colleges
  if (includeTextSearch && collected.size < 20) {
    const textRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        textQuery: 'hospital clinic nursing home medical college doctor clinic',
        maxResultCount: 20,
        regionCode: 'IN',
        locationBias: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius: cappedRadius,
          },
        },
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (textRes.status === 429 || textRes.status === 403 || textRes.status === 400) {
      return { places: Array.from(collected.values()), fatalStatus: textRes.status };
    }

    if (textRes.ok) {
      const data = (await textRes.json()) as { places?: Array<Record<string, any>> };
      for (const p of data.places || []) {
        const pLat = p.location?.latitude;
        const pLng = p.location?.longitude;
        const pName = p.displayName?.text || '';
        if (!p.id || typeof pLat !== 'number' || typeof pLng !== 'number' || !pName) continue;
        if (!collected.has(p.id)) {
          collected.set(p.id, {
            placeId: p.id,
            name: pName,
            categoryLabel: classifyGoogleTypes(p.types, pName),
            address: p.shortFormattedAddress || p.formattedAddress || 'Address available on Maps',
            area: p.shortFormattedAddress || p.formattedAddress || '',
            lat: pLat,
            lng: pLng,
            distanceKm: 0,
            phone: p.nationalPhoneNumber || undefined,
            website: p.websiteUri || undefined,
            googleMapsUri: p.googleMapsUri || undefined,
            source: 'google',
          });
        }
      }
    }
  }

  return { places: Array.from(collected.values()) };
}

async function queryOsmOverpass(
  lat: number,
  lng: number,
  radiusMeters: number
): Promise<NearbyPlace[]> {
  const cappedRadius = Math.min(50000, Math.max(2000, Math.round(radiusMeters)));
  const overpassQuery = `[out:json][timeout:5];(nwr["amenity"~"^(hospital|clinic|doctors)$"](around:${cappedRadius},${lat.toFixed(5)},${lng.toFixed(5)}););out center 45;`;

  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'MisuHealthcareApp/1.0',
    },
    body: `data=${encodeURIComponent(overpassQuery)}`,
    signal: AbortSignal.timeout(3500),
  });

  if (!res.ok) return [];
  const data = (await res.json()) as {
    elements?: Array<{
      id: number;
      type: string;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>;
  };

  const out: NearbyPlace[] = [];
  for (const el of data.elements || []) {
    const elLat = el.lat ?? el.center?.lat;
    const elLng = el.lon ?? el.center?.lon;
    const tags = el.tags || {};
    const name = tags.name || tags['name:en'];
    if (!name || typeof elLat !== 'number' || typeof elLng !== 'number') continue;
    const addrParts = [
      tags['addr:street'],
      tags['addr:suburb'] || tags['addr:neighbourhood'],
      tags['addr:city'] || tags['addr:town'] || tags['addr:village'],
      tags['addr:district'],
    ].filter(Boolean);
    out.push({
      placeId: `osm_${el.type}_${el.id}`,
      name,
      categoryLabel: classifyOsmTag(tags.amenity, name),
      address: addrParts.join(', ') || 'Location via OpenStreetMap',
      area: tags['addr:city'] || tags['addr:town'] || tags['addr:suburb'] || '',
      lat: elLat,
      lng: elLng,
      distanceKm: 0,
      phone: tags.phone || tags['contact:phone'] || undefined,
      website: tags.website || tags['contact:website'] || undefined,
      source: 'osm',
    });
  }
  return out;
}

function getMultiCenterPoints(lat: number, lng: number): Array<{ lat: number; lng: number }> {
  // ~65 km offsets in cardinal directions; 50 km radius from each covers ~115-120 km radius around center
  const dLat = 0.58;
  const dLng = 0.58 / Math.max(0.25, Math.cos((lat * Math.PI) / 180));
  return [
    { lat: lat + dLat, lng },
    { lat: lat - dLat, lng },
    { lat, lng: lng + dLng },
    { lat, lng: lng - dLng },
  ];
}

export async function discoverPlacesAround(params: {
  lat: number;
  lng: number;
  initialRadiusKm?: number;
  registeredProviders: Provider[];
  directoryFacilities?: DirectoryFacility[];
  googleApiKey?: string;
}): Promise<PlaceDiscoveryResponse> {
  const { lat, lng, registeredProviders, directoryFacilities } = params;
  const initialKm = Math.max(5, Math.min(50, params.initialRadiusKm || 10));
  const cellKey = `${lat.toFixed(2)}_${lng.toFixed(2)}_${Math.round(initialKm)}`;

  const directoryCatalog = buildDirectoryPlaces(directoryFacilities);

  const applyDeduplicationAndMatch = (
    rawPlaces: NearbyPlace[],
    widenedToKm: number,
    source: PlaceDiscoveryResponse['source'],
    quotaExceeded?: boolean,
    notice?: string
  ): PlaceDiscoveryResponse => {
    const matchedIds: string[] = [];
    const nearby: NearbyPlace[] = [];
    const seenPlaceIds = new Set<string>();
    const seenNormalized = new Array<{ norm: string; lat: number; lng: number }>();

    // Live Google / OSM places come first, then verified public hospital directory
    const combinedRaw = [...rawPlaces, ...directoryCatalog];

    for (const p of combinedRaw) {
      if (seenPlaceIds.has(p.placeId)) continue;
      const norm = normalizeName(p.name);
      const isDuplicate = seenNormalized.some(
        (existing) =>
          (existing.norm === norm || existing.norm.includes(norm) || norm.includes(existing.norm)) &&
          haversineKm(existing.lat, existing.lng, p.lat, p.lng) <= 0.6
      );
      if (isDuplicate) continue;

      seenPlaceIds.add(p.placeId);
      seenNormalized.push({ norm, lat: p.lat, lng: p.lng });

      const distanceKm = haversineKm(lat, lng, p.lat, p.lng);
      const enriched = { ...p, distanceKm };
      const matched = matchesRegisteredProvider(enriched, registeredProviders);
      if (matched) {
        if (!matchedIds.includes(matched.id)) matchedIds.push(matched.id);
      } else {
        nearby.push(enriched);
      }
    }

    nearby.sort((a, b) => a.distanceKm - b.distanceKm);

    const hasLiveOsm = nearby.some((n) => n.source === 'osm');
    const hasLiveGoogle = nearby.some((n) => n.source === 'google');
    const effectiveSource: PlaceDiscoveryResponse['source'] = hasLiveGoogle
      ? 'google'
      : hasLiveOsm
        ? 'osm'
        : source === 'google'
          ? 'directory'
          : 'directory';

    const attribution =
      effectiveSource === 'google'
        ? 'Google Maps & Public Health Directory'
        : effectiveSource === 'osm'
          ? '© OpenStreetMap contributors & Public Health Directory'
          : 'Public Health Portals (WB Health, NHM) & © OpenStreetMap contributors';

    return {
      nearby,
      matchedProviderIds: matchedIds,
      widenedToKm,
      widened: widenedToKm > initialKm,
      source: effectiveSource,
      attribution,
      quotaExceeded,
      notice,
      totalFound: nearby.length,
    };
  };

  const cached = discoveryCache.get(cellKey);
  if (cached && cached.expiresAt > Date.now()) {
    return applyDeduplicationAndMatch(
      cached.places,
      cached.response.widenedToKm,
      cached.response.source,
      cached.response.quotaExceeded,
      cached.response.notice
    );
  }

  const googleKey = (params.googleApiKey || '').trim();
  const canUseGoogle = Boolean(googleKey) && Date.now() > googlePlacesCircuitBrokenUntil;

  const merged = new Map<string, NearbyPlace>();
  let widenedToKm = initialKm;
  let source: PlaceDiscoveryResponse['source'] = canUseGoogle ? 'google' : 'osm';
  let quotaExceeded = false;
  let notice: string | undefined;

  if (canUseGoogle) {
    const steps = Array.from(new Set([initialKm, 10, 25, 50].filter((km) => km >= initialKm))).sort(
      (a, b) => a - b
    );
    for (const radiusKm of steps) {
      widenedToKm = radiusKm;
      try {
        const res = await queryGooglePlacesNearbyAndText(
          googleKey,
          lat,
          lng,
          radiusKm * 1000,
          radiusKm <= 25
        );
        if (res.fatalStatus) {
          googlePlacesCircuitBrokenUntil = Date.now() + 10 * 60 * 1000;
          quotaExceeded = res.fatalStatus === 429 || res.fatalStatus === 403;
          notice =
            'Google Places quota/billing limit reached; showing verified hospital directory & OpenStreetMap results.';
          source = 'osm';
          break;
        }
        for (const p of res.places) merged.set(p.placeId, p);
        if (merged.size >= 20) break;
      } catch {
        source = 'osm';
        break;
      }
    }

    // Beyond 50 km -> multi-center points up to ~120 km if still fewer than 20 results
    if (source === 'google' && merged.size < 20) {
      widenedToKm = 120;
      const centers = getMultiCenterPoints(lat, lng);
      const batch = await Promise.all(
        centers.map((pt) =>
          queryGooglePlacesNearbyAndText(googleKey, pt.lat, pt.lng, 50000, false).catch(() => ({
            places: [] as NearbyPlace[],
            fatalStatus: undefined,
          }))
        )
      );
      for (const res of batch) {
        if (res.fatalStatus) {
          quotaExceeded = true;
          notice = 'Google Places quota limit reached while expanding to 120 km.';
          break;
        }
        for (const p of res.places) merged.set(p.placeId, p);
      }
    }
  }

  // OpenStreetMap Overpass Fallback (quick 1-shot lookup so slow Overpass never blocks serverless response)
  if (source === 'osm' || merged.size === 0) {
    source = 'osm';
    const localDirectoryCount = directoryCatalog.filter(
      (p) => haversineKm(lat, lng, p.lat, p.lng) <= 50
    ).length;

    const osmRadii = localDirectoryCount >= 15 ? [initialKm] : [initialKm, 25];
    for (const rKm of osmRadii) {
      widenedToKm = Math.max(widenedToKm, rKm);
      try {
        const osmResults = await queryOsmOverpass(lat, lng, rKm * 1000);
        for (const p of osmResults) merged.set(p.placeId, p);
        if (merged.size + localDirectoryCount >= 15) break;
      } catch {
        break;
      }
    }
  }

  // Determine effective local widening radius from combined results
  const nearbyWithinInitial =
    Array.from(merged.values()).filter((p) => haversineKm(lat, lng, p.lat, p.lng) <= initialKm).length +
    directoryCatalog.filter((p) => haversineKm(lat, lng, p.lat, p.lng) <= initialKm).length;

  if (nearbyWithinInitial < 10) {
    const within50 =
      Array.from(merged.values()).filter((p) => haversineKm(lat, lng, p.lat, p.lng) <= 50).length +
      directoryCatalog.filter((p) => haversineKm(lat, lng, p.lat, p.lng) <= 50).length;
    widenedToKm = within50 >= 10 ? 50 : 120;
  }

  const allLivePlaces = Array.from(merged.values());
  discoveryCache.set(cellKey, {
    expiresAt: Date.now() + CELL_CACHE_TTL_MS,
    places: allLivePlaces,
    response: {
      nearby: [],
      widenedToKm,
      widened: widenedToKm > initialKm,
      source: allLivePlaces.length > 0 ? source : 'directory',
      quotaExceeded,
      notice,
      totalFound: allLivePlaces.length + directoryCatalog.length,
    },
  });

  return applyDeduplicationAndMatch(allLivePlaces, widenedToKm, source, quotaExceeded, notice);
}
