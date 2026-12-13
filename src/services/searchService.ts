import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { SearchResult } from '@/types/search';
import { searchMockRecords } from '@/services/mock/search.mock';
import { mockDelay } from '@/services/mock/delay';

export interface SearchService {
  search(organisationId: string, query: string, signal?: AbortSignal): Promise<SearchResult[]>;
}

export const searchService: SearchService = isDemonstrationMode
  ? { search: (orgId, q) => mockDelay(searchMockRecords(orgId, q), 150) }
  : {
      search: async (_orgId, q, signal) =>
        (await apiClient.get<ApiResponse<SearchResult[]>>('/search', { query: { q }, signal })).data,
    };
