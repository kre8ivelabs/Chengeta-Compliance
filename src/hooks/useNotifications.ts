import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationService } from '@/services/notificationService';
import type { AppNotification } from '@/types/notification';

const KEY = ['notifications'];

export function useNotifications() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => notificationService.list() });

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
