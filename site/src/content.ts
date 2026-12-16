/**
 * Website copy. Describes only what CHENGETA Compliance does today. No
 * testimonials, client names, statistics, certifications or government
 * endorsements are claimed. Case studies are illustrative and labelled so.
 */

export const COMPANY = 'CHENGETA TECHNOLOGIES';
export const PRODUCT = 'CHENGETA Compliance';
export const TAGLINE = 'PROTECT. MANAGE. COMPLY.';
export const POSITIONING = 'CHENGETA Compliance — Enterprise Fleet Compliance & Financial Management Platform';

export interface PageMeta {
  path: string;
  /** Unique <title>. */
  title: string;
  /** Unique meta description, 120–160 characters. */
  description: string;
  /** Breadcrumb / navigation label. */
  label: string;
  /** Listed in the sitemap and indexable. */
  indexable: boolean;
  /** Show the sticky mobile "Request a Demo" bar. */
  stickyCta: boolean;
}

export const PAGES = {
  home: { path: '/', title: 'CHENGETA TECHNOLOGIES | Fleet compliance and financial management software', description: 'CHENGETA Compliance keeps vehicle, driver and regulatory records, renewals and compliance payments in one controlled system for fleets in Zimbabwe.', label: 'Home', indexable: true, stickyCta: true },
  about: { path: '/about/', title: 'About CHENGETA TECHNOLOGIES | Who we are and what we build', description: 'CHENGETA TECHNOLOGIES builds software that helps fleet operators keep compliance records current, evidenced and auditable. Learn what we do and do not do.', label: 'About', indexable: true, stickyCta: true },
  product: { path: '/chengeta-compliance/', title: 'CHENGETA Compliance platform | Features for fleet compliance', description: 'Vehicle and driver registers, document verification, renewals, insurance, tolls, inspections, permits, workflows and a controlled finance and payments centre.', label: 'CHENGETA Compliance', indexable: true, stickyCta: true },
  solutions: { path: '/solutions/', title: 'Solutions | Compliance, renewals and payment control for fleets', description: 'How CHENGETA Compliance supports compliance teams, fleet managers, finance officers and auditors: one register, clear evidence, controlled approvals.', label: 'Solutions', indexable: true, stickyCta: true },
  industries: { path: '/industries/', title: 'Industries | Haulage, logistics, mining, construction and more', description: 'CHENGETA Compliance adapts to the vehicle types and requirements of haulage, logistics, mining, construction, passenger transport and public-sector fleets.', label: 'Industries', indexable: true, stickyCta: true },
  caseStudies: { path: '/case-studies/', title: 'Illustrative scenarios | How fleets could use CHENGETA Compliance', description: 'Illustrative scenarios, not client case studies, showing how a fleet could use CHENGETA Compliance for renewals, verification and controlled payments.', label: 'Case Studies', indexable: true, stickyCta: true },
  pricing: { path: '/pricing/', title: 'Pricing | CHENGETA Compliance plans for fleets of every size', description: 'Essential, Professional, Business and Enterprise plans for CHENGETA Compliance, with included vehicles and users. Regulatory fees are never included or marked up.', label: 'Pricing', indexable: true, stickyCta: true },
  faq: { path: '/faq/', title: 'Frequently asked questions | CHENGETA Compliance', description: 'Answers about what CHENGETA Compliance does, data security, payments, government integrations, onboarding, pricing and support.', label: 'FAQ', indexable: true, stickyCta: true },
  contact: { path: '/contact/', title: 'Contact CHENGETA TECHNOLOGIES | Questions and support', description: 'Contact CHENGETA TECHNOLOGIES about CHENGETA Compliance: product questions, pricing, onboarding or partnership enquiries.', label: 'Contact', indexable: true, stickyCta: true },
  demo: { path: '/request-demo/', title: 'Request a demo of CHENGETA Compliance', description: 'Ask for a walkthrough of CHENGETA Compliance using your own fleet’s situation: vehicle register, renewals, verification and payment controls.', label: 'Request a Demo', indexable: true, stickyCta: false },
  privacy: { path: '/privacy/', title: 'Privacy policy | CHENGETA TECHNOLOGIES website', description: 'How the CHENGETA TECHNOLOGIES website collects, uses and protects personal information, including enquiries, cookies and analytics consent.', label: 'Privacy', indexable: true, stickyCta: false },
  thanks: { path: '/thank-you/', title: 'Thank you | CHENGETA TECHNOLOGIES', description: 'Your enquiry has been received by CHENGETA TECHNOLOGIES.', label: 'Thank you', indexable: false, stickyCta: false },
} satisfies Record<string, PageMeta>;

