import { useEffect, useMemo, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AlertTriangle } from 'lucide-react';
import { useMisu } from './context/MisuContext';
import type { Doctor, MainTab, Provider } from './types/misu';
import { AuthScreen } from './components/AuthScreen';
import { NavigationShell } from './components/NavigationShell';
import { HomeView } from './components/HomeView';
import { ProviderDetailView } from './components/ProviderDetailView';
import { BookingFlowView } from './components/BookingFlowView';
import { MapView } from './components/MapView';
import { AccountView } from './components/AccountView';
import { ReportsView } from './components/ReportsView';
import { MoreView } from './components/MoreView';
import {
  ProviderRegistrationView,
  type ProviderRegistrationPrefill,
} from './components/ProviderRegistrationView';
import { ProviderDashboardView } from './components/ProviderDashboardView';
import { SuperAdminView } from './components/SuperAdminView';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { DakshinDinajpurDirectoryView } from './components/DakshinDinajpurDirectoryView';

type SubView =
  | { kind: 'none' }
  | { kind: 'provider_detail'; providerId: string }
  | { kind: 'booking'; providerId: string; doctorId: string }
  | { kind: 'provider_register'; prefill?: ProviderRegistrationPrefill }
  | { kind: 'provider_dashboard' }
  | { kind: 'dakshin_dinajpur_directory' };

function parseInvitePrefillFromUrl(): ProviderRegistrationPrefill | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const inviteName = params.get('invite');
  const placeId = params.get('placeId');
  const address = params.get('address');
  const latStr = params.get('lat');
  const lngStr = params.get('lng');

  if (!inviteName && !placeId) return null;

  const lat = latStr ? Number(latStr) : undefined;
  const lng = lngStr ? Number(lngStr) : undefined;

  return {
    name: inviteName || undefined,
    googlePlaceId: placeId || undefined,
    address: address || undefined,
    lat: typeof lat === 'number' && Number.isFinite(lat) ? lat : undefined,
    lng: typeof lng === 'number' && Number.isFinite(lng) ? lng : undefined,
  };
}

