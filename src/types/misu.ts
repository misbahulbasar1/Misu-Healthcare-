export type UserRole = 'customer' | 'provider_admin' | 'super_admin';

export type ProviderType = 'hospital' | 'clinic' | 'individual';

export type ProviderStatus = 'approved' | 'suspended' | 'banned';

export type ApplicationStatus = 'pending' | 'approved' | 'rejected';

export type AppointmentStatus = 'confirmed' | 'booked' | 'completed' | 'cancelled' | 'no_show';

export type PaymentStatus = 'fees_paid' | 'refund_initiated' | 'refunded' | 'failed' | 'fees_pending';

export type RefundStatus = 'none' | 'refund_initiated' | 'refunded';

export type PayerKycStatus = 'pending' | 'active' | 'rejected';

export type ReportStatus = 'not_ready' | 'in_progress' | 'ready';

export type RankingMode = 'bookings_desc' | 'fee_asc' | 'distance_asc';

export type MainTab = 'home' | 'map' | 'account' | 'reports' | 'more';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  dob: string;
  phone: string;
  role: UserRole;
  providerId?: string;
  authMode: 'email' | 'google' | 'demo';
  hasPassword?: boolean;
  createdAt: string;
}

export interface ProviderPayoutAccount {
  accountHolderName: string;
  maskedAccountNumber: string;
  ifscCode: string;
  maskedPan: string;
  linkedAccountId: string;
  kycStatus: PayerKycStatus;
  encryptedBankVault?: string; // server-only encrypted blob, stripped before sending to clients
  updatedAt: string;
}

export interface DoctorScheduleOverride {
  date: string; // YYYY-MM-DD
  dailyLimit?: number;
  startTime?: string; // HH:mm (24h)
  closingTime?: string; // HH:mm (24h)
  blocked?: boolean;
}

export interface Doctor {
  id: string;
  providerId: string;
  name: string;
  qualification: string;
  specialization: string;
  experienceYears: number;
  languages: string[];
  fee: number;
  photoUrl: string;
  dailyLimit: number;
  startTime: string; // e.g. "10:00"
  closingTime: string; // e.g. "18:00"
  workingDays: number[]; // 0=Sun..6=Sat
  blockedDates: string[]; // YYYY-MM-DD
  overrides?: DoctorScheduleOverride[];
  isDemo?: boolean;
}

export interface Provider {
  id: string;
  ownerUserId: string;
  type: ProviderType;
  name: string;
  registrationNumber: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  area: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  googlePlaceId?: string;
  openingHours: string;
  about: string;
  photoUrl: string;
  gallery?: string[];
  specialties: string[];
  facilities: string[];
  upiId: string;
  upiPayeeName: string;
  upiQrDataUrl?: string;
  payoutAccount: ProviderPayoutAccount;
  status: ProviderStatus;
  completedBookings: number;
  doctors: Doctor[];
  isDemo?: boolean;
  createdAt: string;
}

export interface UploadedDocument {
  id: string;
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
}

