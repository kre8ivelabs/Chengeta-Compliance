import type { SearchResult } from '@/types/search';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_CATEGORY_LABEL, DOCUMENT_CATEGORY_LABEL } from '@/constants/labels';
import { formatDate } from '@/utils/format';
import { getDataset } from './db';

const PER_GROUP = 5;

export function searchMockRecords(organisationId: string, query: string): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const ds = getDataset(organisationId);
  const match = (...fields: (string | null | undefined)[]) => fields.some((f) => f?.toLowerCase().includes(q));
  const vehicleById = new Map(ds.vehicles.map((v) => [v.id, v]));
  const driverById = new Map(ds.drivers.map((d) => [d.id, d]));
  const results: SearchResult[] = [];

  results.push(
    ...ds.vehicles
      .filter((v) => match(v.fleetNumber, v.registration, v.make, v.model, v.department, v.chassisNumber))
      .slice(0, PER_GROUP)
      .map<SearchResult>((v) => ({
        id: v.id,
        group: 'Vehicles',
        title: `${v.fleetNumber} · ${v.registration}`,
        subtitle: `${v.make} ${v.model} — ${v.department}`,
        path: `${ROUTES.vehicles}/${v.id}`,
      })),
    ...ds.drivers
      .filter((d) => match(`${d.firstName} ${d.lastName}`, d.employeeNumber, d.licenceNumber))
      .slice(0, PER_GROUP)
      .map<SearchResult>((d) => ({
        id: d.id,
        group: 'Drivers',
        title: `${d.firstName} ${d.lastName}`,
        subtitle: `${d.employeeNumber} · ${d.department}`,
        path: `${ROUTES.drivers}/${d.id}`,
      })),
  );

  const current = ds.records.filter((r) => r.current && r.vehicleId);
  const ownerOf = (vehicleId: string | null) => (vehicleId ? vehicleById.get(vehicleId) : undefined);
  const recordMatch = current.filter((r) => {
    const v = ownerOf(r.vehicleId);
    return match(r.reference, r.details.policyNumber, r.details.insurer, v?.fleetNumber, v?.registration, COMPLIANCE_CATEGORY_LABEL[r.category]);
  });

  results.push(
    ...recordMatch
      .filter((r) => r.category === 'insurance')
      .slice(0, PER_GROUP)
      .map<SearchResult>((r) => {
        const v = ownerOf(r.vehicleId)!;
        return {
          id: `pol-${r.id}`,
          group: 'Insurance policies',
          title: `${r.details.policyNumber ?? r.reference} — ${v.fleetNumber}`,
          subtitle: `${r.details.insurer ?? ''} · expires ${formatDate(r.expiryDate)}`,
          path: `${ROUTES.vehicles}/${v.id}?tab=insurance`,
        };
      }),
    ...recordMatch
      .filter((r) => r.category === 'permit')
      .slice(0, PER_GROUP)
      .map<SearchResult>((r) => {
        const v = ownerOf(r.vehicleId)!;
        return {
          id: `per-${r.id}`,
          group: 'Permits',
          title: `${r.details.permitType ?? 'Permit'} — ${v.fleetNumber}`,
          subtitle: `${r.reference} · expires ${formatDate(r.expiryDate)}`,
          path: `${ROUTES.vehicles}/${v.id}?tab=permits`,
        };
      }),
    ...recordMatch
      .filter((r) => r.category !== 'insurance' && r.category !== 'permit')
      .slice(0, PER_GROUP)
      .map<SearchResult>((r) => {
        const v = ownerOf(r.vehicleId)!;
        return {
          id: `rec-${r.id}`,
          group: 'Compliance records',
          title: `${COMPLIANCE_CATEGORY_LABEL[r.category]} — ${v.fleetNumber}`,
          subtitle: `${r.reference} · expires ${formatDate(r.expiryDate)}`,
          path: `${ROUTES.complianceProfiles}/${v.id}`,
        };
      }),
    ...ds.documents
      .filter((d) => {
        const v = ownerOf(d.vehicleId);
        const dr = d.driverId ? driverById.get(d.driverId) : undefined;
        return match(d.name, v?.fleetNumber, v?.registration, dr ? `${dr.firstName} ${dr.lastName}` : null);
      })
      .slice(0, PER_GROUP)
      .map<SearchResult>((d) => ({
        id: d.id,
        group: 'Documents',
        title: d.name,
        subtitle: DOCUMENT_CATEGORY_LABEL[d.category],
        path: d.vehicleId ? `${ROUTES.vehicles}/${d.vehicleId}?tab=documents` : `${ROUTES.drivers}/${d.driverId}?tab=documents`,
      })),
  );
  return results;
}
