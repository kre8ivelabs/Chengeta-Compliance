import type { Organisation } from '@/types/organisation';

/** DEMONSTRATION DATA — fictitious organisations, not real customers. */
export const MOCK_ORGANISATIONS: Organisation[] = [
  {
    id: 'org-demo-haulage',
    name: 'Zambezi Freight & Haulage (Demo)',
    shortName: 'ZFH',
    industry: 'Transport & haulage',
    city: 'Harare',
    country: 'Zimbabwe',
    fleetSize: 'large',
    planName: 'Enterprise',
  },
  {
    id: 'org-demo-mining',
    name: 'Great Dyke Mining Services (Demo)',
    shortName: 'GDM',
    industry: 'Mining',
    city: 'Shurugwi',
    country: 'Zimbabwe',
    fleetSize: 'medium',
    planName: 'Professional',
  },
];
