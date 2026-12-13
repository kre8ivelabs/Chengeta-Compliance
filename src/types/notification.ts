export type NotificationCategory =
  | 'compliance'
  | 'renewal'
  | 'document'
  | 'insurance'
  | 'inspection'
  | 'permit'
  | 'system'
  | 'user_activity';

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  severity: 'info' | 'warning' | 'critical' | 'success';
  /** In-app route to the related record. */
  link?: string;
}