export interface ProviderApplication {
  id: string;
  applicantUserId: string;
  applicantEmail: string;
  type: ProviderType;
  name: string;
  registrationNumber: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  area: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  googlePlaceId?: string;
  openingHours: string;
  about: string;
  photoUrl: string;
  specialties: string[];
  facilities: string[];
  upiId: string;
  upiPayeeName: string;
  upiQrDataUrl?: string;
  payoutAccount: ProviderPayoutAccount;
  documents: UploadedDocument[];
  doctors: Omit<Doctor, 'id' | 'providerId'>[];
  status: ApplicationStatus;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SlotHold {
  id: string;
  doctorId: string;
  date: string;
  slotNumber: number;
  userId: string;
  expiresAt: number; // epoch ms (15 minutes)
}

export interface Appointment {
  id: string;
  patientUserId: string;
  providerId: string;
  providerName: string;
  providerAddress: string;
  providerLat: number;
  providerLng: number;
  doctorId: string;
  doctorName: string;
  doctorQualification: string;
  doctorSpecialization: string;
  date: string; // YYYY-MM-DD
  slotNumber: number;
  estimatedTime: string;
  bookedAtIst: string;
  patientName: string;
  patientDob: string;
  patientPhone: string;
  reason?: string;
  fee: number;
  commissionPercent: number;
  commissionAmount: number;
  providerShareAmount: number;
  settlementStatus: 'pending_settlement' | 'settled' | 'reversed';
  upiId: string;
  upiPayeeName: string;
  paymentStatus: PaymentStatus;
  paymentGatewayOrderId?: string;
  paymentId?: string;
  paymentMethod?: string;
  paidAt?: string;
  paidAtIst?: string;
  upiTransactionId?: string;
  refundStatus: RefundStatus;
  refundId?: string;
  refundedAt?: string;
  cancelledBy?: 'patient' | 'provider' | 'system';
  cancellationReason?: string;
  reminder24hSentAt?: string;
  reminder2hSentAt?: string;
  status: AppointmentStatus;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentOrder {
  orderId: string;
  gatewayProvider: 'razorpay';
  holdId: string;
  userId: string;
  providerId: string;
  providerName: string;
  doctorId: string;
  doctorName: string;
  date: string;
  slotNumber: number;
  estimatedTime: string;
  patientName: string;
  patientDob: string;
  patientPhone: string;
  reason?: string;
  amount: number;
  currency: 'INR';
  commissionPercent: number;
  commissionAmount: number;
  providerShareAmount: number;
  linkedAccountId: string;
  upiQrUri: string;
  testMode: boolean;
  status: 'created' | 'captured' | 'expired' | 'failed' | 'auto_refunded';
  paymentId?: string;
  paymentMethod?: string;
  appointmentId?: string;
  refundId?: string;
  failureReason?: string;
  expiresAt: number;
  createdAt: string;
  updatedAt: string;
}

export interface RefundTransaction {
  id: string;
  paymentId: string;
  orderId: string;
  appointmentId?: string;
  amount: number;
  reason: string;
  status: 'initiated' | 'processed';
  createdAt: string;
  processedAt?: string;
}

export interface TestReport {
  id: string;
  testCode: string;
  providerId: string;
  providerName: string;
  linkedPatientUserId?: string;
  patientName: string;
  patientDob: string;
  testName: string;
  testCategory: string;
  status: ReportStatus;
  expectedTime?: string;
  reportFileName?: string;
  reportMimeType?: string;
  reportSummary?: string;
  reportDataUrl?: string;
  isDemo?: boolean;
  demoKind?: 'blood' | 'urine' | 'xray' | 'ct' | 'mri';
  accessLog: { accessedAt: string; userId: string; action: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  actorEmail: string;
  action: string;
  targetType: 'provider' | 'application' | 'settings' | 'user' | 'payment' | 'directory';
  targetId: string;
  targetName: string;
  note?: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface PlatformSettings {
  rankingMode: RankingMode;
  bookingWindowDays: number;
  commissionPercentage: number;
  aboutDeveloperTitle: string;
  aboutDeveloperBody: string;
  developerName: string;
  developerContact: string;
  specializations: string[];
}

export interface ViewportBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface LocationSelection {
  level?: 'city' | 'district' | 'state';
  displayName?: string;
  area?: string;
  address?: string;
  city: string;
  district: string;
  state: string;
  pincode?: string;
  lat: number;
  lng: number;
  viewportBounds?: ViewportBounds;
  source: 'manual' | 'gps' | 'search' | 'pin';
  placeId?: string;
  isApproximate?: boolean;
  accuracyMeters?: number;
  updatedAt?: string;
}

export type SavedPlaceLabel = 'Home' | 'Work';

export interface SavedPlace {
  label: SavedPlaceLabel;
  displayName: string;
  area: string;
  address: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  viewportBounds?: ViewportBounds;
  placeId?: string;
  updatedAt: string;
}

export interface UserLocationState {
  currentLocation: LocationSelection;
  recentSearches: LocationSelection[];
  savedPlaces: SavedPlace[];
}

export interface NearbyPlace {
  placeId: string;
  name: string;
  categoryLabel: 'Hospital' | 'Clinic' | 'Medical College' | 'Nursing Home' | 'Doctor Clinic' | 'Diagnostic Centre';
  address: string;
  area: string;
  lat: number;
  lng: number;
  distanceKm: number;
  phone?: string;
  website?: string;
  googleMapsUri?: string;
  source: 'google' | 'osm' | 'directory';
}

export interface PlaceDiscoveryResponse {
  nearby: NearbyPlace[];
  matchedProviderIds: string[];
  widenedToKm: number;
  widened: boolean;
  source: 'google' | 'osm' | 'directory' | 'cache';
  attribution?: string;
  quotaExceeded?: boolean;
  notice?: string;
  totalFound: number;
}

export type FacilityKind =
  | 'District Hospital'
  | 'Sub-Divisional Hospital'
  | 'Rural Hospital'
  | 'BPHC / CHC'
  | 'PHC'
  | 'Private Hospital / Nursing Home'
  | 'Clinic'
  | 'Diagnostic Centre';

export interface DirectoryFacility {
  id: string;
  name: string;
  type: FacilityKind;
  fullAddress: string;
  blockOrTown: string;
  subdivision: 'Balurghat' | 'Gangarampur';
  lat: number;
  lng: number;
  phone?: string;
  sourceName: string;
  sourceUrl: string;
  lastVerifiedDate: string;
  status: 'not_on_misu' | 'on_misu';
  claimedProviderId?: string;
}

export interface DirectoryDoctor {
  id: string;
  facilityId: string;
  facilityName: string;
  blockOrTown: string;
  name: string;
  department: string;
  qualification?: string;
  sourceName: string;
  sourceUrl: string;
  verifiedDate: string;
  status: 'not_on_misu' | 'claimed';
  claimedProviderId?: string;
}

export interface CoverageBlockRow {
  blockOrTown: string;
  subdivision: 'Balurghat' | 'Gangarampur';
  totalFacilities: number;
  byType: Record<string, number>;
  coverageNote: string;
}

export interface DirectoryCoverageReport {
  district: 'Dakshin Dinajpur';
  state: 'West Bengal';
  totalFacilities: number;
  totalPublicDoctors: number;
  blocks: CoverageBlockRow[];
  lowCoverageBlocks: string[];
  byType: Record<string, number>;
  completenessNote: string;
  attribution: string;
}
