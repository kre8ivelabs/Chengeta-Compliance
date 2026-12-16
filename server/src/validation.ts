import { z } from 'zod';
import { VEHICLE_TYPES, CURRENCIES, VEHICLE_CATEGORIES, DRIVER_CATEGORIES } from '../../src/types/compliance.ts';
import { FUEL_TYPES, LICENCE_CLASSES } from '../../src/types/fleet.ts';
import { invalid } from './errors.ts';

/** Parses a request body, turning zod issues into the { details } shape the web forms show per field. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const details: Record<string, string[]> = {};
  for (const issue of r.error.issues) {
    const key = issue.path.join('.') || '_';
    (details[key] ??= []).push(issue.message);
  }
  throw invalid('Check the highlighted fields.', details);
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.');
const text = (max: number) => z.string().trim().max(max);
const required = (max: number, label = 'This field') => z.string().trim().min(1, `${label} is required.`).max(max);
export const uuid = z.uuid();

export const operationalStatus = z.enum(['in_operation', 'workshop', 'standby', 'off_road', 'in_transit']);

export const vehicleInput = z.object({
  fleetNumber: required(40, 'Fleet number'),
  registration: required(20, 'Registration').transform((s) => s.toUpperCase()),
  make: required(60, 'Make'),
  model: required(60, 'Model'),
  year: z.coerce.number().int().min(1950).max(new Date().getFullYear() + 1),
  chassisNumber: text(40).default(''),
  type: z.enum(VEHICLE_TYPES),
  fuelType: z.enum(FUEL_TYPES),
  department: required(80, 'Department'),
  branch: text(80).default(''),
  driverId: uuid.nullable().default(null),
  operationalStatus: operationalStatus.default('in_operation'),
  notes: text(2000).default(''),
});

export const driverInput = z.object({
  firstName: required(60, 'First name'),
  lastName: required(60, 'Last name'),
  employeeNumber: required(40, 'Employee number'),
  phone: text(30).default(''),
  email: z.union([z.literal(''), z.email()]).default(''),
  licenceNumber: required(40, 'Licence number'),
  licenceClasses: z.array(z.enum(LICENCE_CLASSES)).min(1, 'Choose at least one licence class.'),
  department: required(80, 'Department'),
  branch: text(80).default(''),
  status: z.enum(['active', 'on_leave', 'suspended', 'inactive']).default('active'),
  hireDate: isoDate,
  notes: text(2000).default(''),
});

export const newDriverInput = driverInput.extend({
  licenceExpiry: isoDate,
  defensiveDrivingExpiry: isoDate.optional(),
  medicalCertificateExpiry: isoDate.optional(),
});

const recordDetails = z
  .object({
    insurer: text(120),
    broker: text(120),
    policyNumber: text(60),
    coverType: text(60),
    premium: z.number().nonnegative(),
    paymentStatus: z.enum(['paid', 'outstanding', 'part_paid']),
    inspectionOutcome: z.enum(['pass', 'fail', 'conditional']),
    testingStation: text(120),
    permitType: text(120),
    permitCategoryId: text(60),
    amount: z.number().nonnegative(),
    paymentReference: text(80),
    currency: z.enum(CURRENCIES),
  })
  .partial()
  .strict();

const recordFields = z.object({
  reference: required(80, 'Reference'),
  issuer: text(120).default(''),
  issueDate: isoDate,
  expiryDate: isoDate,
  verified: z.boolean().default(false),
  details: recordDetails.default({}),
  documentIds: z.array(uuid).max(20).default([]),
});

const datesInOrder = (v: { issueDate: string; expiryDate: string }) => v.expiryDate > v.issueDate;
const datesMessage = { message: 'The expiry date must be after the issue date.', path: ['expiryDate'] };

export const recordUpdateInput = recordFields.extend({ mode: z.enum(['renewal', 'correction']) }).refine(datesInOrder, datesMessage);

export const recordCreateInput = recordFields
  .extend({
    category: z.enum([...VEHICLE_CATEGORIES, ...DRIVER_CATEGORIES]),
    vehicleId: uuid.nullable(),
    driverId: uuid.nullable(),
  })
  .refine(datesInOrder, datesMessage)
  .refine((v) => (v.vehicleId === null) !== (v.driverId === null), { message: 'A record belongs to one vehicle or one driver.', path: ['vehicleId'] })
  .refine((v) => (v.vehicleId ? (VEHICLE_CATEGORIES as readonly string[]).includes(v.category) : (DRIVER_CATEGORIES as readonly string[]).includes(v.category)), {
    message: 'This requirement does not apply to that subject.',
    path: ['category'],
  });

export const reviewDecision = z
  .object({ decision: z.enum(['verified', 'rejected']), reason: text(500).optional() })
  .refine((v) => v.decision === 'verified' || !!v.reason, { message: 'Give a reason for rejecting.', path: ['reason'] });

export const documentCategory = z.enum([
  'licence_disc',
  'insurance_cover_note',
  'insurance_policy',
  'inspection_certificate',
  'permit',
  'payment_receipt',
  'driver_licence',
  'driver_certificate',
  'vehicle_record',
  'other',
]);

export { isoDate };
