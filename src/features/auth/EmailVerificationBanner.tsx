import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/app/contexts/AuthContext';
import { authService } from '@/services/auth/authService';
import { errorMessage } from '@/services/api/errors';

/**
 * Shown while the signed-in person has not confirmed their email address.
 * Until they do, they cannot invite users or activate a paid subscription
 * (the API refuses both).
 */
export function EmailVerificationBanner() {
  const { user } = useAuth();
  const [state, setState] = useState<{ busy: boolean; message: string | null; link: string | null }>({ busy: false, message: null, link: null });
  if (!user || user.emailVerified !== false) return null;
  const resend = async () => {
    setState({ busy: true, message: null, link: null });
    try {
      const r = await authService.resendVerification();
      setState({
        busy: false,
        link: r.link,
        message: r.emailSent ? `We sent a new link to ${user.email}.` : 'No email service is connected yet, so no email was sent. Ask CHENGETA support to confirm your address.',
      });
    } catch (e) {
      setState({ busy: false, link: null, message: errorMessage(e) });
    }
  };
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warning bg-warning-soft px-4 py-3 text-sm">
      <span>
        <span className="font-semibold text-ink">Confirm your email address.</span>{' '}
        <span className="text-ink-secondary">Inviting users and activating a paid subscription need a confirmed address.</span>
        {state.message && <span className="mt-1 block text-ink-secondary">{state.message}</span>}
        {state.link && (
          <span className="mt-1 block text-xs text-ink-secondary">
            Development server link: <a className="text-brand-secondary underline" href={state.link}>confirm now</a>
          </span>
        )}
      </span>
      <Button size="sm" variant="secondary" loading={state.busy} onClick={() => void resend()}>
        Send a new link
      </Button>
    </div>
  );
}
