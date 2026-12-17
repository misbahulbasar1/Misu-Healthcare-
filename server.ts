import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  sendAppointmentConfirmationEmail,
  sendAppointmentReminderEmail,
  sendOtpEmail,
  sendPasswordChangedEmail,
  sendRefundNotificationEmail,
} from './server/emailService.js';
import { OtpSecurityStore, type OtpPurpose } from './server/otpSecurity.js';
import {
  buildDynamicUpiUri,
  calculateCommissionSplit,
  createGatewayLinkedAccount,
  createGatewayOrder,
  encryptBankDetailsVault,
  initiateGatewayRefund,
  isGatewayTestMode,
  maskAccountNumber,
  maskPan,
  validateBankDetails,
  verifyRazorpayWebhookSignature,
} from './server/paymentGateway.js';
import { discoverPlacesAround } from './server/placesDiscovery.js';
import {
  INITIAL_DAKSHIN_DINAJPUR_DOCTORS,
  INITIAL_DAKSHIN_DINAJPUR_FACILITIES,
  computeDakshinDinajpurCoverage,
} from './src/data/dakshinDinajpurDirectory.js';
import {
  createSeedApplications,
  createSeedAppointments,
  createSeedAuditLogs,
  createSeedProviders,
  createSeedReports,
  DEFAULT_PLATFORM_SETTINGS,
  INDIA_LOCATIONS,
  isDemoSeedEnabled,
  SUPER_ADMIN_EMAIL,
} from './src/data/seed.js';
import { isValidEmail, normalizeEmail, validatePasswordPolicy } from './src/utils/authValidation.js';
import type {
  AppNotification,
  Appointment,
  AuditLog,
  DirectoryDoctor,
  DirectoryFacility,
  Doctor,
  LocationSelection,
  PaymentOrder,
  PayerKycStatus,
  PlatformSettings,
  Provider,
  ProviderApplication,
  RefundTransaction,
  SavedPlace,
  SlotHold,
  TestReport,
  UserLocationState,
  UserProfile,
  UserRole,
} from './src/types/misu.js';
import {
  CANCELLATION_REFUND_CUTOFF_MS,
  SLOT_HOLD_DURATION_MS,
  checkCancellationEligibility,
  formatIstDateTime,
  parseAppointmentStartIstMs,
} from './src/utils/cancellation.js';
import { generateDemoReportPdfBuffer } from './src/utils/pdfLetter.js';
import {
  computeSlotEstimatedTime,
  generateDoctorDaySlots,
  getBookingWindowDates,
  toISODate,
  validateScheduleLimitUpdate,
} from './src/utils/slots.js';
import {
  findNearestSeedLocation,
  formatLocationLabel,
  parseGoogleAddressComponents,
  parseOsmNominatimResult,
  parseOsmPhotonFeature,
  type GoogleAddressComponentLike,
  type NominatimReversePayload,
  type PhotonGeoFeature,
} from './src/utils/location.js';
import { validateUpiId } from './src/utils/payment.js';

dotenv.config();

const PORT = Number(process.env.PORT || '3000');
const OWNER_EMAIL = (process.env.SUPER_ADMIN_EMAIL || SUPER_ADMIN_EMAIL).trim().toLowerCase();
const IS_VERCEL = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
const IS_PROD = process.env.NODE_ENV === 'production' || IS_VERCEL;
const DATA_DIR = IS_VERCEL ? path.join('/tmp', 'misu-data') : path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'misu-store.json');
const SECRET_FILE = path.join(DATA_DIR, 'misu-session.key');
const PERSIST_ENABLED = process.env.MISU_NO_LISTEN !== '1';

function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET?.trim()) {
    return process.env.SESSION_SECRET.trim();
  }
  if (PERSIST_ENABLED) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      if (fs.existsSync(SECRET_FILE)) {
        const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
        if (existing.length >= 32) return existing;
      }
      const generated = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
      return generated;
    } catch {
      // fall through to ephemeral secret
    }
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();

// --- Password Hashing (bcrypt, with legacy scrypt compatibility) ---
function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 12);
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (storedHash.startsWith('$2')) {
    return bcrypt.compareSync(password, storedHash);
  }
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

// --- Signed Stateless Bearer Tokens (HMAC-SHA256) ---
interface TokenPayload {
  uid: string;
  email: string;
  role: UserRole;
  sv?: number;
  sa2fa?: boolean;
  exp: number;
}

function signToken(payload: Omit<TokenPayload, 'exp'>, ttlSeconds = 60 * 60 * 12): string {
  const full: TokenPayload = { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

// --- In-Memory Transactional Store (seeded deterministically) ---
interface StoredUser extends UserProfile {
  passwordHash?: string;
  sessionVersion?: number;
  locationState?: UserLocationState;
}

interface CorrectionRequest {
  id: string;
  targetType: 'facility' | 'doctor';
  targetId: string;
  targetName: string;
  reason: string;
  contactEmail?: string;
  removedPromptly: boolean;
  createdAt: string;
}

interface MisuStore {
  users: StoredUser[];
  providers: Provider[];
  applications: ProviderApplication[];
  appointments: Appointment[];
  holds: SlotHold[];
  paymentOrders: PaymentOrder[];
  refunds: RefundTransaction[];
  reports: TestReport[];
  directoryFacilities: DirectoryFacility[];
  directoryDoctors: DirectoryDoctor[];
  correctionRequests: CorrectionRequest[];
  usedOneTapTokens: Set<string>;
  auditLogs: AuditLog[];
  notifications: AppNotification[];
  settings: PlatformSettings;
  claimedSuperAdminHash: string | null;
}

function buildInitialStore(): MisuStore {
  const now = new Date();
  const todayISO = toISODate(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const tomorrowISO = toISODate(tomorrow);
  const seedDemo = true; // Always enable demo data on live Vercel deployment

  const demoPatient: StoredUser = {
    id: 'demo_patient_1',
    email: 'aarav.mehta@example.com',
    fullName: 'Demo Patient',
    dob: '1990-01-01',
    phone: '+91 98765 43210',
    role: 'customer',
    authMode: 'demo',
    passwordHash: hashPassword('Patient@123'),
    createdAt: '2026-01-10T08:00:00.000Z',
  };

  const demoProvider: StoredUser = {
    id: 'demo_provider_1',
    email: 'desk@apexmultispecialty.example',
    fullName: 'Demo Coordinator',
    dob: '1979-08-22',
    phone: '+91 80 4120 8899',
    role: 'provider_admin',
    providerId: 'prov_apex_blr',
    authMode: 'demo',
    passwordHash: hashPassword('Provider@123'),
    createdAt: '2025-11-10T08:00:00.000Z',
  };

  const ownerUser: StoredUser = {
    id: 'super_admin_owner',
    email: OWNER_EMAIL,
    fullName: 'Misbahul Basar',
    dob: '1996-01-01',
    phone: '+91 90000 11111',
    role: 'super_admin',
    authMode: 'email',
    createdAt: '2025-10-01T08:00:00.000Z',
  };

  return {
    users: seedDemo ? [demoPatient, demoProvider, ownerUser] : [ownerUser],
    providers: createSeedProviders(),
    applications: createSeedApplications(),
    appointments: createSeedAppointments(todayISO, tomorrowISO),
    holds: [],
    paymentOrders: [],
    refunds: [],
    reports: createSeedReports(),
    directoryFacilities: INITIAL_DAKSHIN_DINAJPUR_FACILITIES.map((f) => ({ ...f })),
    directoryDoctors: INITIAL_DAKSHIN_DINAJPUR_DOCTORS.map((d) => ({ ...d })),
    correctionRequests: [],
    usedOneTapTokens: new Set<string>(),
    auditLogs: createSeedAuditLogs(),
    notifications: seedDemo
      ? [
          {
            id: 'notif_1',
            userId: 'demo_patient_1',
            title: 'Demo report ready',
            body: 'Sample CBC report (Code: MISU-DEMO-BLOOD-1001) is ready in Reports.',
            read: false,
            createdAt: new Date(Date.now() - 43200000).toISOString(),
          },
          {
            id: 'notif_sa_1',
            userId: 'super_admin_owner',
            title: 'New provider verification request',
            body: 'Lotus Neuro & Eye Specialty Center (DEMO) submitted documents and payout KYC for review.',
            read: false,
            createdAt: new Date(Date.now() - 18000000).toISOString(),
          },
        ]
      : [],
    settings: { ...DEFAULT_PLATFORM_SETTINGS },
    claimedSuperAdminHash: null,
  };
}

function loadOrBuildStore(): MisuStore {
  const fresh = buildInitialStore();
  if (!PERSIST_ENABLED) return fresh;
  try {
    if (!fs.existsSync(STORE_FILE)) return fresh;
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const saved = JSON.parse(raw) as Partial<MisuStore>;
    if (Array.isArray(saved.users) && saved.users.length > 0) {
      // Always keep seed users available if demo mode is enabled & ensure owner exists
      const byEmail = new Map<string, StoredUser>();
      for (const u of fresh.users) byEmail.set(u.email.toLowerCase(), u);
      for (const u of saved.users) {
        if (u && typeof u.email === 'string') {
          byEmail.set(u.email.toLowerCase(), u);
        }
      }
      fresh.users = Array.from(byEmail.values());
    }
    if (typeof saved.claimedSuperAdminHash === 'string' || saved.claimedSuperAdminHash === null) {
      fresh.claimedSuperAdminHash = saved.claimedSuperAdminHash;
    }
    if (Array.isArray(saved.providers) && saved.providers.length > 0) {
      fresh.providers = saved.providers;
    }
    if (Array.isArray(saved.applications)) fresh.applications = saved.applications;
    if (Array.isArray(saved.appointments)) fresh.appointments = saved.appointments;
    if (Array.isArray(saved.paymentOrders)) fresh.paymentOrders = saved.paymentOrders;
    if (Array.isArray(saved.refunds)) fresh.refunds = saved.refunds;
    if (Array.isArray(saved.reports) && saved.reports.length > 0) fresh.reports = saved.reports;
    if (Array.isArray(saved.directoryFacilities) && saved.directoryFacilities.length > 0) {
      fresh.directoryFacilities = saved.directoryFacilities;
    }
    if (Array.isArray(saved.directoryDoctors) && saved.directoryDoctors.length > 0) {
      fresh.directoryDoctors = saved.directoryDoctors;
    }
    if (Array.isArray(saved.auditLogs)) fresh.auditLogs = saved.auditLogs;
    if (Array.isArray(saved.notifications)) fresh.notifications = saved.notifications;
    if (saved.settings && typeof saved.settings === 'object') {
      fresh.settings = { ...fresh.settings, ...saved.settings };
    }
  } catch {
    // Ignore corrupt store file and fall back cleanly
  }
  return fresh;
}

const store = loadOrBuildStore();

function persistStoreToDisk() {
  if (!PERSIST_ENABLED) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const snapshot = {
      users: store.users,
      providers: store.providers,
      applications: store.applications,
      appointments: store.appointments,
      paymentOrders: store.paymentOrders,
      refunds: store.refunds,
      reports: store.reports,
      directoryFacilities: store.directoryFacilities,
      directoryDoctors: store.directoryDoctors,
      auditLogs: store.auditLogs,
      notifications: store.notifications,
      settings: store.settings,
      claimedSuperAdminHash: store.claimedSuperAdminHash,
    };
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot), { mode: 0o600 });
    fs.renameSync(tmpFile, STORE_FILE);
  } catch {
    // Non-fatal persistence fallback
  }
}

const otpSecurity = new OtpSecurityStore(
  process.env.OTP_SECRET || process.env.OTP_PEPPER || SESSION_SECRET
);
const rateLimits = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxCount: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateLimits.get(key);
  if (!entry || entry.resetAt <= now) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxCount) return false;
  entry.count += 1;
  return true;
}

function sanitizeUser(u: StoredUser): UserProfile {
  const { passwordHash, sessionVersion: _sv, locationState: _loc, ...safe } = u;
  return {
    ...safe,
    hasPassword: Boolean(passwordHash),
  };
}

function sanitizeProvider(p: Provider): Provider {
  const { encryptedBankVault: _vault, ...safePayout } = p.payoutAccount || {
    accountHolderName: p.upiPayeeName || p.name,
    maskedAccountNumber: 'XXXXXXXX0000',
    ifscCode: 'PENDING0001',
    maskedPan: 'XXXXXXXXXX',
    linkedAccountId: 'pending',
    kycStatus: 'pending' as const,
    updatedAt: p.createdAt,
  };
  return { ...p, payoutAccount: safePayout };
}

function sanitizeApplication(a: ProviderApplication): ProviderApplication {
  const { encryptedBankVault: _vault, ...safePayout } = a.payoutAccount;
  return { ...a, payoutAccount: safePayout };
}

function isProviderBookable(p: Provider): boolean {
  return p.status === 'approved' && p.payoutAccount?.kycStatus === 'active';
}

// Latch Google server REST key failure states (429 quota / 403 denied) to avoid hammering
let googleServerQuotaLatched = false;
let googleServerDeniedLatched = false;

