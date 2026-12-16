import type { ReactNode } from 'react';
import { useModuleEntitlement, usePermission } from '@/hooks/useAccess';
import type { ModuleId } from '@/domain/modules';
import type { Permission } from '@/domain/permissions';

/**
 * Renders its children only when the organisation may use the module and the
 * member may open it. Interface only: the API refuses the request either way.
 */
export function CanAccessModule({ module, children, fallback = null }: { module: ModuleId; children: ReactNode; fallback?: ReactNode }) {
  return <>{useModuleEntitlement(module).canOpen ? children : fallback}</>;
}

/** Renders its children only when the member holds the permission (and, if given, the module is writable). */
export function CanPerformAction({ permission, module, children, fallback = null }: { permission: Permission; module?: ModuleId; children: ReactNode; fallback?: ReactNode }) {
  const allowed = usePermission(permission);
  const m = useModuleEntitlement(module ?? 'dashboard');
  const writable = !module || m.state === null || m.state === 'available';
  return <>{allowed && writable ? children : fallback}</>;
}
