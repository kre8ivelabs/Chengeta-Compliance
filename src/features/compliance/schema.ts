import { z } from 'zod';
import type { ComplianceRecordView, RecordDetails, RecordUpdateInput } from '@/types/records';
import { addDays, toIsoDate } from '@/utils/dates';

const optionalText = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`);
const optionalAmount = z
  .string()
  .trim()
  .refine((v) => v === '' || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 1_000_000), 'Enter an amount such as 125.00.');

export const recordUpdateSchema = z
  .object({
    mode: z.enum(['renewal', 'correction']),
    reference: z.string().trim().min(2, 'Enter the certificate, disc or policy reference.').max(60, 'Use 60 characters or fewer.'),
    issuer: z.string().trim().min(2, 'Enter the issuing authority or provider.').max(120, 'Use 120 characters or fewer.'),
    issueDate: z.iso.date('Enter the issue date.'),
    expiryDate: z.iso.date('Enter the expiry date.'),
    verified: z.boolean(),
    insurer: optionalText(120),
    broker: optionalText(120),
    policyNumber: optionalText(60),
    coverType: optionalText(80),
    premium: optionalAmount,
    paymentStatus: z.enum(['', 'paid', 'outstanding', 'part_paid']),
    inspectionOutcome: z.enum(['', 'pass', 'fail', 'conditional']),
    testingStation: optionalText(120),
    permitType: optionalText(120),
    amount: optionalAmount,
    paymentReference: optionalText(60),
    currency: z.enum(['USD', 'ZWG']),
    permitCategoryId: z.string(),
  })
  .refine((v) => v.expiryDate > v.issueDate, { path: ['expiryDate'], message: 'The expiry date must be after the issue date.' });

export type RecordUpdateValues = z.infer<typeof recordUpdateSchema>;

const VALIDITY_DAYS: Partial<Record<ComplianceRecordView['category'], number>> = {
  roadworthiness: 182,
  road_user_charge: 120,
  medical_certificate: 730,
  defensive_driving: 730,
  driver_licence: 3650,
};

export function defaultNewRecordValues(category: ComplianceRecordView['category'], issuer: string, today = new Date()): RecordUpdateValues {
  return {
    mode: 'renewal',
    reference: '',
    issuer,
    issueDate: toIsoDate(today),
    expiryDate: toIsoDate(addDays(today, VALIDITY_DAYS[category] ?? 365)),
    verified: false,
    insurer: '',
    broker: '',
    policyNumber: '',
    coverType: '',
    premium: '',
    paymentStatus: '',
    inspectionOutcome: '',
    testingStation: '',
    permitType: '',
    amount: '',
    paymentReference: '',
    currency: 'USD',
    permitCategoryId: '',
  };
}

export function defaultRecordValues(record: ComplianceRecordView, mode: RecordUpdateValues['mode'], today = new Date()): RecordUpdateValues {
  const d = record.details;
  const base = {
    insurer: d.insurer ?? '',
    broker: d.broker ?? '',
    policyNumber: mode === 'renewal' ? '' : (d.policyNumber ?? ''),
    coverType: d.coverType ?? '',
    premium: mode === 'renewal' ? '' : d.premium != null ? String(d.premium) : '',
    paymentStatus: mode === 'renewal' ? ('' as const) : (d.paymentStatus ?? ''),
    inspectionOutcome: mode === 'renewal' ? ('' as const) : (d.inspectionOutcome ?? ''),
    testingStation: d.testingStation ?? '',
    permitType: d.permitType ?? '',
    amount: mode === 'renewal' ? '' : d.amount != null ? String(d.amount) : '',
    paymentReference: mode === 'renewal' ? '' : (d.paymentReference ?? ''),
    currency: d.currency ?? ('USD' as const),
    permitCategoryId: d.permitCategoryId ?? '',
  };
  if (mode === 'correction') {
    return { mode, reference: record.reference, issuer: record.issuer, issueDate: record.issueDate, expiryDate: record.expiryDate, verified: record.verification === 'verified', ...base };
  }
  // A renewal starts the new period from the later of today or the current expiry.
  const startIso = record.expiryDate > toIsoDate(today) ? record.expiryDate : toIsoDate(today);
  const start = new Date(`${startIso}T00:00:00`);
  return {
    mode,
    reference: '',
    issuer: record.issuer,
    issueDate: toIsoDate(today),
    expiryDate: toIsoDate(addDays(start, VALIDITY_DAYS[record.category] ?? 365)),
    verified: false,
    ...base,
  };
}

export function toRecordUpdateInput(v: RecordUpdateValues, category: ComplianceRecordView['category'], documentIds: string[]): RecordUpdateInput {
  const details: RecordDetails = {};
  const text = (s: string) => (s.trim() === '' ? undefined : s.trim());
  if (category === 'insurance') {
    details.insurer = text(v.insurer);
    details.broker = text(v.broker);
    details.policyNumber = text(v.policyNumber);
    details.coverType = text(v.coverType);
    if (v.premium) details.premium = Number(v.premium);
  }
  if (v.paymentStatus) details.paymentStatus = v.paymentStatus;
  if (category === 'roadworthiness') {
    if (v.inspectionOutcome) details.inspectionOutcome = v.inspectionOutcome;
    details.testingStation = text(v.testingStation);
  }
  if (category === 'permit') {
    details.permitType = text(v.permitType);
    details.permitCategoryId = text(v.permitCategoryId);
  }
  if (v.amount) details.amount = Number(v.amount);
  if (v.amount || v.premium) details.currency = v.currency;
  details.paymentReference = text(v.paymentReference);
  Object.keys(details).forEach((k) => details[k as keyof RecordDetails] === undefined && delete details[k as keyof RecordDetails]);
  return {
    mode: v.mode,
    reference: v.reference.trim(),
    issuer: v.issuer.trim(),
    issueDate: v.issueDate,
    expiryDate: v.expiryDate,
    verified: v.verified,
    details,
    documentIds,
  };
}
