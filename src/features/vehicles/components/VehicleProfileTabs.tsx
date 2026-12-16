import { useMemo } from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowRight, UserRound } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button, buttonClasses } from '@/components/ui/Button';
import { DescriptionList } from '@/components/ui/DescriptionList';
import { OperationalBadge } from '@/components/ui/OperationalBadge';
import { AuditTimeline } from '@/components/ui/AuditTimeline';
import { Skeleton } from '@/components/ui/Skeleton';
import { ComplianceScoreCard } from '@/features/compliance/components/ComplianceScoreCard';
import { OutstandingList } from '@/features/compliance/components/OutstandingList';
import { RecordsTable } from '@/features/compliance/components/RecordsTable';
import type { RecordTarget } from '@/features/compliance/components/UpdateRecordModal';
import { outstandingRequirements } from '@/features/compliance/utils';
import { usePermission } from '@/hooks/usePermission';
import { ROUTES } from '@/constants/routes';
import { INSPECTION_OUTCOME_LABEL, PAYMENT_STATUS_LABEL, VERIFICATION_LABEL } from '@/constants/labels';
import type { ComplianceCategory } from '@/types/compliance';
import type { SubjectEvaluation, VehicleSummary } from '@/types/fleet';
import type { AuditEvent, ComplianceRecordView } from '@/types/records';
import { formatDate, formatDateTime } from '@/utils/format';
import { formatMoney } from '@/domain/money';
import { CategoryRecordsTab } from './CategoryRecordsTab';

interface TabProps {
  vehicle: VehicleSummary;
  records?: ComplianceRecordView[];
  required: ComplianceCategory[];
  evaluation?: SubjectEvaluation;
  onUpdate: (t: RecordTarget) => void;
}

