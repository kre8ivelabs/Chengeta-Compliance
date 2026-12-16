import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { TrialPolicy } from '@/domain/trial';
import { mockPlatformTrialService, mockPublicService, mockTrialService } from '@/services/mock/trial.mock';

/**
 * Public plan catalogue, the organisation's trial status and Control Centre
 * trial management. The demonstration implementations define the contract.
 */
type Svc<T> = { [K in keyof T]: T[K] };
const data = async <T,>(p: Promise<ApiResponse<T>>): Promise<T> => (await p).data;

export type PublicService = Svc<typeof mockPublicService>;
const httpPublicService: PublicService = {
  plans: () => data(apiClient.get('/public/plans')),
};

export type TrialService = Svc<typeof mockTrialService>;
const httpTrialService: TrialService = {
  status: () => data(apiClient.get('/trial')),
};

export type PlatformTrialService = Svc<typeof mockPlatformTrialService>;
const httpPlatformTrialService: PlatformTrialService = {
  overview: () => data(apiClient.get('/platform/trials')),
  review: (id, decision, reason) => data(apiClient.post(`/platform/trials/${encodeURIComponent(id)}/review`, { decision, reason })),
  end: (id, reason) => data(apiClient.post(`/platform/trials/${encodeURIComponent(id)}/end`, { reason })),
  extend: async (id, days, reason) => {
    await apiClient.post(`/platform/organisations/${encodeURIComponent(id)}/subscription`, { action: 'extend_trial', days, reason });
    return data(apiClient.get('/platform/trials'));
  },
  convert: (id, billingPeriod, reason) => data(apiClient.post(`/platform/trials/${encodeURIComponent(id)}/convert`, { billingPeriod, reason })),
  setPolicy: (policy: TrialPolicy, reason: string) => data(apiClient.put('/platform/trials/policy', { ...policy, reason })),
};

export const publicService = isDemonstrationMode ? mockPublicService : httpPublicService;
export const trialService = isDemonstrationMode ? mockTrialService : httpTrialService;
export const platformTrialService = isDemonstrationMode ? mockPlatformTrialService : httpPlatformTrialService;
