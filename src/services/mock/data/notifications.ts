import type { AppNotification } from '@/types/notification';
import { ROUTES } from '@/constants/routes';

/** DEMONSTRATION DATA — sample notifications, timestamps relative to now. */
export function buildMockNotifications(now: Date = new Date()): AppNotification[] {
  const ago = (mins: number) => new Date(now.getTime() - mins * 60000).toISOString();
  return [
    { id: 'n1', category: 'compliance', severity: 'critical', read: false, createdAt: ago(18),
      title: 'Vehicle licence expired', message: 'HT-004 has an expired vehicle licence record.', link: ROUTES.zinara },
    { id: 'n2', category: 'insurance', severity: 'warning', read: false, createdAt: ago(55),
      title: 'Insurance policy expiring in 7 days', message: 'Comprehensive cover for BS-002 expires next week.', link: ROUTES.insurance },
    { id: 'n3', category: 'inspection', severity: 'warning', read: false, createdAt: ago(140),
      title: 'Roadworthiness inspection due', message: 'TR-006 requires an inspection booking before month end.', link: ROUTES.inspections },
    { id: 'n4', category: 'permit', severity: 'info', read: false, createdAt: ago(260),
      title: 'Cross-border permit renewal started', message: 'Renewal workflow opened for HT-011.', link: ROUTES.permits },
    { id: 'n5', category: 'document', severity: 'warning', read: true, createdAt: ago(600),
      title: 'Missing supporting document', message: 'A cover note has not been uploaded for LC-003.', link: ROUTES.documents },
    { id: 'n6', category: 'renewal', severity: 'success', read: true, createdAt: ago(1500),
      title: 'Renewal recorded', message: 'Vehicle licence renewal captured for PV-002.', link: ROUTES.renewals },
    { id: 'n7', category: 'user_activity', severity: 'info', read: true, createdAt: ago(2900),
      title: 'User invitation accepted', message: 'A new Finance Officer joined the organisation.', link: ROUTES.users },
    { id: 'n8', category: 'system', severity: 'info', read: true, createdAt: ago(4300),
      title: 'Scheduled maintenance', message: 'Planned platform maintenance on Sunday 02:00–03:00 CAT.' },
  ];
}