function getGoogleServerMapsKey(): string | undefined {
  const key = (process.env.GOOGLE_MAPS_SERVER_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  return key || undefined;
}

function sanitizeLocationPayload(raw: unknown): LocationSelection | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const lat = Number(r.lat);
  const lng = Number(r.lng);
  if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  const city = String(r.city || '').trim().slice(0, 80);
  const district = String(r.district || city).trim().slice(0, 80);
  const state = String(r.state || '').trim().slice(0, 80);
  if (!city || !state) return null;

  const source = ['manual', 'gps', 'search', 'pin'].includes(String(r.source))
    ? (String(r.source) as LocationSelection['source'])
    : 'manual';

  let viewportBounds: LocationSelection['viewportBounds'] | undefined;
  if (r.viewportBounds && typeof r.viewportBounds === 'object') {
    const vb = r.viewportBounds as Record<string, unknown>;
    const north = Number(vb.north);
    const south = Number(vb.south);
    const east = Number(vb.east);
    const west = Number(vb.west);
    if (![north, south, east, west].some((n) => Number.isNaN(n))) {
      viewportBounds = { north, south, east, west };
    }
  }

  return {
    displayName: String(r.displayName || formatLocationLabel(String(r.area || ''), city, state)).slice(0, 160),
    area: String(r.area || city).trim().slice(0, 120),
    address: String(r.address || '').trim().slice(0, 320),
    city,
    district: district || city,
    state,
    pincode: String(r.pincode || '').trim().slice(0, 12),
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    viewportBounds,
    source,
    placeId: typeof r.placeId === 'string' ? r.placeId.slice(0, 160) : undefined,
    isApproximate: typeof r.isApproximate === 'boolean' ? r.isApproximate : undefined,
    accuracyMeters: typeof r.accuracyMeters === 'number' && r.accuracyMeters >= 0 ? r.accuracyMeters : undefined,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt.slice(0, 40) : new Date().toISOString(),
  };
}

function pruneExpiredHolds() {
  const now = Date.now();
  store.holds = store.holds.filter((h) => h.expiresAt > now);
  for (const order of store.paymentOrders) {
    if (order.status === 'created' && order.expiresAt <= now) {
      order.status = 'expired';
      order.updatedAt = new Date().toISOString();
    }
  }
}

function pushNotification(userId: string, title: string, body: string) {
  store.notifications.unshift({
    id: `notif_${crypto.randomBytes(6).toString('hex')}`,
    userId,
    title,
    body,
    read: false,
    createdAt: new Date().toISOString(),
  });
}

function addAuditLog(
  actorEmail: string,
  action: string,
  targetType: AuditLog['targetType'],
  targetId: string,
  targetName: string,
  note?: string
) {
  store.auditLogs.unshift({
    id: `log_${crypto.randomBytes(6).toString('hex')}`,
    actorEmail,
    action,
    targetType,
    targetId,
    targetName,
    note,
    createdAt: new Date().toISOString(),
  });
}

// --- Express Auth Middleware & HttpOnly Session Cookie ---
const SESSION_COOKIE_NAME = 'misu_session';

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isRequestHttps(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || xfProto.includes('https');
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const https = isRequestHttps(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
    sameSite: https ? 'none' : 'lax',
    secure: https,
  });
}

function clearSessionCookie(req: Request, res: Response) {
  const https = isRequestHttps(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: https ? 'none' : 'lax',
    secure: https,
  });
}

interface AuthedRequest extends Request {
  authUser?: StoredUser;
  authPayload?: TokenPayload;
}

function extractAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  let rawToken: string | null = null;
  if (header && header.startsWith('Bearer ')) {
    rawToken = header.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      rawToken = cookies[SESSION_COOKIE_NAME];
    }
  }

  if (rawToken) {
    const payload = verifyToken(rawToken);
    if (payload) {
      const user = store.users.find((u) => u.id === payload.uid);
      const currentVersion = user?.sessionVersion ?? 1;
      if (user && (payload.sv === undefined || payload.sv === currentVersion)) {
        req.authUser = user;
        req.authPayload = payload;
      }
    }
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

function requireProviderAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.authUser.role !== 'provider_admin' && req.authUser.role !== 'super_admin') {
    res.status(403).json({ error: 'Provider Admin access required.' });
    return;
  }
  next();
}

function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || !req.authPayload) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (
    req.authUser.role !== 'super_admin' ||
    req.authUser.email.toLowerCase() !== OWNER_EMAIL ||
    !req.authPayload.sa2fa
  ) {
    res.status(403).json({ error: 'Super Admin 2FA verification required.' });
    return;
  }
  next();
}

