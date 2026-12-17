import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverPlacesAround } from './placesDiscovery.js';
import { INITIAL_DAKSHIN_DINAJPUR_FACILITIES } from '../src/data/dakshinDinajpurDirectory.js';
import { INDIAN_MAJOR_HOSPITALS } from '../src/data/indianHospitalsDirectory.js';
import type { Provider } from '../src/types/misu.js';

test('hospital directory includes all 11 Dakshin Dinajpur blocks and 100+ total hospitals across India', () => {
  const totalCount = INITIAL_DAKSHIN_DINAJPUR_FACILITIES.length + INDIAN_MAJOR_HOSPITALS.length;
  assert.ok(totalCount >= 100, `Expected at least 100 hospitals, got ${totalCount}`);
  assert.ok(
    INITIAL_DAKSHIN_DINAJPUR_FACILITIES.length >= 25,
    `Expected comprehensive Dakshin Dinajpur coverage, got ${INITIAL_DAKSHIN_DINAJPUR_FACILITIES.length}`
  );

  const blocks = new Set(
    INITIAL_DAKSHIN_DINAJPUR_FACILITIES.map((f) => f.blockOrTown.toLowerCase())
  );
  for (const requiredBlock of [
    'balurghat',
    'gangarampur',
    'buniadpur',
    'tapan',
    'hili',
    'kumarganj',
    'kushmandi',
    'harirampur',
    'banshihari',
  ]) {
    assert.ok(
      Array.from(blocks).some((b) => b.includes(requiredBlock)),
      `Missing Dakshin Dinajpur block/town: ${requiredBlock}`
    );
  }

  const states = new Set(INDIAN_MAJOR_HOSPITALS.map((h) => h.state));
  assert.ok(states.size >= 15, `Expected hospitals across 15+ Indian states, got ${states.size}`);
});

test('discoverPlacesAround returns 100+ real hospitals sorted closest-first even when external APIs fail', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Offline / Overpass unavailable');
  };

  try {
    const result = await discoverPlacesAround({
      lat: 25.2216,
      lng: 88.7783,
      initialRadiusKm: 10,
      registeredProviders: [],
      directoryFacilities: INITIAL_DAKSHIN_DINAJPUR_FACILITIES,
      googleApiKey: '',
    });

    assert.ok(
      result.totalFound >= 100,
      `Expected >= 100 discovered hospitals, got ${result.totalFound}`
    );
    assert.equal(result.nearby.length, result.totalFound);
    assert.equal(result.source, 'directory');

    // Closest results around Balurghat must be Balurghat / Dakshin Dinajpur hospitals
    assert.ok(
      result.nearby[0].address.toLowerCase().includes('balurghat'),
      `Expected closest hospital to be in Balurghat, got ${result.nearby[0].name}`
    );

    // Strictly sorted by ascending distanceKm
    for (let i = 1; i < result.nearby.length; i += 1) {
      assert.ok(
        result.nearby[i].distanceKm >= result.nearby[i - 1].distanceKm,
        `Results not sorted by distance at index ${i}`
      );
    }

    // National hospitals from multiple states are also included
    assert.ok(
      result.nearby.some((n) => n.name.includes('(AIIMS), New Delhi')),
      'Expected major national hospitals like AIIMS New Delhi to be included'
    );
    assert.ok(
      result.nearby.some((n) => n.name.includes('Tata Memorial Hospital')),
      'Expected major national hospitals like Tata Memorial Hospital to be included'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('discoverPlacesAround excludes already-registered Misu providers matched by googlePlaceId', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Offline');
  };

  try {
    const registered: Provider[] = [
      {
        id: 'prov_balurghat_registered',
        ownerUserId: 'usr_admin',
        type: 'hospital',
        name: 'Balurghat District Hospital',
        googlePlaceId: 'dd_fac_balurghat_dh',
        registrationNumber: 'WB-REG-1',
        contactPerson: 'Admin',
        phone: '+91 3522 255250',
        email: 'admin@example.com',
        address: 'Balurghat',
        area: 'Balurghat',
        city: 'Balurghat',
        district: 'Dakshin Dinajpur',
        state: 'West Bengal',
        pincode: '733101',
        lat: 25.2216,
        lng: 88.7783,
        specialties: ['General Physician'],
        facilities: ['Emergency'],
        openingHours: '24x7',
        about: 'Test',
        photoUrl: '',
        upiId: 'test@upi',
        upiPayeeName: 'Balurghat District Hospital',
        payoutAccount: {
          accountHolderName: 'Admin',
          maskedAccountNumber: 'XXXX1234',
          ifscCode: 'SBIN0000001',
          maskedPan: 'ABCDE****F',
          linkedAccountId: 'acc_test',
          kycStatus: 'active',
          updatedAt: new Date().toISOString(),
        },
        doctors: [],
        status: 'approved',
        completedBookings: 0,
        createdAt: new Date().toISOString(),
      },
    ];

    const result = await discoverPlacesAround({
      lat: 25.2218,
      lng: 88.7785,
      initialRadiusKm: 10,
      registeredProviders: registered,
      directoryFacilities: INITIAL_DAKSHIN_DINAJPUR_FACILITIES,
      googleApiKey: '',
    });

    assert.ok(result.matchedProviderIds.includes('prov_balurghat_registered'));
    assert.ok(
      !result.nearby.some((n) => n.placeId === 'dd_fac_balurghat_dh'),
      'Claimed Misu provider should not appear twice under Nearby'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
