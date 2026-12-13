import { useAuth } from '@/app/contexts/AuthContext';
import { ROLE_PERMISSIONS, type Permission } from '@/constants/permissions';

/** UX-level permission check. Never a security boundary. */
export function usePermission(permission: Permission): boolean {
  const { user } = useAuth();
  return !!user && ROLE_PERMISSIONS[user.role].includes(permission);
}
