import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationService } from '@/services/notificationService';
import type { AppNotification } from '@/types/notification';
import { useOrganisation } from '@/app/contexts/OrganisationContext';

/** Notifications belong to one organisation, so the key carries its id and nothing loads before one is chosen. */
export const notificationsKey = (orgId: string | undefined) => ['notifications', orgId ?? 'none'];

export function useNotifications() {
  const qc = useQueryClient();
  const orgId = useOrganisation().current?.id;
  const KEY = notificationsKey(orgId);
  const query = useQuery({ queryKey: KEY, queryFn: () => notificationService.list(), enabled: !!orgId });

  const setRead = (predicate: (n: AppNotification) => boolean) =>
    qc.setQueryData<AppNotification[]>(KEY, (old) => old?.map((n) => (predicate(n) ? { ...n, read: true } : n)));

  const markRead = useMutation({
    mutationFn: (ids: string[]) => notificationService.markRead(ids),
    onMutate: (ids) => setRead((n) => ids.includes(n.id)),
    onError: () => qc.invalidateQueries({ queryKey: KEY }),
  });
  const markAllRead = useMutation({
    mutationFn: () => notificationService.markAllRead(),
    onMutate: () => setRead(() => true),
    onError: () => qc.invalidateQueries({ queryKey: KEY }),
  });

  return { ...query, markRead, markAllRead };
}
