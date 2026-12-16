import { indexable, loadSiteConfig, type SiteConfig } from '../../../site/src/config';

/**
 * Public website configuration, read from VITE_SITE_* build variables through
 * the site/ configuration loader. Only public facts belong here (domain,
 * contact details, analytics ID): never secrets. Anything unset is left out of
 * the pages rather than invented.
 */
function read(): SiteConfig {
  const e = import.meta.env;
  const env = {
    SITE_ENV: e.VITE_SITE_ENV as string | undefined,
    SITE_URL: e.VITE_SITE_URL as string | undefined,
    SITE_APP_URL: e.VITE_SITE_URL as string | undefined,
    SITE_CONTACT_EMAIL: e.VITE_SITE_CONTACT_EMAIL as string | undefined,
    SITE_FORM_ENDPOINT: e.VITE_SITE_FORM_ENDPOINT as string | undefined,
    SITE_PHONE: e.VITE_SITE_PHONE as string | undefined,
    SITE_RESPONSE_TIME: e.VITE_SITE_RESPONSE_TIME as string | undefined,
    SITE_GA4_ID: e.VITE_SITE_GA4_ID as string | undefined,
    SITE_SAME_AS: e.VITE_SITE_SAME_AS as string | undefined,
    SITE_ADDRESS_VERIFIED: e.VITE_SITE_ADDRESS_VERIFIED as string | undefined,
    SITE_ADDRESS_STREET: e.VITE_SITE_ADDRESS_STREET as string | undefined,
    SITE_ADDRESS_LOCALITY: e.VITE_SITE_ADDRESS_LOCALITY as string | undefined,
    SITE_ADDRESS_REGION: e.VITE_SITE_ADDRESS_REGION as string | undefined,
    SITE_ADDRESS_COUNTRY: e.VITE_SITE_ADDRESS_COUNTRY as string | undefined,
  };
  try {
    return loadSiteConfig(env);
  } catch (err) {
    // A misconfigured build must not take the website down: fall back to "nothing configured".
    console.error(err);
    return loadSiteConfig({});
  }
}

export const siteConfig: SiteConfig = read();
export const siteIndexable = indexable(siteConfig);
