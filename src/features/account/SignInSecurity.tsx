import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/forms/Input';
import { FormField } from '@/components/forms/FormField';
import { useToast } from '@/components/feedback/ToastProvider';
import { authService } from '@/services/auth/authService';
import { errorMessage } from '@/services/api/errors';
import { formatDateTime } from '@/utils/format';
import { isDemonstrationMode } from '@/config/env';
import type { TotpEnrolment } from '@/types/auth';

function CodesModal({ codes, onClose }: { codes: string[]; onClose(): void }) {
  return (
    <Modal open onClose={onClose} title="Your recovery codes" description="Shown only now. Each code works once if you lose your authenticator. Older codes no longer work." footer={<Button onClick={onClose}>I have saved them</Button>}>
      <ul className="grid grid-cols-2 gap-2 rounded-lg bg-workspace p-3 font-mono text-sm" data-testid="recovery-codes">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
    </Modal>
  );
}

function EnrolModal({ onClose, onDone }: { onClose(): void; onDone(codes: string[]): void }) {
  const [setup, setSetup] = useState<TotpEnrolment | null>(null);
  const [code, setCode] = useState('');
  const start = useMutation({ mutationFn: () => authService.setupTotp(), onSuccess: setSetup });
  const confirm = useMutation({ mutationFn: () => authService.confirmTotp(code.trim()), onSuccess: (r) => onDone(r.recoveryCodes) });
  const error = start.error ?? confirm.error;
  return (
    <Modal
      open
      onClose={onClose}
      title="Set up an authenticator app"
      description="After this, signing in needs your password and a six-digit code from the app."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {setup ? (
            <Button loading={confirm.isPending} disabled={!/^\d{6}$/.test(code.trim())} onClick={() => confirm.mutate()}>Confirm</Button>
          ) : (
            <Button loading={start.isPending} onClick={() => start.mutate()}>Start</Button>
          )}
        </>
      }
    >
      {error && <p className="mb-3 text-sm text-danger-text" role="alert">{errorMessage(error)}</p>}
      {setup ? (
        <div className="space-y-4">
          <div className="rounded-lg bg-workspace p-3 text-sm">
            <p className="text-ink-secondary">Enter this key in your authenticator app (time-based, 6 digits):</p>
            <p className="mt-1 break-all font-mono text-base tracking-wider text-ink">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</p>
            <a className="mt-2 inline-block text-brand hover:underline" href={setup.otpauthUri}>Open in an authenticator app on this device</a>
          </div>
          <FormField label="Code from the app">
            {(ids) => <Input id={ids.id} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} />}
          </FormField>
        </div>
      ) : (
        <p className="text-sm text-ink-secondary">You will be asked to confirm your password first.</p>
      )}
    </Modal>
  );
}

/** Two-step verification and signed-in devices for the current person. */
export function SignInSecurity() {
  const qc = useQueryClient();
  const { notify } = useToast();
  const mfa = useQuery({ queryKey: ['auth', 'mfa'], queryFn: () => authService.mfaStatus() });
  const sessions = useQuery({ queryKey: ['auth', 'sessions'], queryFn: () => authService.listSessions() });
  const [enrolling, setEnrolling] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['auth'] });
  const onError = (e: unknown) => notify({ tone: 'error', title: 'Not changed', description: errorMessage(e) });
  const regenerate = useMutation({ mutationFn: () => authService.regenerateRecoveryCodes(), onSuccess: (c) => { setCodes(c); refresh(); }, onError });
  const disable = useMutation({ mutationFn: () => authService.disableTotp(), onSuccess: () => { notify({ tone: 'success', title: 'Two-step verification turned off' }); refresh(); }, onError });
  const revoke = useMutation({ mutationFn: (id: string) => authService.revokeSession(id), onSuccess: refresh, onError });
  const revokeOthers = useMutation({ mutationFn: () => authService.revokeOtherSessions(), onSuccess: (n) => { notify({ tone: 'success', title: `${n} other session${n === 1 ? '' : 's'} signed out` }); refresh(); }, onError });
  const m = mfa.data;

  return (
    <Card className="lg:col-span-3">
      <CardHeader title="Sign-in security" subtitle={isDemonstrationMode ? 'Demonstration: no authenticator or device is checked.' : 'Two-step verification and the devices signed in to your account.'} />
      <CardBody className="grid gap-6 md:grid-cols-2">
        <section aria-label="Two-step verification" className="space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-ink">Two-step verification</h3>
            {m && (m.totp.enrolled ? <Badge tone="success">On</Badge> : <Badge tone="neutral">Off</Badge>)}
            {m?.required && <Badge tone="brand">Required for your account</Badge>}
          </div>
          {m && (
            <p className="text-xs text-ink-secondary">
              {m.totp.enrolled ? `Authenticator app${m.totp.confirmedAt ? ` set up ${formatDateTime(m.totp.confirmedAt)}` : ''}. ${m.recoveryCodesRemaining} recovery code${m.recoveryCodesRemaining === 1 ? '' : 's'} left.` : 'Protect your account with a code from an authenticator app.'}{' '}
              {m.webauthn.note}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {m && !m.totp.enrolled && <Button size="sm" onClick={() => setEnrolling(true)}>Set up authenticator</Button>}
            {m?.totp.enrolled && <Button size="sm" variant="secondary" onClick={() => setEnrolling(true)}>Replace authenticator</Button>}
            {m?.totp.enrolled && <Button size="sm" variant="secondary" loading={regenerate.isPending} onClick={() => regenerate.mutate()}>New recovery codes</Button>}
            {m?.totp.enrolled && !m.required && <Button size="sm" variant="ghost" loading={disable.isPending} onClick={() => disable.mutate()}>Turn off</Button>}
          </div>
        </section>
        <section aria-label="Signed-in sessions" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">Signed-in sessions</h3>
            <Button size="sm" variant="secondary" loading={revokeOthers.isPending} disabled={(sessions.data?.length ?? 0) < 2} onClick={() => revokeOthers.mutate()}>Sign out other sessions</Button>
          </div>
          <ul className="space-y-2 text-sm">
            {sessions.data?.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3 rounded-lg border border-line px-3 py-2">
                <span>
                  <span className="block text-ink">{s.userAgent ?? 'Unknown browser'}{s.current && <Badge tone="brand" className="ml-2">This device</Badge>}</span>
                  <span className="block text-2xs text-ink-secondary">Signed in {formatDateTime(s.createdAt)}{s.lastSeenAt ? ` · active ${formatDateTime(s.lastSeenAt)}` : ''}{s.ip ? ` · ${s.ip}` : ''}</span>
                </span>
                {!s.current && <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>Sign out</Button>}
              </li>
            ))}
          </ul>
        </section>
      </CardBody>
      {enrolling && <EnrolModal onClose={() => setEnrolling(false)} onDone={(c) => { setEnrolling(false); setCodes(c); refresh(); }} />}
      {codes && <CodesModal codes={codes} onClose={() => setCodes(null)} />}
    </Card>
  );
}
