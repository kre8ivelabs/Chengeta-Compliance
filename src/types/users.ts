import type { OrganisationRole } from './auth';

/** A person's membership of one organisation. Roles are enforced by the API. */
export interface OrganisationMember {
  id: string;
  organisationId: string;
  name: string;
  email: string;
  role: OrganisationRole;
  /** When set, the member's permissions come from this custom role instead of `role`. */
  customRole?: { id: string; name: string } | null;
  status: 'active' | 'invited' | 'deactivated';
  department?: string;
  invitedAt: string;
  lastActiveAt: string | null;
}
