import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { NotificationList } from '@/components/navigation/NotificationList';

export default function NotificationsPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Notifications" description="Full history of compliance alerts, renewals, documents and system messages." />
      <Card className="flex min-h-[480px] flex-col overflow-hidden">
        <NotificationList />
      </Card>
    </div>
  );
}
