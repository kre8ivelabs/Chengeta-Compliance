/**
 * Page metadata for the public website. One entry per public route: a unique
 * title and description, used by the page at runtime (useSeo) and by the
 * build plugin that writes per-route HTML, the sitemap and robots.txt
 * (scripts/site-seo-plugin.ts). Keep this file free of imports so the build
 * can load it.
 */
export interface MarketingPage {
  path: string;
  title: string;
  description: string;
  /** Listed in the sitemap and indexable in production. */
  indexable: boolean;
}

export const MARKETING_PAGES = {
  home: { path: '/', title: 'CHENGETA Compliance | Fleet compliance software for Zimbabwe', description: 'Fleet compliance software for Zimbabwe: vehicles, drivers, licences, insurance, traffic fines, claims and renewals in one platform. 14-day free trial, no card.', indexable: true },
  product: { path: '/platform', title: 'The CHENGETA Compliance platform | Fleet compliance management system', description: 'How the CHENGETA fleet compliance management system connects vehicles, drivers, traffic fines, compliance evidence, claims and executive reporting.', indexable: true },
  payMyFines: { path: '/paymyfines', title: 'PayMyFines Management Centre | Driver traffic fines management', description: 'Know which drivers have outstanding traffic fines. Evidence-based driver attribution, human review, receipt verification and reporting for fleet operators.', indexable: true },
  features: { path: '/features', title: 'Features | CHENGETA Compliance for fleet operators', description: 'Vehicle and driver registers, verified compliance records, renewals, insurance, tolls, inspections, permits, traffic fines, finance controls and reports.', indexable: true },
  solutions: { path: '/solutions', title: 'Solutions by team and industry | Fleet management compliance platform', description: 'How compliance, fleet, finance and audit teams in haulage, logistics, mining, construction and passenger transport use CHENGETA Compliance.', indexable: true },
  pricing: { path: '/pricing', title: 'Pricing | CHENGETA Compliance plans: Essential, Professional, Business, Enterprise', description: 'Essential, Professional, Business and Enterprise plans with included vehicles and users, monthly or annual billing. Every self-service plan starts with a 14-day free trial.', indexable: true },
  about: { path: '/about', title: 'About CHENGETA TECHNOLOGIES | What we build and what we do not', description: 'CHENGETA TECHNOLOGIES builds software that keeps fleet compliance records current, evidenced and auditable. We are a private company, not an authority.', indexable: true },
  contact: { path: '/contact', title: 'Contact CHENGETA TECHNOLOGIES | Sales, demonstrations and support', description: 'Ask about CHENGETA Compliance, request a demonstration or an Enterprise quotation, or discuss integrations. Existing customers can open support tickets in the app.', indexable: true },
  faq: { path: '/faq', title: 'Frequently asked questions | CHENGETA Compliance', description: 'Answers about the free trial, data security, payments, government integrations, onboarding, pricing and support for CHENGETA Compliance.', indexable: true },
  privacy: { path: '/privacy', title: 'Privacy notice | CHENGETA TECHNOLOGIES', description: 'How CHENGETA TECHNOLOGIES handles personal information on its website and in CHENGETA Compliance, including registrations, cookies and analytics.', indexable: true },
  terms: { path: '/terms', title: 'Terms of use and free trial terms | CHENGETA TECHNOLOGIES', description: 'The terms that apply to the CHENGETA website and the CHENGETA Compliance free trial: eligibility, data, acceptable use and what happens when it ends.', indexable: true },
  register: { path: '/register', title: 'Start your 14-day free trial | CHENGETA Compliance', description: 'Register your organisation for a 14-day free trial of CHENGETA Compliance. No card needed; the trial starts when you confirm your email address.', indexable: true },
} satisfies Record<string, MarketingPage>;

export type MarketingPageKey = keyof typeof MARKETING_PAGES;