export type PageKey = keyof typeof PAGES;

/** Main navigation, in order. Login is added separately (it leaves the site). */
export const NAV: PageKey[] = ['home', 'about', 'product', 'solutions', 'industries', 'caseStudies', 'pricing', 'faq', 'contact'];

export interface Feature {
  title: string;
  body: string;
}

export const MODULES: Feature[] = [
  { title: 'Vehicle and driver registers', body: 'One register of vehicles and drivers, with departments, branches, assignments and CSV import that checks every row before anything is created.' },
  { title: 'Compliance records and evidence', body: 'Licences, insurance, roadworthiness, permits and driver certificates, each with its supporting documents. Records are clearly marked uploaded, pending verification, verified, rejected or expired.' },
  { title: 'Verification you can audit', body: 'Uploading a document never makes a requirement compliant. A permitted reviewer verifies it against the original, and every decision is kept in an audit trail that ordinary users cannot edit.' },
  { title: 'Renewals and alerts', body: 'Expiry dates drive renewal alerts and workflows, so the right person acts before a vehicle falls out of compliance.' },
  { title: 'Insurance, tolls, inspections and permits', body: 'Track policies and claims, toll records, inspection bookings and outcomes, and operating permits alongside the vehicle they belong to.' },
  { title: 'Finance and payments centre', body: 'An arrears register that separates verified from unverified amounts, quotations that label official amounts and estimates, and payment requests that need approval from a second person.' },
  { title: 'Reports and intelligence', body: 'Compliance status by vehicle, department and branch, cost views by currency, and exportable reports for management and auditors.' },
  { title: 'Roles, tenants and audit', body: 'Role-based access for administrators, compliance, fleet, finance, operations and auditors. Each organisation’s data is isolated, and CHENGETA support sees nothing without your time-limited approval.' },
];

/** Statements the site repeats wherever they matter. */
export const LIMITS: string[] = [
  'CHENGETA is not a government authority, and does not issue licences, permits, certificates or inspection results.',
  'CHENGETA Compliance keeps your organisation’s compliance records. It does not replace ZINARA, VID, insurers, toll operators or any other authority or provider.',
  'Integrations with government and third-party systems are offered only where authorised access exists. None is presented as live until it is.',
  'CHENGETA does not hold customer funds or operate a wallet. Payments to authorities are made through their own channels or through a licensed payment provider under a recorded arrangement.',
];

export const SOLUTIONS: (Feature & { who: string })[] = [
  { who: 'Compliance managers', title: 'Know what is compliant, and why', body: 'See every requirement per vehicle and driver with its evidence and verification state. Verify or reject records, and keep the history for auditors.' },
  { who: 'Fleet and operations managers', title: 'Keep vehicles on the road', body: 'Renewal alerts and workflows ahead of expiry dates, inspections and permits in one place, and a clear list of what blocks each vehicle.' },
  { who: 'Finance officers', title: 'Control compliance spending', body: 'Arrears by beneficiary and currency, quotations that never invent official amounts, maker-checker approvals, receipts and separate USD and ZWG ledgers.' },
  { who: 'Auditors and management', title: 'Evidence on request', body: 'Read-only access to records, documents and an append-only audit trail, plus reports by department, branch and period.' },
];

export const INDUSTRIES: Feature[] = [
  { title: 'Haulage and freight', body: 'Heavy vehicles and trailers with licences, insurance, roadworthiness and cross-border permits to track across depots.' },
  { title: 'Logistics and distribution', body: 'Mixed fleets of light and heavy commercial vehicles, many drivers, and frequent renewals.' },
  { title: 'Mining', body: 'Site and road vehicles, plant and construction vehicles, with strict internal safety and inspection requirements.' },
  { title: 'Construction', body: 'Construction vehicles and support fleets moving between sites, each with its own documents.' },
  { title: 'Passenger transport', body: 'Buses and passenger vehicles where operator permits, inspections and driver certificates must stay current.' },
  { title: 'Agriculture, NGOs and the public sector', body: 'Organisations with dispersed vehicles and accountability for how fleet money is spent.' },
];

