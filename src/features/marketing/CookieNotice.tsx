import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { siteConfig } from './siteConfig';

const KEY = 'chengeta.analytics-consent';
type Consent = 'granted' | 'denied';

function loadAnalytics(id: string) {
  if (document.getElementById('ga4')) return;
  const s = document.createElement('script');
  s.id = 'ga4';
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(s);
  const w = window as unknown as { dataLayer: unknown[]; gtag: (...a: unknown[]) => void };
  w.dataLayer = w.dataLayer || [];
  w.gtag = function gtag(...args: unknown[]) {
    w.dataLayer.push(args);
  };
  w.gtag('js', new Date());
  w.gtag('config', id, { anonymize_ip: true });
}

/**
 * Analytics consent. Shown only when an analytics ID is configured
 * (VITE_SITE_GA4_ID); nothing is loaded before the visitor agrees. The site
 * itself sets no cookies; the application's sign-in cookie is strictly
 * necessary and is not used for analytics.
 */
export function CookieNotice() {
  const id = siteConfig.ga4Id;
  const [consent, setConsent] = useState<Consent | null>(() => (typeof localStorage === 'undefined' ? null : (localStorage.getItem(KEY) as Consent | null)));
  useEffect(() => {
    if (id && consent === 'granted') loadAnalytics(id);
  }, [id, consent]);
  if (!id || consent) return null;
  const decide = (c: Consent) => {
    localStorage.setItem(KEY, c);
    setConsent(c);
  };
  return (
    <div role="region" aria-label="Analytics consent" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-card bg-white p-4 shadow-overlay md:inset-x-auto md:right-5">
      <p className="text-sm text-ink">
        May we use analytics cookies to understand how the website is used? They are off unless you agree. See the <Link to={ROUTES.privacy} className="text-brand underline-offset-2 hover:underline">privacy notice</Link>.
      </p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => decide('granted')}>
          Allow analytics
        </Button>
        <Button size="sm" variant="secondary" onClick={() => decide('denied')}>
          No thanks
        </Button>
      </div>
    </div>
  );
}
