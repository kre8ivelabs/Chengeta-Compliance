import type { CheckOptions, CheckSummary, VehicleFinding } from '../domain/fleetCheck';

export interface FleetCheck {
  id: string;
  status: string;
  trigger: string;
  ranBy: string;
  startedAt: string;
  completedAt: string | null;
  options: CheckOptions;
  summary: CheckSummary;
  disclaimer: string;
}

export interface FleetCheckRun extends FleetCheck {
  vehicles: VehicleFinding[];
}

export const FLEET_CHECK_DISCLAIMER =
  'This check used the records, documents and imports held in CHENGETA for your organisation. No government or provider database was consulted unless a source is shown as Live. CHENGETA is not ZINARA, VID, ZRP or an insurer, and this report is not an official document.';
