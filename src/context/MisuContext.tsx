import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  loadFirebaseLocationState,
  mapFirebaseAuthError,
  signInWithGooglePopup,
  signOutFirebase,
  syncFirebaseLocationState,
  syncFirebaseUserProfile,
} from '../lib/firebase';
import { DEFAULT_PLATFORM_SETTINGS, INDIA_LOCATIONS } from '../data/seed';
import type {
  AppNotification,
  Appointment,
  LocationSelection,
  PlatformSettings,
  Provider,
  ProviderApplication,
  SavedPlace,
  SavedPlaceLabel,
  SlotHold,
  TestReport,
  UserLocationState,
  UserProfile,
} from '../types/misu';
import { addRecentLocationList, toSavedPlace, upsertSavedPlaceList } from '../utils/location';
import { apiRequest, safeFetchJson } from '../utils/api';

export interface SlotOccupancy {
  doctorId: string;
  date: string;
  slotNumber: number;
  status: string;
}

export type HomeSortMode = 'recommended' | 'near_me';

interface MisuContextValue {
  user: UserProfile | null;
  token: string | null;
  authLoading: boolean;
  superAdminVerified: boolean;
  providers: Provider[];
  slotOccupancy: SlotOccupancy[];
  holds: (SlotHold & { isMine?: boolean })[];
  settings: PlatformSettings;
  seedDemoEnabled: boolean;
  gatewayTestMode: boolean;
  myAppointments: Appointment[];
  myReports: TestReport[];
  myApplications: ProviderApplication[];
  myNotifications: AppNotification[];
  location: LocationSelection;
  recentSearches: LocationSelection[];
  savedPlaces: SavedPlace[];
  homeSortMode: HomeSortMode;
  darkMode: boolean;
  language: 'en' | 'hi';
  setLocation: (loc: LocationSelection, options?: { recordRecent?: boolean }) => void;
  savePlace: (label: SavedPlaceLabel, loc: LocationSelection) => void;
  removeSavedPlace: (label: SavedPlaceLabel) => void;
  clearRecentSearches: () => void;
  setHomeSortMode: (mode: HomeSortMode) => void;
  toggleDarkMode: () => void;
  setLanguage: (lang: 'en' | 'hi') => void;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  refreshAll: (overrideToken?: string | null) => Promise<void>;
  setSession: (token: string, user: UserProfile, superAdminVerified?: boolean) => void;
  loginWithGoogle: () => Promise<void>;
  loginDemo: (persona: 'patient' | 'provider') => Promise<void>;
  logout: () => Promise<void>;
}

const MisuContext = createContext<MisuContextValue | null>(null);

const LOC_STORAGE_KEY = 'misu_last_location_v1';
const RECENT_STORAGE_KEY = 'misu_recent_locations_v1';
const SAVED_PLACES_STORAGE_KEY = 'misu_saved_places_v1';
const SORT_MODE_STORAGE_KEY = 'misu_home_sort_mode_v1';
const THEME_STORAGE_KEY = 'misu_theme_v1';

function loadSavedLocation(): LocationSelection {
  try {
    const raw = localStorage.getItem(LOC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocationSelection;
      if (parsed && parsed.city && typeof parsed.lat === 'number') return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return {
    ...INDIA_LOCATIONS[0],
    displayName: `${INDIA_LOCATIONS[0].city}, ${INDIA_LOCATIONS[0].state}`,
    area: INDIA_LOCATIONS[0].city,
  };
}

function loadRecentSearches(): LocationSelection[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.slice(0, 6);
    }
  } catch {
    // ignore
  }
  return [];
}

function loadSavedPlaces(): SavedPlace[] {
  try {
    const raw = localStorage.getItem(SAVED_PLACES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.slice(0, 2);
    }
  } catch {
    // ignore
  }
  return [];
}

function loadSortMode(): HomeSortMode {
  try {
    const raw = localStorage.getItem(SORT_MODE_STORAGE_KEY);
    if (raw === 'near_me' || raw === 'recommended') return raw;
  } catch {
    // ignore
  }
  return 'recommended';
}

