import type { LucideIcon } from 'lucide-react';
import { Bell, Building2, Car, ClipboardCheck, FileCheck2, FileText, Gauge, IdCard, Landmark, Receipt, ShieldCheck, Ticket, Users } from 'lucide-react';
import { LIMITS } from '../../../site/src/content';

/**
 * Copy for the public website. It describes only what CHENGETA Compliance does
 * today; integrations that need authorised access, and services such as email
 * delivery that depend on configuration, are listed separately as "not live".
 * No customer names, statistics, testimonials, certifications or government
 * endorsements are claimed. Shared statements come from site/src/content.ts.
 */

export const HERO = {
  eyebrow: 'Enterprise Fleet Compliance & Financial Management Platform',
  headline: 'Take Control of Your Fleet Compliance.',
  body: 'Manage vehicles, drivers, traffic fines, insurance, licensing, claims and compliance obligations from one intelligent fleet compliance platform.',
  primary: 'Start Your 14-Day Free Trial',
  secondary: 'Explore the Platform',
  trust: 'Built for organisations that need visibility, accountability and control over fleet compliance.',
  reassurance: ['14 days free', 'No credit card required', 'Starts when you confirm your email'],
};

export const PROBLEMS = {
  title: 'Fleet compliance should not be complicated.',
  body: 'Most fleets manage compliance across spreadsheets, inboxes, paper files and the memory of a few people. The same problems come up again and again.',
  items: [
    { title: 'Disconnected vehicle and driver records', body: 'Registers live in separate spreadsheets that never quite agree.' },
    { title: 'Missed licensing and insurance renewals', body: 'Expiry dates are found after the vehicle is already non-compliant.' },
    { title: 'Unidentified traffic fines', body: 'Notices arrive late, are filed in the wrong place, or are never followed up.' },
    { title: 'Fines attributed to the wrong driver', body: 'Nobody can say with confidence who was driving on the day of the offence.' },
    { title: 'Poor visibility of outstanding obligations', body: 'Management cannot see what is owed, to whom, and in which currency.' },
    { title: 'Disorganised claims documentation', body: 'Accident evidence and claim correspondence are scattered across people and devices.' },
    { title: 'Limited management reporting', body: 'Reports are assembled by hand, late, and rarely by department or branch.' },
    { title: 'Time-consuming manual processes', body: 'Skilled staff spend their week chasing documents instead of managing risk.' },
  ],
};

export const SOLUTION = {
  title: 'One platform. Complete fleet compliance visibility.',
  body: 'CHENGETA Compliance brings your vehicles, drivers, compliance records, traffic fines, claims and the money behind them into one controlled system. Every record carries its evidence and verification state, every change is audited, and every team sees the same picture, limited to what their role allows.',
};

export interface CoreCapability {
  icon: LucideIcon;
  title: string;
  points: string[];
  /** Where to read more on the website. */
  to?: string;
}

/** The six product capabilities, as described in the approved brief. Every point is built in the application; see FEATURE_STATUS for the few that are not. */
export const CORE_CAPABILITIES: CoreCapability[] = [
  { icon: Car, title: 'Fleet & Digital Vehicle Management', points: ['Centralised vehicle records', 'Digital vehicle files and documents', 'Compliance status per vehicle', 'Vehicle and assignment history'] },
  { icon: IdCard, title: 'Driver Management & Intelligence', points: ['Driver profiles and licences', 'Driver-to-vehicle assignment history', 'Driver compliance records', 'Fine attribution and repeat-offence review'] },
  { icon: Ticket, title: 'Traffic Fines & PayMyFines Management Centre', points: ['Centralised traffic fine records', 'Driver attribution from historical assignments', 'Verification, disputes and bulk workflows', 'Payment and receipt tracking'], to: '/paymyfines' },
  { icon: ClipboardCheck, title: 'Compliance Management', points: ['Insurance, licensing and tolling records', 'Inspection and certificate records', 'Expiry monitoring and renewal reminders', 'Full compliance history'] },
  { icon: ShieldCheck, title: 'Claims Management', points: ['Accident and incident reporting', 'Evidence and document management', 'Insurance claim submissions and status', 'Settlement tracking'] },
  { icon: Gauge, title: 'Fleet Financial & Executive Intelligence', points: ['Fine expenditure and compliance exposure', 'Claims costs and financial summaries', 'Department and branch reporting', 'Executive dashboards'] },
];

