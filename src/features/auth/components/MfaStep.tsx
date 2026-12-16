import { useState, type FormEvent } from 'react';
import { KeyRound, Smartphone } from 'lucide-react';
import type { MfaChallenge, Session } from '@/types/auth';
import { authService } from '@/services/auth/authService';
import { errorMessage, ApiError } from '@/services/api/errors';
import { isDemonstrationMode } from '@/config/env';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Button } from '@/components/ui/Button';
import { AuthAlert } from './AuthLayout';

interface MfaStepProps {
  challenge: MfaChallenge;
  onComplete(session: Session): void;
  onCancel(): void;
}

/** Splits a base32 secret into groups of four for manual entry. */
const grouped = (s: string) => s.replace(/(.{4})/g, '$1 ').trim();

/**
 * Second sign-in step. "verify": an authenticator code or a one-time recovery
 * code. "enrol": platform accounts without a factor set one up before the
 * session works. The server decides which; nothing here grants access.
 */
export function MfaStep({ challenge, onComplete, onCancel }: MfaStepProps) {
  return challenge.stage === 'enrol' ? <Enrol onComplete={onComplete} onCancel={onCancel} /> : <Verify onComplete={onComplete} onCancel={onCancel} />;
}

function useLockedHandler(onCancel: () => void) {
  return (e: unknown) => {
    if (e instanceof ApiError && ['mfa_locked', 'no_mfa_challenge'].includes(e.code)) onCancel();
  };
}

function Verify({ onComplete, onCancel }: Omit<MfaStepProps, 'challenge'>) {
  const [useRecovery, setUseRecovery] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useLockedHandler(onCancel);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      onComplete(await authService.verifyMfa(useRecovery ? { recoveryCode: value } : { code: value }));
    } catch (err) {
      setError(errorMessage(err));
      setValue('');
      locked(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4" aria-label="Two-step verification">
      {error && <AuthAlert tone="error">{error}</AuthAlert>}
      <p className="text-sm text-white/85">
        {useRecovery ? 'Enter one of the recovery codes you saved when you set up two-step verification. Each code works once.' : 'Enter the six-digit code from your authenticator app.'}
      </p>
      <FormField label={useRecovery ? 'Recovery code' : 'Authentication code'} appearance="onBrand">
        {({ id, describedBy }) => (
          <Input
            id={id}
            appearance="onBrand"
            autoComplete="one-time-code"
            inputMode={useRecovery ? 'text' : 'numeric'}
            placeholder={useRecovery ? 'xxxxx-xxxxx' : '123456'}
            leadingIcon={useRecovery ? <KeyRound className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
            aria-describedby={describedBy}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
          />
        )}
      </FormField>
      <Button type="submit" variant="inverse" size="lg" className="w-full" loading={busy} disabled={!value.trim()}>
        Verify and sign in
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="text-white/85 underline-offset-2 hover:text-white hover:underline" onClick={() => { setUseRecovery((v) => !v); setValue(''); setError(null); }}>
          {useRecovery ? 'Use an authentication code' : 'Use a recovery code'}
        </button>
        <button type="button" className="text-white/85 underline-offset-2 hover:text-white hover:underline" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {isDemonstrationMode && (
        <AuthAlert tone="info">
          <span className="font-medium">Demonstration:</span> no authenticator is checked here. Any six-digit code is accepted.
        </AuthAlert>
      )}
    </form>
  );
}

function Enrol({ onComplete, onCancel }: Omit<MfaStepProps, 'challenge'>) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<{ recoveryCodes: string[]; session: Session } | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useLockedHandler(onCancel);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
      locked(err);
    } finally {
      setBusy(false);
    }
  };

  if (codes) {
    const download = () => {
      const blob = new Blob([`CHENGETA Compliance recovery codes\nEach code works once.\n\n${codes.recoveryCodes.join('\n')}\n`], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'chengeta-recovery-codes.txt';
      a.click();
      URL.revokeObjectURL(a.href);
    };
    return (
      <div className="space-y-4" aria-label="Recovery codes">
        <AuthAlert tone="info">Two-step verification is on. Save these recovery codes now: they are shown only once and each works once if you lose your phone.</AuthAlert>
        <ul className="grid grid-cols-2 gap-2 rounded-lg bg-white/10 p-3 font-mono text-sm" data-testid="recovery-codes">
          {codes.recoveryCodes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={download}>Download</Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => void navigator.clipboard?.writeText(codes.recoveryCodes.join('\n'))}>Copy</Button>
        </div>
        <label className="flex items-center gap-2 text-sm text-white/90">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          I have saved my recovery codes somewhere safe
        </label>
        <Button type="button" variant="inverse" size="lg" className="w-full" disabled={!saved} onClick={() => onComplete(codes.session)}>
          Continue
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4" aria-label="Set up two-step verification">
      {error && <AuthAlert tone="error">{error}</AuthAlert>}
      <p className="text-sm text-white/85">
        CHENGETA platform accounts must use two-step verification. Install an authenticator app (for example Microsoft Authenticator, Google Authenticator or 1Password), then add this account.
      </p>
      {!setup ? (
        <Button type="button" variant="inverse" size="lg" className="w-full" loading={busy} onClick={() => run(async () => setSetup(await authService.setupTotp()))}>
          Set up authenticator app
        </Button>
      ) : (
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => setCodes(await authService.confirmTotp(code.trim())));
          }}
        >
          <div className="rounded-lg bg-white/10 p-3 text-sm">
            <p className="text-white/80">Enter this key in your authenticator app (time-based, 6 digits):</p>
            <p className="mt-1 break-all font-mono text-base tracking-wider" data-testid="totp-secret">{grouped(setup.secret)}</p>
            <a href={setup.otpauthUri} className="mt-2 inline-block text-white underline-offset-2 hover:underline">
              Open in an authenticator app on this device
            </a>
          </div>
          <FormField label="Code from the app" appearance="onBrand">
            {({ id, describedBy }) => (
              <Input id={id} appearance="onBrand" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" aria-describedby={describedBy} value={code} onChange={(e) => setCode(e.target.value)} />
            )}
          </FormField>
          <Button type="submit" variant="inverse" size="lg" className="w-full" loading={busy} disabled={!/^\d{6}$/.test(code.trim())}>
            Confirm and sign in
          </Button>
        </form>
      )}
      <button type="button" className="text-sm text-white/85 underline-offset-2 hover:text-white hover:underline" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
