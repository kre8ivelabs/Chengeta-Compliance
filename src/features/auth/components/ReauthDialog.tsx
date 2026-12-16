import { useEffect, useRef, useState } from 'react';
import { setReauthHandler } from '@/services/api/client';
import { authService } from '@/services/auth/authService';
import { errorMessage } from '@/services/api/errors';
import { useAuth } from '@/app/contexts/AuthContext';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { PasswordInput } from '@/components/forms/PasswordInput';

/**
 * Asks for the password (and authenticator code) when the API needs a fresh
 * confirmation before a sensitive action, then lets the request continue.
 */
export function ReauthDialog() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const needsCode = !!user?.mfa.enrolled;

  useEffect(() => {
    setReauthHandler(
      () =>
        new Promise<boolean>((resolve) => {
          resolver.current = resolve;
          setPassword('');
          setCode('');
          setError(null);
          setOpen(true);
        }),
    );
    return () => setReauthHandler(null);
  }, []);

  const finish = (ok: boolean) => {
    setOpen(false);
    resolver.current?.(ok);
    resolver.current = null;
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await authService.reauthenticate({ password, ...(needsCode ? { code: code.trim() } : {}) });
      finish(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => finish(false)}
      title="Confirm it is you"
      description="This action is sensitive. Confirm your password and authentication code to continue."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={() => finish(false)}>Cancel</Button>
          <Button loading={busy} disabled={!password || (needsCode && !/^\d{6}$/.test(code.trim()))} onClick={() => void submit()}>Confirm</Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Password" error={error ?? undefined}>
          {(ids) => <PasswordInput id={ids.id} aria-describedby={ids.describedBy} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </FormField>
        {needsCode && (
          <FormField label="Authentication code">
            {(ids) => <Input id={ids.id} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} />}
          </FormField>
        )}
      </div>
    </Modal>
  );
}
