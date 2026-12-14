import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { Organisation } from '@/types/organisation';
import { mockOrganisationService } from '@/services/mock/commercial.mock';

export interface OrganisationService {
  /** Organisations the signed-in user belongs to. Membership is enforced server-side. */
  listMine(): Promise<Organisation[]>;
}

export const organisationService: OrganisationService = isDemonstrationMode
  ? mockOrganisationService
  : { listMine: async () => (await apiClient.get<ApiResponse<Organisation[]>>('/organisations/mine')).data };