function createApiRouter(): express.Router {
  const router = express.Router();
  router.use(extractAuth);
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (PERSIST_ENABLED && req.method !== 'GET' && req.method !== 'HEAD') {
      res.on('finish', () => {
        if (res.statusCode < 400) {
          persistStoreToDisk();
        }
      });
    }
    next();
  });

  // Health & public settings
  router.get('/bootstrap', (req: AuthedRequest, res: Response) => {
    pruneExpiredHolds();
    const bookableProviders = store.providers.filter(isProviderBookable).map(sanitizeProvider);
    // Public slot occupancy (no patient PII exposed publicly)
    const slotOccupancy = store.appointments
      .filter((a) => a.status !== 'cancelled')
      .map((a) => ({
        doctorId: a.doctorId,
        date: a.date,
        slotNumber: a.slotNumber,
        status: a.status,
      }));

    res.json({
      settings: store.settings,
      providers: bookableProviders,
      slotOccupancy,
      holds: store.holds.map((h) => ({
        id: h.id,
        doctorId: h.doctorId,
        date: h.date,
        slotNumber: h.slotNumber,
        expiresAt: h.expiresAt,
        isMine: req.authUser ? h.userId === req.authUser.id : false,
      })),
      user: req.authUser ? sanitizeUser(req.authUser) : null,
      superAdminVerified: Boolean(req.authPayload?.sa2fa),
      seedDemoEnabled: isDemoSeedEnabled(),
      gatewayTestMode: isGatewayTestMode(),
    });
  });

  // --- AUTHENTICATION (Email OTP, Password + Lockout, Forgot Password) ---
  router.post('/auth/request-otp', async (req: Request, res: Response) => {
    const email = normalizeEmail(String(req.body?.email || ''));
    const rawPurpose = String(req.body?.purpose || 'login');
    const purpose: OtpPurpose =
      rawPurpose === 'register' ||
      rawPurpose === 'login' ||
      rawPurpose === 'forgot_password' ||
      rawPurpose === 'super_admin_2fa'
        ? rawPurpose
        : 'login';

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`otp:ip:${ip}`, 20, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many OTP requests from this network. Please wait a few minutes.' });
      return;
    }
    if (!checkRateLimit(`otp:email:${email}`, 6, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many OTP requests for this email. Please wait 10 minutes before trying again.' });
      return;
    }

    const cooldown = otpSecurity.canSendOtp(purpose, email);
    if (!cooldown.allowed) {
      res.status(429).json({
        error: `Please wait ${cooldown.retryAfterSec}s before requesting another OTP.`,
        retryAfterSec: cooldown.retryAfterSec,
      });
      return;
    }

    const existingUser = store.users.find((u) => u.email === email);

    if (purpose === 'register' && existingUser) {
      res.status(409).json({
        error: 'This email is already registered. Please sign in instead.',
        code: 'EMAIL_ALREADY_REGISTERED',
      });
      return;
    }

    if (purpose === 'login' && !existingUser) {
      res.status(404).json({
        error: 'No account found with this email. Please create an account first.',
        code: 'EMAIL_NOT_REGISTERED',
      });
      return;
    }

    if (purpose === 'super_admin_2fa' && email !== OWNER_EMAIL) {
      res.status(403).json({ error: 'Super Admin access is restricted to the platform owner.' });
      return;
    }

    // Anti-enumeration for forgot_password: only send OTP if registered, always return the same neutral message
    if (purpose === 'forgot_password' && !existingUser) {
      res.json({
        sent: true,
        message: 'If this email is registered, an OTP has been sent.',
        expiresInSec: 300,
        resendAfterSec: 30,
      });
      return;
    }

    const { code } = otpSecurity.issueOtp(purpose, email);
    const mailResult = await sendOtpEmail({
      to: email,
      otp: code,
      purpose,
      isProd: IS_PROD,
    });

    if (!mailResult.sent) {
      otpSecurity.clearOtp(purpose, email);
      res.status(502).json({
        error:
          mailResult.error ||
          'Unable to send OTP email right now. Please check email provider settings and try again.',
      });
      return;
    }

    res.json({
      sent: true,
      deliveryMode: mailResult.deliveryMode,
      provider: mailResult.provider,
      message:
        purpose === 'forgot_password'
          ? 'If this email is registered, an OTP has been sent.'
          : 'A 6-digit verification code has been sent to your email.',
      expiresInSec: 300,
      resendAfterSec: 30,
      // Strictly never expose previewOtp in production; only used in local dev when no SMTP/API email key is configured
      previewOtp:
        !IS_PROD &&
        mailResult.deliveryMode === 'dev_console' &&
        process.env.ALLOW_PREVIEW_OTP !== 'false'
          ? code
          : undefined,
    });
  });

  router.post('/auth/verify-otp', (req: Request, res: Response) => {
    const email = normalizeEmail(String(req.body?.email || ''));
    const code = String(req.body?.otp || '').trim();
    const rawPurpose = String(req.body?.purpose || 'login');
    const purpose: OtpPurpose =
      rawPurpose === 'register' ||
      rawPurpose === 'login' ||
      rawPurpose === 'forgot_password' ||
      rawPurpose === 'super_admin_2fa'
        ? rawPurpose
        : 'login';

    if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Please enter a valid email and 6-digit numeric OTP.' });
      return;
    }

    const verification = otpSecurity.verifyOtp(purpose, email, code);
    if (!verification.ok) {
      res.status(verification.status).json({
        error: verification.error,
        code: verification.code,
        remainingAttempts: verification.remainingAttempts,
      });
      return;
    }

    if (purpose === 'forgot_password') {
      const existingUser = store.users.find((u) => u.email === email);
      if (!existingUser) {
        res.status(400).json({ error: 'Invalid or expired OTP. Please request a new code.' });
        return;
      }
      const { resetToken, expiresAt } = otpSecurity.issueResetToken(email);
      res.json({
        status: 'reset_verified',
        verified: true,
        resetToken,
        expiresInSec: Math.floor((expiresAt - Date.now()) / 1000),
      });
      return;
    }

    if (purpose === 'register') {
      if (store.users.some((u) => u.email === email)) {
        res.status(409).json({
          error: 'This email is already registered. Please sign in instead.',
          code: 'EMAIL_ALREADY_REGISTERED',
        });
        return;
      }
      const regToken = signToken({ uid: `reg_${email}`, email, role: 'customer' }, 15 * 60);
      res.json({
        status: 'needs_registration',
        email,
        registrationToken: regToken,
      });
      return;
    }

    // purpose === 'login' or 'super_admin_2fa'
    const existingUser = store.users.find((u) => u.email === email);
    if (!existingUser) {
      res.status(404).json({
        error: 'No account found with this email. Please create an account first.',
        code: 'EMAIL_NOT_REGISTERED',
      });
      return;
    }

    otpSecurity.clearLoginLock(email);
    const token = signToken({
      uid: existingUser.id,
      email: existingUser.email,
      role: existingUser.role,
      sv: existingUser.sessionVersion ?? 1,
      sa2fa: purpose === 'super_admin_2fa' && existingUser.role === 'super_admin',
    });
    setSessionCookie(req, res, token);
    res.json({
      status: 'logged_in',
      token,
      user: sanitizeUser(existingUser),
    });
  });

  router.post('/auth/register', (req: Request, res: Response) => {
    const registrationToken = String(req.body?.registrationToken || '');
    const fullName = String(req.body?.fullName || '').trim();
    const dob = String(req.body?.dob || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');
    const confirmPassword =
      req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : password;

    const verified = verifyToken(registrationToken);
    if (!verified || !verified.uid.startsWith('reg_')) {
      res.status(401).json({ error: 'Email verification expired. Please verify your email via OTP again.' });
      return;
    }
    if (fullName.length < 2 || fullName.length > 120) {
      res.status(400).json({ error: 'Full name must be between 2 and 120 characters.' });
      return;
    }
    if (!dob) {
      res.status(400).json({ error: 'Date of birth is required.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }
    const passCheck = validatePasswordPolicy(password);
    if (!passCheck.valid) {
      res.status(400).json({
        error: `Password must meet all rules: ${passCheck.errors.join(', ')}.`,
      });
      return;
    }

    const email = verified.email.toLowerCase();
    if (store.users.some((u) => u.email === email)) {
      res.status(409).json({
        error: 'This email is already registered. Please sign in instead.',
        code: 'EMAIL_ALREADY_REGISTERED',
      });
      return;
    }

    // Public registration NEVER assigns super_admin or provider_admin
    const newUser: StoredUser = {
      id: `usr_${crypto.randomBytes(6).toString('hex')}`,
      email,
      fullName,
      dob,
      phone,
      role: 'customer',
      authMode: 'email',
      passwordHash: hashPassword(password),
      sessionVersion: 1,
      createdAt: new Date().toISOString(),
    };
    store.users.push(newUser);

    const token = signToken({
      uid: newUser.id,
      email: newUser.email,
      role: newUser.role,
      sv: newUser.sessionVersion,
    });
    setSessionCookie(req, res, token);
    res.status(201).json({ token, user: sanitizeUser(newUser) });
  });

  router.post('/auth/login-password', (req: Request, res: Response) => {
    const email = normalizeEmail(String(req.body?.email || ''));
    const password = String(req.body?.password || '');

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Please enter both your email address and password.' });
      return;
    }

    const lockState = otpSecurity.checkLoginLock(email);
    if (lockState.locked) {
      res.status(423).json({
        error: lockState.message,
        locked: true,
        retryAfterSec: lockState.retryAfterSec,
      });
      return;
    }

    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`login:ip:${ip}`, 30, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many login attempts from this network. Please wait a few minutes.' });
      return;
    }

    const user = store.users.find((u) => u.email === email);

    // If user signed up via Google and never created a password, give a clear actionable prompt without locking them out
    if (user && !user.passwordHash && user.authMode === 'google') {
      res.status(400).json({
        error:
          'This email is linked to Google Sign-In and does not have a password yet. Tap "Continue with Google" or "Email OTP", or use "Forgot password?" to set one.',
        code: 'GOOGLE_NO_PASSWORD',
      });
      return;
    }

    // If owner claimed a password via /super-admin or set SUPER_ADMIN_PASSWORD, honor it cleanly
    let passwordMatches = Boolean(user?.passwordHash && verifyPassword(password, user.passwordHash));
    if (!passwordMatches && user && user.email === OWNER_EMAIL) {
      const envPass = process.env.SUPER_ADMIN_PASSWORD?.trim();
      if (envPass) {
        const a = Buffer.from(password);
        const b = Buffer.from(envPass);
        passwordMatches = a.length === b.length && crypto.timingSafeEqual(a, b);
      } else if (store.claimedSuperAdminHash) {
        passwordMatches = verifyPassword(password, store.claimedSuperAdminHash);
      }
    }

    if (!user || !passwordMatches) {
      const failState = otpSecurity.recordFailedLogin(email);
      res.status(failState.locked ? 423 : 401).json({
        error: failState.message,
        locked: failState.locked,
        attemptsRemaining: failState.attemptsRemaining,
      });
      return;
    }

    otpSecurity.clearLoginLock(email);
    const token = signToken({
      uid: user.id,
      email: user.email,
      role: user.role,
      sv: user.sessionVersion ?? 1,
    });
    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(user) });
  });

  router.post('/auth/reset-password', async (req: Request, res: Response) => {
    const resetToken = String(req.body?.resetToken || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword =
      req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : newPassword;

    if (!resetToken) {
      res.status(400).json({ error: 'Password reset verification is required. Please verify your OTP first.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }

    const passCheck = validatePasswordPolicy(newPassword);
    if (!passCheck.valid) {
      res.status(400).json({
        error: `Password must meet all rules: ${passCheck.errors.join(', ')}.`,
      });
      return;
    }

    const tokenRes = otpSecurity.consumeResetToken(resetToken);
    if (!tokenRes.ok) {
      res.status(401).json({ error: tokenRes.error });
      return;
    }

    const user = store.users.find((u) => u.email === tokenRes.email);
    if (!user) {
      res.status(404).json({ error: 'User account no longer exists.' });
      return;
    }

    const nowISO = new Date().toISOString();
    user.passwordHash = hashPassword(newPassword);
    user.sessionVersion = (user.sessionVersion ?? 1) + 1;
    otpSecurity.clearLoginLock(user.email);

    pushNotification(
      user.id,
      'Your password was changed',
      'Your Misu password was updated and all other active sessions were signed out.'
    );
    await sendPasswordChangedEmail({
      to: user.email,
      fullName: user.fullName,
      changedAtIso: nowISO,
      isProd: IS_PROD,
    });

    res.json({
      success: true,
      message: 'Password updated! All other active sessions have been signed out.',
    });
  });

  // Sync Firebase Google Login into Express session so all backend APIs work seamlessly
  router.post('/auth/firebase-sync', (req: Request, res: Response) => {
    const uid = String(req.body?.uid || '').trim();
    const email = normalizeEmail(String(req.body?.email || ''));
    const fullName = String(req.body?.fullName || 'Misu User').trim().slice(0, 120);
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';

    if (!uid || !isValidEmail(email)) {
      res.status(400).json({ error: 'Valid Firebase user details are required.' });
      return;
    }

    // Sanity check Firebase ID token payload consistency when provided
    if (idToken) {
      const parts = idToken.split('.');
      if (parts.length !== 3) {
        res.status(401).json({ error: 'Invalid Firebase token format.' });
        return;
      }
      try {
        const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
          sub?: string;
          user_id?: string;
          email?: string;
        };
        const tokenUid = claims.sub || claims.user_id || '';
        const tokenEmail = claims.email ? normalizeEmail(claims.email) : '';
        if ((tokenUid && tokenUid !== uid) || (tokenEmail && tokenEmail !== email)) {
          res.status(401).json({ error: 'Firebase session mismatch.' });
          return;
        }
      } catch {
        res.status(401).json({ error: 'Invalid Firebase token.' });
        return;
      }
    }

    let user = store.users.find((u) => u.email === email);
    if (!user) {
      user = {
        id: uid,
        email,
        fullName: fullName.length >= 2 ? fullName : 'Misu Patient',
        dob: '',
        phone: '',
        role: email === OWNER_EMAIL ? 'super_admin' : 'customer',
        authMode: 'google',
        sessionVersion: 1,
        createdAt: new Date().toISOString(),
      };
      store.users.push(user);
    } else if (!user.fullName && fullName.length >= 2) {
      user.fullName = fullName;
    }

    const token = signToken({
      uid: user.id,
      email: user.email,
      role: user.role,
      sv: user.sessionVersion ?? 1,
      sa2fa: false,
    });
    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(user) });
  });

  // Quick demo session for instant testing (Patient or Provider Admin — NEVER Super Admin without 2FA!)
  router.post('/auth/demo-login', (req: Request, res: Response) => {
    const target = String(req.body?.persona || 'patient');
    const user =
      target === 'provider'
        ? store.users.find((u) => u.id === 'demo_provider_1')
        : store.users.find((u) => u.id === 'demo_patient_1');
    if (!user) {
      res.status(404).json({ error: 'Demo account unavailable.' });
      return;
    }
    const token = signToken({
      uid: user.id,
      email: user.email,
      role: user.role,
      sv: user.sessionVersion ?? 1,
    });
    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(user) });
  });

  router.post('/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // --- ACCOUNT SECTION (Section 10) ---
  router.get('/account/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const myAppointments = store.appointments.filter((a) => a.patientUserId === user.id);
    const myReports = store.reports.filter((r) => r.linkedPatientUserId === user.id);
    const myApplications = store.applications.filter((a) => a.applicantUserId === user.id);
    const myNotifications = store.notifications.filter((n) => n.userId === user.id);

    res.json({
      user: sanitizeUser(user),
      appointments: myAppointments,
      reports: myReports,
      applications: myApplications,
      notifications: myNotifications,
      locationState: user.locationState || null,
      superAdminVerified: Boolean(req.authPayload?.sa2fa),
    });
  });

  router.get('/account/location', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    res.json({
      locationState: user.locationState || {
        currentLocation: INDIA_LOCATIONS[0],
        recentSearches: [],
        savedPlaces: [],
      },
    });
  });

  router.put('/account/location', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const body = req.body || {};
    const currentLocation = sanitizeLocationPayload(body.currentLocation);
    if (!currentLocation) {
      res.status(400).json({ error: 'Valid currentLocation coordinates and city/state are required.' });
      return;
    }

    const recentRaw = Array.isArray(body.recentSearches) ? body.recentSearches : [];
    const recentSearches: LocationSelection[] = [];
    for (const item of recentRaw.slice(0, 6)) {
      const parsed = sanitizeLocationPayload(item);
      if (parsed) recentSearches.push(parsed);
    }

    const savedRaw = Array.isArray(body.savedPlaces) ? body.savedPlaces : [];
    const savedPlaces: SavedPlace[] = [];
    for (const item of savedRaw.slice(0, 2)) {
      if (!item || typeof item !== 'object') continue;
      const label = (item as Record<string, unknown>).label;
      if (label !== 'Home' && label !== 'Work') continue;
      const parsed = sanitizeLocationPayload(item);
      if (parsed && !savedPlaces.some((s) => s.label === label)) {
        savedPlaces.push({
          label,
          displayName: parsed.displayName || formatLocationLabel(parsed.area, parsed.city, parsed.state),
          area: parsed.area || parsed.city,
          address: parsed.address || parsed.displayName || parsed.city,
          city: parsed.city,
          district: parsed.district,
          state: parsed.state,
          pincode: parsed.pincode || '',
          lat: parsed.lat,
          lng: parsed.lng,
          viewportBounds: parsed.viewportBounds,
          placeId: parsed.placeId,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    user.locationState = {
      currentLocation,
      recentSearches,
      savedPlaces,
    };
    res.json({ locationState: user.locationState });
  });

  // --- GOOGLE MAPS / OPENSTREETMAP PHOTON & NOMINATIM LOCATION PROXY ---
  router.get('/location/search', async (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    const latNum = Number(req.query.lat);
    const lngNum = Number(req.query.lng);
    const hasCoords = !Number.isNaN(latNum) && !Number.isNaN(lngNum);

    if (q.length < 2) {
      res.json({ source: 'osm', results: [] });
      return;
    }

    let quotaExceeded = googleServerQuotaLatched;
    const serverKey = getGoogleServerMapsKey();

    // Try Google Places API (New) Text Search if server key is configured and not latched
    if (serverKey && !googleServerQuotaLatched && !googleServerDeniedLatched) {
      try {
        const bodyPayload: Record<string, unknown> = {
          textQuery: q,
          languageCode: 'en',
          regionCode: 'IN',
          maxResultCount: 6,
        };
        if (hasCoords) {
          bodyPayload.locationBias = {
            circle: {
              center: { latitude: latNum, longitude: lngNum },
              radius: 50000.0,
            },
          };
        }

        const gRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': serverKey,
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents,places.viewport',
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
          body: JSON.stringify(bodyPayload),
        });

        if (gRes.status === 429) {
          googleServerQuotaLatched = true;
          quotaExceeded = true;
        } else if (gRes.status === 403 || gRes.status === 401) {
          googleServerDeniedLatched = true;
        } else if (gRes.ok) {
          const gData = (await gRes.json()) as {
            places?: {
              id?: string;
              displayName?: { text?: string };
              formattedAddress?: string;
              location?: { latitude?: number; longitude?: number };
              viewport?: {
                low?: { latitude?: number; longitude?: number };
                high?: { latitude?: number; longitude?: number };
              };
              addressComponents?: GoogleAddressComponentLike[];
            }[];
          };
          const mapped = (gData.places || [])
            .filter((p) => typeof p.location?.latitude === 'number' && typeof p.location?.longitude === 'number')
            .map((p) => {
              const loc = parseGoogleAddressComponents(
                p.addressComponents,
                p.formattedAddress || '',
                p.displayName?.text,
                p.location!.latitude!,
                p.location!.longitude!,
                p.id,
                'search'
              );
              if (
                p.viewport?.high &&
                p.viewport?.low &&
                typeof p.viewport.high.latitude === 'number' &&
                typeof p.viewport.low.latitude === 'number' &&
                typeof p.viewport.high.longitude === 'number' &&
                typeof p.viewport.low.longitude === 'number'
              ) {
                loc.viewportBounds = {
                  north: p.viewport.high.latitude,
                  south: p.viewport.low.latitude,
                  east: p.viewport.high.longitude,
                  west: p.viewport.low.longitude,
                };
              }
              return loc;
            });
          if (mapped.length > 0) {
            res.json({ source: 'google', quotaExceeded: false, results: mapped });
            return;
          }
        }
      } catch {
        // Fall through seamlessly to OpenStreetMap Photon
      }
    }

    // OpenStreetMap Photon fallback (supports villages, towns, cities, colonies, streets, landmarks, pincodes, hospitals)
    try {
      const photonUrl = new URL('https://photon.komoot.io/api/');
      photonUrl.searchParams.set('q', q);
      photonUrl.searchParams.set('limit', '8');
      photonUrl.searchParams.set('lang', 'en');
      if (hasCoords) {
        photonUrl.searchParams.set('lat', String(latNum));
        photonUrl.searchParams.set('lon', String(lngNum));
      }

      const pRes = await fetch(photonUrl.toString(), {
        headers: { 'User-Agent': 'MisuHealthcare/1.0' },
      });
      if (pRes.ok) {
        const pData = (await pRes.json()) as { features?: PhotonGeoFeature[] };
        const parsed = (pData.features || [])
          .map((f) => parseOsmPhotonFeature(f, 'search'))
          .filter((item): item is LocationSelection => item !== null);
        res.json({ source: 'osm', quotaExceeded, results: parsed });
        return;
      }
    } catch {
      // Fall back to local city matches if offline
    }

    // Offline / sandbox resilient fallback against seeded locations
    const qLower = q.toLowerCase();
    const localMatches = INDIA_LOCATIONS.filter(
      (loc) =>
        loc.city.toLowerCase().includes(qLower) ||
        loc.district.toLowerCase().includes(qLower) ||
        loc.state.toLowerCase().includes(qLower)
    ).map((loc) => ({
      ...loc,
      displayName: formatLocationLabel(loc.city, loc.city, loc.state),
      source: 'search' as const,
    }));
    res.json({ source: 'osm', quotaExceeded, results: localMatches });
  });

  router.get('/location/reverse-geocode', async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid lat and lng coordinates are required.' });
      return;
    }

    let quotaExceeded = googleServerQuotaLatched;
    const serverKey = getGoogleServerMapsKey();

    // 1. Try Google Maps Geocoding API v4
    if (serverKey && !googleServerQuotaLatched && !googleServerDeniedLatched) {
      try {
        const url = new URL('https://geocode.googleapis.com/v4/geocode/location');
        url.searchParams.append('location.latitude', String(lat));
        url.searchParams.append('location.longitude', String(lng));
        url.searchParams.append('languageCode', 'en');

        const gRes = await fetch(url.toString(), {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': serverKey,
            'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.addressComponents',
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
        });

        if (gRes.status === 429) {
          googleServerQuotaLatched = true;
          quotaExceeded = true;
        } else if (gRes.status === 403 || gRes.status === 401) {
          googleServerDeniedLatched = true;
        } else if (gRes.ok) {
          const gJson = (await gRes.json()) as {
            results?: {
              placeId?: string;
              formattedAddress?: string;
              addressComponents?: GoogleAddressComponentLike[];
            }[];
          };
          const first = gJson.results?.[0];
          if (first) {
            const loc = parseGoogleAddressComponents(
              first.addressComponents,
              first.formattedAddress || '',
              undefined,
              lat,
              lng,
              first.placeId,
              'pin'
            );
            res.json({ source: 'google', quotaExceeded: false, location: loc });
            return;
          }
        }
      } catch {
        // Fall through to OSM
      }
    }

    // 2. Fallback to OpenStreetMap Nominatim reverse geocoding
    try {
      const nomUrl = new URL('https://nominatim.openstreetmap.org/reverse');
      nomUrl.searchParams.set('format', 'jsonv2');
      nomUrl.searchParams.set('lat', String(lat));
      nomUrl.searchParams.set('lon', String(lng));
      nomUrl.searchParams.set('zoom', '18');
      nomUrl.searchParams.set('addressdetails', '1');
      nomUrl.searchParams.set('accept-language', 'en');

      const nRes = await fetch(nomUrl.toString(), {
        headers: { 'User-Agent': 'MisuHealthcare/1.0 (https://misu.health)' },
      });
      if (nRes.ok) {
        const nJson = (await nRes.json()) as NominatimReversePayload;
        if (nJson && (nJson.address || nJson.display_name)) {
          const loc = parseOsmNominatimResult(nJson, lat, lng, 'pin');
          res.json({ source: 'osm', quotaExceeded, location: loc });
          return;
        }
      }
    } catch {
      // Fall through to Photon reverse
    }

    // 3. Secondary OSM Photon reverse fallback
    try {
      const pRes = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`, {
        headers: { 'User-Agent': 'MisuHealthcare/1.0' },
      });
      if (pRes.ok) {
        const pJson = (await pRes.json()) as { features?: PhotonGeoFeature[] };
        const feat = pJson.features?.[0];
        if (feat) {
          const parsed = parseOsmPhotonFeature(feat, 'pin');
          if (parsed) {
            res.json({
              source: 'osm',
              quotaExceeded,
              location: { ...parsed, lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
            });
            return;
          }
        }
      }
    } catch {
      // Fall through to coordinate-nearest fallback
    }

    const nearest = findNearestSeedLocation(lat, lng);
    res.json({
      source: 'osm',
      quotaExceeded,
      location: {
        ...nearest,
        displayName: `Near ${nearest.city} (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
        area: nearest.city,
        address: `${nearest.city}, ${nearest.district}, ${nearest.state}`,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        source: 'pin',
        updatedAt: new Date().toISOString(),
      },
    });
  });

  router.put('/account/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const fullName = String(req.body?.fullName || '').trim();
    const dob = String(req.body?.dob || '').trim();
    const phone = String(req.body?.phone || '').trim();

    if (fullName.length < 2 || fullName.length > 120) {
      res.status(400).json({ error: 'Full name must be 2–120 characters.' });
      return;
    }
    // Email is strictly read-only and never modified
    user.fullName = fullName;
    user.dob = dob.slice(0, 20);
    user.phone = phone.slice(0, 24);
    res.json({ user: sanitizeUser(user) });
  });

  router.post('/account/change-password', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const passCheck = validatePasswordPolicy(newPassword);
    if (!passCheck.valid) {
      res.status(400).json({
        error: `New password must meet all rules: ${passCheck.errors.join(', ')}.`,
      });
      return;
    }
    if (user.passwordHash && !verifyPassword(currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    user.passwordHash = hashPassword(newPassword);
    user.sessionVersion = (user.sessionVersion ?? 1) + 1;

    await sendPasswordChangedEmail({
      to: user.email,
      fullName: user.fullName,
      changedAtIso: new Date().toISOString(),
      isProd: IS_PROD,
    });

    const refreshedToken = signToken({
      uid: user.id,
      email: user.email,
      role: user.role,
      sv: user.sessionVersion,
      sa2fa: Boolean(req.authPayload?.sa2fa),
    });
    setSessionCookie(req, res, refreshedToken);
    res.json({ success: true, token: refreshedToken });
  });

  router.delete('/account', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.role === 'super_admin') {
      res.status(403).json({ error: 'The Super Admin owner account cannot be deleted.' });
      return;
    }
    store.users = store.users.filter((u) => u.id !== user.id);
    store.appointments = store.appointments.map((a) =>
      a.patientUserId === user.id && (a.status === 'confirmed' || a.status === 'booked')
        ? { ...a, status: 'cancelled', updatedAt: new Date().toISOString() }
        : a
    );
    clearSessionCookie(req, res);
    res.json({ deleted: true });
  });

  router.post('/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
    const uid = req.authUser!.id;
    for (const n of store.notifications) {
      if (n.userId === uid) n.read = true;
    }
    res.json({ success: true });
  });

  // --- LIVE PLACE DISCOVERY (Google Places API New + OSM Overpass fallback) ---
  router.get('/places/discover', async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radiusKm = Number(req.query.radiusKm || 10);
    if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid lat and lng coordinates are required.' });
      return;
    }

    const bookableProviders = store.providers.filter(isProviderBookable);
    const discovery = await discoverPlacesAround({
      lat,
      lng,
      initialRadiusKm: Number.isFinite(radiusKm) && radiusKm > 0 ? radiusKm : 10,
      registeredProviders: bookableProviders,
      directoryFacilities: store.directoryFacilities,
      googleApiKey: getGoogleServerMapsKey(),
    });
    res.json(discovery);
  });

  // --- DAKSHIN DINAJPUR PUBLIC-SOURCE DIRECTORY & COVERAGE REPORT (Section 12.4) ---
  router.get('/directory/dakshin-dinajpur', (_req: Request, res: Response) => {
    const bookable = store.providers.filter(isProviderBookable);
    const coverage = computeDakshinDinajpurCoverage(
      store.directoryFacilities,
      store.directoryDoctors,
      bookable
    );
    res.json({
      facilities: store.directoryFacilities,
      doctors: store.directoryDoctors,
      coverage,
    });
  });

  router.post('/directory/correction-request', (req: Request, res: Response) => {
    const targetType = req.body?.targetType === 'facility' ? 'facility' : 'doctor';
    const targetId = String(req.body?.targetId || '').trim();
    const reason = String(req.body?.reason || '').trim();
    const contactEmail = String(req.body?.contactEmail || '').trim().slice(0, 120);

    if (!targetId || reason.length < 4) {
      res.status(400).json({ error: 'Target listing ID and a brief correction/removal reason are required.' });
      return;
    }

    let targetName = targetId;
    if (targetType === 'doctor') {
      const found = store.directoryDoctors.find((d) => d.id === targetId);
      if (!found) {
        res.status(404).json({ error: 'Public doctor listing not found.' });
        return;
      }
      targetName = found.name;
      // Remove promptly upon request
      store.directoryDoctors = store.directoryDoctors.filter((d) => d.id !== targetId);
    } else {
      const found = store.directoryFacilities.find((f) => f.id === targetId);
      if (!found) {
        res.status(404).json({ error: 'Public facility listing not found.' });
        return;
      }
      targetName = found.name;
      store.directoryFacilities = store.directoryFacilities.filter((f) => f.id !== targetId);
    }

    const reqRecord: CorrectionRequest = {
      id: `corr_${crypto.randomBytes(5).toString('hex')}`,
      targetType,
      targetId,
      targetName,
      reason: reason.slice(0, 500),
      contactEmail: contactEmail || undefined,
      removedPromptly: true,
      createdAt: new Date().toISOString(),
    };
    store.correctionRequests.unshift(reqRecord);
    addAuditLog(
      contactEmail || 'public-request',
      'DIRECTORY_REMOVAL_ON_REQUEST',
      'directory',
      targetId,
      targetName,
      reason.slice(0, 200)
    );

    res.status(201).json({
      removed: true,
      request: reqRecord,
      message: `"${targetName}" has been removed promptly from the public-source directory.`,
    });
  });

  // --- HELPER: IDEMPOTENT GATEWAY CAPTURE + LATE-PAYMENT AUTO-REFUND + REFUNDS ---
  async function handleGatewayPaymentCaptured(params: {
    orderId: string;
    paymentId: string;
    paymentMethod?: string;
    simulateSlotConflict?: boolean;
  }): Promise<{ order: PaymentOrder; appointment?: Appointment; autoRefunded: boolean } | null> {
    const order = store.paymentOrders.find((o) => o.orderId === params.orderId);
    if (!order) return null;

    // Strictly idempotent: repeated webhook calls return the existing state harmlessly
    if (order.status === 'captured') {
      const existingAppt = store.appointments.find((a) => a.id === order.appointmentId);
      return { order, appointment: existingAppt, autoRefunded: false };
    }
    if (order.status === 'auto_refunded') {
      return { order, autoRefunded: true };
    }

    const provider = store.providers.find((p) => p.id === order.providerId);
    const doctor = provider?.doctors.find((d) => d.id === order.doctorId);
    if (!provider || !doctor) {
      return null;
    }

    pruneExpiredHolds();
    const otherHolds = store.holds.filter((h) => h.userId !== order.userId);
    const avail = generateDoctorDaySlots(doctor, order.date, store.appointments, otherHolds);
    const targetSlot = avail.slots.find((s) => s.slotNumber === order.slotNumber);
    const slotTaken = Boolean(params.simulateSlotConflict) || !targetSlot || targetSlot.status !== 'available';

    const nowISO = new Date().toISOString();
    order.paymentId = params.paymentId;
    order.paymentMethod = params.paymentMethod || 'UPI';
    order.updatedAt = nowISO;

    if (slotTaken) {
      // Late payment after 15-min hold expired and slot was taken -> automatic full refund
      const refundRes = await initiateGatewayRefund({
        paymentId: params.paymentId,
        amountPaise: Math.round(order.amount * 100),
        reason: 'Slot booked by another patient after 15-minute hold expiry',
      });
      order.status = 'auto_refunded';
      order.refundId = refundRes.refundId;
      order.failureReason = '15-minute hold expired and slot was taken; full refund issued automatically.';

      store.refunds.unshift({
        id: refundRes.refundId,
        paymentId: params.paymentId,
        orderId: order.orderId,
        amount: order.amount,
        reason: 'Late payment slot conflict auto-refund',
        status: refundRes.status,
        createdAt: nowISO,
      });

      pushNotification(
        order.userId,
        `Automatic full refund initiated (₹${order.amount})`,
        `Payment arrived after your 15-minute hold expired and Slot #${order.slotNumber} had been booked. Full refund (${refundRes.refundId}) has been initiated.`
      );
      const patientUser = store.users.find((u) => u.id === order.userId);
      if (patientUser) {
        void sendRefundNotificationEmail({
          to: patientUser.email,
          patientName: order.patientName,
          appointmentId: order.orderId,
          amount: order.amount,
          refundId: refundRes.refundId,
          status: 'refund_initiated',
          reason: 'Slot was taken after 15-minute payment hold expired',
          isProd: IS_PROD,
        });
      }
      return { order, autoRefunded: true };
    }

    // Slot is free (within 15m hold or late payment while slot still free) -> confirm booking & issue letter
    const appointmentId = `MISU-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;
    const istStr = formatIstDateTime(nowISO);
    const appointment: Appointment = {
      id: appointmentId,
      patientUserId: order.userId,
      providerId: provider.id,
      providerName: provider.name,
      providerAddress: `${provider.address}, ${provider.pincode}`,
      providerLat: provider.lat,
      providerLng: provider.lng,
      doctorId: doctor.id,
      doctorName: doctor.name,
      doctorQualification: doctor.qualification,
      doctorSpecialization: doctor.specialization,
      date: order.date,
      slotNumber: order.slotNumber,
      estimatedTime: order.estimatedTime,
      bookedAtIst: istStr,
      patientName: order.patientName,
      patientDob: order.patientDob,
      patientPhone: order.patientPhone,
      reason: order.reason,
      fee: order.amount,
      commissionPercent: order.commissionPercent,
      commissionAmount: order.commissionAmount,
      providerShareAmount: order.providerShareAmount,
      settlementStatus: 'pending_settlement',
      upiId: provider.upiId,
      upiPayeeName: provider.upiPayeeName,
      paymentStatus: 'fees_paid',
      paymentGatewayOrderId: order.orderId,
      paymentId: params.paymentId,
      paymentMethod: order.paymentMethod,
      paidAt: nowISO,
      paidAtIst: istStr,
      upiTransactionId: params.paymentId,
      refundStatus: 'none',
      status: 'confirmed',
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    order.status = 'captured';
    order.appointmentId = appointmentId;

    store.appointments.unshift(appointment);
    store.holds = store.holds.filter(
      (h) => !(h.doctorId === doctor.id && h.date === order.date && h.slotNumber === order.slotNumber)
    );

    pushNotification(
      order.userId,
      `Appointment confirmed (#${appointment.slotNumber})`,
      `${doctor.name} at ${provider.name} on ${order.date} around ${appointment.estimatedTime}. Paid ₹${order.amount} (${params.paymentId}).`
    );

    const patientUser = store.users.find((u) => u.id === order.userId);
    if (patientUser) {
      void sendAppointmentConfirmationEmail({
        to: patientUser.email,
        patientName: appointment.patientName,
        appointmentId: appointment.id,
        doctorName: appointment.doctorName,
        providerName: appointment.providerName,
        date: appointment.date,
        slotNumber: appointment.slotNumber,
        estimatedTime: appointment.estimatedTime,
        bookedAtIst: appointment.bookedAtIst,
        fee: appointment.fee,
        paymentId: params.paymentId,
        isProd: IS_PROD,
      });
    }

    return { order, appointment, autoRefunded: false };
  }

  async function issueCancellationRefund(
    appt: Appointment,
    cancelledBy: 'patient' | 'provider',
    reason: string
  ): Promise<void> {
    const nowISO = new Date().toISOString();
    appt.status = 'cancelled';
    appt.cancelledBy = cancelledBy;
    appt.cancellationReason = reason;
    appt.updatedAt = nowISO;

    if (appt.paymentStatus === 'fees_paid' && appt.paymentId) {
      const ref = await initiateGatewayRefund({
        paymentId: appt.paymentId,
        amountPaise: Math.round(appt.fee * 100),
        reason,
      });
      appt.refundStatus = ref.status === 'processed' ? 'refunded' : 'refund_initiated';
      appt.paymentStatus = appt.refundStatus;
      appt.refundId = ref.refundId;
      appt.settlementStatus = 'reversed';

      store.refunds.unshift({
        id: ref.refundId,
        paymentId: appt.paymentId,
        orderId: appt.paymentGatewayOrderId || appt.id,
        appointmentId: appt.id,
        amount: appt.fee,
        reason,
        status: ref.status,
        createdAt: nowISO,
      });

      // Automatically transition sandbox/test refund to 'refunded' shortly so users see full lifecycle
      if (ref.status === 'initiated' && isGatewayTestMode()) {
        setTimeout(() => {
          appt.refundStatus = 'refunded';
          appt.paymentStatus = 'refunded';
          appt.refundedAt = new Date().toISOString();
          const r = store.refunds.find((x) => x.id === ref.refundId);
          if (r) {
            r.status = 'processed';
            r.processedAt = appt.refundedAt;
          }
        }, 4500);
      }

      pushNotification(
        appt.patientUserId,
        `Full refund initiated (₹${appt.fee})`,
        `Appointment ${appt.id} cancelled (${reason}). Full refund ${ref.refundId} initiated to your original payment method.`
      );
      const patientUser = store.users.find((u) => u.id === appt.patientUserId);
      if (patientUser) {
        void sendRefundNotificationEmail({
          to: patientUser.email,
          patientName: appt.patientName,
          appointmentId: appt.id,
          amount: appt.fee,
          refundId: ref.refundId,
          status: 'refund_initiated',
          reason,
          isProd: IS_PROD,
        });
      }
    }
  }

  // --- BOOKING, 15-MINUTE HOLD & GATEWAY PAYMENT FLOW (Section 7) ---
  router.post('/slots/hold', requireAuth, (req: AuthedRequest, res: Response) => {
    pruneExpiredHolds();
    const user = req.authUser!;
    const providerId = String(req.body?.providerId || '');
    const doctorId = String(req.body?.doctorId || '');
    const date = String(req.body?.date || '');
    const slotNumber = Number(req.body?.slotNumber);

    const provider = store.providers.find((p) => p.id === providerId && isProviderBookable(p));
    const doctor = provider?.doctors.find((d) => d.id === doctorId);
    if (!provider || !doctor) {
      res.status(404).json({ error: 'Bookable provider or doctor not found (provider KYC must be active).' });
      return;
    }

    const validDates = getBookingWindowDates(toISODate(new Date()), store.settings.bookingWindowDays);
    if (!validDates.includes(date)) {
      res.status(400).json({ error: `Bookings are allowed only within the next ${store.settings.bookingWindowDays} days.` });
      return;
    }

    // Release any previous hold by this user for same doctor/date
    store.holds = store.holds.filter(
      (h) => !(h.userId === user.id && h.doctorId === doctorId && h.date === date)
    );

    const avail = generateDoctorDaySlots(doctor, date, store.appointments, store.holds);
    const slot = avail.slots.find((s) => s.slotNumber === slotNumber);
    if (!slot || slot.status !== 'available') {
      res.status(409).json({ error: 'This slot is no longer available. Please pick another slot.' });
      return;
    }

    const hold: SlotHold = {
      id: `hold_${crypto.randomBytes(6).toString('hex')}`,
      doctorId,
      date,
      slotNumber,
      userId: user.id,
      expiresAt: Date.now() + SLOT_HOLD_DURATION_MS, // 15-minute hold
    };
    store.holds.push(hold);
    res.status(201).json({ hold, estimatedTime: slot.estimatedTime });
  });

  router.post('/payments/create-order', requireAuth, async (req: AuthedRequest, res: Response) => {
    pruneExpiredHolds();
    const user = req.authUser!;
    const providerId = String(req.body?.providerId || '');
    const doctorId = String(req.body?.doctorId || '');
    const date = String(req.body?.date || '');
    const slotNumber = Number(req.body?.slotNumber);
    const patientName = String(req.body?.patientName || '').trim();
    const patientDob = String(req.body?.patientDob || '').trim();
    const patientPhone = String(req.body?.patientPhone || '').trim();
    const reason = String(req.body?.reason || '').trim().slice(0, 400);

    if (patientName.length < 2) {
      res.status(400).json({ error: 'Patient full name is required.' });
      return;
    }
    if (patientPhone.length < 8) {
      res.status(400).json({ error: 'A valid patient phone number is required.' });
      return;
    }

    const provider = store.providers.find((p) => p.id === providerId && isProviderBookable(p));
    const doctor = provider?.doctors.find((d) => d.id === doctorId);
    if (!provider || !doctor) {
      res.status(404).json({ error: 'This provider is not currently active for online payment bookings.' });
      return;
    }

    const validDates = getBookingWindowDates(toISODate(new Date()), store.settings.bookingWindowDays);
    if (!validDates.includes(date)) {
      res.status(400).json({ error: 'Selected date is outside the booking window.' });
      return;
    }

    const otherHolds = store.holds.filter((h) => h.userId !== user.id);
    const avail = generateDoctorDaySlots(doctor, date, store.appointments, otherHolds);
    const targetSlot = avail.slots.find((s) => s.slotNumber === slotNumber);
    if (!targetSlot || targetSlot.status !== 'available') {
      res.status(409).json({ error: `Slot #${slotNumber} is already held or booked. Please choose another slot.` });
      return;
    }

    // Ensure 15-minute slot hold exists for this user
    let hold = store.holds.find(
      (h) => h.userId === user.id && h.doctorId === doctorId && h.date === date && h.slotNumber === slotNumber
    );
    if (!hold) {
      hold = {
        id: `hold_${crypto.randomBytes(6).toString('hex')}`,
        doctorId,
        date,
        slotNumber,
        userId: user.id,
        expiresAt: Date.now() + SLOT_HOLD_DURATION_MS,
      };
      store.holds.push(hold);
    }

    const split = calculateCommissionSplit(doctor.fee, store.settings.commissionPercentage);
    const gatewayOrder = await createGatewayOrder({
      receipt: `rcpt_${crypto.randomBytes(5).toString('hex')}`,
      split,
      linkedAccountId: provider.payoutAccount.linkedAccountId,
    });

    const estimatedTime = computeSlotEstimatedTime(
      avail.startTime,
      avail.closingTime,
      avail.dailyLimit,
      slotNumber
    );
    const upiQrUri = buildDynamicUpiUri({
      payeeName: `Misu - ${provider.name}`,
      orderId: gatewayOrder.orderId,
      amountInr: split.amountInr,
      note: `${doctor.name} Slot ${slotNumber}`,
    });

    const nowISO = new Date().toISOString();
    const paymentOrder: PaymentOrder = {
      orderId: gatewayOrder.orderId,
      gatewayProvider: 'razorpay',
      holdId: hold.id,
      userId: user.id,
      providerId: provider.id,
      providerName: provider.name,
      doctorId: doctor.id,
      doctorName: doctor.name,
      date,
      slotNumber,
      estimatedTime,
      patientName,
      patientDob,
      patientPhone,
      reason: reason || undefined,
      amount: split.amountInr,
      currency: 'INR',
      commissionPercent: split.commissionPercent,
      commissionAmount: split.commissionAmountInr,
      providerShareAmount: split.providerShareInr,
      linkedAccountId: provider.payoutAccount.linkedAccountId,
      upiQrUri,
      testMode: gatewayOrder.testMode,
      status: 'created',
      expiresAt: hold.expiresAt,
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    store.paymentOrders.unshift(paymentOrder);
    res.status(201).json({ order: paymentOrder });
  });

  router.get('/payments/orders/:orderId/status', requireAuth, (req: AuthedRequest, res: Response) => {
    pruneExpiredHolds();
    const user = req.authUser!;
    const order = store.paymentOrders.find((o) => o.orderId === req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Payment order not found.' });
      return;
    }
    if (order.userId !== user.id && user.role !== 'super_admin') {
      res.status(403).json({ error: 'Unauthorized.' });
      return;
    }
    const appointment = order.appointmentId
      ? store.appointments.find((a) => a.id === order.appointmentId) || null
      : null;
    res.json({ order, appointment });
  });

  // Verified Gateway Webhook (Razorpay signature verified with HMAC-SHA256)
  router.post('/payments/webhook', async (req: Request & { rawBody?: Buffer }, res: Response) => {
    const signature = req.header('x-razorpay-signature');
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const event = String(req.body?.event || '');
    const paymentEntity = req.body?.payload?.payment?.entity || {};
    const orderId = String(paymentEntity.order_id || req.body?.order_id || '');
    const paymentId = String(paymentEntity.id || req.body?.payment_id || '');
    const method = String(paymentEntity.method || 'UPI').toUpperCase();

    if (!orderId) {
      res.status(400).json({ error: 'Missing order_id in webhook payload.' });
      return;
    }

    if (event === 'payment.captured') {
      const result = await handleGatewayPaymentCaptured({
        orderId,
        paymentId: paymentId || `pay_${crypto.randomBytes(6).toString('hex')}`,
        paymentMethod: method,
      });
      res.json({ ok: true, idempotent: true, status: result?.order.status || 'ignored' });
      return;
    }

    if (event === 'payment.failed') {
      const order = store.paymentOrders.find((o) => o.orderId === orderId);
      if (order && order.status === 'created') {
        order.status = 'failed';
        order.failureReason = String(paymentEntity.error_description || 'Payment declined by bank.');
        order.updatedAt = new Date().toISOString();
      }
      res.json({ ok: true, status: 'failed' });
      return;
    }

    res.json({ ok: true, ignoredEvent: event });
  });

  // Test-mode gateway simulator (active ONLY when gateway is in test mode, routes through server capture logic)
  router.post('/payments/test-simulate', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!isGatewayTestMode()) {
      res.status(403).json({ error: 'Payment test simulation is disabled in live production gateway mode.' });
      return;
    }

    const user = req.authUser!;
    const orderId = String(req.body?.orderId || '');
    const outcome = String(req.body?.outcome || 'captured'); // 'captured' | 'late_conflict' | 'failed'
    const method = String(req.body?.method || 'UPI').toUpperCase();
    const order = store.paymentOrders.find((o) => o.orderId === orderId);
    if (!order) {
      res.status(404).json({ error: 'Payment order not found.' });
      return;
    }
    if (order.userId !== user.id && user.role !== 'super_admin') {
      res.status(403).json({ error: 'Unauthorized.' });
      return;
    }

    if (outcome === 'failed') {
      if (order.status === 'created') {
        order.status = 'failed';
        order.failureReason = 'Simulated gateway payment failure (Test Mode).';
        order.updatedAt = new Date().toISOString();
      }
      res.json({ order, appointment: null });
      return;
    }

    const simPaymentId = `pay_test_${crypto.randomBytes(5).toString('hex')}`;
    const result = await handleGatewayPaymentCaptured({
      orderId,
      paymentId: simPaymentId,
      paymentMethod: method,
      simulateSlotConflict: outcome === 'late_conflict',
    });

    res.json({
      order: result?.order || order,
      appointment: result?.appointment || null,
      autoRefunded: result?.autoRefunded || false,
    });
  });

  // Legacy manual booking without verified gateway order is strictly disallowed (Section 7.2 / A3)
  router.post('/appointments', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.status(400).json({
      error: 'Payment is required before confirming an appointment. Use /api/payments/create-order to complete gateway UPI checkout.',
    });
  });

  router.patch('/appointments/:id/cancel', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const appt = store.appointments.find((a) => a.id === req.params.id);
    if (!appt) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }
    if (appt.patientUserId !== user.id && user.role !== 'super_admin') {
      res.status(403).json({ error: 'Not authorized to cancel this appointment.' });
      return;
    }

    const eligibility = checkCancellationEligibility(appt);
    if (!eligibility.allowed) {
      res.status(400).json({ error: eligibility.reason });
      return;
    }

    const forfeitAfterCutoff = Boolean(req.body?.forfeitAfterCutoff);
    if (!eligibility.refundEligible && appt.paymentStatus === 'fees_paid' && !forfeitAfterCutoff) {
      res.status(400).json({
        error: eligibility.reason,
        requiresForfeitConfirmation: true,
        cutoffTimeIst: eligibility.cutoffTimeIst,
      });
      return;
    }

    if (eligibility.refundEligible) {
      await issueCancellationRefund(appt, 'patient', 'Cancelled by patient before 2-hour cutoff');
    } else {
      appt.status = 'cancelled';
      appt.cancelledBy = 'patient';
      appt.cancellationReason = 'Cancelled after 2-hour cutoff (No refund)';
      appt.refundStatus = 'none';
      appt.updatedAt = new Date().toISOString();
    }

    res.json({ appointment: appt, refundEligible: eligibility.refundEligible });
  });

  // One-tap cancellation link sent in 24h & 2h email reminders
  router.get('/appointments/one-tap-cancel', async (req: Request, res: Response) => {
    const token = String(req.query.token || '').trim();
    const payload = verifyToken(token) as (TokenPayload & { apptId?: string; purpose?: string }) | null;
    if (!payload || payload.purpose !== 'one_tap_cancel' || !payload.apptId) {
      res.status(400).send('<h2>Invalid or expired cancellation link.</h2>');
      return;
    }
    if (store.usedOneTapTokens.has(token)) {
      res.status(400).send('<h2>This one-tap cancellation link has already been used.</h2>');
      return;
    }

    const appt = store.appointments.find((a) => a.id === payload.apptId);
    if (!appt) {
      res.status(404).send('<h2>Appointment not found.</h2>');
      return;
    }

    const eligibility = checkCancellationEligibility(appt);
    if (!eligibility.allowed) {
      res.status(400).send(`<h2>Unable to cancel</h2><p>${eligibility.reason}</p>`);
      return;
    }
    if (!eligibility.refundEligible) {
      res.status(400).send(
        `<h2>2-hour refund cutoff has passed</h2><p>${eligibility.reason} Please manage your booking from My Appointments in the Misu app.</p>`
      );
      return;
    }

    store.usedOneTapTokens.add(token);
    await issueCancellationRefund(appt, 'patient', 'One-tap email cancellation before 2-hour cutoff');
    res.send(
      `<div style="font-family:sans-serif;max-width:520px;margin:40px auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
        <h2 style="color:#0f766e;">Appointment Cancelled &amp; Full Refund Initiated</h2>
        <p>Appointment <strong>${appt.id}</strong> (${appt.doctorName}) has been cancelled and the slot returned to the pool.</p>
        <p>Refund Reference: <strong>${appt.refundId || 'Initiated'}</strong> (INR ${appt.fee})</p>
      </div>`
    );
  });

  // --- REMINDERS DISPATCH (24h and 2h before estimated slot time) ---
  function runReminderSweep(nowMs = Date.now()): { sent24h: number; sent2h: number } {
    let sent24h = 0;
    let sent2h = 0;
    const baseUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, '');

    for (const appt of store.appointments) {
      if (appt.status !== 'confirmed' && appt.status !== 'booked') continue;
      const startMs = parseAppointmentStartIstMs(appt.date, appt.estimatedTime);
      if (startMs === null) continue;
      const diffMs = startMs - nowMs;
      if (diffMs <= 0) continue;

      const user = store.users.find((u) => u.id === appt.patientUserId);
      if (!user) continue;

      const makeOneTapUrl = () => {
        const tok = signToken(
          {
            uid: user.id,
            email: user.email,
            role: user.role,
            apptId: appt.id,
            purpose: 'one_tap_cancel',
          } as TokenPayload & { apptId: string; purpose: string },
          24 * 60 * 60
        );
        return `${baseUrl}/api/appointments/one-tap-cancel?token=${encodeURIComponent(tok)}`;
      };

      // 24-hour window (between 23h and 25h before)
      if (!appt.reminder24hSentAt && diffMs <= 24 * 60 * 60 * 1000 && diffMs > 2 * 60 * 60 * 1000) {
        appt.reminder24hSentAt = new Date(nowMs).toISOString();
        sent24h += 1;
        void sendAppointmentReminderEmail({
          to: user.email,
          patientName: appt.patientName,
          appointmentId: appt.id,
          doctorName: appt.doctorName,
          providerName: appt.providerName,
          date: appt.date,
          slotNumber: appt.slotNumber,
          estimatedTime: appt.estimatedTime,
          hoursBefore: 24,
          oneTapCancelUrl: makeOneTapUrl(),
          isProd: IS_PROD,
        });
      }

      // 2-hour reminder window (between 2h05m and 2h30m before cutoff so one-tap cancel still works!)
      if (
        !appt.reminder2hSentAt &&
        diffMs <= CANCELLATION_REFUND_CUTOFF_MS + 30 * 60 * 1000 &&
        diffMs >= CANCELLATION_REFUND_CUTOFF_MS
      ) {
        appt.reminder2hSentAt = new Date(nowMs).toISOString();
        sent2h += 1;
        void sendAppointmentReminderEmail({
          to: user.email,
          patientName: appt.patientName,
          appointmentId: appt.id,
          doctorName: appt.doctorName,
          providerName: appt.providerName,
          date: appt.date,
          slotNumber: appt.slotNumber,
          estimatedTime: appt.estimatedTime,
          hoursBefore: 2,
          oneTapCancelUrl: makeOneTapUrl(),
          isProd: IS_PROD,
        });
      }
    }
    return { sent24h, sent2h };
  }

  router.post('/reminders/dispatch', requireSuperAdmin, (_req: AuthedRequest, res: Response) => {
    const result = runReminderSweep();
    res.json(result);
  });

  // --- REPORTS SECTION (Section 9 & 9.1 Demo Reports) ---
  router.post('/reports/lookup', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`report:${user.id}:${ip}`, 10, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many report lookup attempts. Please wait 5 minutes.' });
      return;
    }

    const testCode = String(req.body?.testCode || '').trim().toUpperCase();
    const patientName = String(req.body?.patientName || '').trim().toLowerCase();
    const patientDob = String(req.body?.patientDob || '').trim();

    if (!testCode || testCode.length < 8) {
      res.status(400).json({ error: 'Please enter a valid test code.' });
      return;
    }
    if (!patientName || !patientDob) {
      res.status(400).json({ error: 'Please confirm patient name and date of birth to verify identity.' });
      return;
    }

    const report = store.reports.find((r) => r.testCode.toUpperCase() === testCode);
    if (!report || (report.isDemo && !isDemoSeedEnabled())) {
      res.status(404).json({ error: 'No medical test found matching this code.' });
      return;
    }

    // Identity check (Section 9 Security)
    const nameMatches = report.patientName.trim().toLowerCase() === patientName;
    const dobMatches = report.patientDob.trim() === patientDob;
    if (!nameMatches || !dobMatches) {
      res.status(403).json({
        error: 'Identity verification failed. Patient name and date of birth must match the lab record.',
      });
      return;
    }

    // Link to patient account and log access
    report.linkedPatientUserId = user.id;
    report.accessLog.unshift({
      accessedAt: new Date().toISOString(),
      userId: user.id,
      action: 'Verified & viewed by patient',
    });

    const signedDownloadToken = signToken(
      { uid: user.id, email: user.email, role: user.role },
      5 * 60 // 5-minute short-lived download token
    );

    res.json({
      report,
      signedDownloadToken,
      downloadUrl: `/api/reports/${encodeURIComponent(report.id)}/download?token=${encodeURIComponent(signedDownloadToken)}`,
    });
  });

  router.get('/reports/:id/download', (req: Request, res: Response) => {
    const token = String(req.query.token || '').trim();
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Download link expired or invalid. Please re-verify your test code.' });
      return;
    }

    const report = store.reports.find((r) => r.id === req.params.id);
    if (!report || (report.isDemo && !isDemoSeedEnabled())) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (report.status !== 'ready') {
      res.status(400).json({ error: 'Report is not ready for download yet.' });
      return;
    }

    report.accessLog.unshift({
      accessedAt: new Date().toISOString(),
      userId: payload.uid,
      action: 'Downloaded PDF via short-lived signed link',
    });

    if (report.isDemo) {
      const pdfBuf = generateDemoReportPdfBuffer(report);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Misu-Demo-Report-${report.testCode}.pdf"`
      );
      res.send(pdfBuf);
      return;
    }

    if (report.reportDataUrl) {
      const m = /^data:([^;]+);base64,(.+)$/.exec(report.reportDataUrl);
      if (m) {
        res.setHeader('Content-Type', m[1]);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${report.reportFileName || `${report.testCode}.pdf`}"`
        );
        res.send(Buffer.from(m[2], 'base64'));
        return;
      }
    }

    const fallbackBuf = generateDemoReportPdfBuffer({ ...report, isDemo: false });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Misu-Report-${report.testCode}.pdf"`);
    res.send(fallbackBuf);
  });

  // --- PROVIDER REGISTRATION WITH PAYOUT BANK KYC & LINKED ACCOUNT (Section 12.1) ---
  router.post('/provider-applications', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const registrationNumber = String(body.registrationNumber || '').trim();
    const payoutInput = body.payoutAccount || {};
    const bankInput = {
      accountHolderName: String(payoutInput.accountHolderName || body.upiPayeeName || name).trim(),
      accountNumber: String(payoutInput.accountNumber || '').trim(),
      ifscCode: String(payoutInput.ifscCode || '').trim().toUpperCase(),
      panNumber: String(payoutInput.panNumber || '').trim().toUpperCase(),
    };

    if (name.length < 2) {
      res.status(400).json({ error: 'Organization or doctor name is required.' });
      return;
    }
    if (!registrationNumber) {
      res.status(400).json({ error: 'Government medical/clinical registration number is required.' });
      return;
    }

    const bankError = validateBankDetails(bankInput);
    if (bankError) {
      res.status(400).json({ error: bankError });
      return;
    }

    if (body.upiId) {
      const upiCheck = validateUpiId(String(body.upiId));
      if (!upiCheck.valid) {
        res.status(400).json({ error: upiCheck.error });
        return;
      }
    }

    const docs = Array.isArray(body.documents) ? body.documents : [];
    if (docs.length === 0) {
      res.status(400).json({ error: 'Please upload at least one government-verified registration document.' });
      return;
    }
    for (const d of docs) {
      if (d.sizeBytes > 5 * 1024 * 1024) {
        res.status(400).json({ error: `Document ${d.fileName} exceeds the 5 MB limit.` });
        return;
      }
      if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(d.mimeType)) {
        res.status(400).json({ error: `Unsupported document format: ${d.mimeType}` });
        return;
      }
    }

    const linkedRes = await createGatewayLinkedAccount({
      providerName: name,
      email: String(body.email || user.email).trim(),
      phone: String(body.phone || user.phone || '9000000000').trim(),
      bank: bankInput,
    });

    const nowISO = new Date().toISOString();
    const application: ProviderApplication = {
      id: `app_${crypto.randomBytes(6).toString('hex')}`,
      applicantUserId: user.id,
      applicantEmail: user.email,
      type: ['hospital', 'clinic', 'individual'].includes(body.type) ? body.type : 'clinic',
      name,
      registrationNumber,
      contactPerson: String(body.contactPerson || user.fullName).trim(),
      phone: String(body.phone || '').trim(),
      email: String(body.email || user.email).trim(),
      address: String(body.address || '').trim(),
      area: String(body.area || '').trim(),
      city: String(body.city || 'Bengaluru').trim(),
      district: String(body.district || 'Bengaluru Urban').trim(),
      state: String(body.state || 'Karnataka').trim(),
      pincode: String(body.pincode || '').trim(),
      lat: Number(body.lat) || 12.9716,
      lng: Number(body.lng) || 77.5946,
      googlePlaceId: typeof body.googlePlaceId === 'string' ? body.googlePlaceId.trim().slice(0, 160) : undefined,
      openingHours: String(body.openingHours || 'Mon – Sat: 9:00 AM – 7:00 PM').trim(),
      about: String(body.about || '').trim().slice(0, 1500),
      photoUrl: String(body.photoUrl || '/src/assets/images/clinic_heart_wellness_1797261763819.jpg'),
      specialties: Array.isArray(body.specialties) && body.specialties.length > 0 ? body.specialties : ['General Physician'],
      facilities: Array.isArray(body.facilities) ? body.facilities : [],
      upiId: body.upiId ? String(body.upiId).trim() : `${name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}@razorpay`,
      upiPayeeName: bankInput.accountHolderName,
      upiQrDataUrl: typeof body.upiQrDataUrl === 'string' ? body.upiQrDataUrl : undefined,
      payoutAccount: {
        accountHolderName: bankInput.accountHolderName,
        maskedAccountNumber: maskAccountNumber(bankInput.accountNumber),
        ifscCode: bankInput.ifscCode,
        maskedPan: maskPan(bankInput.panNumber),
        linkedAccountId: linkedRes.linkedAccountId,
        kycStatus: linkedRes.kycStatus,
        encryptedBankVault: encryptBankDetailsVault(bankInput),
        updatedAt: nowISO,
      },
      documents: docs,
      doctors: Array.isArray(body.doctors) && body.doctors.length > 0 ? body.doctors : [],
      status: 'pending',
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    store.applications.unshift(application);
    pushNotification(
      'super_admin_owner',
      'New provider verification request',
      `${application.name} (${application.city}) submitted documents & payout KYC (${application.payoutAccount.linkedAccountId}) for review.`
    );

    res.status(201).json({ application: sanitizeApplication(application) });
  });

  // --- PROVIDER DASHBOARD (Section 12.3) ---
  router.get('/provider/dashboard', requireProviderAdmin, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    if (!provider) {
      res.status(404).json({ error: 'No approved provider profile is linked to this account yet.' });
      return;
    }

    const appointments = store.appointments.filter((a) => a.providerId === provider.id);
    const reports = store.reports.filter((r) => r.providerId === provider.id);
    const activePaid = appointments.filter((a) => a.status !== 'cancelled' && a.paymentStatus === 'fees_paid');

    const grossPaidVolume = activePaid.reduce((sum, a) => sum + a.fee, 0);
    const platformCommission = Number(activePaid.reduce((sum, a) => sum + (a.commissionAmount || 0), 0).toFixed(2));
    const netProviderEarnings = Number(activePaid.reduce((sum, a) => sum + (a.providerShareAmount ?? a.fee), 0).toFixed(2));

    const stats = {
      totalBookings: appointments.filter((a) => a.status !== 'cancelled').length,
      upcomingCount: appointments.filter((a) => a.status === 'confirmed' || a.status === 'booked').length,
      completedCount: appointments.filter((a) => a.status === 'completed').length,
      paidRevenue: grossPaidVolume,
      platformCommission,
      netProviderEarnings,
    };

    res.json({ provider: sanitizeProvider(provider), appointments, reports, stats });
  });

  router.get('/provider/earnings', requireProviderAdmin, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();

    const rows = store.appointments
      .filter((a) => a.providerId === provider.id)
      .filter((a) => (!from || a.date >= from) && (!to || a.date <= to))
      .map((a) => ({
        appointmentId: a.id,
        date: a.date,
        bookedAtIst: a.bookedAtIst || formatIstDateTime(a.createdAt),
        patientName: a.patientName,
        doctorName: a.doctorName,
        paymentId: a.paymentId || a.upiTransactionId || '—',
        fee: a.fee,
        commissionPercent: a.commissionPercent ?? 5,
        commissionAmount: a.commissionAmount ?? Number((a.fee * 0.05).toFixed(2)),
        netAmount: a.providerShareAmount ?? Number((a.fee * 0.95).toFixed(2)),
        settlementStatus: a.status === 'cancelled' && a.refundStatus !== 'none' ? 'reversed' : a.settlementStatus || 'pending_settlement',
        status: a.status,
      }));

    const nonReversed = rows.filter((r) => r.settlementStatus !== 'reversed');
    res.json({
      rows,
      totals: {
        grossFees: nonReversed.reduce((s, r) => s + r.fee, 0),
        commission: Number(nonReversed.reduce((s, r) => s + r.commissionAmount, 0).toFixed(2)),
        netEarnings: Number(nonReversed.reduce((s, r) => s + r.netAmount, 0).toFixed(2)),
      },
      payoutAccount: sanitizeProvider(provider).payoutAccount,
    });
  });

  router.put('/provider/payout-bank', requireProviderAdmin, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    if (!provider) {
      res.status(404).json({ error: 'Provider profile not found.' });
      return;
    }

    const bankInput = {
      accountHolderName: String(req.body?.accountHolderName || '').trim(),
      accountNumber: String(req.body?.accountNumber || '').trim(),
      ifscCode: String(req.body?.ifscCode || '').trim().toUpperCase(),
      panNumber: String(req.body?.panNumber || '').trim().toUpperCase(),
    };
    const errMsg = validateBankDetails(bankInput);
    if (errMsg) {
      res.status(400).json({ error: errMsg });
      return;
    }

    const linkedRes = await createGatewayLinkedAccount({
      providerName: provider.name,
      email: provider.email,
      phone: provider.phone,
      bank: bankInput,
    });
    const nowISO = new Date().toISOString();
    provider.payoutAccount = {
      accountHolderName: bankInput.accountHolderName,
      maskedAccountNumber: maskAccountNumber(bankInput.accountNumber),
      ifscCode: bankInput.ifscCode,
      maskedPan: maskPan(bankInput.panNumber),
      linkedAccountId: linkedRes.linkedAccountId,
      kycStatus: 'pending', // Re-verification required whenever bank details change
      encryptedBankVault: encryptBankDetailsVault(bankInput),
      updatedAt: nowISO,
    };

    pushNotification(
      'super_admin_owner',
      'Provider payout bank updated (KYC re-verification)',
      `${provider.name} updated bank payout details and requires gateway KYC activation.`
    );
    res.json({ provider: sanitizeProvider(provider) });
  });

  router.put('/provider/profile', requireProviderAdmin, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    if (!provider) {
      res.status(404).json({ error: 'Provider profile not found.' });
      return;
    }

    const body = req.body || {};
    if (body.name) provider.name = String(body.name).trim().slice(0, 160);
    if (body.phone) provider.phone = String(body.phone).trim().slice(0, 24);
    if (body.openingHours) provider.openingHours = String(body.openingHours).trim().slice(0, 120);
    if (body.about !== undefined) provider.about = String(body.about).trim().slice(0, 1500);
    if (body.address) provider.address = String(body.address).trim().slice(0, 320);

    res.json({ provider: sanitizeProvider(provider) });
  });

  router.post('/provider/doctors', requireProviderAdmin, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }

    const body = req.body || {};
    const name = String(body.name || '').trim();
    const specialization = String(body.specialization || '').trim();
    const fee = Number(body.fee);
    const dailyLimit = Number(body.dailyLimit);

    if (name.length < 2 || !specialization || Number.isNaN(fee) || fee < 0) {
      res.status(400).json({ error: 'Valid doctor name, specialization, and fee are required.' });
      return;
    }
    const limitCheck = validateScheduleLimitUpdate(dailyLimit, 0);
    if (!limitCheck.valid) {
      res.status(400).json({ error: limitCheck.error });
      return;
    }

    const newDoctor: Doctor = {
      id: `doc_${crypto.randomBytes(6).toString('hex')}`,
      providerId: provider.id,
      name,
      qualification: String(body.qualification || 'MBBS').trim(),
      specialization,
      experienceYears: Math.max(0, Number(body.experienceYears) || 5),
      languages: Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ['English', 'Hindi'],
      fee,
      photoUrl: String(body.photoUrl || '/src/assets/images/doctor_male_general_1797261528219.jpg'),
      dailyLimit,
      startTime: String(body.startTime || '10:00'),
      closingTime: String(body.closingTime || '18:00'),
      workingDays: Array.isArray(body.workingDays) && body.workingDays.length > 0 ? body.workingDays : [1, 2, 3, 4, 5, 6],
      blockedDates: Array.isArray(body.blockedDates) ? body.blockedDates : [],
    };

    provider.doctors.push(newDoctor);
    if (!provider.specialties.includes(specialization)) {
      provider.specialties.push(specialization);
    }
    res.status(201).json({ doctor: newDoctor, provider });
  });

  router.put('/provider/doctors/:doctorId', requireProviderAdmin, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    const doctor = provider?.doctors.find((d) => d.id === req.params.doctorId);
    if (!provider || !doctor) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }

    const body = req.body || {};
    const todayStr = toISODate(new Date());

    if (body.dailyLimit !== undefined) {
      const nextLimit = Number(body.dailyLimit);
      // Check max existing bookings across today & future dates
      const futureCounts = new Map<string, number>();
      for (const a of store.appointments) {
        if (a.doctorId === doctor.id && a.status !== 'cancelled' && a.date >= todayStr) {
          futureCounts.set(a.date, (futureCounts.get(a.date) || 0) + 1);
        }
      }
      const maxExisting = Math.max(0, ...Array.from(futureCounts.values()));
      const check = validateScheduleLimitUpdate(nextLimit, maxExisting);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      doctor.dailyLimit = nextLimit;
    }

    if (body.fee !== undefined) doctor.fee = Math.max(0, Number(body.fee));
    if (body.startTime) doctor.startTime = String(body.startTime);
    if (body.closingTime) doctor.closingTime = String(body.closingTime);
    if (Array.isArray(body.workingDays)) doctor.workingDays = body.workingDays.map(Number);
    if (Array.isArray(body.blockedDates)) doctor.blockedDates = body.blockedDates.map(String);
    if (body.name) doctor.name = String(body.name).trim();
    if (body.qualification) doctor.qualification = String(body.qualification).trim();
    if (body.specialization) doctor.specialization = String(body.specialization).trim();

    res.json({ doctor, provider });
  });

  router.delete('/provider/doctors/:doctorId', requireProviderAdmin, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    provider.doctors = provider.doctors.filter((d) => d.id !== req.params.doctorId);
    res.json({ provider });
  });

  router.patch('/provider/appointments/:id/status', requireProviderAdmin, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    const appt = store.appointments.find((a) => a.id === req.params.id && provider && a.providerId === provider.id);
    if (!provider || !appt) {
      res.status(404).json({ error: 'Appointment not found for your facility.' });
      return;
    }

    const action = String(req.body?.action || '');
    if (action === 'complete') {
      if (appt.status !== 'completed') {
        appt.status = 'completed';
        provider.completedBookings += 1;
      }
    } else if (action === 'no_show') {
      if (appt.status === 'cancelled') {
        res.status(400).json({ error: 'Cancelled appointments cannot be marked no-show.' });
        return;
      }
      appt.status = 'no_show';
      appt.refundStatus = 'none';
    } else if (action === 'cancel') {
      if (appt.status === 'cancelled' || appt.status === 'completed') {
        res.status(400).json({ error: 'Appointment cannot be cancelled in its current state.' });
        return;
      }
      const reason = String(req.body?.reason || 'Cancelled by healthcare provider').trim();
      await issueCancellationRefund(appt, 'provider', reason);
    } else {
      res.status(400).json({ error: 'Unsupported action. Allowed: complete, no_show, cancel.' });
      return;
    }

    appt.updatedAt = new Date().toISOString();
    res.json({ appointment: appt, completedBookings: provider.completedBookings });
  });

  router.post('/provider/reports', requireProviderAdmin, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }

    const body = req.body || {};
    const patientName = String(body.patientName || '').trim();
    const patientDob = String(body.patientDob || '').trim();
    const testName = String(body.testName || '').trim();
    if (!patientName || !patientDob || !testName) {
      res.status(400).json({ error: 'Patient name, DOB, and test name are required.' });
      return;
    }

    const prefix = String(body.testCategory || 'LAB').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'LAB';
    const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
    const testCode = `MISU-${prefix}-${rand}`;
    const nowISO = new Date().toISOString();

    const report: TestReport = {
      id: `rep_${crypto.randomBytes(6).toString('hex')}`,
      testCode,
      providerId: provider.id,
      providerName: provider.name,
      patientName,
      patientDob,
      testName,
      testCategory: String(body.testCategory || 'Blood Test'),
      status: ['not_ready', 'in_progress', 'ready'].includes(body.status) ? body.status : 'not_ready',
      expectedTime: String(body.expectedTime || '').trim() || undefined,
      reportFileName: body.reportFileName ? String(body.reportFileName) : undefined,
      reportMimeType: body.reportMimeType ? String(body.reportMimeType) : undefined,
      reportSummary: body.reportSummary ? String(body.reportSummary) : undefined,
      reportDataUrl: typeof body.reportDataUrl === 'string' ? body.reportDataUrl : undefined,
      accessLog: [
        { accessedAt: nowISO, userId: user.id, action: 'Test code generated by provider' },
      ],
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    store.reports.unshift(report);
    res.status(201).json({ report });
  });

  router.patch('/provider/reports/:id', requireProviderAdmin, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = store.providers.find(
      (p) => p.ownerUserId === user.id || (user.providerId && p.id === user.providerId)
    );
    const report = store.reports.find((r) => r.id === req.params.id && provider && r.providerId === provider.id);
    if (!provider || !report) {
      res.status(404).json({ error: 'Test report not found.' });
      return;
    }

    const body = req.body || {};
    if (['not_ready', 'in_progress', 'ready'].includes(body.status)) {
      report.status = body.status;
    }
    if (body.expectedTime !== undefined) report.expectedTime = String(body.expectedTime).trim() || undefined;
    if (body.reportFileName) report.reportFileName = String(body.reportFileName);
    if (body.reportMimeType) report.reportMimeType = String(body.reportMimeType);
    if (body.reportSummary !== undefined) report.reportSummary = String(body.reportSummary);
    if (typeof body.reportDataUrl === 'string') report.reportDataUrl = body.reportDataUrl;
    report.updatedAt = new Date().toISOString();
    report.accessLog.unshift({
      accessedAt: report.updatedAt,
      userId: user.id,
      action: `Updated status to ${report.status}`,
    });

    if (report.status === 'ready' && report.linkedPatientUserId) {
      pushNotification(
        report.linkedPatientUserId,
        'Your report is ready',
        `${report.testName} (${report.testCode}) from ${provider.name} is now ready to download.`
      );
    }

    res.json({ report });
  });

  // --- SUPER ADMIN AUTH & PANEL (Section 13) ---
  router.get('/super-admin/bootstrap-status', (_req: Request, res: Response) => {
    const envPasswordSet = Boolean(process.env.SUPER_ADMIN_PASSWORD?.trim());
    const claimed = Boolean(store.claimedSuperAdminHash);
    res.json({
      ownerEmail: OWNER_EMAIL,
      needsFirstRunClaim: !envPasswordSet && !claimed,
    });
  });

  router.post('/super-admin/claim-password', (req: Request, res: Response) => {
    if (process.env.SUPER_ADMIN_PASSWORD?.trim() || store.claimedSuperAdminHash) {
      res.status(403).json({ error: 'Super Admin password is already configured.' });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (email !== OWNER_EMAIL) {
      res.status(403).json({ error: 'Only the platform owner email can claim Super Admin access.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Super Admin password must be at least 8 characters.' });
      return;
    }

    store.claimedSuperAdminHash = hashPassword(password);
    const owner = store.users.find((u) => u.email === OWNER_EMAIL);
    if (owner) owner.passwordHash = store.claimedSuperAdminHash;
    res.json({ claimed: true });
  });

  router.post('/super-admin/login-step1', async (req: Request, res: Response) => {
    const email = normalizeEmail(String(req.body?.email || ''));
    const password = String(req.body?.password || '');
    if (email !== OWNER_EMAIL) {
      res.status(403).json({ error: 'Unauthorized: Super Admin panel is restricted to the platform owner.' });
      return;
    }

    const envPass = process.env.SUPER_ADMIN_PASSWORD?.trim();
    let passOk = false;
    if (envPass) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPass);
      passOk = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else if (store.claimedSuperAdminHash) {
      passOk = verifyPassword(password, store.claimedSuperAdminHash);
    } else {
      res.status(400).json({ error: 'Please complete first-run Super Admin password setup first.' });
      return;
    }

    if (!passOk) {
      res.status(401).json({ error: 'Incorrect Super Admin password.' });
      return;
    }

    // Issue hashed 2FA Email OTP
    const { code } = otpSecurity.issueOtp('super_admin_2fa', OWNER_EMAIL);
    const mailResult = await sendOtpEmail({
      to: OWNER_EMAIL,
      otp: code,
      purpose: 'super_admin_2fa',
      isProd: IS_PROD,
    });
    if (!mailResult.sent) {
      otpSecurity.clearOtp('super_admin_2fa', OWNER_EMAIL);
      res.status(502).json({
        error: mailResult.error || 'Could not send Super Admin 2FA OTP email.',
      });
      return;
    }

    res.json({
      otpRequired: true,
      email: OWNER_EMAIL,
      previewOtp:
        !IS_PROD &&
        mailResult.deliveryMode === 'dev_console' &&
        process.env.ALLOW_PREVIEW_OTP !== 'false'
          ? code
          : undefined,
    });
  });

  router.get('/super-admin/overview', requireSuperAdmin, (_req: AuthedRequest, res: Response) => {
    const paidAppointments = store.appointments.filter(
      (a) => a.paymentStatus === 'fees_paid' && a.status !== 'cancelled'
    );
    const totalGrossPaid = paidAppointments.reduce((s, a) => s + a.fee, 0);
    const totalCommissionEarned = Number(
      paidAppointments.reduce((s, a) => s + (a.commissionAmount ?? a.fee * (store.settings.commissionPercentage / 100)), 0).toFixed(2)
    );
    const totalProviderShare = Number(
      paidAppointments.reduce((s, a) => s + (a.providerShareAmount ?? a.fee - a.fee * (store.settings.commissionPercentage / 100)), 0).toFixed(2)
    );
    const totalRefunded = store.refunds.reduce((s, r) => s + r.amount, 0);

    res.json({
      providers: store.providers.map(sanitizeProvider),
      applications: store.applications.map(sanitizeApplication),
      users: store.users.map(sanitizeUser),
      appointments: store.appointments,
      paymentOrders: store.paymentOrders.slice(0, 60),
      refunds: store.refunds.slice(0, 60),
      financialSummary: {
        totalGrossPaid,
        totalCommissionEarned,
        totalProviderShare,
        totalRefunded,
        commissionPercentage: store.settings.commissionPercentage,
      },
      reports: store.reports,
      auditLogs: store.auditLogs,
      settings: store.settings,
    });
  });

  router.post('/super-admin/applications/:id/review', requireSuperAdmin, (req: AuthedRequest, res: Response) => {
    const app = store.applications.find((a) => a.id === req.params.id);
    if (!app) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    const decision = String(req.body?.decision || '');
    const reason = String(req.body?.reason || '').trim();
    const activateKyc = req.body?.activateKyc !== false;
    const nowISO = new Date().toISOString();

    if (decision === 'approve') {
      app.status = 'approved';
      app.rejectionReason = undefined;
      app.updatedAt = nowISO;

      const providerId = `prov_${crypto.randomBytes(5).toString('hex')}`;
      const doctors: Doctor[] = (app.doctors.length > 0 ? app.doctors : [
        {
          name: app.contactPerson,
          qualification: 'MBBS',
          specialization: app.specialties[0] || 'General Physician',
          experienceYears: 5,
          languages: ['English', 'Hindi'],
          fee: 500,
          photoUrl: '/src/assets/images/doctor_male_general_1797261528219.jpg',
          dailyLimit: 30,
          startTime: '10:00',
          closingTime: '18:00',
          workingDays: [1, 2, 3, 4, 5, 6],
          blockedDates: [],
        },
      ]).map((d, idx) => ({
        ...d,
        id: `doc_${providerId}_${idx + 1}`,
        providerId,
      }));

      const newProvider: Provider = {
        id: providerId,
        ownerUserId: app.applicantUserId,
        type: app.type,
        name: app.name,
        registrationNumber: app.registrationNumber,
        contactPerson: app.contactPerson,
        phone: app.phone,
        email: app.email,
        address: app.address,
        area: app.area,
        city: app.city,
        district: app.district,
        state: app.state,
        pincode: app.pincode,
        lat: app.lat,
        lng: app.lng,
        googlePlaceId: app.googlePlaceId,
        openingHours: app.openingHours,
        about: app.about,
        photoUrl: app.photoUrl,
        specialties: app.specialties,
        facilities: app.facilities,
        upiId: app.upiId,
        upiPayeeName: app.upiPayeeName,
        upiQrDataUrl: app.upiQrDataUrl,
        payoutAccount: {
          ...app.payoutAccount,
          kycStatus: activateKyc ? 'active' : 'pending',
          updatedAt: nowISO,
        },
        status: 'approved',
        completedBookings: 0,
        doctors,
        createdAt: nowISO,
      };

      store.providers.unshift(newProvider);

      const applicant = store.users.find((u) => u.id === app.applicantUserId);
      if (applicant && applicant.role !== 'super_admin') {
        applicant.role = 'provider_admin';
        applicant.providerId = providerId;
      }

      pushNotification(
        app.applicantUserId,
        'Provider application approved',
        `${app.name} has been approved${activateKyc ? ' with Active Payout KYC and is now live on Misu!' : ' (awaiting gateway payout KYC activation).'}`
      );
      addAuditLog(OWNER_EMAIL, 'APPROVE_PROVIDER', 'application', app.id, app.name, reason || 'Approved with gateway linked account KYC check');
      res.json({ application: sanitizeApplication(app), provider: sanitizeProvider(newProvider) });
      return;
    }

    if (decision === 'reject') {
      if (!reason) {
        res.status(400).json({ error: 'Please provide a rejection reason to notify the applicant.' });
        return;
      }
      app.status = 'rejected';
      app.rejectionReason = reason;
      app.updatedAt = nowISO;
      pushNotification(
        app.applicantUserId,
        'Provider application requires revision',
        `${app.name} was rejected: ${reason}. You may fix the details and resubmit.`
      );
      addAuditLog(OWNER_EMAIL, 'REJECT_PROVIDER', 'application', app.id, app.name, reason);
      res.json({ application: sanitizeApplication(app) });
      return;
    }

    res.status(400).json({ error: 'Invalid decision.' });
  });

  router.patch('/super-admin/providers/:id/kyc', requireSuperAdmin, (req: AuthedRequest, res: Response) => {
    const provider = store.providers.find((p) => p.id === req.params.id);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const kycStatus = String(req.body?.kycStatus || '') as PayerKycStatus;
    if (!['active', 'pending', 'rejected'].includes(kycStatus)) {
      res.status(400).json({ error: 'Invalid KYC status.' });
      return;
    }
    provider.payoutAccount.kycStatus = kycStatus;
    provider.payoutAccount.updatedAt = new Date().toISOString();
    addAuditLog(OWNER_EMAIL, 'UPDATE_PAYOUT_KYC', 'provider', provider.id, provider.name, `KYC status set to ${kycStatus}`);
    res.json({ provider: sanitizeProvider(provider) });
  });

  router.patch('/super-admin/providers/:id/status', requireSuperAdmin, (req: AuthedRequest, res: Response) => {
    const provider = store.providers.find((p) => p.id === req.params.id);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const status = String(req.body?.status || '') as Provider['status'];
    const note = String(req.body?.note || '').trim();
    if (!['approved', 'suspended', 'banned'].includes(status)) {
      res.status(400).json({ error: 'Invalid provider status.' });
      return;
    }
    provider.status = status;
    const actionLabel =
      status === 'approved' ? 'REINSTATE_PROVIDER' : status === 'suspended' ? 'SUSPEND_PROVIDER' : 'BAN_PROVIDER';
    addAuditLog(OWNER_EMAIL, actionLabel, 'provider', provider.id, provider.name, note);
    res.json({ provider: sanitizeProvider(provider) });
  });

  router.put('/super-admin/settings', requireSuperAdmin, (req: AuthedRequest, res: Response) => {
    const body = req.body || {};
    if (['bookings_desc', 'fee_asc', 'distance_asc'].includes(body.rankingMode)) {
      store.settings.rankingMode = body.rankingMode;
    }
    if (body.bookingWindowDays !== undefined) {
      const days = Number(body.bookingWindowDays);
      if (Number.isInteger(days) && days >= 1 && days <= 180) {
        store.settings.bookingWindowDays = days;
      }
    }
    if (body.commissionPercentage !== undefined) {
      const pct = Number(body.commissionPercentage);
      if (Number.isFinite(pct) && pct >= 0 && pct <= 30) {
        store.settings.commissionPercentage = Number(pct.toFixed(2));
      }
    }
    if (typeof body.aboutDeveloperTitle === 'string') {
      store.settings.aboutDeveloperTitle = body.aboutDeveloperTitle.trim().slice(0, 160);
    }
    if (typeof body.aboutDeveloperBody === 'string') {
      store.settings.aboutDeveloperBody = body.aboutDeveloperBody.trim().slice(0, 2000);
    }
    if (typeof body.developerName === 'string') {
      store.settings.developerName = body.developerName.trim().slice(0, 120);
    }
    if (Array.isArray(body.specializations)) {
      store.settings.specializations = body.specializations
        .map((s: unknown) => String(s).trim())
        .filter(Boolean)
        .slice(0, 60);
    }

    addAuditLog(
      OWNER_EMAIL,
      'UPDATE_SETTINGS',
      'settings',
      'global',
      'Platform Settings',
      `Ranking: ${store.settings.rankingMode}, Commission: ${store.settings.commissionPercentage}%`
    );
    res.json({ settings: store.settings });
  });

  // Periodic background reminder check every 60s (disabled in serverless / test mode)
  if (process.env.MISU_NO_LISTEN !== '1' && !IS_VERCEL) {
    setInterval(() => {
      runReminderSweep();
    }, 60_000).unref();
  }

  // Always return JSON for unmatched /api/* endpoints
  router.use((req: Request, res: Response) => {
    res.status(404).json({
      error: 'API route not found.',
      code: 'API_ROUTE_NOT_FOUND',
      path: req.originalUrl,
    });
  });

  // Always return JSON for unexpected API errors
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      err instanceof SyntaxError
        ? 'Invalid JSON request body.'
        : err instanceof Error && err.message
        ? err.message
        : 'Internal server error.';
    if (!IS_PROD) {
      console.error('[Misu API Error]', err);
    }
    res.status(status).json({ error: message, code: 'SERVER_ERROR' });
  });

  return router;
}

