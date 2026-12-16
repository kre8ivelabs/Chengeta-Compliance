import { useEffect } from 'react';
import { COMPANY, FAQS, PRODUCT, TAGLINE } from '../../../site/src/content';
import { siteConfig, siteIndexable } from './siteConfig';

export { MARKETING_PAGES, type MarketingPage, type MarketingPageKey } from './pages';
import { MARKETING_PAGES, type MarketingPage } from './pages';


export const absoluteUrl = (path: string) => (siteConfig.siteUrl ? `${siteConfig.siteUrl}${path === '/' ? '/' : path}` : null);

/** Organisation and website structured data. Only confirmed facts: the address appears only when verified. */
export function organisationJsonLd() {
  const org: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: COMPANY,
    slogan: TAGLINE,
    ...(siteConfig.siteUrl ? { url: siteConfig.siteUrl, logo: `${siteConfig.siteUrl}/favicon.svg` } : {}),
    ...(siteConfig.contactEmail ? { email: siteConfig.contactEmail } : {}),
    ...(siteConfig.phone ? { telephone: siteConfig.phone } : {}),
    ...(siteConfig.sameAs.length ? { sameAs: siteConfig.sameAs } : {}),
  };
  if (siteConfig.address) {
    org.address = { '@type': 'PostalAddress', streetAddress: siteConfig.address.streetAddress, addressLocality: siteConfig.address.locality, addressRegion: siteConfig.address.region, addressCountry: siteConfig.address.country };
  }
  const software = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: PRODUCT,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web browser',
    description: MARKETING_PAGES.home.description,
    publisher: { '@type': 'Organization', name: COMPANY },
  };
  return [org, software];
}

export function faqJsonLd(items: { q: string; a: string[] }[] = FAQS) {
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.join(' ') } })) };
}

function setMeta(attr: 'name' | 'property', key: string, content: string | null) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!content) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setLink(rel: string, href: string | null) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!href) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    document.head.appendChild(el);
  }
  el.href = href;
}

/** Sets the document head for a public page: title, description, canonical, robots, Open Graph, Twitter and JSON-LD. */
export function useSeo(page: MarketingPage, jsonLd: object | object[] | null = null) {
  useEffect(() => {
    const previous = document.title;
    document.title = page.title;
    const url = absoluteUrl(page.path);
    setMeta('name', 'description', page.description);
    setMeta('name', 'robots', siteIndexable && page.indexable ? 'index, follow' : 'noindex, nofollow');
    setLink('canonical', url);
    setMeta('property', 'og:type', 'website');
    setMeta('property', 'og:site_name', COMPANY);
    setMeta('property', 'og:title', page.title);
    setMeta('property', 'og:description', page.description);
    setMeta('property', 'og:url', url);
    setMeta('property', 'og:image', siteConfig.siteUrl ? `${siteConfig.siteUrl}/og-image.png` : null);
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', page.title);
    setMeta('name', 'twitter:description', page.description);
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.dataset.seo = 'page';
    script.textContent = JSON.stringify(jsonLd ?? organisationJsonLd());
    document.head.querySelectorAll('script[data-seo="page"]').forEach((s) => s.remove());
    document.head.appendChild(script);
    return () => {
      document.title = previous;
      script.remove();
      setMeta('name', 'robots', null);
      setLink('canonical', null);
    };
  }, [page, jsonLd]);
}
