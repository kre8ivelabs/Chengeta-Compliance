import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { ATTRIBUTION_STATUS_LABEL, type AttributionStatus } from '@/domain/fineAttribution';
import { FINE_DISPUTE_LABEL, FINE_PAYMENT_LABEL, type FineDisputeStatus, type FinePaymentStatus, type FineVerification } from '@/domain/fines';

export const PAYMENT_TONE: Record<FinePaymentStatus, BadgeTone> = {
  outstanding: 'danger',
  pending_payment: 'warning',
  payment_processing: 'brand',
  paid: 'success',
  failed: 'danger',
  cancelled: 'outline',
};
const DISPUTE_TONE: Record<FineDisputeStatus, BadgeTone> = { none: 'outline', open: 'warning', under_review: 'warning', upheld: 'success', rejected: 'danger', withdrawn: 'outline' };
export const VERIFICATION_LABEL: Record<FineVerification, string> = { unverified: 'Unverified', verified: 'Verified' };

export const PaymentBadge = ({ value }: { value: FinePaymentStatus }) => <Badge tone={PAYMENT_TONE[value]}>{FINE_PAYMENT_LABEL[value]}</Badge>;
export const DisputeBadge = ({ value }: { value: FineDisputeStatus }) => <Badge tone={DISPUTE_TONE[value]}>{FINE_DISPUTE_LABEL[value]}</Badge>;
export const VerificationBadge = ({ value }: { value: FineVerification }) => <Badge tone={value === 'verified' ? 'success' : 'warning'}>{VERIFICATION_LABEL[value]}</Badge>;

const ATTRIBUTION_TONE: Record<AttributionStatus, BadgeTone> = { matched: 'success', unassigned: 'outline', ambiguous: 'warning', unverified: 'warning', manual_review: 'brand' };
export const AttributionBadge = ({ value }: { value: AttributionStatus }) => <Badge tone={ATTRIBUTION_TONE[value]}>{ATTRIBUTION_STATUS_LABEL[value]}</Badge>;
