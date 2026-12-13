import type { BadgeTone } from '@/components/ui/Badge';
import type { DriverStatus } from '@/types/fleet';

export const DRIVER_STATUS_TONE: Record<DriverStatus, BadgeTone> = { active: 'brand', on_leave: 'outline', suspended: 'danger', inactive: 'neutral' };
