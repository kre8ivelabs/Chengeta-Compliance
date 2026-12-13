import { FileWarning, IdCard, Landmark, Receipt, ScrollText, ShieldCheck, Wrench, type LucideIcon } from 'lucide-react';
import type { ComplianceCategory } from '@/types/compliance';

export const CATEGORY_ICON: Record<ComplianceCategory, LucideIcon> = {
  vehicle_licence: Landmark,
  road_user_charge: Receipt,
  insurance: ShieldCheck,
  roadworthiness: Wrench,
  permit: ScrollText,
  driver_licence: IdCard,
  documentation: FileWarning,
};
