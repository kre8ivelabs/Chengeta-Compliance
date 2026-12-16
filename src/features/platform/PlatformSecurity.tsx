import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { Input } from '@/components/forms/Input';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { SimpleTable } from '@/features/payments/parts';
import { securityService } from '@/services/securityService';
import { errorMessage } from '@/services/api/errors';
import { formatDateTime } from '@/utils/format';
import { isDemonstrationMode } from '@/config/env';
import { ELEVATABLE_PERMISSIONS, ELEVATION_MAX_MINUTES, ELEVATION_MIN_MINUTES, type PlatformPermission } from '@/domain/platformPermissions';
import type { ElevationStatus, ElevationView, SecuritySeverity, StaffSecurityRow } from '@/types/security';

const SEVERITY_TONE: Record<SecuritySeverity, BadgeTone> = { info: 'neutral', warning: 'warning', high: 'danger', critical: 'danger' };
const ELEVATION_TONE: Record<ElevationStatus, BadgeTone> = { pending: 'warning', approved: 'success', rejected: 'neutral', revoked: 'neutral', expired: 'outline' };
const PERMISSION_LABEL: Record<string, string> = {
  'platform:organisations:read': 'Organisation directory (read)',
  'platform:support:read': 'Support queue (read)',
  'platform:audit:read': 'Audit metadata (read)',
  'platform:integrations:manage': 'Integration settings',
};

/** One reason dialog for every sensitive action on this page. */
function ReasonDialog({ title, description, confirm, onClose, onSubmit, minLength = 10 }: { title: string; description: string; confirm: string; onClose(): void; onSubmit(reason: string): Promise<unknown>; minLength?: number }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            loading={busy}
            disabled={reason.trim().length < minLength}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onSubmit(reason.trim());
                onClose();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirm}
          </Button>
        </>
      }
    >
      <FormField label="Reason" required hint="Kept in the platform audit trail and the security trail." error={error ?? undefined}>
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </FormField>
    </Modal>
  );
}

export function SecurityEvents() {
  const [severity, setSeverity] = useState('');
  const q = useQuery({ queryKey: ['platform', 'security', 'events', severity], queryFn: () => securityService.events(severity ? { severity } : {}) });
  return (
    <Card>
      <CardHeader
        title="Security events"
        subtitle={isDemonstrationMode ? 'Demonstration samples only. No real sign-ins are shown.' : 'Sign-ins, two-step verification, sessions, role changes and refused access. Append-only; codes and passwords are never recorded.'}
        actions={
          <Select
            aria-label="Severity"
            size="sm"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            options={[{ value: '', label: 'All severities' }, { value: 'info', label: 'Info' }, { value: 'warning', label: 'Warning' }, { value: 'high', label: 'High' }, { value: 'critical', label: 'Critical' }]}
          />
        }
      />
      <CardBody>
        {q.isError ? (
          <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <PageSkeleton />
        ) : (
          <SimpleTable caption="Security events" headers={['When', 'Severity', 'Event', 'Detail']} empty={q.data.length === 0 ? 'No security events match.' : undefined}>
            {q.data.map((e) => (
              <tr key={e.id} className="border-b border-line align-top last:border-0">
                <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-secondary">{formatDateTime(e.at)}</td>
                <td className="px-3 py-2"><Badge tone={SEVERITY_TONE[e.severity]}>{e.severity}</Badge></td>
                <td className="whitespace-nowrap px-3 py-2 font-medium text-ink">{e.type.replace(/_/g, ' ')}</td>
                <td className="px-3 py-2 text-ink-secondary">
                  {e.summary}
                  {e.ip && <span className="block text-2xs text-ink-muted">IP {e.ip}</span>}
                </td>
              </tr>
            ))}
          </SimpleTable>
        )}
      </CardBody>
    </Card>
  );
}

