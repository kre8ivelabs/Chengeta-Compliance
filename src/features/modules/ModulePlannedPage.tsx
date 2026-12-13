import { useLocation } from 'react-router';
import { CalendarRange, CheckCircle2, LayoutDashboard, ShieldCheck } from 'lucide-react';
import { findNavItem } from '@/constants/navigation';
import { MODULE_SCOPES } from '@/constants/moduleScopes';
import { ROUTES } from '@/constants/routes';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { ButtonLink } from '@/components/ui/ButtonLink';

const PHASE_NAMES: Record<number, string> = {
  3: 'Core fleet management',
  4: 'Compliance operations',
  5: 'Documents & finance',
  6: 'Intelligence',
  7: 'Administration',
};

/**
 * Shown for modules scheduled in later delivery phases. It states plainly that
 * the module is not yet available rather than presenting a non-functional UI.
 */
export default function ModulePlannedPage() {
  const { pathname } = useLocation();
  const match = findNavItem(pathname);
  if (!match) return null;
  const { item } = match;
  const Icon = item.icon;
  const scope = MODULE_SCOPES[item.id];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<Badge tone="brand" icon={<CalendarRange className="h-3 w-3" aria-hidden />}>Delivery phase {item.phase} · {PHASE_NAMES[item.phase]}</Badge>}
        title={item.label}
        description={item.description}
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Planned scope" subtitle="This module is not yet available in this build." />
          <CardBody>
            <div className="mb-5 flex items-center gap-4 rounded-lg border border-dashed border-brand-200 bg-brand-50 p-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-brand text-white">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <p className="text-xs text-ink-secondary">
                {item.label} is scheduled for <span className="font-medium text-ink">phase {item.phase}</span> of the CHENGETA Compliance delivery
                plan. No records can be created here yet, and no figures are shown for it.
              </p>
            </div>
            <ul className="space-y-2.5">
              {scope?.scope.map((s) => (
                <li key={s} className="flex items-start gap-2.5 text-sm text-ink">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
                  {s}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
        <div className="space-y-5">
          {scope?.boundary && (
            <Card>
              <CardHeader title={<span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-brand" aria-hidden /> Scope boundary</span>} />
              <CardBody>
                <p className="text-xs leading-relaxed text-ink-secondary">{scope.boundary}</p>
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Available now" />
            <CardBody className="space-y-3">
              <p className="text-xs text-ink-secondary">The Executive Dashboard summarises compliance across all categories, including items this module will manage.</p>
              <ButtonLink to={ROUTES.dashboard} variant="secondary" className="gap-2">
                <LayoutDashboard className="h-4 w-4" aria-hidden /> Open Executive Dashboard
              </ButtonLink>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