export const WHY = [
  { title: 'Centralised fleet compliance', body: 'Vehicles, drivers, documents and obligations in one register instead of many.' },
  { title: 'Historical driver-fine attribution', body: 'Fines are matched to the driver assigned at the time of the offence, with the evidence shown.' },
  { title: 'Fleet-wide traffic fines visibility', body: 'Outstanding, disputed and paid fines across the fleet, by driver, vehicle and branch.' },
  { title: 'Structured compliance records', body: 'Each requirement has its document, verification state and history.' },
  { title: 'Automated reminders', body: 'Renewal alerts and reminder rules driven by real expiry dates.' },
  { title: 'Claims management', body: 'Incidents, evidence, submissions and settlements tracked against the vehicle.' },
  { title: 'Financial visibility', body: 'Obligations and spending by currency, department and branch. Currencies are never added together without a recorded rate.' },
  { title: 'Role-based access and audit trails', body: 'Every user sees what their role allows, and every change is recorded in an audit trail ordinary users cannot edit.' },
];

export const FINAL_CTA = { title: 'Your fleet. Your compliance. Your control.', primary: 'Start Your 14-Day Free Trial', secondary: 'Contact Our Team' };

/** Security statements: capabilities that exist, no certifications claimed. */
export const SECURITY_POINTS = [
  { title: 'Role-based access control', body: 'Administrator, compliance, fleet, finance, operations, auditor and custom roles, enforced by the server on every request.' },
  { title: 'Organisation-level data separation', body: 'Each organisation’s data is isolated. Changing a link or record number never reveals another organisation’s information.' },
  { title: 'Audit trails', body: 'Changes, approvals and access are recorded in an audit trail that ordinary users cannot edit or delete.' },
  { title: 'Secure authentication', body: 'Signed sessions, account lockout and two-step verification for CHENGETA staff.' },
  { title: 'Controlled permissions', body: 'CHENGETA support sees nothing in your account unless your administrator grants time-limited access, and that access is logged.' },
  { title: 'Secure document handling', body: 'Documents are stored privately and opened through short-lived links, never public addresses.' },
];

export const PAYMYFINES_STEPS = [
  { title: 'Capture or import', body: 'Traffic fines are captured or imported through supported channels: manual entry, CSV import, or an authorised provider connection where one exists.' },
  { title: 'Identify the vehicle', body: 'The platform matches the registration on the notice to a vehicle in your register.' },
  { title: 'Find the driver at the time', body: 'Historical vehicle assignment records identify who was assigned to the vehicle at the date and time of the offence.' },
  { title: 'Show the attribution status', body: 'Each notice is marked matched, ambiguous, unassigned or requiring review, with the reason and the evidence used.' },
  { title: 'Verify', body: 'Authorised staff verify the notice and the attribution. Unverified or ambiguous records are not acted on automatically.' },
  { title: 'Manage eligible fines', body: 'Eligible fines are handled through supported payment workflows: the official channel or an authorised provider. CHENGETA never holds the money.' },
  { title: 'Record and verify receipts', body: 'Receipts are recorded against each fine and verified before the payment is treated as complete.' },
  { title: 'Update histories', body: 'Vehicle and driver compliance histories are updated, and reports reflect the change.' },
];

export const PAYMYFINES_PRINCIPLES = [
  'Driver attribution is based on the assignment evidence available. Where the evidence is missing or overlaps, the platform says so.',
  'A fine does not by itself establish that a driver is guilty of the offence. Drivers can be asked to confirm or dispute an attribution.',
  'Unverified or ambiguous records require review by an authorised person before anything is charged or paid.',
  'A payment is recorded as complete only after the required receipt verification.',
  'Connections to fine providers depend on authorised access and their availability. None is shown as live until it is.',
  'CHENGETA is not a traffic authority, does not issue or cancel fines, and does not hold customer fine-payment funds.',
];