function getAllowedCorsOrigins(): string[] {
  const raw = [
    process.env.APP_URL || '',
    process.env.CORS_ORIGINS || '',
    'https://misuhealthcare.vercel.app',
  ]
    .join(',')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return Array.from(new Set(raw));
}

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return false;
  const clean = origin.replace(/\/+$/, '');
  const allowlist = getAllowedCorsOrigins();
  if (allowlist.includes('*') || allowlist.includes(clean)) return true;
  if (/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i.test(clean)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return true;
  return false;
}

function createBackendApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers & CORS support (omit X-Frame-Options so AI Studio iframe preview works)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const jsonParser = express.json({
    limit: '6mb',
    verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
      req.rawBody = buf;
    },
  });

  // On Vercel @vercel/node, req.body may already be parsed before reaching Express
  app.use((req: Request & { rawBody?: Buffer }, res: Response, next: NextFunction) => {
    if (req.body !== undefined && req.readableEnded) {
      if (!req.rawBody && typeof req.body === 'object') {
        try {
          req.rawBody = Buffer.from(JSON.stringify(req.body));
        } catch {
          // ignore
        }
      }
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  app.use('/api', createApiRouter());

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 400;
      const msg =
        err instanceof SyntaxError
          ? 'Invalid JSON request payload.'
          : err instanceof Error && err.message
          ? err.message
          : 'API request failed.';
      res.status(status).json({ error: msg, code: 'BAD_REQUEST' });
      return;
    }
    next(err);
  });

  return app;
}

export { createApiRouter, createBackendApp };

async function startServer() {
  const app = createBackendApp();

  if (!IS_PROD) {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Misu Healthcare server listening on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.MISU_NO_LISTEN !== '1' && !IS_VERCEL) {
  void startServer();
}
