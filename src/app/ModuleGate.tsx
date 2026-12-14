import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Building2, Lock } from 'lucide-react';
import { findNavItem } from '@/constants/navigation';
import { ROUTES } from '@/constants/routes';
import { MODULE_LABEL } from '@/domain/entitlements';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useBilling } from '@/hooks/useCommercialQueries';
import { usePermission } from '@/hooks/usePermission';
import { Card, CardBody } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import type { ModuleKey } from '@/types/commercial';

/** Modules in the current organisation's plan. Null while unknown (pages stay open; the services enforce it). */
export function usePlanModules(): ModuleKey[] | null {
  const billing = useBilling();
  return billing.data?.plan.modules ?? null;
}

/** Pages that work without a customer organisation. */
const ORG_FREE = [ROUTES.platform, ROUTES.help, ROUTES.profile, ROUTES.notifications];

/**
 * Wraps every page in the shell:
 * - Platform staff with no customer grant are sent to Platform Administration.
 * - A page outside the organisation's plan explains that instead of loading.
 * Both are conveniences; the services and the API enforce access themselves.
 */
export function ModuleGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { isPlatformAdmin } = useAuth();
  const { current, isLoading } = useOrganisation();
  const modules = usePlanModules();
  const canManageBilling = usePermission('billing:manage');
  const orgFree = ORG_FREE.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!current && !orgFree) {
    if (isLoading) return <PageSkeleton />;
    if (isPlatformAdmin) return <Navigate to={ROUTES.platform} replace />;
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={<Building2 className="h-5 w-5" aria-hidden />}
            title="No organisation"
            description="Your account is not a member of any organisation yet. Ask your organisation administrator for an invitation, or register a new organisation."
          />
        </CardBody>
      </Card>
    );
  }

  const module = findNavItem(pathname)?.item.module;
  if (module && modules && !modules.includes(module)) {
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={<Lock className="h-5 w-5" aria-hidden />}
            title="Not included in your plan"
            description={`${MODULE_LABEL[module]} is not part of your current subscription. Your records are unaffected.`}
            action={canManageBilling ? <ButtonLink to={ROUTES.billing}>Compare plans</ButtonLink> : undefined}
          />
        </CardBody>
      </Card>
    );
  }
  return <>{children}</>;
}
