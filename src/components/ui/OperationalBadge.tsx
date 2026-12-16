import { OPERATIONAL_STATUS_LABEL } from '@/constants/labels';
import type { OperationalStatus } from '@/types/compliance';
import { Badge, type BadgeTone } from './Badge';

const TONE: Record<OperationalStatus, BadgeTone> = {
  in_operation: 'brand',
  in_transit: 'brand',
  standby: 'outline',
  workshop: 'warning',
  off_road: 'neutral',
};

export function OperationalBadge({ status }: { status: OperationalStatus }) {
  return (
    <Badge tone={TONE[status]} dot>
      {OPERATIONAL_STATUS_LABEL[status]}
    </Badge>
  );
}
