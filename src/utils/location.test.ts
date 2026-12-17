import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addRecentLocationList,
  cityMatches,
  detectIsDesktopPlatform,
  districtMatches,
  formatLocationLabel,
  normalizeIndianCityName,
  parseGoogleAddressComponents,
  parseOsmNominatimResult,
  parseOsmPhotonFeature,
  toSavedPlace,
  upsertSavedPlaceList,
} from './location';
import type { LocationSelection } from '../types/misu';

test('normalizeIndianCityName and alias matching work across common variants', () => {
  assert.equal(normalizeIndianCityName('Bangalore'), 'Bengaluru');
  assert.equal(normalizeIndianCityName('Calcutta'), 'Kolkata');
  assert.equal(normalizeIndianCityName('Bombay'), 'Mumbai');
  assert.equal(cityMatches('Bengaluru', 'Bangalore'), true);
  assert.equal(districtMatches('Bengaluru Urban', 'Bangalore Urban', 'Bengaluru'), true);
});

test('parseGoogleAddressComponents extracts area, city, district, state, and pincode', () => {
  const parsed = parseGoogleAddressComponents(
    [
      { longText: 'Salt Lake Sector V', types: ['sublocality_level_1', 'sublocality'] },
      { longText: 'Kolkata', types: ['locality'] },
      { longText: 'North 24 Parganas', types: ['administrative_area_level_2'] },
      { longText: 'West Bengal', types: ['administrative_area_level_1'] },
      { longText: '700091', types: ['postal_code'] },
    ],
    'Salt Lake Sector V, Kolkata, West Bengal 700091, India',
    'Salt Lake',
    22.5735,
    88.4331,
    'ChIJ_test_123'
  );

  assert.equal(parsed.area, 'Salt Lake Sector V');
  assert.equal(parsed.city, 'Kolkata');
  assert.equal(parsed.district, 'North 24 Parganas');
  assert.equal(parsed.state, 'West Bengal');
  assert.equal(parsed.pincode, '700091');
  assert.equal(parsed.displayName, 'Salt Lake Sector V, Kolkata');
  assert.equal(parsed.placeId, 'ChIJ_test_123');
});

test('parseOsmPhotonFeature maps Photon GeoJSON into normalized LocationSelection', () => {
  const parsed = parseOsmPhotonFeature({
    geometry: { coordinates: [77.6408, 12.9784] },
    properties: {
      osm_id: 101,
      osm_type: 'W',
      name: 'Apex Multispecialty Hospital',
      street: '100 Feet Road',
      suburb: 'Indiranagar',
      city: 'Bangalore',
      county: 'Bengaluru Urban',
      state: 'Karnataka',
      postcode: '560038',
    },
  });

  assert.ok(parsed);
  assert.equal(parsed.city, 'Bengaluru');
  assert.equal(parsed.area, 'Indiranagar');
  assert.equal(parsed.pincode, '560038');
  assert.equal(parsed.displayName, 'Indiranagar, Bengaluru');
  assert.equal(parsed.lat, 12.9784);
  assert.equal(parsed.lng, 77.6408);
});

test('parseOsmNominatimResult maps reverse geocoded Nominatim JSON accurately', () => {
  const parsed = parseOsmNominatimResult(
    {
      display_name: 'Salt Lake, Bidhannagar, Kolkata, West Bengal, 700064, India',
      lat: '22.5867',
      lon: '88.4171',
      place_id: 9876,
      address: {
        suburb: 'Salt Lake',
        city: 'Kolkata',
        state_district: 'North 24 Parganas',
        state: 'West Bengal',
        postcode: '700064',
      },
    },
    22.5867,
    88.4171,
    'gps'
  );

  assert.equal(parsed.displayName, 'Salt Lake, Kolkata');
  assert.equal(parsed.city, 'Kolkata');
  assert.equal(parsed.state, 'West Bengal');
  assert.equal(parsed.pincode, '700064');
  assert.equal(parsed.source, 'gps');
});

test('detectIsDesktopPlatform distinguishes desktop from mobile devices', () => {
  assert.equal(
    detectIsDesktopPlatform('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36', 0),
    true
  );
  assert.equal(
    detectIsDesktopPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36', 5),
    false
  );
  assert.equal(
    detectIsDesktopPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5),
    false
  );
});

test('recent searches deduplicate and cap at maxItems while saved places keep Home first', () => {
  const locA: LocationSelection = {
    level: 'city',
    displayName: 'Indiranagar, Bengaluru',
    area: 'Indiranagar',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 12.9784,
    lng: 77.6408,
    source: 'search',
  };
  const locB: LocationSelection = {
    level: 'city',
    displayName: 'Salt Lake, Kolkata',
    area: 'Salt Lake',
    city: 'Kolkata',
    district: 'Kolkata',
    state: 'West Bengal',
    lat: 22.5867,
    lng: 88.4171,
    source: 'search',
  };

  let recents = addRecentLocationList([], locA, 6);
  recents = addRecentLocationList(recents, locB, 6);
  recents = addRecentLocationList(recents, { ...locA }, 6);
  assert.equal(recents.length, 2);
  assert.equal(recents[0].displayName, 'Indiranagar, Bengaluru');

  const workPlace = toSavedPlace('Work', locB);
  const homePlace = toSavedPlace('Home', locA);
  let saved = upsertSavedPlaceList([], workPlace);
  saved = upsertSavedPlaceList(saved, homePlace);
  assert.equal(saved.length, 2);
  assert.equal(saved[0].label, 'Home');
  assert.equal(saved[1].label, 'Work');
  assert.equal(formatLocationLabel('Kolkata', 'Kolkata', 'West Bengal'), 'Kolkata, West Bengal');
});
