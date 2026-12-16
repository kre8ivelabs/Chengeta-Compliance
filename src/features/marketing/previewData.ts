/**
 * DEMONSTRATION DATA for the website's interface previews. These figures are
 * invented for illustration, describe no customer, and are labelled
 * "Demonstration data" wherever they appear. They are not results achieved.
 */

export const PREVIEW_ORG = 'Demo Haulage (Pvt) Ltd';

export const PREVIEW_KPIS = {
  vehicles: 128,
  compliant: 104,
  attention: 24,
  renewalsDue30: 17,
  /** Verified, unpaid fines. Kept per currency: never added together. */
  outstandingFines: [
    { currency: 'USD', amountMinor: 124_000, notices: 31 },
    { currency: 'ZWG', amountMinor: 386_500, notices: 9 },
  ],
};

export type PreviewTone = 'success' | 'warning' | 'danger' | 'neutral';

export const PREVIEW_DRIVERS: { name: string; licence: string; fines: number; status: string; tone: PreviewTone }[] = [
  { name: 'T. Moyo', licence: 'Valid to Aug 2027', fines: 0, status: 'Compliant', tone: 'success' },
  { name: 'R. Chikwanha', licence: 'Valid to Mar 2027', fines: 2, status: 'Fines to review', tone: 'warning' },
  { name: 'K. Ndlovu', licence: 'Expires in 12 days', fines: 1, status: 'Licence expiring', tone: 'warning' },
  { name: 'S. Mutasa', licence: 'Medical certificate missing', fines: 4, status: 'Action required', tone: 'danger' },
];

export const PREVIEW_RENEWALS: { item: string; vehicle: string; due: string }[] = [
  { item: 'Vehicle licence', vehicle: 'HT-014 · AEX 4471', due: 'In 6 days' },
  { item: 'Insurance policy', vehicle: 'HT-022 · AFB 2210', due: 'In 11 days' },
  { item: 'Roadworthiness', vehicle: 'LV-007 · ADV 9035', due: 'In 18 days' },
];

export const PREVIEW_CLAIMS = [
  { label: 'Reported', value: 3 },
  { label: 'Submitted', value: 2 },
  { label: 'Settled this year', value: 5 },
];

/** Compliance exposure by category, per currency. */
export const PREVIEW_EXPOSURE: { category: string; currency: string; amountMinor: number }[] = [
  { category: 'Unpaid verified fines', currency: 'USD', amountMinor: 124_000 },
  { category: 'Licence renewals due in 30 days', currency: 'USD', amountMinor: 286_000 },
  { category: 'Open claims (excess)', currency: 'USD', amountMinor: 150_000 },
  { category: 'Toll arrears', currency: 'ZWG', amountMinor: 412_000 },
];

export const PREVIEW_NOTICES: { notice: string; vehicle: string; offence: string; driver: string; attribution: 'Matched' | 'Ambiguous' | 'Unassigned' | 'Needs review'; tone: PreviewTone; amount: string }[] = [
  { notice: 'ZRP-55102', vehicle: 'AEX 4471', offence: '12 Nov, 07:42 · Speeding', driver: 'T. Moyo', attribution: 'Matched', tone: 'success', amount: 'US$ 30.00' },
  { notice: 'ZRP-55219', vehicle: 'AFB 2210', offence: '14 Nov, 18:05 · Parking', driver: '2 drivers assigned', attribution: 'Ambiguous', tone: 'warning', amount: 'US$ 10.00' },
  { notice: 'CC-80431', vehicle: 'ADV 9035', offence: '15 Nov, 13:20 · Red light', driver: 'No assignment', attribution: 'Unassigned', tone: 'neutral', amount: 'US$ 50.00' },
  { notice: 'ZRP-55340', vehicle: 'AGG 1187', offence: '16 Nov, 09:11 · Speeding', driver: 'Plate not in register', attribution: 'Needs review', tone: 'danger', amount: 'ZWG 650.00' },
];
