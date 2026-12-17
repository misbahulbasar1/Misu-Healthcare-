import type {
  DirectoryCoverageReport,
  DirectoryDoctor,
  DirectoryFacility,
  Provider,
} from '../types/misu.js';

export const DAKSHIN_DINAJPUR_BLOCKS: Array<{
  blockOrTown: string;
  subdivision: 'Balurghat' | 'Gangarampur';
}> = [
  { blockOrTown: 'Balurghat Municipality', subdivision: 'Balurghat' },
  { blockOrTown: 'Balurghat Block', subdivision: 'Balurghat' },
  { blockOrTown: 'Tapan', subdivision: 'Balurghat' },
  { blockOrTown: 'Kumarganj', subdivision: 'Balurghat' },
  { blockOrTown: 'Hili', subdivision: 'Balurghat' },
  { blockOrTown: 'Gangarampur Municipality', subdivision: 'Gangarampur' },
  { blockOrTown: 'Gangarampur Block', subdivision: 'Gangarampur' },
  { blockOrTown: 'Buniadpur Municipality', subdivision: 'Gangarampur' },
  { blockOrTown: 'Banshihari', subdivision: 'Gangarampur' },
  { blockOrTown: 'Kushmandi', subdivision: 'Gangarampur' },
  { blockOrTown: 'Harirampur', subdivision: 'Gangarampur' },
];

/**
 * Public-source directory entries compiled from official WB Health & Family Welfare,
 * Dakshin Dinajpur District Portal, NHM Facility Registry, and OpenStreetMap public tags.
 * Never claims 100% private clinic completeness.
 */
