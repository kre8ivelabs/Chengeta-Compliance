/**
 * DEMONSTRATION CHENGETA staff accounts, one per platform role. Signing in
 * as platform.<role>@… in demonstration mode picks the matching role.
 */
import type { PlatformStaffRole } from '@/domain/platformPermissions';

export interface MockStaff {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: PlatformStaffRole;
  status: 'invited' | 'active' | 'deactivated';
}

export const MOCK_STAFF: MockStaff[] = [
  { id: 'stf-admin', firstName: 'Admin', lastName: 'User', email: 'platform.admin@chengeta.example', role: 'super_admin', status: 'active' },
  { id: 'stf-operations', firstName: 'Operations', lastName: 'User', email: 'platform.operations@chengeta.example', role: 'operations_admin', status: 'active' },
  { id: 'stf-finance', firstName: 'Finance', lastName: 'User', email: 'platform.finance@chengeta.example', role: 'finance_admin', status: 'active' },
  { id: 'stf-support', firstName: 'Support', lastName: 'User', email: 'platform.support@chengeta.example', role: 'support_officer', status: 'active' },
  { id: 'stf-auditor', firstName: 'Auditor', lastName: 'User', email: 'platform.auditor@chengeta.example', role: 'auditor', status: 'active' },
];

/** Demonstration sign-in: platform.<word>@… → role. Anything else is a super administrator. */
export const DEMO_PLATFORM_ROLE_BY_WORD: Record<string, PlatformStaffRole> = {
  operations: 'operations_admin',
  finance: 'finance_admin',
  support: 'support_officer',
  auditor: 'auditor',
};
