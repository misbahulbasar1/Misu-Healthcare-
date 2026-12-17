import React from 'react';
import { Bell, CheckCheck, X } from 'lucide-react';
import { useMisu } from '../context/MisuContext';

interface NotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const NotificationsDrawer: React.FC<NotificationsDrawerProps> = ({ open, onClose }) => {
  const { myNotifications, apiFetch, refreshAll } = useMisu();

  if (!open) return null;

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      await refreshAll();
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Notifications"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
              Notifications
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {myNotifications.some((n) => !n.read) && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="px-3 py-1.5 rounded-lg text-xs font-bold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/50 flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {myNotifications.length === 0 ? (
            <div className="text-center py-14 text-sm text-slate-500 dark:text-slate-400">
              No notifications yet. You&apos;ll receive alerts here when appointments confirm or
              lab reports become ready.
            </div>
          ) : (
            myNotifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 rounded-2xl border transition-colors ${
                  n.read
                    ? 'bg-slate-50/70 dark:bg-slate-800/30 border-slate-200/70 dark:border-slate-800'
                    : 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{n.title}</p>
                  {!n.read && (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400 shrink-0">
                      New
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {n.body}
                </p>
                <p className="text-[11px] text-slate-400 mt-2">
                  {new Date(n.createdAt).toLocaleString('en-IN')}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
