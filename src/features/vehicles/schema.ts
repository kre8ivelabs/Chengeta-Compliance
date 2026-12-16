import { z } from 'zod';
import { VEHICLE_TYPES } from '@/types/compliance';
import { FUEL_TYPES, type VehicleInput, type VehicleSummary } from '@/types/fleet';

const currentYear = new Date().getFullYear();

export const vehicleSchema = z.object({
  fleetNumber: z
    .string()
    .trim()
    .min(2, 'Enter the internal fleet number.')
    .max(20, 'Use 20 characters or fewer.')
    .regex(/^[A-Za-z0-9-/ ]+$/, 'Use letters, numbers, spaces, hyphens or slashes.'),
  registration: z
    .string()
    .trim()
    .min(4, 'Enter the registration number shown on the vehicle.')
    .max(12, 'Use 12 characters or fewer.')
    .regex(/^[A-Za-z0-9 ]+$/, 'Use letters, numbers and spaces only.'),
  make: z.string().trim().min(2, 'Enter the make.').max(40, 'Use 40 characters or fewer.'),
  model: z.string().trim().min(1, 'Enter the model.').max(60, 'Use 60 characters or fewer.'),
  year: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Enter a four-digit year.')
    .refine((v) => Number(v) >= 1980 && Number(v) <= currentYear + 1, `Enter a year between 1980 and ${currentYear + 1}.`),
  chassisNumber: z
    .string()
    .trim()
    .max(25, 'Use 25 characters or fewer.')
    .refine((v) => v === '' || /^[A-Za-z0-9]{6,25}$/.test(v), 'Use 6 to 25 letters and numbers, without spaces.'),
  type: z.enum(VEHICLE_TYPES, { error: 'Choose a vehicle category.' }),
  fuelType: z.enum(FUEL_TYPES, { error: 'Choose a fuel type.' }),
  department: z.string().trim().min(2, 'Enter the department.').max(60, 'Use 60 characters or fewer.'),
  branch: z.string().trim().min(2, 'Enter the branch or depot.').max(60, 'Use 60 characters or fewer.'),
  driverId: z.string(),
  operationalStatus: z.enum(['in_operation', 'in_transit', 'standby', 'workshop', 'off_road']),
  notes: z.string().trim().max(1000, 'Use 1,000 characters or fewer.'),
});

export type VehicleFormValues = z.infer<typeof vehicleSchema>;
export const VEHICLE_FORM_FIELDS = Object.keys(vehicleSchema.shape);

export function vehicleDefaults(v?: VehicleSummary): VehicleFormValues {
  return {
    fleetNumber: v?.fleetNumber ?? '',
    registration: v?.registration ?? '',
    make: v?.make ?? '',
    model: v?.model ?? '',
    year: v ? String(v.year) : '',
    chassisNumber: v?.chassisNumber ?? '',
    type: v?.type ?? ('' as VehicleFormValues['type']),
    fuelType: v?.fuelType ?? 'Diesel',
    department: v?.department ?? '',
    branch: v?.branch ?? '',
    driverId: v?.driverId ?? '',
    operationalStatus: v?.operationalStatus ?? 'in_operation',
    notes: v?.notes ?? '',
  };
}

export function toVehicleInput(v: VehicleFormValues): VehicleInput {
  return {
    ...v,
    fleetNumber: v.fleetNumber.toUpperCase(),
    registration: v.registration.toUpperCase().replace(/\s+/g, ' '),
    chassisNumber: v.chassisNumber.toUpperCase(),
    year: Number(v.year),
    driverId: v.driverId || null,
  };
}
