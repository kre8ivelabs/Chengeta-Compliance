import type { OrganisationRole } from './auth';

/** A person's membership of one organisation. Roles are enforced by the API. */
export interface OrganisationMember {
  id: string;
  organisationId: string;
  name: string;
  email: string;
  role: OrganisationRole;
  status: 'active' | 'invited' | 'deactivated';
  department?: string;
  invitedAt: string;
  lastActiveAt: string | null;
}
