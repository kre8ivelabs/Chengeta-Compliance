import type { SearchResult } from '@/types/search';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { formatDate } from '@/utils/format';
import { getMockFleet } from './data/fleet';

const PER_GROUP = 5;

export function searchMockRecords(organisationId: string, query: string): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const { vehicles, items } = getMockFleet(organisationId);
  const results: SearchResult[] = [];
  const match = (...fields: (string | null | undefined)[]) => fields.some((f) => f?.toLowerCase().includes(q));

  results.push(
    ...vehicles
      .filter((v) => match(v.fleetNumber, v.registration, v.make, v.model, v.department))
      .slice(0, PER_GROUP)
      .map<SearchResult>((v) => ({
        id: v.id,
        group: 'Vehicles',
        title: `${v.fleetNumber} · ${v.registration}`,
        subtitle: `${v.make} ${v.model} — ${v.department}`,
        path: `${ROUTES.vehicles}?vehicle=${v.id}`,
      })),
  );

  const drivers = [...new Set(vehicles.map((v) => v.driver).filter((d): d is string => !!d))];
  results.push(
    ...drivers
      .filter((d) => match(d))
      .slice(0, PER_GROUP)
      .map<SearchResult>((d) => {
        const v = vehicles.find((x) => x.driver === d)!;
        return {
          id: `drv-${d}`,
          group: 'Drivers',
          title: d,
          subtitle: `Assigned to ${v.fleetNumber} · ${v.department}`,
          path: `${ROUTES.drivers}?q=${encodeURIComponent(d)}`,
        };
      }),
  );

  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
  const itemMatches = items.filter((it) => {
    const v = vehicleById.get(it.vehicleId)!;
    return match(v.fleetNumber, v.registration, COMPLIANCE_CATEGORY_LABEL[it.category]);
  });

  results.push(
    ...itemMatches
      .filter((it) => it.category === 'insurance')
      .slice(0, PER_GROUP)
      .map<SearchResult>((it) => {
        const v = vehicleById.get(it.vehicleId)!;
        return {
          id: `pol-${it.id}`,
          group: 'Insurance policies',
          title: `Policy — ${v.fleetNumber}`,
          subtitle: `Expires ${formatDate(it.expiryDate)}`,
          path: `${ROUTES.insurance}?vehicle=${v.id}`,
        };
      }),
    ...itemMatches
      .filter((it) => it.category === 'permit')
      .slice(0, PER_GROUP)
      .map<SearchResult>((it) => {
        const v = vehicleById.get(it.vehicleId)!;
        return {
          id: `per-${it.id}`,
          group: 'Permits',
          title: `Operating permit — ${v.fleetNumber}`,
          subtitle: `Expires ${formatDate(it.expiryDate)}`,
          path: `${ROUTES.permits}?vehicle=${v.id}`,
        };
      }),
    ...itemMatches
      .filter((it) => it.hasDocument)
      .slice(0, PER_GROUP)
      .map<SearchResult>((it) => {
        const v = vehicleById.get(it.vehicleId)!;
        return {
          id: `doc-${it.id}`,
          group: 'Documents',
          title: `${COMPLIANCE_CATEGORY_LABEL[it.category]} document — ${v.fleetNumber}`,
          subtitle: v.registration,
          path: `${ROUTES.documents}?vehicle=${v.id}`,
        };
      }),
    ...itemMatches
      .filter((it) => it.category !== 'insurance' && it.category !== 'permit')
      .slice(0, PER_GROUP)
      .map<SearchResult>((it) => {
        const v = vehicleById.get(it.vehicleId)!;
        return {
          id: `rec-${it.id}`,
          group: 'Compliance records',
          title: `${COMPLIANCE_CATEGORY_LABEL[it.category]} — ${v.fleetNumber}`,
          subtitle: `Expires ${formatDate(it.expiryDate)}`,
          path: `${ROUTES.complianceProfiles}?vehicle=${v.id}`,
        };
      }),
  );

  return results;
}
