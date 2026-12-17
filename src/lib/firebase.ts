import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function mapFirebaseAuthError(error: unknown): { message: string; cancelled: boolean } {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        message: 'Google sign-in popup was closed before completing. Tap Continue with Google again or sign in with Email OTP.',
        cancelled: true,
      };
    case 'auth/popup-blocked':
      return {
        message: 'Your browser blocked the Google sign-in popup. Allow popups for this site or use Email OTP / Password below.',
        cancelled: false,
      };
    case 'auth/unauthorized-domain':
      return {
        message: 'This preview domain is not yet allowlisted in Firebase Auth. Use Email OTP / Password sign-in or add this domain in Firebase Console.',
        cancelled: false,
      };
    case 'auth/network-request-failed':
      return {
        message: 'Network error while connecting to Google Sign-In. Check your connection and try again.',
        cancelled: false,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        message: 'An account with this email already exists using another sign-in method. Use Password or Email OTP below.',
        cancelled: false,
      };
    case 'auth/operation-not-allowed':
      return {
        message: 'Google Sign-In is disabled in Firebase Auth settings. Please sign in with Email OTP or Password.',
        cancelled: false,
      };
    case 'auth/too-many-requests':
      return {
        message: 'Too many sign-in attempts. Please wait a minute before trying Google Sign-In again.',
        cancelled: false,
      };
    default: {
      const msg = error instanceof Error ? error.message : 'Google Sign-In could not be completed.';
      return { message: msg.replace(/^Firebase:\s*/i, ''), cancelled: false };
    }
  }
}

export async function signInWithGooglePopup(): Promise<FirebaseUser> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await firebaseSignOut(auth);
}

export async function syncFirebaseUserProfile(
  fbUser: FirebaseUser,
  extra?: { fullName?: string; dob?: string; phone?: string }
): Promise<void> {
  if (!fbUser.emailVerified || !fbUser.email || fbUser.email.length < 5) {
    return;
  }
  const path = `users/${fbUser.uid}`;
  const ref = doc(db, 'users', fbUser.uid);
  const candidateName = (extra?.fullName || fbUser.displayName || 'Misu Patient').trim();
  const safeName = (candidateName.length >= 2 ? candidateName : 'Misu Patient').slice(0, 120);

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid: fbUser.uid,
        email: fbUser.email.slice(0, 200),
        fullName: safeName,
        dob: (extra?.dob || '').slice(0, 20),
        phone: (extra?.phone || '').slice(0, 24),
        role: 'customer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (extra && (extra.fullName || extra.dob !== undefined || extra.phone !== undefined)) {
      await updateDoc(ref, {
        ...(extra.fullName && extra.fullName.trim().length >= 2
          ? { fullName: extra.fullName.trim().slice(0, 120) }
          : {}),
        ...(extra.dob !== undefined ? { dob: extra.dob.slice(0, 20) } : {}),
        ...(extra.phone !== undefined ? { phone: extra.phone.slice(0, 24) } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function sanitizeLocationEntryForFirestore(raw: Record<string, unknown>): Record<string, unknown> | null {
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }

  const city = (typeof raw.city === 'string' ? raw.city.trim() : '') || 'Unknown';
  const district = (typeof raw.district === 'string' ? raw.district.trim() : '') || city;
  const state = (typeof raw.state === 'string' ? raw.state.trim() : '') || 'India';

  const out: Record<string, unknown> = {
    city: city.slice(0, 80),
    district: district.slice(0, 80),
    state: state.slice(0, 80),
    lat,
    lng,
  };

  if (raw.label === 'Home' || raw.label === 'Work') {
    out.label = raw.label;
  }
  if (typeof raw.displayName === 'string') {
    out.displayName = raw.displayName.slice(0, 160);
  }
  if (typeof raw.area === 'string') {
    out.area = raw.area.slice(0, 120);
  }
  if (typeof raw.address === 'string') {
    out.address = raw.address.slice(0, 320);
  }
  if (typeof raw.pincode === 'string') {
    out.pincode = raw.pincode.slice(0, 12);
  }
  if (raw.level === 'city' || raw.level === 'district' || raw.level === 'state') {
    out.level = raw.level;
  }
  if (raw.source === 'manual' || raw.source === 'gps' || raw.source === 'search' || raw.source === 'pin') {
    out.source = raw.source;
  }
  if (typeof raw.placeId === 'string' && raw.placeId.length > 0) {
    out.placeId = raw.placeId.slice(0, 160);
  }
  if (typeof raw.isApproximate === 'boolean') {
    out.isApproximate = raw.isApproximate;
  }
  if (typeof raw.accuracyMeters === 'number' && Number.isFinite(raw.accuracyMeters) && raw.accuracyMeters >= 0) {
    out.accuracyMeters = raw.accuracyMeters;
  }
  if (raw.viewportBounds && typeof raw.viewportBounds === 'object') {
    const vb = raw.viewportBounds as Record<string, unknown>;
    const north = Number(vb.north);
    const south = Number(vb.south);
    const east = Number(vb.east);
    const west = Number(vb.west);
    if ([north, south, east, west].every((n) => Number.isFinite(n))) {
      out.viewportBounds = { north, south, east, west };
    }
  }
  if (typeof raw.updatedAt === 'string' && raw.updatedAt.length > 0) {
    out.updatedAt = raw.updatedAt.slice(0, 40);
  }

  return out;
}

export async function loadFirebaseLocationState(uid: string): Promise<{
  currentLocation: Record<string, unknown>;
  recentSearches: Record<string, unknown>[];
  savedPlaces: Record<string, unknown>[];
} | null> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'userLocations', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      currentLocation: data.currentLocation,
      recentSearches: Array.isArray(data.recentSearches) ? data.recentSearches : [],
      savedPlaces: Array.isArray(data.savedPlaces) ? data.savedPlaces : [],
    };
  } catch {
    return null;
  }
}

export async function syncFirebaseLocationState(
  uid: string,
  state: {
    currentLocation: Record<string, unknown>;
    recentSearches: Record<string, unknown>[];
    savedPlaces: Record<string, unknown>[];
  }
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) {
    return;
  }
  const cleanCurrent = sanitizeLocationEntryForFirestore(state.currentLocation);
  if (!cleanCurrent) return;

  const cleanRecents = state.recentSearches
    .slice(0, 6)
    .map(sanitizeLocationEntryForFirestore)
    .filter((item): item is Record<string, unknown> => item !== null);
  const cleanSaved = state.savedPlaces
    .slice(0, 2)
    .map(sanitizeLocationEntryForFirestore)
    .filter((item): item is Record<string, unknown> => item !== null);

  const path = `userLocations/${uid}`;
  const ref = doc(db, 'userLocations', uid);
  try {
    await setDoc(ref, {
      uid,
      currentLocation: cleanCurrent,
      recentSearches: cleanRecents,
      savedPlaces: cleanSaved,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