export function StaffSecurity({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const q = useQuery({ queryKey: ['platform', 'security', 'staff'], queryFn: () => securityService.staff() });
  const [acting, setActing] = useState<{ row: StaffSecurityRow; kind: 'reset' | 'sessions' } | null>(null);
  const done = () => void qc.invalidateQueries({ queryKey: ['platform', 'security'] });
  return (
    <Card>
      <CardHeader title="Staff two-step verification and sessions" subtitle="Every CHENGETA platform account must use an authenticator app." />
      <CardBody>
        {q.isError ? (
          <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <PageSkeleton />
        ) : (
          <SimpleTable caption="Staff security" headers={['Staff member', 'Role', 'Two-step', 'Recovery codes', 'Active sessions', 'Last sign-in', { label: 'Actions', srOnly: true }]}>
            {q.data.map((s) => (
              <tr key={s.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2">
                  <span className="font-medium text-ink">{s.name}</span>
                  <span className="block text-xs text-ink-secondary">{s.email}</span>
                </td>
                <td className="px-3 py-2 text-ink-secondary">{s.roleLabel}{s.status !== 'active' && <Badge tone="neutral" className="ml-2">{s.status}</Badge>}</td>
                <td className="px-3 py-2">{s.mfaEnrolled ? <Badge tone="success">Enrolled</Badge> : <Badge tone="warning">Not enrolled</Badge>}</td>
                <td className="px-3 py-2 tabular-nums">{s.mfaEnrolled ? s.recoveryCodesRemaining : '—'}</td>
                <td className="px-3 py-2 tabular-nums">{s.activeSessions}</td>
                <td className="px-3 py-2 text-xs text-ink-secondary">{s.lastSignInAt ? formatDateTime(s.lastSignInAt) : 'Never'}</td>
                <td className="px-3 py-2 text-right">
                  {canManage && (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" disabled={!s.activeSessions} onClick={() => setActing({ row: s, kind: 'sessions' })}>End sessions</Button>
                      <Button size="sm" variant="secondary" disabled={!s.mfaEnrolled} onClick={() => setActing({ row: s, kind: 'reset' })}>Reset two-step</Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </SimpleTable>
        )}
      </CardBody>
      {acting && (
        <ReasonDialog
          title={acting.kind === 'reset' ? `Reset two-step verification for ${acting.row.name}` : `End all sessions of ${acting.row.name}`}
          description={acting.kind === 'reset' ? 'Removes their authenticator and recovery codes and signs them out everywhere. They must enrol again at next sign-in. Confirm their identity first.' : 'Signs them out on every device.'}
          confirm={acting.kind === 'reset' ? 'Reset two-step' : 'End sessions'}
          onClose={() => setActing(null)}
          onSubmit={async (reason) => {
            if (acting.kind === 'reset') await securityService.resetStaffMfa(acting.row.id, reason);
            else await securityService.revokeStaffSessions(acting.row.id, reason);
            notify({ tone: 'success', title: acting.kind === 'reset' ? 'Two-step verification reset' : 'Sessions ended' });
            done();
          }}
        />
      )}
    </Card>
  );
}

function RequestElevation({ onClose }: { onClose(): void }) {
  const qc = useQueryClient();
  const [permissions, setPermissions] = useState<PlatformPermission[]>([]);
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => securityService.requestElevation({ permissions, minutes, reason: reason.trim() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['platform', 'elevations'] });
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Ask for temporary elevated access"
      description="A super administrator must approve. Access ends automatically, every request you make while elevated is recorded, and billing, subscriptions, staff accounts and customer data are never available."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={m.isPending} disabled={!permissions.length || reason.trim().length < 10} onClick={() => m.mutate()}>Send request</Button>
        </>
      }
    >
      <div className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink">Access needed</legend>
          {ELEVATABLE_PERMISSIONS.map((p) => (
            <Checkbox key={p} label={PERMISSION_LABEL[p] ?? p} checked={permissions.includes(p)} onChange={(e) => setPermissions((cur) => (e.target.checked ? [...cur, p] : cur.filter((x) => x !== p)))} />
          ))}
        </fieldset>
        <FormField label="For how long (minutes)" hint={`${ELEVATION_MIN_MINUTES}–${ELEVATION_MAX_MINUTES} minutes.`}>
          {(ids) => (
            <Select id={ids.id} value={String(minutes)} onChange={(e) => setMinutes(Number(e.target.value))} options={[15, 30, 60, 120, 240].map((n) => ({ value: String(n), label: `${n} minutes` }))} />
          )}
        </FormField>
        <FormField label="Reason" required hint="What you are investigating. Kept in the audit trail." error={m.isError ? errorMessage(m.error) : undefined}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </FormField>
      </div>
    </Modal>
  );
}

export function Elevations({ canRequest, canDecide, myId }: { canRequest: boolean; canDecide: boolean; myId: string | undefined }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const q = useQuery({ queryKey: ['platform', 'elevations'], queryFn: () => securityService.elevations() });
  const [asking, setAsking] = useState(false);
  const [acting, setActing] = useState<{ e: ElevationView; kind: 'reject' | 'revoke' } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['platform', 'elevations'] });
  const approve = useMutation({
    mutationFn: (id: string) => securityService.approveElevation(id),
    onSuccess: () => {
      notify({ tone: 'success', title: 'Elevation approved' });
      refresh();
    },
    onError: (e) => notify({ tone: 'error', title: 'Not approved', description: errorMessage(e) }),
  });
  return (
    <Card>
      <CardHeader
        title="Elevated access (Platform Developers)"
        subtitle="Temporary, approved, audited. Never billing, subscriptions, staff accounts, security administration or customer data."
        actions={canRequest ? <Button size="sm" onClick={() => setAsking(true)}>Ask for elevated access</Button> : undefined}
      />
      <CardBody>
        {q.isError ? (
          <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <PageSkeleton />
        ) : (
          <SimpleTable caption="Elevation requests" headers={['Requested', 'Developer', 'Access', 'Window', 'Status', { label: 'Actions', srOnly: true }]} empty={q.data.length === 0 ? 'No elevation requests.' : undefined}>
            {q.data.map((e) => (
              <tr key={e.id} className="border-b border-line align-top last:border-0">
                <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-secondary">{formatDateTime(e.requestedAt)}</td>
                <td className="px-3 py-2">
                  <span className="font-medium text-ink">{e.requestedBy}</span>
                  <span className="block text-xs text-ink-secondary">{e.reason}</span>
                </td>
                <td className="px-3 py-2 text-xs">{e.permissions.map((p) => PERMISSION_LABEL[p] ?? p).join(', ')}</td>
                <td className="px-3 py-2 text-xs text-ink-secondary">{e.expiresAt ? `until ${formatDateTime(e.expiresAt)}` : `${e.minutes} min`}</td>
                <td className="px-3 py-2"><Badge tone={ELEVATION_TONE[e.status]}>{e.status}</Badge></td>
                <td className="px-3 py-2 text-right">
                  <div className="flex justify-end gap-2">
                    {canDecide && e.status === 'pending' && e.userId !== myId && (
                      <>
                        <Button size="sm" loading={approve.isPending} onClick={() => approve.mutate(e.id)}>Approve</Button>
                        <Button size="sm" variant="secondary" onClick={() => setActing({ e, kind: 'reject' })}>Reject</Button>
                      </>
                    )}
                    {(e.status === 'approved' || e.status === 'pending') && (canDecide || e.userId === myId) && (
                      <Button size="sm" variant="secondary" onClick={() => setActing({ e, kind: 'revoke' })}>{e.status === 'pending' ? 'Withdraw' : 'End now'}</Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </SimpleTable>
        )}
      </CardBody>
      {asking && <RequestElevation onClose={() => setAsking(false)} />}
      {acting && (
        <ReasonDialog
          title={acting.kind === 'reject' ? 'Reject elevation request' : 'End elevated access'}
          description={`${acting.e.requestedBy}: ${acting.e.permissions.map((p) => PERMISSION_LABEL[p] ?? p).join(', ')}`}
          confirm={acting.kind === 'reject' ? 'Reject' : 'End access'}
          onClose={() => setActing(null)}
          onSubmit={async (reason) => {
            if (acting.kind === 'reject') await securityService.rejectElevation(acting.e.id, reason);
            else await securityService.revokeElevation(acting.e.id, reason);
            refresh();
          }}
        />
      )}
    </Card>
  );
}

export function TechnicalStatusPanel() {
  const q = useQuery({ queryKey: ['platform', 'technical'], queryFn: () => securityService.technical() });
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <PageSkeleton />;
  const t = q.data;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Runtime and configuration" subtitle="Flags only. Secrets and customer records are never shown." />
        <CardBody>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink-secondary">Environment</dt><dd className="font-medium text-ink">{t.environment}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-secondary">Node.js</dt><dd className="text-ink">{t.nodeVersion}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-secondary">API uptime</dt><dd className="text-ink">{Math.floor(t.uptimeSeconds / 60)} min</dd></div>
            {t.configuration.map((c) => (
              <div key={c.label} className="flex justify-between gap-3"><dt className="text-ink-secondary">{c.label}</dt><dd className="text-right text-ink">{c.value}</dd></div>
            ))}
          </dl>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Database migrations" subtitle={`${t.migrations.length} applied`} />
        <CardBody>
          {t.migrations.length === 0 ? (
            <p className="text-sm text-ink-secondary">No migration information (demonstration mode has no database).</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {t.migrations.map((m) => (
                <li key={m.name} className="flex justify-between gap-3"><span className="font-mono text-ink">{m.name}</span><span className="text-ink-secondary">{m.appliedAt ? formatDateTime(m.appliedAt) : 'not finished'}</span></li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
