import { Compass } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ButtonLink } from '@/components/ui/ButtonLink';

export default function NotFoundPage() {
  return (
    <Card className="mt-8">
      <EmptyState
        className="py-16"
        icon={<Compass className="h-5 w-5" />}
        title="Page not found"
        description="The page you requested does not exist or has moved."
        action={<ButtonLink to={ROUTES.dashboard}>Go to dashboard</ButtonLink>}
      />
    </Card>
  );
}
