import { LogOut } from 'lucide-react';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { ROLE_LABEL } from '@/constants/labels';
import { ROUTES } from '@/constants/routes';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { formatDateTime } from '@/utils/format';
import { SignInSecurity } from './SignInSecurity';

export default function ProfilePage() {
  const { user, isPlatformAdmin } = useAuth();
  const { organisations, current } = useOrganisation();
  if (!user) return null;
  const name = `${user.firstName} ${user.lastName}`;
  const rows: [string, string][] = [
    ['Email address', user.email],
    ['Job title', user.jobTitle],
    ['Role', ROLE_LABEL[user.role]],
    ['Current organisation', current?.name ?? '—'],
    ['Last sign-in', user.lastSignInAt ? formatDateTime(user.lastSignInAt) : '—'],
  ];
  return (
    <div className="space-y-5">
      <PageHeader title="My profile" description="Your account details and organisation memberships." />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Account" />
          <CardBody>
            <div className="mb-5 flex items-center gap-4">
              <Avatar name={name} size="lg" />
              <div>
                <p className="text-base font-semibold text-ink">{name}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone="brand">{ROLE_LABEL[user.role]}</Badge>
                  {isPlatformAdmin && <Badge tone="outline">CHENGETA platform administrator</Badge>}
                </div>
              </div>
            </div>
            <dl className="divide-y divide-line rounded-lg border border-line">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-1 gap-1 px-4 py-2.5 text-sm sm:grid-cols-3">
                  <dt className="text-xs text-ink-secondary">{k}</dt>
                  <dd className="text-ink sm:col-span-2">{v}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Organisations" subtitle="Organisations you can access" />
            <CardBody>
              <ul className="space-y-2">
                {organisations.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-ink">{o.name}</span>
                    {o.id === current?.id && <Badge tone="success">Current</Badge>}
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Security" />
            <CardBody className="space-y-3">
              <p className="text-xs text-ink-secondary">Password changes are made through a secure reset link sent to your email address.</p>
              <div className="flex flex-wrap gap-2">
                <ButtonLink to={ROUTES.forgotPassword} variant="secondary" size="sm">Change password</ButtonLink>
                <ButtonLink to={ROUTES.logout} variant="ghost" size="sm" className="gap-1.5 text-danger-text hover:bg-danger-soft hover:text-danger-text">
                  <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
                </ButtonLink>
              </div>
            </CardBody>
          </Card>
        </div>
        <SignInSecurity />
      </div>
    </div>
  );
}
