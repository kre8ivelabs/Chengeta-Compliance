import { BadgeCheck, CreditCard, FileWarning, HeartPulse, IdCard, Landmark, Receipt, ScrollText, ShieldCheck, Wrench, type LucideIcon } from 'lucide-react';
import type { ComplianceCategory } from '@/types/compliance';

export const CATEGORY_ICON: Record<ComplianceCategory, LucideIcon> = {
  vehicle_licence: Landmark,
  road_user_charge: Receipt,
  toll_card: CreditCard,
  insurance: ShieldCheck,
  roadworthiness: Wrench,
  permit: ScrollText,
  driver_licence: IdCard,
  defensive_driving: BadgeCheck,
  medical_certificate: HeartPulse,
  documentation: FileWarning,
};
