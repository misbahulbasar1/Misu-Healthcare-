import React from 'react';
import {
  Bell,
  FileText,
  HeartPulse,
  Home,
  LayoutGrid,
  MapPin,
  UserCircle2,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { MainTab } from '../types/misu';
import { useMisu } from '../context/MisuContext';

interface NavigationShellProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  onOpenNotifications: () => void;
  children: React.ReactNode;
}

// Confirmed Decision A1: Exactly 5 tabs (Home, Map, Account, Reports, More)
const TABS: {
  id: MainTab;
  label: string;
  labelHi: string;
  icon: React.FC<{ className?: string }>;
  activeColor: string;
  activeBg: string;
}[] = [
  {
    id: 'home',
    label: 'Home',
    labelHi: 'होम',
    icon: Home,
    activeColor: 'text-teal-600 dark:text-teal-400',
    activeBg: 'bg-teal-50 dark:bg-teal-950/60',
  },
  {
    id: 'map',
    label: 'Map',
    labelHi: 'मैप',
    icon: MapPin,
    activeColor: 'text-sky-600 dark:text-sky-400',
    activeBg: 'bg-sky-50 dark:bg-sky-950/60',
  },
  {
    id: 'account',
    label: 'Account',
    labelHi: 'अकाउंट',
    icon: UserCircle2,
    activeColor: 'text-indigo-600 dark:text-indigo-400',
    activeBg: 'bg-indigo-50 dark:bg-indigo-950/60',
  },
  {
    id: 'reports',
    label: 'Reports',
    labelHi: 'रिपोर्ट्स',
    icon: FileText,
    activeColor: 'text-emerald-600 dark:text-emerald-400',
    activeBg: 'bg-emerald-50 dark:bg-emerald-950/60',
  },
  {
    id: 'more',
    label: 'More',
    labelHi: 'अधिक',
    icon: LayoutGrid,
    activeColor: 'text-amber-600 dark:text-amber-400',
    activeBg: 'bg-amber-50 dark:bg-amber-950/60',
  },
];

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeTab,
  onSelectTab,
  onOpenNotifications,
  children,
}) => {
  const { myNotifications, language } = useMisu();
  const unreadCount = myNotifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Top Navigation Bar (Strict 3-zone contract: Brand — 5 Nav Tabs — 1 Action) */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="flex items-center gap-2.5 text-slate-900 dark:text-white font-display font-extrabold text-xl tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-teal-500 to-sky-600 text-white flex items-center justify-center shadow-sm">
              <HeartPulse className="w-4 h-4" />
            </span>
            Misu
          </button>

          {/* Zone 2: Exactly 5 Navigation Sections on Desktop */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-2"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelectTab(tab.id)}
                  className={`relative px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? tab.activeColor
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="desktop-nav-indicator"
                      transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                      className={`absolute inset-0 rounded-xl ${tab.activeBg}`}
                    />
                  )}
                  <motion.span
                    animate={{ scale: isActive ? 1.12 : 1 }}
                    transition={{ duration: 0.16 }}
                    className="relative z-10 flex items-center"
                  >
                    <Icon className="w-4 h-4" />
                  </motion.span>
                  <span className="relative z-10">
                    {language === 'hi' ? tab.labelHi : tab.label}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Utility Action (Notifications) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
              className="relative min-w-[44px] min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bell className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span className="hidden sm:inline">Alerts</span>
              {unreadCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-orange-500 text-white text-[10px] font-bold tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 pb-24 md:pb-12">{children}</main>

      {/* Mobile Fixed Bottom Navigation Bar — Exactly 5 Tabs (h-16 = 64px <= 15% cap) */}
      <nav
        aria-label="Bottom navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-16 max-w-lg mx-auto">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(tab.id)}
                className="relative flex flex-col items-center justify-center min-h-[44px] cursor-pointer select-none"
              >
                {isActive && (
                  <motion.span
                    layoutId="mobile-tab-bar-indicator"
                    transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                    className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-gradient-to-r from-teal-500 to-sky-500"
                  />
                )}
                <motion.div
                  animate={{ scale: isActive ? 1.15 : 1, y: isActive ? -1 : 0 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                  className={`p-1.5 rounded-xl transition-colors ${
                    isActive ? `${tab.activeBg} ${tab.activeColor}` : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </motion.div>
                <span
                  className={`text-[10px] font-semibold mt-0.5 whitespace-nowrap ${
                    isActive ? tab.activeColor : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {language === 'hi' ? tab.labelHi : tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
