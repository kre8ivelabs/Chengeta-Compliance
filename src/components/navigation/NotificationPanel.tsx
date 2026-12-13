import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { X } from 'lucide-react';
import { useShell } from '@/app/contexts/ShellContext';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { ROUTES } from '@/constants/routes';
import { NotificationList } from './NotificationList';

export function NotificationPanel() {
  const { notificationsOpen: open, setNotificationsOpen } = useShell();
  const close = () => setNotificationsOpen(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useEscapeKey(close, open);
  useBodyScrollLock(open);
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-fade-in bg-[#06213F]/30" onClick={close} aria-hidden />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
        className="absolute right-0 top-0 flex h-full w-full max-w-md animate-slide-in-right flex-col bg-white shadow-overlay focus:outline-none"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-ink">Notifications</h2>
            <p className="text-2xs text-ink-secondary">Compliance alerts, renewals and system messages</p>
          </div>
          <button type="button" onClick={close} aria-label="Close notifications" className="rounded-md p-1 text-ink-muted hover:bg-workspace hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>
        <NotificationList onNavigate={close} compact />
        <div className="border-t border-line px-5 py-3 text-center">
          <Link to={ROUTES.notifications} onClick={close} className="text-xs font-medium text-brand hover:underline">
            View notification history
          </Link>
        </div>
      </div>
    </div>,
    document.body,
  );
}