export const OVERVIEW = {
  title: 'Compliance and the money behind it, in one place',
  body: [
    'Fleet compliance is spread across licences, insurance policies, permits, inspections, toll accounts and fines, each with its own dates, documents and payments. CHENGETA Compliance brings them into one register per vehicle and driver, so everyone works from the same record.',
    'Every requirement carries its evidence and its verification state. Renewals and alerts are driven by real expiry dates. Obligations and payment requests are separated from verified amounts and approved by a second person. Every change is kept in an audit trail that ordinary users cannot edit.',
  ],
  pillars: [
    { title: 'Protect', body: 'Tenant-isolated data, role-based access, two-step verification for CHENGETA staff and an append-only audit trail.' },
    { title: 'Manage', body: 'Registers, documents, renewals, workflows and payment controls that follow how your organisation is structured.' },
    { title: 'Comply', body: 'Verified evidence for every requirement, a one-click fleet compliance check and reports for management and auditors.' },
  ],
};

export interface Capability {
  icon: LucideIcon;
  title: string;
  body: string;
}

/** Implemented and available in the application today. */
export const CAPABILITIES: Capability[] = [
  { icon: Car, title: 'Vehicle management', body: 'A register of every vehicle with departments, branches, driver assignment, profiles and CSV import that checks every row first.' },
  { icon: IdCard, title: 'Driver management', body: 'Drivers, licences and licence classes, vehicle assignments and certificate expiry in one directory.' },
  { icon: ClipboardCheck, title: 'Compliance monitoring', body: 'Compliance profiles per vehicle and driver, verification of each record, and a one-click fleet compliance check.' },
  { icon: ShieldCheck, title: 'Insurance records', body: 'Policies, insurers, brokers and claims tracked against the vehicles they cover.' },
  { icon: Landmark, title: 'ZINARA and licensing workflows', body: 'Vehicle licence records, renewals and the documents behind them, captured from official documents.' },
  { icon: Receipt, title: 'Tolling records', body: 'Toll accounts and transactions with reconciliation, kept by currency.' },
  { icon: FileCheck2, title: 'Inspections and permits', body: 'Roadworthiness inspections with corrective actions, and operator and route permits with their expiry dates.' },
  { icon: FileText, title: 'Document management', body: 'A Document Centre with private storage, review states and short-lived download links.' },
  { icon: Bell, title: 'Renewals and alerts', body: 'Renewal lists, alert queues, reminder rules and multi-step renewal workflows driven by expiry dates.' },
  { icon: Ticket, title: 'Traffic fines and enforcement', body: 'Fine notices, disputes and evidence, with payment through the official portal rather than through CHENGETA.' },
  { icon: Gauge, title: 'Dashboards and reports', body: 'An executive dashboard, the fleet compliance check, and reports and exports by vehicle, department, branch and period.' },
  { icon: Building2, title: 'Organisation management', body: 'Organisation settings, users and roles, custom roles, invitations, subscription and billing, and support tickets.' },
  { icon: Users, title: 'Roles and audit', body: 'Administrators, compliance, fleet, finance, operations and auditor roles, with every change recorded.' },
];

/** Not live: shown so nobody mistakes them for working connections. */
export const NOT_LIVE: { title: string; body: string }[] = [
  { title: 'Government system integrations', body: 'Direct connections to ZINARA, VID or other authorities are offered only once authorised access exists. Until then, records are captured from official documents and verified by your team.' },
  { title: 'Payment processing', body: 'CHENGETA does not hold customer funds. Payments to authorities are made through their own channels, or through a licensed provider once agreements, certification and live testing are complete.' },
  { title: 'Email, SMS and WhatsApp delivery', body: 'Notifications are shown in the app. Email, SMS and WhatsApp messages are sent only where your deployment has a delivery provider configured.' },
  { title: 'Enterprise API and webhooks', body: 'Programmatic access for your own systems is planned for Enterprise customers and is not available yet.' },
];

export const STEPS = [
  { title: 'Register your organisation', body: 'Tell us who you are and confirm your email address. Your 14-day free trial starts when you confirm.' },
  { title: 'Add your vehicles and drivers', body: 'Import vehicles and drivers from CSV, record who drives what, and invite your team with the right roles.' },
  { title: 'Manage compliance and monitor obligations', body: 'Capture licences, policies, permits, fines and claims, and see what is outstanding before it becomes a problem.' },
  { title: 'Review, resolve and stay in control', body: 'Use reports and dashboards to resolve issues and keep fleet-wide visibility, by department and branch.' },
];

