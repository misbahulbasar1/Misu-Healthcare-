import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAKSHIN_DINAJPUR_BLOCKS,
  INITIAL_DAKSHIN_DINAJPUR_DOCTORS,
  INITIAL_DAKSHIN_DINAJPUR_FACILITIES,
  computeDakshinDinajpurCoverage,
} from '../src/data/dakshinDinajpurDirectory.js';

test('covers both subdivisions and all 11 blocks/municipalities of Dakshin Dinajpur', () => {
  const coverage = computeDakshinDinajpurCoverage(
    INITIAL_DAKSHIN_DINAJPUR_FACILITIES,
    INITIAL_DAKSHIN_DINAJPUR_DOCTORS
  );

  assert.equal(coverage.blocks.length, DAKSHIN_DINAJPUR_BLOCKS.length);
  assert.ok(coverage.blocks.some((b) => b.subdivision === 'Balurghat'));
  assert.ok(coverage.blocks.some((b) => b.subdivision === 'Gangarampur'));
  assert.ok(coverage.lowCoverageBlocks.length > 0);
  assert.ok(!coverage.completenessNote.toLowerCase().includes('100% complete'));
});

test('public-source doctor listings never invent fees, slots, timings, phones, or ratings', () => {
  for (const doc of INITIAL_DAKSHIN_DINAJPUR_DOCTORS) {
    assert.equal(doc.status, 'not_on_misu');
    assert.ok(doc.sourceUrl.startsWith('https://'));
    assert.equal((doc as any).fee, undefined);
    assert.equal((doc as any).phone, undefined);
    assert.equal((doc as any).dailyLimit, undefined);
    assert.equal((doc as any).rating, undefined);
  }
});
