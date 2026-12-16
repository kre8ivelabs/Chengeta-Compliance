import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import { mockPlatformEnquiryService, mockPublicEnquiryService } from '@/services/mock/enquiries.mock';

/** Website enquiries: the public contact form and the Control Centre list. */
type Svc<T> = { [K in keyof T]: T[K] };
const data = async <T,>(p: Promise<ApiResponse<T>>): Promise<T> => (await p).data;

export type PublicEnquiryService = Svc<typeof mockPublicEnquiryService>;
const httpPublicEnquiryService: PublicEnquiryService = {
  submit: (input, idempotencyKey) => data(apiClient.post('/public/enquiries', input, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined)),
};

export type PlatformEnquiryService = Svc<typeof mockPlatformEnquiryService>;
const httpPlatformEnquiryService: PlatformEnquiryService = {
  list: (status) => data(apiClient.get(`/platform/enquiries${status ? `?status=${encodeURIComponent(status)}` : ''}`)),
  update: (id, status, note) => data(apiClient.post(`/platform/enquiries/${encodeURIComponent(id)}`, { status, note })),
};

export const publicEnquiryService = isDemonstrationMode ? mockPublicEnquiryService : httpPublicEnquiryService;
export const platformEnquiryService = isDemonstrationMode ? mockPlatformEnquiryService : httpPlatformEnquiryService;