export const MisuProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Security rule: keep Bearer auth token strictly in React memory (never localStorage)
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const googleSyncLockRef = useRef<boolean>(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const userRef = useRef<UserProfile | null>(null);
  const [superAdminVerified, setSuperAdminVerified] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  const [providers, setProviders] = useState<Provider[]>([]);
  const [slotOccupancy, setSlotOccupancy] = useState<SlotOccupancy[]>([]);
  const [holds, setHolds] = useState<(SlotHold & { isMine?: boolean })[]>([]);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [seedDemoEnabled, setSeedDemoEnabled] = useState<boolean>(false);
  const [gatewayTestMode, setGatewayTestMode] = useState<boolean>(true);

  const [myAppointments, setMyAppointments] = useState<Appointment[]>([]);
  const [myReports, setMyReports] = useState<TestReport[]>([]);
  const [myApplications, setMyApplications] = useState<ProviderApplication[]>([]);
  const [myNotifications, setMyNotifications] = useState<AppNotification[]>([]);

  const [location, setLocationState] = useState<LocationSelection>(loadSavedLocation);
  const [recentSearches, setRecentSearchesState] = useState<LocationSelection[]>(loadRecentSearches);
  const [savedPlaces, setSavedPlacesState] = useState<SavedPlace[]>(loadSavedPlaces);
  const [homeSortMode, setHomeSortModeState] = useState<HomeSortMode>(loadSortMode);

  const locationRef = useRef(location);
  const recentRef = useRef(recentSearches);
  const savedPlacesRef = useRef(savedPlaces);
  useEffect(() => {
    locationRef.current = location;
  }, [location]);
  useEffect(() => {
    recentRef.current = recentSearches;
  }, [recentSearches]);
  useEffect(() => {
    savedPlacesRef.current = savedPlaces;
  }, [savedPlaces]);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      try {
        localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      } catch {
        // ignore
      }
    } else {
      root.classList.remove('dark');
      try {
        localStorage.setItem(THEME_STORAGE_KEY, 'light');
      } catch {
        // ignore
      }
    }
  }, [darkMode]);

  const persistLocationStateToDevice = useCallback(
    (nextLoc: LocationSelection, nextRecents: LocationSelection[], nextSaved: SavedPlace[]) => {
      try {
        localStorage.setItem(LOC_STORAGE_KEY, JSON.stringify(nextLoc));
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(nextRecents));
        localStorage.setItem(SAVED_PLACES_STORAGE_KEY, JSON.stringify(nextSaved));
      } catch {
        // ignore
      }
    },
    []
  );

  const persistLocationStateToAccount = useCallback(
    async (nextLoc: LocationSelection, nextRecents: LocationSelection[], nextSaved: SavedPlace[]) => {
      const activeToken = tokenRef.current;
      const payload: UserLocationState = {
        currentLocation: nextLoc,
        recentSearches: nextRecents,
        savedPlaces: nextSaved,
      };
      if (activeToken || userRef.current) {
        try {
          await apiRequest('/api/account/location', {
            method: 'PUT',
            headers: {
              ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
            },
            body: JSON.stringify(payload),
          });
        } catch {
          // ignore transient sync error; device copy already persisted
        }
      }
      const fbUid = auth.currentUser?.uid || userRef.current?.id;
      if (fbUid && auth.currentUser?.uid === fbUid) {
        try {
          await syncFirebaseLocationState(fbUid, {
            currentLocation: nextLoc as unknown as Record<string, unknown>,
            recentSearches: nextRecents as unknown as Record<string, unknown>[],
            savedPlaces: nextSaved as unknown as Record<string, unknown>[],
          });
        } catch {
          // ignore non-critical Firestore location sync error
        }
      }
    },
    []
  );

  const setLocation = useCallback(
    (loc: LocationSelection, options?: { recordRecent?: boolean }) => {
      const nextLoc: LocationSelection = {
        ...loc,
        updatedAt: new Date().toISOString(),
      };
      const nextRecents = options?.recordRecent
        ? addRecentLocationList(recentRef.current, nextLoc, 6)
        : recentRef.current;

      setLocationState(nextLoc);
      locationRef.current = nextLoc;
      if (options?.recordRecent) {
        setRecentSearchesState(nextRecents);
        recentRef.current = nextRecents;
      }

      persistLocationStateToDevice(nextLoc, nextRecents, savedPlacesRef.current);
      void persistLocationStateToAccount(nextLoc, nextRecents, savedPlacesRef.current);
    },
    [persistLocationStateToAccount, persistLocationStateToDevice]
  );

  const savePlace = useCallback(
    (label: SavedPlaceLabel, loc: LocationSelection) => {
      const place = toSavedPlace(label, loc);
      const nextSaved = upsertSavedPlaceList(savedPlacesRef.current, place);
      setSavedPlacesState(nextSaved);
      savedPlacesRef.current = nextSaved;
      persistLocationStateToDevice(locationRef.current, recentRef.current, nextSaved);
      void persistLocationStateToAccount(locationRef.current, recentRef.current, nextSaved);
    },
    [persistLocationStateToAccount, persistLocationStateToDevice]
  );

  const removeSavedPlace = useCallback(
    (label: SavedPlaceLabel) => {
      const nextSaved = savedPlacesRef.current.filter((p) => p.label !== label);
      setSavedPlacesState(nextSaved);
      savedPlacesRef.current = nextSaved;
      persistLocationStateToDevice(locationRef.current, recentRef.current, nextSaved);
      void persistLocationStateToAccount(locationRef.current, recentRef.current, nextSaved);
    },
    [persistLocationStateToAccount, persistLocationStateToDevice]
  );

  const clearRecentSearches = useCallback(() => {
    setRecentSearchesState([]);
    recentRef.current = [];
    persistLocationStateToDevice(locationRef.current, [], savedPlacesRef.current);
    void persistLocationStateToAccount(locationRef.current, [], savedPlacesRef.current);
  }, [persistLocationStateToAccount, persistLocationStateToDevice]);

  const setHomeSortMode = useCallback((mode: HomeSortMode) => {
    setHomeSortModeState(mode);
    try {
      localStorage.setItem(SORT_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const apiFetch = useCallback(async <T = unknown,>(url: string, init: RequestInit = {}): Promise<T> => {
    const headers = new Headers(init.headers);
    const activeToken = tokenRef.current;
    if (activeToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${activeToken}`);
    }
    return safeFetchJson<T>(url, { ...init, headers });
  }, []);

  const applyServerOrFirestoreLocationState = useCallback(
    (incoming: UserLocationState | null | undefined) => {
      if (!incoming) return;
      const nextLoc = incoming.currentLocation?.city ? incoming.currentLocation : locationRef.current;
      const nextRecents =
        Array.isArray(incoming.recentSearches) && incoming.recentSearches.length > 0
          ? incoming.recentSearches.slice(0, 6)
          : recentRef.current;
      const nextSaved =
        Array.isArray(incoming.savedPlaces) && incoming.savedPlaces.length > 0
          ? incoming.savedPlaces.slice(0, 2)
          : savedPlacesRef.current;

      setLocationState(nextLoc);
      setRecentSearchesState(nextRecents);
      setSavedPlacesState(nextSaved);
      locationRef.current = nextLoc;
      recentRef.current = nextRecents;
      savedPlacesRef.current = nextSaved;
      persistLocationStateToDevice(nextLoc, nextRecents, nextSaved);
    },
    [persistLocationStateToDevice]
  );

  const refreshAll = useCallback(
    async (overrideToken?: string | null) => {
      const activeToken = overrideToken !== undefined ? overrideToken : tokenRef.current;
      const headers: Record<string, string> = {};
      if (activeToken) headers.Authorization = `Bearer ${activeToken}`;

      let bootedUser: UserProfile | null = null;
      const bootRes = await apiRequest<{
        providers?: Provider[];
        slotOccupancy?: SlotOccupancy[];
        holds?: (SlotHold & { isMine?: boolean })[];
        settings?: PlatformSettings;
        seedDemoEnabled?: boolean;
        gatewayTestMode?: boolean;
        user?: UserProfile | null;
        superAdminVerified?: boolean;
      }>('/api/bootstrap', { headers });
      if (bootRes.ok && bootRes.data) {
        const boot = bootRes.data;
        setProviders(boot.providers || []);
        setSlotOccupancy(boot.slotOccupancy || []);
        setHolds(boot.holds || []);
        if (boot.settings) setSettings(boot.settings);
        setSeedDemoEnabled(Boolean(boot.seedDemoEnabled));
        setGatewayTestMode(boot.gatewayTestMode !== false);
        if (boot.user) {
          bootedUser = boot.user;
          setUser(bootedUser);
          setSuperAdminVerified(Boolean(boot.superAdminVerified));
        } else if (!activeToken) {
          setUser(null);
          setSuperAdminVerified(false);
        }
      }

      if (activeToken || bootedUser) {
        const meRes = await apiRequest<{
          user: UserProfile;
          appointments?: Appointment[];
          reports?: TestReport[];
          applications?: ProviderApplication[];
          notifications?: AppNotification[];
          locationState?: UserLocationState | null;
          superAdminVerified?: boolean;
        }>('/api/account/me', { headers });
        if (meRes.ok && meRes.data) {
          const me = meRes.data;
          setUser(me.user);
          setMyAppointments(me.appointments || []);
          setMyReports(me.reports || []);
          setMyApplications(me.applications || []);
          setMyNotifications(me.notifications || []);
          setSuperAdminVerified(Boolean(me.superAdminVerified));
          if (me.locationState) {
            applyServerOrFirestoreLocationState(me.locationState);
          } else if (auth.currentUser?.uid) {
            const fbState = await loadFirebaseLocationState(auth.currentUser.uid);
            if (fbState) {
              applyServerOrFirestoreLocationState(fbState as unknown as UserLocationState);
            }
          }
        }
      } else {
        setMyAppointments([]);
        setMyReports([]);
        setMyApplications([]);
        setMyNotifications([]);
      }
    },
    [applyServerOrFirestoreLocationState]
  );

  const setSession = useCallback(
    (nextToken: string, nextUser: UserProfile, isSa2fa = false) => {
      tokenRef.current = nextToken;
      setToken(nextToken);
      setUser(nextUser);
      setSuperAdminVerified(isSa2fa);
      void refreshAll(nextToken);
    },
    [refreshAll]
  );

  const syncFirebaseUserToSession = useCallback(
    async (fbUser: NonNullable<typeof auth.currentUser>) => {
      if (!fbUser.email) {
        throw new Error('Your Google account did not return an email address.');
      }
      try {
        await syncFirebaseUserProfile(fbUser);
      } catch (err) {
        console.warn('Firestore profile sync warning:', err);
      }
      let idToken = '';
      try {
        idToken = await fbUser.getIdToken();
      } catch {
        // fallback cleanly without token if offline
      }
      const res = await apiRequest<{ token: string; user: UserProfile; error?: string }>(
        '/api/auth/firebase-sync',
        {
          method: 'POST',
          body: JSON.stringify({
            uid: fbUser.uid,
            email: fbUser.email,
            fullName: fbUser.displayName || 'Misu Patient',
            idToken,
          }),
        }
      );
      if (!res.ok || !res.data?.token) {
        throw new Error(res.error || 'Unable to sync Google session.');
      }
      tokenRef.current = res.data.token;
      setToken(res.data.token);
      setUser(res.data.user);
      setSuperAdminVerified(false);
      await refreshAll(res.data.token);
    },
    [refreshAll]
  );

  const loginWithGoogle = useCallback(async () => {
    googleSyncLockRef.current = true;
    try {
      const fbUser = await signInWithGooglePopup();
      await syncFirebaseUserToSession(fbUser);
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      const friendly = new Error(mapped.message) as Error & { cancelled?: boolean };
      friendly.cancelled = mapped.cancelled;
      throw friendly;
    } finally {
      googleSyncLockRef.current = false;
    }
  }, [syncFirebaseUserToSession]);

  const loginDemo = useCallback(
    async (persona: 'patient' | 'provider') => {
      const data = await safeFetchJson<{ token: string; user: UserProfile }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ persona }),
      });
      setSession(data.token, data.user, false);
    },
    [setSession]
  );

  const logout = useCallback(async () => {
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    setSuperAdminVerified(false);
    setMyAppointments([]);
    setMyReports([]);
    setMyApplications([]);
    setMyNotifications([]);
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    try {
      if (auth.currentUser) await signOutFirebase();
    } catch {
      // ignore
    }
  }, []);

  // Boot: load public data, observe Firebase Auth, restore HttpOnly cookie session, and support ?autostart=1
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (googleSyncLockRef.current) {
        return;
      }
      if (fbUser && fbUser.email && !tokenRef.current) {
        try {
          await syncFirebaseUserToSession(fbUser);
        } catch {
          // fallback to existing cookie or clean login screen
          await refreshAll(tokenRef.current);
        }
      } else {
        await refreshAll(tokenRef.current);
        if (autostart && !tokenRef.current && !userRef.current) {
          try {
            await loginDemo('patient');
          } catch {
            // ignore
          }
        }
      }
      if (active) setAuthLoading(false);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [loginDemo, refreshAll, syncFirebaseUserToSession]);

  return (
    <MisuContext.Provider
      value={{
        user,
        token,
        authLoading,
        superAdminVerified,
        providers,
        slotOccupancy,
        holds,
        settings,
        seedDemoEnabled,
        gatewayTestMode,
        myAppointments,
        myReports,
        myApplications,
        myNotifications,
        location,
        recentSearches,
        savedPlaces,
        homeSortMode,
        darkMode,
        language,
        setLocation,
        savePlace,
        removeSavedPlace,
        clearRecentSearches,
        setHomeSortMode,
        toggleDarkMode,
        setLanguage,
        apiFetch,
        refreshAll,
        setSession,
        loginWithGoogle,
        loginDemo,
        logout,
      }}
    >
      {children}
    </MisuContext.Provider>
  );
};

export function useMisu(): MisuContextValue {
  const ctx = useContext(MisuContext);
  if (!ctx) throw new Error('useMisu must be used within MisuProvider');
  return ctx;
}