export default function App() {
  const { user, authLoading, providers } = useMisu();
  const googleMapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  const [isSuperAdminRoute, setIsSuperAdminRoute] = useState<boolean>(
    () => window.location.pathname === '/super-admin'
  );
  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [subView, setSubView] = useState<SubView>({ kind: 'none' });
  const [pendingInvitePrefill, setPendingInvitePrefill] =
    useState<ProviderRegistrationPrefill | null>(() => parseInvitePrefillFromUrl());
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // Shared Home + Map filter state (Section 8)
  const [selectedSpecializations, setSelectedSpecializations] = useState<string[]>([]);
  const [maxFee, setMaxFee] = useState<number>(3000);

  // Google Maps Demo Key quota / auth failure banner state
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = onQuota;
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuota);
    };
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setIsSuperAdminRoute(window.location.pathname === '/super-admin');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Route invited nearby facilities (?invite=...&placeId=...) straight to Provider Registration once signed in
  useEffect(() => {
    if (!user || !pendingInvitePrefill || isSuperAdminRoute) return;
    setActiveTab('more');
    setSubView({ kind: 'provider_register', prefill: pendingInvitePrefill });
    setPendingInvitePrefill(null);
    try {
      const cleanUrl = window.location.pathname + window.location.hash;
      window.history.replaceState({}, '', cleanUrl);
    } catch {
      // Ignore history errors in restricted contexts
    }
  }, [user, pendingInvitePrefill, isSuperAdminRoute]);

  const openSuperAdminRoute = () => {
    if (window.location.pathname !== '/super-admin') {
      window.history.pushState({}, '', '/super-admin');
    }
    setIsSuperAdminRoute(true);
  };

  const exitSuperAdminRoute = () => {
    if (window.location.pathname === '/super-admin') {
      window.history.pushState({}, '', '/');
    }
    setIsSuperAdminRoute(false);
  };

  const handleSelectTab = (tab: MainTab) => {
    setActiveTab(tab);
    setSubView({ kind: 'none' });
  };

  const handleOpenProvider = (provider: Provider, preselectedDoctor?: Doctor) => {
    if (preselectedDoctor) {
      setSubView({ kind: 'booking', providerId: provider.id, doctorId: preselectedDoctor.id });
    } else {
      setSubView({ kind: 'provider_detail', providerId: provider.id });
    }
  };

  const handleBookDoctor = (provider: Provider, doctor: Doctor) => {
    setSubView({ kind: 'booking', providerId: provider.id, doctorId: doctor.id });
  };

  const activeProvider = useMemo(() => {
    if (subView.kind === 'provider_detail' || subView.kind === 'booking') {
      return providers.find((p) => p.id === subView.providerId) || null;
    }
    return null;
  }, [providers, subView]);

  const activeDoctor = useMemo(() => {
    if (subView.kind === 'booking' && activeProvider) {
      return activeProvider.doctors.find((d) => d.id === subView.doctorId) || null;
    }
    return null;
  }, [activeProvider, subView]);

  const quotaBanner = gmpQuotaExceeded ? (
    <div
      role="alert"
      className="sticky top-0 z-50 bg-amber-50 dark:bg-amber-950 border-b border-amber-300 dark:border-amber-800 px-4 py-2.5 text-amber-900 dark:text-amber-100 text-xs sm:text-sm flex items-center justify-center gap-2 text-center"
    >
      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
      <span>
        Google Maps Platform quota reached — interactive map automatically switched to OpenStreetMap
        fallback.{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-bold hover:text-amber-950 dark:hover:text-white"
        >
          Learn how to resolve quota limits
        </a>
      </span>
    </div>
  ) : null;

  // Protected /super-admin route (independent of regular customer auth)
  if (isSuperAdminRoute) {
    return (
      <>
        {quotaBanner}
        <SuperAdminView onExit={exitSuperAdminRoute} />
      </>
    );
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm font-medium">
        Loading Misu Healthcare...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        {quotaBanner}
        <AuthScreen onOpenSuperAdmin={openSuperAdminRoute} />
      </>
    );
  }

  const renderMainContent = () => {
    if (subView.kind === 'booking' && activeProvider && activeDoctor) {
      return (
        <BookingFlowView
          provider={activeProvider}
          doctor={activeDoctor}
          onBack={() => setSubView({ kind: 'provider_detail', providerId: activeProvider.id })}
          onCompleteNavigateToAccount={() => {
            setSubView({ kind: 'none' });
            setActiveTab('account');
          }}
        />
      );
    }

    if (subView.kind === 'provider_detail' && activeProvider) {
      return (
        <ProviderDetailView
          provider={activeProvider}
          onBack={() => setSubView({ kind: 'none' })}
          onBookDoctor={handleBookDoctor}
        />
      );
    }

    if (subView.kind === 'provider_register') {
      return (
        <ProviderRegistrationView
          quotaExceeded={gmpQuotaExceeded}
          prefill={subView.prefill}
          onBack={() => setSubView({ kind: 'none' })}
        />
      );
    }

    if (subView.kind === 'provider_dashboard') {
      return <ProviderDashboardView onBack={() => setSubView({ kind: 'none' })} />;
    }

    if (subView.kind === 'dakshin_dinajpur_directory') {
      return (
        <DakshinDinajpurDirectoryView
          onBack={() => setSubView({ kind: 'none' })}
          onClaimProfile={(prefill) =>
            setSubView({ kind: 'provider_register', prefill })
          }
        />
      );
    }

    switch (activeTab) {
      case 'home':
        return (
          <HomeView
            selectedSpecializations={selectedSpecializations}
            maxFee={maxFee}
            quotaExceeded={gmpQuotaExceeded}
            onChangeFilters={(specs, fee) => {
              setSelectedSpecializations(specs);
              setMaxFee(fee);
            }}
            onOpenProvider={handleOpenProvider}
          />
        );
      case 'map':
        return (
          <MapView
            selectedSpecializations={selectedSpecializations}
            maxFee={maxFee}
            quotaExceeded={gmpQuotaExceeded}
            onChangeFilters={(specs, fee) => {
              setSelectedSpecializations(specs);
              setMaxFee(fee);
            }}
            onOpenProvider={(p) => handleOpenProvider(p)}
            onBookProvider={handleBookDoctor}
          />
        );
      case 'account':
        return <AccountView />;
      case 'reports':
        return <ReportsView />;
      case 'more':
        return (
          <MoreView
            onOpenProviderRegistration={() => setSubView({ kind: 'provider_register' })}
            onOpenProviderDashboard={() => setSubView({ kind: 'provider_dashboard' })}
            onOpenDirectory={() => setSubView({ kind: 'dakshin_dinajpur_directory' })}
            onOpenSuperAdmin={openSuperAdminRoute}
          />
        );
      default:
        return null;
    }
  };

  const appShell = (
    <>
      {quotaBanner}
      <NavigationShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenNotifications={() => setNotificationsOpen(true)}
      >
        {renderMainContent()}
      </NavigationShell>
      <NotificationsDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
      />
    </>
  );

  if (googleMapsApiKey && !gmpQuotaExceeded) {
    return (
      <APIProvider
        apiKey={googleMapsApiKey}
        language="en"
        region="IN"
        onError={() => setGmpQuotaExceeded(true)}
      >
        {appShell}
      </APIProvider>
    );
  }

  return appShell;
}