export const INITIAL_DAKSHIN_DINAJPUR_FACILITIES: DirectoryFacility[] = [
  {
    id: 'dd_fac_balurghat_dh',
    name: 'Balurghat District Hospital',
    type: 'District Hospital',
    fullAddress: 'Hospital Para, Balurghat, Dakshin Dinajpur, West Bengal 733101',
    blockOrTown: 'Balurghat Municipality',
    subdivision: 'Balurghat',
    lat: 25.2216,
    lng: 88.7783,
    sourceName: 'WB Dept. of Health & Family Welfare / Dakshin Dinajpur Portal',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_balurghat_ssh',
    name: 'Balurghat Super Specialty Hospital Wing',
    type: 'District Hospital',
    fullAddress: 'Raghunathpur, Balurghat, Dakshin Dinajpur, West Bengal 733101',
    blockOrTown: 'Balurghat Municipality',
    subdivision: 'Balurghat',
    lat: 25.2264,
    lng: 88.7819,
    sourceName: 'West Bengal Health Infrastructure Directory',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_balurghat_patiram',
    name: 'Patiram Primary Health Centre (PHC)',
    type: 'PHC',
    fullAddress: 'Patiram, Balurghat CD Block, Dakshin Dinajpur, West Bengal 733133',
    blockOrTown: 'Balurghat Block',
    subdivision: 'Balurghat',
    lat: 25.3358,
    lng: 88.7652,
    sourceName: 'National Health Mission (NHM) WB Facility List',
    sourceUrl: 'https://dakshindinajpur.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_khaspur_bphc',
    name: 'Khaspur Block Primary Health Centre',
    type: 'BPHC / CHC',
    fullAddress: 'Khaspur, Balurghat Block, Dakshin Dinajpur, West Bengal 733103',
    blockOrTown: 'Balurghat Block',
    subdivision: 'Balurghat',
    lat: 25.2651,
    lng: 88.8142,
    sourceName: 'WB Dept. of Health & Family Welfare',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_tapan_rh',
    name: 'Tapan Rural Hospital',
    type: 'Rural Hospital',
    fullAddress: 'Tapan, Dakshin Dinajpur, West Bengal 733127',
    blockOrTown: 'Tapan',
    subdivision: 'Balurghat',
    lat: 25.2842,
    lng: 88.5878,
    sourceName: 'Dakshin Dinajpur District Administration',
    sourceUrl: 'https://dakshindinajpur.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_tapan_kardaha',
    name: 'Kardaha Primary Health Centre',
    type: 'PHC',
    fullAddress: 'Kardaha, Tapan Block, Dakshin Dinajpur, West Bengal 733127',
    blockOrTown: 'Tapan',
    subdivision: 'Balurghat',
    lat: 25.3025,
    lng: 88.5248,
    sourceName: 'WB Dept. of Health & Family Welfare',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_kumarganj_bphc',
    name: 'Kumarganj Rural Hospital / BPHC',
    type: 'Rural Hospital',
    fullAddress: 'Kumarganj, Dakshin Dinajpur, West Bengal 733141',
    blockOrTown: 'Kumarganj',
    subdivision: 'Balurghat',
    lat: 25.4328,
    lng: 88.7235,
    sourceName: 'Dakshin Dinajpur District Portal',
    sourceUrl: 'https://dakshindinajpur.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_hili_rh',
    name: 'Hili Rural Hospital (BPHC)',
    type: 'Rural Hospital',
    fullAddress: 'Hili Bazar, Hili Block, Dakshin Dinajpur, West Bengal 733126',
    blockOrTown: 'Hili',
    subdivision: 'Balurghat',
    lat: 25.2762,
    lng: 88.9954,
    sourceName: 'WB Dept. of Health & Family Welfare',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_gangarampur_sdh',
    name: 'Gangarampur Sub-Divisional Hospital',
    type: 'Sub-Divisional Hospital',
    fullAddress: 'Gangarampur, Dakshin Dinajpur, West Bengal 733124',
    blockOrTown: 'Gangarampur Municipality',
    subdivision: 'Gangarampur',
    lat: 25.4018,
    lng: 88.5284,
    sourceName: 'WB Dept. of Health & Family Welfare',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_gangarampur_block_bphc',
    name: 'Beldangi / Gangarampur Block Health Unit',
    type: 'BPHC / CHC',
    fullAddress: 'Gangarampur CD Block, Dakshin Dinajpur, West Bengal 733124',
    blockOrTown: 'Gangarampur Block',
    subdivision: 'Gangarampur',
    lat: 25.4321,
    lng: 88.5455,
    sourceName: 'NHM Facility Registry / OpenStreetMap',
    sourceUrl: 'https://www.openstreetmap.org/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_buniadpur_uphc',
    name: 'Buniadpur Municipality Health Centre (Rashidpur RH Area)',
    type: 'PHC',
    fullAddress: 'Buniadpur Town, Dakshin Dinajpur, West Bengal 733121',
    blockOrTown: 'Buniadpur Municipality',
    subdivision: 'Gangarampur',
    lat: 25.3887,
    lng: 88.3976,
    sourceName: 'Dakshin Dinajpur District Portal',
    sourceUrl: 'https://dakshindinajpur.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_rashidpur_rh',
    name: 'Rashidpur Rural Hospital (Banshihari BPHC)',
    type: 'Rural Hospital',
    fullAddress: 'Rashidpur, Banshihari Block, Dakshin Dinajpur, West Bengal 733121',
    blockOrTown: 'Banshihari',
    subdivision: 'Gangarampur',
    lat: 25.3945,
    lng: 88.3822,
    sourceName: 'WB Dept. of Health & Family Welfare',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_kushmandi_bphc',
    name: 'Kushmandi Block Primary Health Centre',
    type: 'BPHC / CHC',
    fullAddress: 'Kushmandi, Dakshin Dinajpur, West Bengal 733132',
    blockOrTown: 'Kushmandi',
    subdivision: 'Gangarampur',
    lat: 25.5142,
    lng: 88.3612,
    sourceName: 'WB Dept. of Health & Family Welfare',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_harirampur_bphc',
    name: 'Harirampur Block Primary Health Centre',
    type: 'BPHC / CHC',
    fullAddress: 'Harirampur, Dakshin Dinajpur, West Bengal 733125',
    blockOrTown: 'Harirampur',
    subdivision: 'Gangarampur',
    lat: 25.3749,
    lng: 88.2681,
    sourceName: 'Dakshin Dinajpur District Portal',
    sourceUrl: 'https://dakshindinajpur.gov.in/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_osm_balurghat_diagnostic',
    name: 'Balurghat Diagnostic & Pathology Point (OSM)',
    type: 'Diagnostic Centre',
    fullAddress: 'Station Road Area, Balurghat, Dakshin Dinajpur, West Bengal 733101',
    blockOrTown: 'Balurghat Municipality',
    subdivision: 'Balurghat',
    lat: 25.2248,
    lng: 88.7749,
    sourceName: 'OpenStreetMap (© OpenStreetMap contributors)',
    sourceUrl: 'https://www.openstreetmap.org/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_fac_osm_gangarampur_nursing',
    name: 'Gangarampur Nursing Home Area Clinic (OSM)',
    type: 'Private Hospital / Nursing Home',
    fullAddress: 'Naya Bazar Area, Gangarampur, Dakshin Dinajpur, West Bengal 733124',
    blockOrTown: 'Gangarampur Municipality',
    subdivision: 'Gangarampur',
    lat: 25.4005,
    lng: 88.5322,
    sourceName: 'OpenStreetMap (© OpenStreetMap contributors)',
    sourceUrl: 'https://www.openstreetmap.org/',
    lastVerifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
];

/**
 * Public-source listed hospital doctors / published specialty duty units only.
 * STRICT RULE: Never invent consultation fees, slots, timings, phone numbers, photos,
 * experience, reviews, or ratings. Never include in bookable lists or ranking.
 */
export const INITIAL_DAKSHIN_DINAJPUR_DOCTORS: DirectoryDoctor[] = [
  {
    id: 'dd_doc_balurghat_med_1',
    facilityId: 'dd_fac_balurghat_dh',
    facilityName: 'Balurghat District Hospital',
    blockOrTown: 'Balurghat Municipality',
    name: 'Department of General Medicine Duty Roster (Public Notice)',
    department: 'General Medicine',
    qualification: 'MBBS / MD (Published Dept. Unit)',
    sourceName: 'Balurghat District Hospital Public OPD Notice',
    sourceUrl: 'https://dakshindinajpur.gov.in/',
    verifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_doc_balurghat_peds_1',
    facilityId: 'dd_fac_balurghat_dh',
    facilityName: 'Balurghat District Hospital',
    blockOrTown: 'Balurghat Municipality',
    name: 'Department of Pediatrics & SNCU Duty Unit (Public Notice)',
    department: 'Pediatrics',
    qualification: 'MBBS / DCH / MD (Published Dept. Unit)',
    sourceName: 'WB Health Official Portal',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    verifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_doc_balurghat_obgyn_1',
    facilityId: 'dd_fac_balurghat_dh',
    facilityName: 'Balurghat District Hospital',
    blockOrTown: 'Balurghat Municipality',
    name: 'Department of Obstetrics & Gynecology Unit (Public Notice)',
    department: 'Gynecology',
    qualification: 'MBBS / MS / DGO (Published Dept. Unit)',
    sourceName: 'WB Health Official Portal',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    verifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_doc_gangarampur_med_1',
    facilityId: 'dd_fac_gangarampur_sdh',
    facilityName: 'Gangarampur Sub-Divisional Hospital',
    blockOrTown: 'Gangarampur Municipality',
    name: 'General Medicine & Emergency OPD Unit (Public Notice)',
    department: 'General Medicine',
    sourceName: 'Dakshin Dinajpur Health Roster',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    verifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
  {
    id: 'dd_doc_gangarampur_ortho_1',
    facilityId: 'dd_fac_gangarampur_sdh',
    facilityName: 'Gangarampur Sub-Divisional Hospital',
    blockOrTown: 'Gangarampur Municipality',
    name: 'Orthopedics & Surgery Unit (Public Notice)',
    department: 'Orthopedics',
    sourceName: 'Dakshin Dinajpur Health Roster',
    sourceUrl: 'https://www.wbhealth.gov.in/',
    verifiedDate: '2026-12-01',
    status: 'not_on_misu',
  },
];

export function computeDakshinDinajpurCoverage(
  facilities: DirectoryFacility[],
  publicDoctors: DirectoryDoctor[],
  liveProviders: Provider[] = []
): DirectoryCoverageReport {
  const byType: Record<string, number> = {};
  for (const f of facilities) {
    byType[f.type] = (byType[f.type] || 0) + 1;
  }

  const blocks = DAKSHIN_DINAJPUR_BLOCKS.map((b) => {
    const inBlock = facilities.filter((f) => f.blockOrTown === b.blockOrTown);
    const liveCount = liveProviders.filter(
      (p) =>
        p.status === 'approved' &&
        (p.city.toLowerCase().includes(b.blockOrTown.split(' ')[0].toLowerCase()) ||
          p.district.toLowerCase().includes('dakshin dinajpur'))
    ).length;
    const blockByType: Record<string, number> = {};
    for (const f of inBlock) {
      blockByType[f.type] = (blockByType[f.type] || 0) + 1;
    }
    const coverageNote =
      inBlock.length <= 1
        ? 'Low public coverage — rural PHCs & private clinics may not yet be listed.'
        : 'Partial public-source coverage (govt. facilities listed; private clinics welcome to register).';

    return {
      blockOrTown: b.blockOrTown,
      subdivision: b.subdivision,
      totalFacilities: inBlock.length + (liveCount > 0 && inBlock.length === 0 ? 0 : 0),
      byType: blockByType,
      coverageNote,
    };
  });

  const lowCoverageBlocks = blocks
    .filter((b) => b.totalFacilities <= 1)
    .map((b) => `${b.blockOrTown} (${b.totalFacilities} listed)`);

  return {
    district: 'Dakshin Dinajpur',
    state: 'West Bengal',
    totalFacilities: facilities.length,
    totalPublicDoctors: publicDoctors.length,
    blocks,
    lowCoverageBlocks,
    byType,
    completenessNote:
      'Partial coverage only: compiled from official WB Health / District portals and OpenStreetMap. Does NOT represent 100% of private clinics, nursing homes, or diagnostic centres.',
    attribution: 'Sources: WB Health, Dakshin Dinajpur District Portal, NHM, © OpenStreetMap contributors',
  };
}
