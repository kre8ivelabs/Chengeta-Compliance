import { z } from 'zod';
import { LICENCE_CLASSES, type DriverInput, type DriverSummary, type NewDriverInput } from '@/types/fleet';

const optionalDate = z.union([z.literal(''), z.iso.date('Enter a valid date.')]);

export const driverSchema = z.object({
  firstName: z.string().trim().min(1, 'Enter the first name.').max(40, 'Use 40 characters or fewer.'),
  lastName: z.string().trim().min(1, 'Enter the surname.').max(40, 'Use 40 characters or fewer.'),
  employeeNumber: z
    .string()
    .trim()
    .min(2, 'Enter the employee number.')
    .max(20, 'Use 20 characters or fewer.')
    .regex(/^[A-Za-z0-9-/]+$/, 'Use letters, numbers, hyphens or slashes.'),
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\+?[0-9 ()-]{9,18}$/.test(v), 'Enter a phone number such as +263 77 123 4567.'),
  email: z.union([z.literal(''), z.email('Enter a valid email address.')]),
  licenceNumber: z.string().trim().min(4, 'Enter the driving licence number.').max(20, 'Use 20 characters or fewer.'),
  licenceClasses: z.array(z.enum(LICENCE_CLASSES)).min(1, 'Choose at least one licence class.'),
  department: z.string().trim().min(2, 'Enter the department.').max(60, 'Use 60 characters or fewer.'),
  branch: z.string().trim().min(2, 'Enter the branch or depot.').max(60, 'Use 60 characters or fewer.'),
  status: z.enum(['active', 'on_leave', 'suspended', 'inactive']),
  hireDate: optionalDate,
  notes: z.string().trim().max(1000, 'Use 1,000 characters or fewer.'),
  // Captured on creation only. Later changes go through the compliance record.
  licenceExpiry: optionalDate,
  defensiveDrivingExpiry: optionalDate,
  medicalCertificateExpiry: optionalDate,
});

/** New drivers must supply a licence expiry. */
export const newDriverSchema = driverSchema.refine((v) => v.licenceExpiry !== '', { path: ['licenceExpiry'], message: 'Enter the licence expiry date.' });

export type DriverFormValues = z.infer<typeof driverSchema>;
export const DRIVER_FORM_FIELDS = Object.keys(driverSchema.shape);

export function driverDefaults(d?: DriverSummary): DriverFormValues {
  return {
    firstName: d?.firstName ?? '',
    lastName: d?.lastName ?? '',
    employeeNumber: d?.employeeNumber ?? '',
    phone: d?.phone ?? '',
    email: d?.email ?? '',
    licenceNumber: d?.licenceNumber ?? '',
    licenceClasses: d?.licenceClasses ?? ['4'],
    department: d?.department ?? '',
    branch: d?.branch ?? '',
    status: d?.status ?? 'active',
    hireDate: d?.hireDate ?? '',
    notes: d?.notes ?? '',
    licenceExpiry: '',
    defensiveDrivingExpiry: '',
    medicalCertificateExpiry: '',
  };
}

export function toDriverInput(v: DriverFormValues): DriverInput {
  return {
    firstName: v.firstName,
    lastName: v.lastName,
    employeeNumber: v.employeeNumber.toUpperCase(),
    phone: v.phone,
    email: v.email,
    licenceNumber: v.licenceNumber.toUpperCase(),
    licenceClasses: [...v.licenceClasses].sort(),
    department: v.department,
    branch: v.branch,
    status: v.status,
    hireDate: v.hireDate,
    notes: v.notes,
  };
}

export function toNewDriverInput(v: DriverFormValues): NewDriverInput {
  return {
    ...toDriverInput(v),
    licenceExpiry: v.licenceExpiry,
    defensiveDrivingExpiry: v.defensiveDrivingExpiry || undefined,
    medicalCertificateExpiry: v.medicalCertificateExpiry || undefined,
  };
}