export const INDUSTRY_LIST = [
  { title: 'Transport and logistics', body: 'Heavy and light commercial vehicles, many drivers, cross-border permits and frequent renewals across depots.' },
  { title: 'Distribution companies', body: 'Delivery fleets that must stay on the road, with renewals and toll records kept by branch.' },
  { title: 'Construction', body: 'Construction and support vehicles moving between sites, each with its own documents and inspections.' },
  { title: 'Mining', body: 'Site and road vehicles with strict internal safety and inspection requirements.' },
  { title: 'Corporate fleets', body: 'Pool and executive vehicles where finance needs a clear view of compliance spending.' },
  { title: 'Government and public-sector fleets', body: 'Dispersed vehicles and accountability for how fleet money is spent, with read-only access for auditors.' },
  { title: 'Vehicle rental and fleet operators', body: 'High-turnover fleets where every vehicle must be licensed, insured and inspected before it goes out.' },
];

export const AUDIENCES = [
  { who: 'Compliance managers', title: 'Know what is compliant, and why', body: 'Every requirement per vehicle and driver, with its evidence and verification state, and the history auditors ask for.' },
  { who: 'Fleet and operations managers', title: 'Keep vehicles on the road', body: 'Renewal alerts and workflows ahead of expiry dates, inspections and permits in one place, and a clear list of what blocks each vehicle.' },
  { who: 'Finance officers', title: 'Control compliance spending', body: 'Obligations by beneficiary and currency, maker-checker approvals, receipts and separate USD and ZWG ledgers. Currencies are never added together without a recorded rate.' },
  { who: 'Auditors and management', title: 'Evidence on request', body: 'Read-only access to records, documents and an append-only audit trail, plus reports by department, branch and period.' },
];

export interface MarketingFaq {
  q: string;
  a: string[];
}

/** The questions the brief asks for, answered from how the product works today. */
export const TRIAL_FAQS: MarketingFaq[] = [
  { q: 'What is CHENGETA?', a: ['CHENGETA Compliance is a web platform by CHENGETA TECHNOLOGIES for organisations that run vehicle fleets. It keeps vehicle, driver and compliance records, their documents and verification, renewals, traffic fines and compliance-related payments in one controlled system.', 'CHENGETA is a private software company. It is not a government authority and does not issue licences, permits or certificates.'] },
  { q: 'How does the free trial work?', a: ['Register your organisation and confirm your email address. Confirming starts the trial on the plan you chose, with that plan’s modules. You become the Organisation Administrator and can invite your team straight away.', 'If a registration needs a manual check, CHENGETA reviews it before the trial starts and keeps your details in the meantime.'] },
  { q: 'How long is the free trial?', a: ['14 days, counted from the moment you confirm your email address. The end date and time are set by our server and shown in your own time zone inside the app.'] },
  { q: 'Is a payment card required?', a: ['No. We do not ask for card details during registration or the trial, and nothing is charged automatically.'] },
  { q: 'Can I add multiple vehicles?', a: ['Yes. Add vehicles one by one or import them from a CSV file; the import checks every row and lists any errors for correction. Each plan includes a number of vehicles, shown on the pricing page.'] },
  { q: 'Can I invite employees?', a: ['Yes. Once your email is confirmed, the Organisation Administrator can invite colleagues and give each one a role: compliance, fleet, finance, operations, auditor or a custom role.'] },
  { q: 'What happens when the trial expires?', a: ['Nothing is deleted. Your vehicles, drivers, documents and records are kept. Access follows the subscription policy: core records remain viewable, and billing, support and account settings stay available so you can choose a plan. Full access returns as soon as a subscription is active.'] },
  { q: 'Can I upgrade?', a: ['Yes, at any time during or after the trial, from Subscription & Billing in the app. Paid access starts when CHENGETA confirms payment of the first invoice. Enterprise is arranged with CHENGETA directly.'] },
  { q: 'How is customer information protected?', a: ['Each organisation’s data is isolated on the server and every request is checked against your membership and role. Documents are stored privately and served through short-lived links. The audit trail is append-only.', 'CHENGETA staff cannot see your records unless your administrator grants time-limited support access, and every access is logged. Staff accounts require two-step verification.'] },
  { q: 'Can CHENGETA integrate with our existing systems?', a: ['You can import vehicles and drivers from CSV and export reports today. An Enterprise API and webhooks are planned but not available yet. Connections to government systems are offered only where authorised access exists; none is presented as live until it is.'] },
];

export { LIMITS };
