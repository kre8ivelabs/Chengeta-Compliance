export type FleetSize = 'small' | 'medium' | 'large' | 'enterprise';

export interface Organisation {
  id: string;
  name: string;
  shortName: string;
  industry: string;
  city: string;
  country: string;
  fleetSize: FleetSize;
  planName: string;
}
