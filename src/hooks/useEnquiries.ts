import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { platformEnquiryService, publicEnquiryService } from '@/services/enquiryService';
import type { EnquiryInput, EnquiryStatus } from '@/types/commercial';

export function useSubmitEnquiry() {
  return useMutation({ mutationFn: (a: { input: EnquiryInput; key: string }) => publicEnquiryService.submit(a.input, a.key) });
}

export function usePlatformEnquiries(status?: EnquiryStatus) {
  return useQuery({ queryKey: ['platform', 'enquiries', status ?? 'all'], queryFn: () => platformEnquiryService.list(status) });
}

export function useUpdateEnquiry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id: string; status: EnquiryStatus; note: string }) => platformEnquiryService.update(a.id, a.status, a.note),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}
