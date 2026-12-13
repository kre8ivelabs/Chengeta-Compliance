import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { Organisation } from '@/types/organisation';
import { MOCK_ORGANISATIONS } from '@/services/mock/data/organisations';
import { mockDelay } from '@/services/mock/delay';

export interface OrganisationService {
  /** Organisations the signed-in user belongs to. Membership is enforced server-side. */
  listMine(): Promise<Organisation[]>;
}

export const organisationService: OrganisationService = isDemonstrationMode
  ? { listMine: () => mockDelay(MOCK_ORGANISATIONS, 150) }
  : { listMine: async () => (await apiClient.get<ApiResponse<Organisation[]>>('/organisations/mine')).data };
