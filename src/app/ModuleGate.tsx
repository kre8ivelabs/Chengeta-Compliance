import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Building2, Lock, ShieldOff, TimerOff } from 'lucide-react';
import { findNavItem, type NavItem } from '@/constants/navigation';
import { ROUTES } from '@/constants/routes';
import { MODULES } from '@/domain/modules';
import { MODULE_READ_PERMISSION } from '@/domain/permissions';
import { SUBSCRIPTION_STATUS_LABEL } from '@/constants/commercialLabels';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useAccessProfile, usePermission } from '@/hooks/useAccess';
import { Card, CardBody } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import type { ModuleKey } from '@/types/commercial';

/** Modules the organisation may use now. Null while unknown (pages stay open; the services enforce it). */
export function usePlanModules(): ModuleKey[] | null {
  const profile = useAccessProfile();
  if (!profile.data) return null;
  return (Object.keys(profile.data.modules) as ModuleKey[]).filter((m) => ['available', 'read_only'].includes(profile.data!.modules[m]));
}

export type NavAccess = 'open' | 'read_only' | 'hidden';

/**
 * Whether a navigation item can be opened: its module is entitled and usable
 * in the current subscription state, and the member holds its read
 * permission. While the profile loads every item is shown.
 */
export function useNavAccess(): (item: Pick<NavItem, 'module' | 'permission'>) => NavAccess {
  const profile = useAccessProfile().data;
  return (item) => {
    if (!profile || !item.module) return 'open';
    const state = profile.modules[item.module];
    if (state === 'not_entitled' || state === 'restricted') return 'hidden';
    const read = MODULE_READ_PERMISSION[item.module];
    if (read && !profile.permissions.includes(read)) return 'hidden';
    if (item.permission && !profile.permissions.includes(item.permission)) return 'hidden';
    return state === 'read_only' ? 'read_only' : 'open';
  };
}

/** Pages that work without a customer organisation. */
const ORG_FREE = [ROUTES.platform, ROUTES.help, ROUTES.profile, ROUTES.notifications];

function Blocked({ icon, title, description, action }: { icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  return (
    <Card>
      <CardBody>
        <EmptyState icon={icon} title={title} description={description} action={action} />
      </CardBody>
    </Card>
  );
}

/**
 * The route guard (ProtectedRoute) around every page in the shell:
 * - Platform staff with no customer grant are sent to Platform Administration.
 * - A page outside the plan offers the plan comparison.
 * - A page restricted by the subscription state explains how to restore it.
 * - A page the member's role does not cover says so.
 * These are conveniences: the API enforces every one of them on each request.
 */
export function ModuleGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { isPlatformAdmin } = useAuth();
  const { current, isLoading } = useOrganisation();
  const profile = useAccessProfile();
  const canManageBilling = usePermission('subscription.manage');
  const canSeeBilling = usePermission('subscription.read');
  const orgFree = ORG_FREE.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!current && !orgFree) {
    if (isLoading) return <PageSkeleton />;
    if (isPlatformAdmin) return <Navigate to={ROUTES.platform} replace />;
    return (
      <Blocked
        icon={<Building2 className="h-5 w-5" aria-hidden />}
        title="No organisation"
        description="Your account is not a member of any organisation yet. Ask your organisation administrator for an invitation, or register a new organisation."
      />
    );
  }

  const item = findNavItem(pathname)?.item;
  if (!item?.module || orgFree) return <>{children}</>;
  if (profile.isLoading) return <PageSkeleton />;
  const p = profile.data;
  if (!p) return <>{children}</>;

  const label = MODULES[item.module].label;
  const state = p.modules[item.module];
  if (state === 'not_entitled') {
    return (
      <Blocked
        icon={<Lock className="h-5 w-5" aria-hidden />}
        title="Not included in your plan"
        description={`${label} is not part of your ${p.plan?.name ?? 'current'} plan. Your records are unaffected.`}
        action={canManageBilling ? <ButtonLink to={ROUTES.billing}>Compare plans</ButtonLink> : undefined}
      />
    );
  }
  if (state === 'restricted') {
    return (
      <Blocked
        icon={<TimerOff className="h-5 w-5" aria-hidden />}
        title="Unavailable until the subscription is restored"
        description={`${label} is unavailable while the subscription is ${p.subscriptionStatus ? SUBSCRIPTION_STATUS_LABEL[p.subscriptionStatus].toLowerCase() : 'inactive'}. No data has been deleted, and access returns as soon as the subscription is restored.`}
        action={canSeeBilling ? <ButtonLink to={ROUTES.billing}>Subscription and billing</ButtonLink> : undefined}
      />
    );
  }
  const read = MODULE_READ_PERMISSION[item.module];
  if ((read && !p.permissions.includes(read)) || (item.permission && !p.permissions.includes(item.permission))) {
    return (
      <Blocked
        icon={<ShieldOff className="h-5 w-5" aria-hidden />}
        title="Your role does not include this page"
        description={`Your role (${p.roleLabel}) does not give access to ${label.toLowerCase()}. Ask an organisation administrator if you need it.`}
        action={<ButtonLink to={ROUTES.dashboard} variant="secondary">Go to the dashboard</ButtonLink>}
      />
    );
  }
  return <>{children}</>;
}
