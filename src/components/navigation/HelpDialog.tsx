import { BookOpen, Keyboard, LifeBuoy, ShieldCheck } from 'lucide-react';
import { useShell } from '@/app/contexts/ShellContext';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { env } from '@/config/env';

const SHORTCUTS: [string, string][] = [
  ['Ctrl / ⌘ + K', 'Open global search'],
  ['↑ ↓ then Enter', 'Move through and open search results'],
  ['Esc', 'Close dialogs, menus and panels'],
  ['← → in tab lists', 'Switch between tabs'],
];

export function HelpDialog() {
  const { helpOpen, setHelpOpen } = useShell();
  return (
    <Modal
      open={helpOpen}
      onClose={() => setHelpOpen(false)}
      title="Help & support"
      description={`${env.appName} by ${env.companyName}`}
      footer={<Button onClick={() => setHelpOpen(false)}>Close</Button>}
    >
      <div className="space-y-5 text-sm">
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.05em] text-ink">
            <Keyboard className="h-4 w-4 text-brand" aria-hidden /> Keyboard shortcuts
          </h3>
          <dl className="divide-y divide-line rounded-lg border border-line">
            {SHORTCUTS.map(([k, d]) => (
              <div key={k} className="flex items-center justify-between gap-4 px-3 py-2 text-xs">
                <dt className="text-ink-secondary">{d}</dt>
                <dd>
                  <kbd className="rounded border border-line bg-workspace px-1.5 py-0.5 text-[0.6875rem] text-ink">{k}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.05em] text-ink">
            <BookOpen className="h-4 w-4 text-brand" aria-hidden /> Statuses
          </h3>
          <ul className="space-y-1.5 text-xs text-ink-secondary">
            <li><b className="font-medium text-success-text">Compliant</b> — valid, verified and more than 30 days from expiry.</li>
            <li><b className="font-medium text-warning-text">Expiring soon</b> — expires within 30 days.</li>
            <li><b className="font-medium text-danger-text">Overdue</b> — the expiry date has passed.</li>
            <li><b className="font-medium text-neutral-text">Pending verification</b> — captured but not yet verified by a compliance officer.</li>
          </ul>
        </section>
        <section className="rounded-lg bg-brand-light p-3 text-xs text-ink-secondary">
          <p className="mb-1 flex items-center gap-2 font-medium text-brand-deep">
            <ShieldCheck className="h-4 w-4" aria-hidden /> About this platform
          </p>
          CHENGETA Compliance manages your organisation’s compliance records, documents, reminders and workflows. It is not a
          government registration system and does not issue ZINARA, VID, insurance or other official certificates.
        </section>
        <section className="flex items-start gap-2 text-xs text-ink-secondary">
          <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
          For account or technical support, contact your organisation administrator or your CHENGETA TECHNOLOGIES account
          representative.
        </section>
      </div>
    </Modal>
  );
}
