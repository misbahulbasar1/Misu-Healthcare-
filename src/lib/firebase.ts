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
  const path = `users/${fbUser.uid}`;
  const ref = doc(db, 'users', fbUser.uid);
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid: fbUser.uid,
        email: fbUser.email || '',
        fullName: (extra?.fullName || fbUser.displayName || 'Misu Patient').slice(0, 120),
        dob: (extra?.dob || '').slice(0, 20),
        phone: (extra?.phone || '').slice(0, 24),
        role: 'customer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (extra && (extra.fullName || extra.dob !== undefined || extra.phone !== undefined)) {
      await updateDoc(ref, {
        ...(extra.fullName ? { fullName: extra.fullName.slice(0, 120) } : {}),
        ...(extra.dob !== undefined ? { dob: extra.dob.slice(0, 20) } : {}),
        ...(extra.phone !== undefined ? { phone: extra.phone.slice(0, 24) } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function stripUndefinedFields<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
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
  const path = `userLocations/${uid}`;
  const ref = doc(db, 'userLocations', uid);
  try {
    await setDoc(ref, {
      uid,
      currentLocation: stripUndefinedFields(state.currentLocation),
      recentSearches: state.recentSearches.slice(0, 6).map(stripUndefinedFields),
      savedPlaces: state.savedPlaces.slice(0, 2).map(stripUndefinedFields),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