export function OverviewTab({ vehicle, records, evaluation, onUpdate, activity, onChangeDriver }: TabProps & { activity?: AuditEvent[]; onChangeDriver: () => void }) {
  const canAssign = usePermission('drivers.assign');
  const current = useMemo(() => (records ?? []).filter((r) => r.current), [records]);
  const outstanding = useMemo(() => outstandingRequirements(evaluation, current), [evaluation, current]);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <div className="space-y-5 xl:col-span-2">
        <Card>
          <CardHeader title="Vehicle details" />
          <CardBody>
            <DescriptionList
              columns={3}
              items={[
                { label: 'Fleet number', value: vehicle.fleetNumber },
                { label: 'Registration number', value: <span className="font-mono">{vehicle.registration}</span> },
                { label: 'Make', value: vehicle.make },
                { label: 'Model', value: vehicle.model },
                { label: 'Year', value: vehicle.year },
                { label: 'Chassis / VIN', value: vehicle.chassisNumber && <span className="font-mono text-xs">{vehicle.chassisNumber}</span> },
                { label: 'Vehicle category', value: vehicle.type },
                { label: 'Fuel type', value: vehicle.fuelType },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Fleet information" />
          <CardBody>
            <DescriptionList
              columns={3}
              items={[
                { label: 'Department', value: vehicle.department },
                { label: 'Branch or depot', value: vehicle.branch },
                { label: 'Operational status', value: <OperationalBadge status={vehicle.operationalStatus} /> },
                { label: 'Added to register', value: formatDate(vehicle.createdAt) },
                { label: 'Last updated', value: formatDateTime(vehicle.updatedAt) },
              ]}
            />
            <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line px-4 py-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-light text-brand">
                <UserRound className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-2xs uppercase tracking-[0.05em] text-ink-secondary">Assigned driver</p>
                {vehicle.driverId ? (
                  <Link to={`${ROUTES.drivers}/${vehicle.driverId}`} className="text-sm font-medium text-brand hover:underline">
                    {vehicle.driverName}
                  </Link>
                ) : (
                  <p className="text-sm text-ink-muted">{vehicle.type === 'Trailer' ? 'Not applicable to trailers' : 'No driver assigned'}</p>
                )}
              </div>
              {canAssign && vehicle.type !== 'Trailer' && (
                <Button size="sm" variant="secondary" onClick={onChangeDriver}>
                  {vehicle.driverId ? 'Change driver' : 'Assign driver'}
                </Button>
              )}
            </div>
          </CardBody>
        </Card>
        {vehicle.notes && (
          <Card>
            <CardHeader title="Notes" />
            <CardBody>
              <p className="whitespace-pre-line text-sm text-ink">{vehicle.notes}</p>
            </CardBody>
          </Card>
        )}
      </div>
      <div className="space-y-5">
        <Card>
          <CardHeader
            title="Compliance summary"
            actions={
              <Link to={`${ROUTES.complianceProfiles}/${vehicle.id}`} className={buttonClasses('link', 'sm')}>
                Full profile <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <CardBody className="space-y-5">
            {evaluation ? (
              <ComplianceScoreCard score={evaluation.score} status={evaluation.status} counts={evaluation.counts} />
            ) : (
              <Skeleton className="h-20" />
            )}
            <div>
              <h3 className="mb-2 text-2xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">Needs attention</h3>
              {records && evaluation ? <OutstandingList items={outstanding.slice(0, 5)} onUpdate={onUpdate} vehicleId={vehicle.id} /> : <Skeleton className="h-24" />}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Recent activity" />
          <CardBody>
            <AuditTimeline events={activity} subject="this vehicle" limit={5} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export function ComplianceTab({ vehicle, records, required, evaluation, onUpdate }: TabProps) {
  const current = useMemo(() => (records ?? []).filter((r) => r.current), [records]);
  const outstanding = useMemo(() => outstandingRequirements(evaluation, current), [evaluation, current]);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Current compliance records" subtitle={`${required.filter((c) => current.some((r) => r.category === c)).length} of ${required.length} required records on file`} />
        <RecordsTable records={current} loading={!records} caption={`Compliance records for ${vehicle.fleetNumber}`} onUpdate={(r) => onUpdate({ record: r })} />
      </Card>
      <Card>
        <CardHeader title="Outstanding requirements" />
        <CardBody>{records && evaluation ? <OutstandingList items={outstanding} onUpdate={onUpdate} vehicleId={vehicle.id} /> : <Skeleton className="h-24" />}</CardBody>
      </Card>
    </div>
  );
}

/** Amounts are shown in the currency they were paid in; currencies are never converted. */
const money = (n: number | undefined, r: ComplianceRecordView) => (n != null ? formatMoney({ amount: n, currency: r.details.currency ?? 'USD' }) : '');

const INSURANCE_HISTORY: ColumnDef<ComplianceRecordView>[] = [
  { id: 'insurer', accessorFn: (r) => r.details.insurer ?? '', header: 'Insurer', meta: { className: 'hidden lg:table-cell' } },
  { id: 'premium', accessorFn: (r) => r.details.premium ?? 0, header: 'Premium', meta: { align: 'right' }, cell: ({ row }) => money(row.original.details.premium, row.original) || '—' },
];
const INSPECTION_HISTORY: ColumnDef<ComplianceRecordView>[] = [
  {
    id: 'outcome',
    accessorFn: (r) => r.details.inspectionOutcome ?? '',
    header: 'Outcome',
    cell: ({ row }) => (row.original.details.inspectionOutcome ? INSPECTION_OUTCOME_LABEL[row.original.details.inspectionOutcome] : '—'),
  },
  { id: 'station', accessorFn: (r) => r.details.testingStation ?? '', header: 'Station', meta: { className: 'hidden lg:table-cell' } },
];
const PERMIT_HISTORY: ColumnDef<ComplianceRecordView>[] = [{ id: 'permitType', accessorFn: (r) => r.details.permitType ?? '', header: 'Permit type' }];

export function InsuranceTab({ vehicle, records, required, onUpdate }: TabProps) {
  return (
    <CategoryRecordsTab
      category="insurance"
      title="Current policy"
      records={records}
      required={required.includes('insurance')}
      vehicleId={vehicle.id}
      onUpdate={onUpdate}
      historyColumns={INSURANCE_HISTORY}
      footnote="Policy details are recorded from the insurer's documents. CHENGETA does not issue or confirm cover."
      details={(r) => [
        { label: 'Insurer', value: r.details.insurer },
        { label: 'Broker', value: r.details.broker },
        { label: 'Policy number', value: r.details.policyNumber && <span className="font-mono text-xs">{r.details.policyNumber}</span> },
        { label: 'Cover note', value: <span className="font-mono text-xs">{r.reference}</span> },
        { label: 'Cover type', value: r.details.coverType },
        { label: 'Premium', value: money(r.details.premium, r) },
        { label: 'Payment status', value: r.details.paymentStatus && PAYMENT_STATUS_LABEL[r.details.paymentStatus] },
        { label: 'Verification', value: VERIFICATION_LABEL[r.verification] + (r.rejectionReason ? ` — ${r.rejectionReason}` : '') },
        { label: 'Recorded by', value: r.officer },
      ]}
    />
  );
}

export function InspectionsTab({ vehicle, records, required, onUpdate }: TabProps) {
  return (
    <CategoryRecordsTab
      category="roadworthiness"
      title="Latest inspection"
      records={records}
      required={required.includes('roadworthiness')}
      vehicleId={vehicle.id}
      onUpdate={onUpdate}
      historyColumns={INSPECTION_HISTORY}
      footnote="Inspection results are recorded from the certificate issued by the testing station."
      details={(r) => [
        { label: 'Outcome', value: r.details.inspectionOutcome && INSPECTION_OUTCOME_LABEL[r.details.inspectionOutcome] },
        { label: 'Certificate reference', value: <span className="font-mono text-xs">{r.reference}</span> },
        { label: 'Testing station', value: r.details.testingStation },
        { label: 'Issued by', value: r.issuer },
        { label: 'Inspection date', value: formatDate(r.issueDate) },
        { label: 'Next inspection due', value: formatDate(r.expiryDate) },
        { label: 'Verification', value: VERIFICATION_LABEL[r.verification] + (r.rejectionReason ? ` — ${r.rejectionReason}` : '') },
      ]}
    />
  );
}

export function PermitsTab({ vehicle, records, required, onUpdate }: TabProps) {
  return (
    <CategoryRecordsTab
      category="permit"
      title="Current permit"
      records={records}
      required={required.includes('permit')}
      vehicleId={vehicle.id}
      onUpdate={onUpdate}
      historyColumns={PERMIT_HISTORY}
      details={(r) => [
        { label: 'Permit type', value: r.details.permitType },
        { label: 'Permit number', value: <span className="font-mono text-xs">{r.reference}</span> },
        { label: 'Issued by', value: r.issuer },
        { label: 'Issue date', value: formatDate(r.issueDate) },
        { label: 'Expiry date', value: formatDate(r.expiryDate) },
        { label: 'Amount paid', value: money(r.details.amount, r) },
        { label: 'Verification', value: VERIFICATION_LABEL[r.verification] + (r.rejectionReason ? ` — ${r.rejectionReason}` : '') },
      ]}
    />
  );
}
