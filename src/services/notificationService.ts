import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { AppNotification } from '@/types/notification';
import { buildMockNotifications } from '@/services/mock/data/notifications';
import { mockDelay } from '@/services/mock/delay';

export interface NotificationService {
  list(): Promise<AppNotification[]>;
  markRead(ids: string[]): Promise<void>;
  markAllRead(): Promise<void>;
}

let mockStore: AppNotification[] | null = null;
const store = () => (mockStore ??= buildMockNotifications());

const mockNotificationService: NotificationService = {
  list: () => mockDelay(store().map((n) => ({ ...n })), 200),
  async markRead(ids) {
    mockStore = store().map((n) => (ids.includes(n.id) ? { ...n, read: true } : n));
    await mockDelay(null, 80);
  },
  async markAllRead() {
    mockStore = store().map((n) => ({ ...n, read: true }));
    await mockDelay(null, 80);
  },
};

const httpNotificationService: NotificationService = {
  list: async () => (await apiClient.get<ApiResponse<AppNotification[]>>('/notifications')).data,
  markRead: async (ids) => {
    await apiClient.post('/notifications/read', { ids });
  },
  markAllRead: async () => {
    await apiClient.post('/notifications/read-all');
  },
};

export const notificationService = isDemonstrationMode ? mockNotificationService : httpNotificationService;
