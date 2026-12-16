/**
 * Website configuration. Every business fact that is not yet confirmed
 * (domain, contact details, address, analytics ID, response-time promise)
 * comes from the build environment and is left out of the pages when unset.
 * Nothing here is invented. See site/README.md for each variable.
 */

export interface VerifiedAddress {
  streetAddress: string;
  locality: string;
  region: string;
  country: string;
  /** Optional coordinates, only when confirmed. */
  latitude: number | null;
  longitude: number | null;
}

export interface SiteConfig {
  /** production builds are indexable; anything else gets noindex. */
  environment: 'production' | 'staging' | 'development';
  /** Canonical origin, e.g. https://www.example.co.zw. Null until the domain is confirmed. */
  siteUrl: string | null;
  /** Where "Login" goes: the CHENGETA Compliance web app. */
  appUrl: string | null;
  contactEmail: string | null;
  phone: string | null;
  /** e.g. "one business day". Shown only when set. */
  responseTime: string | null;
  /** POST endpoint for the demo/contact form (JSON). */
  formEndpoint: string | null;
  /** GA4 measurement ID (G-XXXXXXX). Analytics load only with this and visitor consent. */
  ga4Id: string | null;
  /** Only a confirmed address produces LocalBusiness data and a map. */
  address: VerifiedAddress | null;
  /** Public profiles CHENGETA controls (LinkedIn etc.). */
  sameAs: string[];
}

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export class ConfigError extends Error {}

export function loadSiteConfig(env: Record<string, string | undefined>): SiteConfig {
  const environment = (blank(env.SITE_ENV) ?? 'development') as SiteConfig['environment'];
  if (!['production', 'staging', 'development'].includes(environment)) throw new ConfigError('SITE_ENV must be production, staging or development.');
  const siteUrl = blank(env.SITE_URL)?.replace(/\/+$/, '') ?? null;
  const appUrl = blank(env.SITE_APP_URL)?.replace(/\/+$/, '') ?? null;
  const formEndpoint = blank(env.SITE_FORM_ENDPOINT);
  const ga4Id = blank(env.SITE_GA4_ID);
  const contactEmail = blank(env.SITE_CONTACT_EMAIL);
  const errors: string[] = [];
  const placeholder = /example\.(com|org|net)|change-me|your-domain|<|>|xxx/i;
  const url = (name: string, v: string | null, httpsOnly: boolean) => {
    if (!v) return;
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      errors.push(`${name} is not a valid URL.`);
      return;
    }
    if (httpsOnly && u.protocol !== 'https:') errors.push(`${name} must use https.`);
    if (environment === 'production' && placeholder.test(v)) errors.push(`${name} still has a placeholder value.`);
  };
  url('SITE_URL', siteUrl, environment === 'production');
  url('SITE_APP_URL', appUrl, environment === 'production');
  url('SITE_FORM_ENDPOINT', formEndpoint, environment === 'production');
  if (ga4Id && !/^G-[A-Z0-9]{6,12}$/.test(ga4Id)) errors.push('SITE_GA4_ID must look like G-XXXXXXXXXX.');
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) errors.push('SITE_CONTACT_EMAIL is not a valid email address.');
  if (environment === 'production') {
    if (!siteUrl) errors.push('SITE_URL is required for a production build (canonical links, sitemap).');
    if (!formEndpoint && !contactEmail) errors.push('A production build needs SITE_FORM_ENDPOINT or SITE_CONTACT_EMAIL, so enquiries are never lost.');
  }
  let address: VerifiedAddress | null = null;
  if (env.SITE_ADDRESS_VERIFIED === 'true') {
    const street = blank(env.SITE_ADDRESS_STREET);
    const locality = blank(env.SITE_ADDRESS_LOCALITY);
    if (!street || !locality) errors.push('SITE_ADDRESS_VERIFIED=true needs SITE_ADDRESS_STREET and SITE_ADDRESS_LOCALITY.');
    else {
      const lat = blank(env.SITE_ADDRESS_LATITUDE);
      const lon = blank(env.SITE_ADDRESS_LONGITUDE);
      address = { streetAddress: street, locality, region: blank(env.SITE_ADDRESS_REGION) ?? '', country: blank(env.SITE_ADDRESS_COUNTRY) ?? 'Zimbabwe', latitude: lat ? Number(lat) : null, longitude: lon ? Number(lon) : null };
      if ((lat && Number.isNaN(address.latitude)) || (lon && Number.isNaN(address.longitude))) errors.push('SITE_ADDRESS_LATITUDE/LONGITUDE must be numbers.');
    }
  }
  if (errors.length) throw new ConfigError(`Website configuration is not valid:\n- ${errors.join('\n- ')}`);
  return {
    environment,
    siteUrl,
    appUrl,
    contactEmail,
    phone: blank(env.SITE_PHONE),
    responseTime: blank(env.SITE_RESPONSE_TIME),
    formEndpoint,
    ga4Id,
    address,
    sameAs: (blank(env.SITE_SAME_AS) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^https:\/\//.test(s)),
  };
}

export function indexable(c: SiteConfig): boolean {
  return c.environment === 'production' && !!c.siteUrl;
}