export interface Scenario {
  title: string;
  situation: string;
  approach: string[];
  outcome: string;
}

/** Illustrative scenarios only: not clients, not results achieved. */
export const SCENARIOS: Scenario[] = [
  {
    title: 'A haulage company preparing for licence renewals',
    situation: 'An operator with trucks across two depots keeps licence and insurance expiry dates in spreadsheets kept by different people.',
    approach: ['Imports its vehicle list from CSV; rows with errors are listed for correction rather than silently dropped.', 'Captures each licence and policy with its document; a compliance manager verifies them against the originals.', 'Receives renewal alerts and assigns renewal workflows to depot staff.'],
    outcome: 'The company could see, per vehicle, which requirements are verified, which are pending and which are about to expire.',
  },
  {
    title: 'A mining contractor controlling compliance payments',
    situation: 'Several people request money for licences, tolls and permits, and finance cannot easily see what is owed and to whom.',
    approach: ['Records amounts owed from official statements; each amount is unverified until a second person checks it.', 'Raises payment requests only for verified amounts, grouped by beneficiary and currency.', 'Requires a different approver above the organisation’s limit, and records receipts against each obligation.'],
    outcome: 'Finance could show an auditor who recorded, verified, approved and paid each amount, in USD and ZWG separately.',
  },
  {
    title: 'A passenger operator preparing for an audit',
    situation: 'An operator needs to show that each bus and driver held valid permits and certificates over a period.',
    approach: ['Gives the auditor a read-only role.', 'Exports compliance reports by vehicle and date range.', 'Uses the audit trail to show when each record was captured, verified or replaced.'],
    outcome: 'The auditor could review the evidence without edit access and without anyone assembling files by hand.',
  },
];

export interface Faq {
  q: string;
  a: string[];
}

export const FAQS: Faq[] = [
  { q: 'What is CHENGETA Compliance?', a: ['A web platform for organisations that run vehicle fleets. It keeps vehicle, driver and compliance records, their documents and verification status, renewals, and compliance-related payments in one controlled system.'] },
  { q: 'Is CHENGETA a government agency, or connected to ZINARA or VID?', a: ['No. CHENGETA TECHNOLOGIES is a private software company. It does not issue licences, permits, certificates or inspection results, and it does not represent any authority.', 'Integrations with government systems are only offered where authorised access exists. Until then, records are captured from official documents and verified by your team.'] },
  { q: 'Does uploading a document make a vehicle compliant?', a: ['No. An uploaded document is pending verification until a permitted person checks it against the original and verifies or rejects it. Expired documents are shown as expired.'] },
  { q: 'Can we pay licences, insurance and tolls through CHENGETA?', a: ['CHENGETA helps you prepare, approve and record those payments. Where a licensed payment provider settles directly to a beneficiary under a recorded arrangement, you can pay through that provider. Otherwise you pay the beneficiary through its own channel and record the receipt for a second person to confirm.', 'CHENGETA does not hold customer funds and does not run a wallet. Payment processing will only be offered once provider agreements, certification and live testing are complete.'] },
  { q: 'How is our data kept separate and secure?', a: ['Each organisation’s data is isolated on the server, and every request is checked against your membership and role. Documents are stored privately and served through short-lived links. The audit trail is append-only.', 'CHENGETA support staff cannot see your records unless your administrator grants time-limited access, and every access is logged.'] },
  { q: 'Which currencies are supported?', a: ['USD and ZWG. Amounts in different currencies are never added together without a recorded exchange rate.'] },
  { q: 'How long does onboarding take?', a: ['It depends on your fleet size and the state of your records. Registration takes minutes; importing vehicles and drivers from CSV and capturing existing documents is the main work. We can help plan it in a demo.'] },
  { q: 'How much does it cost?', a: ['See the pricing page for current plans. Prices cover CHENGETA’s software only. Licence fees, insurance premiums, tolls and other third-party charges are paid to those parties and are never marked up by CHENGETA.'] },
  { q: 'Can we try it first?', a: ['Yes. New organisations start on a free trial, and we can show you a demonstration environment with sample data.'] },
  { q: 'How do we get support?', a: ['Signed-in users can open support tickets from Help & Support inside the app. For anything else, use the contact page.'] },
];
