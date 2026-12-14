import { csvToObjects, parseCsv, toCsv } from './csv';
import { normaliseRegistration } from './tolls';
import { VEHICLE_TYPES, type OperationalStatus, type VehicleType } from '../types/compliance';
import { FUEL_TYPES, LICENCE_CLASSES, type FuelType, type LicenceClass, type NewDriverInput, type VehicleInput } from '../types/fleet';
import type { FleetImportRow, ImportColumnMapping, ImportKind, ImportRowStatus } from '../types/commercial';

/**
 * Vehicle and driver CSV imports. Every row is validated and checked for
 * duplicates (against existing records and earlier rows in the same file)
 * before anything is created. Used by onboarding and by the register pages.
 */

export const IMPORT_MAX_ROWS = 2000;

export const VEHICLE_COLUMNS = ['fleet_number', 'registration', 'make', 'model', 'year', 'vehicle_type', 'fuel_type', 'department', 'branch', 'chassis_number', 'operational_status'] as const;
export const VEHICLE_REQUIRED = ['fleet_number', 'registration', 'make', 'model', 'year', 'vehicle_type', 'department'] as const;
export const DRIVER_COLUMNS = ['employee_number', 'first_name', 'last_name', 'licence_number', 'licence_classes', 'licence_expiry', 'department', 'branch', 'phone', 'email', 'hire_date', 'defensive_driving_expiry', 'medical_certificate_expiry'] as const;
export const DRIVER_REQUIRED = ['employee_number', 'first_name', 'last_name', 'licence_number', 'licence_classes', 'licence_expiry', 'department', 'hire_date'] as const;

/** Template files with one illustrative row each (fictitious values). */
export function importTemplate(kind: ImportKind): string {
  if (kind === 'vehicles') {
    return toCsv([...VEHICLE_COLUMNS], [['FL-001', 'AEZ 1234', 'Isuzu', 'NPR 400', 2021, 'Light commercial vehicle', 'Diesel', 'Operations', 'Harare depot', '', 'in_operation']]);
  }
  return toCsv([...DRIVER_COLUMNS], [['EMP-001', 'Tendai', 'Example', '123456AB', '2;4', '2028-06-30', 'Operations', 'Harare depot', '+263 77 000 0000', '', '2022-01-10', '', '']]);
}

/**
 * Renames the customer's columns to the template's before validation.
 * mapping: template column → the header used in the customer's file.
 * Throws if a mapped column is not in the file or two template columns map to one header.
 */
export function applyColumnMapping(text: string, kind: ImportKind, mapping: ImportColumnMapping | null | undefined): string {
  if (!mapping || !Object.keys(mapping).length) return text;
  const allowed = new Set<string>(kind === 'vehicles' ? VEHICLE_COLUMNS : DRIVER_COLUMNS);
  const [head, ...body] = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!head) return text;
  const headers = head.map((h) => h.trim());
  const targetOf = new Map<number, string>();
  for (const [target, source] of Object.entries(mapping)) {
    if (!source) continue;
    if (!allowed.has(target)) throw new Error(`"${target}" is not a ${kind === 'vehicles' ? 'vehicle' : 'driver'} import column.`);
    const idx = headers.indexOf(source.trim());
    if (idx < 0) throw new Error(`The file has no column called "${source}".`);
    if (targetOf.has(idx)) throw new Error(`The column "${source}" is mapped to both ${targetOf.get(idx)} and ${target}.`);
    targetOf.set(idx, target);
  }
  const mappedTargets = new Set(targetOf.values());
  // A column that is not mapped keeps its name, unless that name is now taken by a mapped column.
  const outHeaders = headers.map((h, i) => targetOf.get(i) ?? (mappedTargets.has(h.toLowerCase().replace(/\s+/g, '_')) ? `unused_${i}` : h));
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [outHeaders, ...body].map((r) => r.map((v) => cell(v ?? '')).join(',')).join('\n');
}

/** Headers in the file as written, for the mapping screen. */
export function csvHeaders(text: string): string[] {
  return (parseCsv(text.replace(/^\uFEFF/, ''))[0] ?? []).map((h) => h.trim()).filter(Boolean);
}

/** Common spreadsheet headings for each import column (compared without case, spaces or punctuation). */
const HEADER_ALIASES: Record<string, string[]> = {
  fleet_number: ['fleetno', 'fleet', 'fleetnum', 'fleetid', 'unitnumber', 'unitno', 'assetnumber', 'assetno'],
  registration: ['reg', 'regno', 'registrationnumber', 'numberplate', 'plate', 'platenumber', 'vrn'],
  vehicle_type: ['type', 'vehicletype', 'category', 'class'],
  fuel_type: ['fuel'],
  department: ['dept', 'division'],
  branch: ['depot', 'site', 'location'],
  chassis_number: ['chassis', 'vin', 'chassisno', 'framenumber'],
  operational_status: ['status'],
  employee_number: ['employeeno', 'empno', 'staffno', 'staffnumber', 'payrollnumber'],
  first_name: ['firstname', 'forename', 'givenname'],
  last_name: ['surname', 'lastname', 'familyname'],
  licence_number: ['licenceno', 'licenseno', 'licensenumber', 'driverslicence'],
  licence_classes: ['classes', 'licenceclass', 'licenseclasses', 'licenseclass'],
  licence_expiry: ['licenceexpirydate', 'licenseexpiry', 'licenceexpires'],
  phone: ['mobile', 'cell', 'telephone', 'phonenumber'],
  email: ['emailaddress'],
  hire_date: ['startdate', 'datehired', 'employmentdate'],
};

/**
 * Suggests a mapping: exact names first, then known headings, then a header
 * that contains the column name. A header is suggested for at most one column.
 */
export function suggestMapping(headers: string[], kind: ImportKind): ImportColumnMapping {
  const cols = kind === 'vehicles' ? VEHICLE_COLUMNS : DRIVER_COLUMNS;
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const out: ImportColumnMapping = {};
  const used = new Set<string>();
  const pass = (match: (col: string, header: string) => boolean) => {
    for (const c of cols) {
      if (out[c]) continue;
      const h = headers.find((x) => !used.has(x) && match(c, x));
      if (h) {
        out[c] = h;
        used.add(h);
      }
    }
  };
  pass((c, h) => key(h) === key(c));
  pass((c, h) => (HEADER_ALIASES[c] ?? []).includes(key(h)));
  pass((c, h) => key(c).length >= 4 && key(h).includes(key(c)));
  return out;
}

/**
 * Chassis (VIN) check. Modern vehicles have a 17-character VIN without I, O or Q;
 * older and locally assembled vehicles may carry other frame numbers, so
 * 5–30 letters, digits or hyphens are accepted. Returns an error message or null.
 */
export function chassisProblem(raw: string): string | null {
  const v = raw.trim().toUpperCase();
  if (!v) return null;
  if (!/^[A-Z0-9-]{5,30}$/.test(v)) return 'chassis number must be 5–30 letters, digits or hyphens.';
  if (v.length === 17 && /[IOQ]/.test(v)) return 'a 17-character chassis number (VIN) cannot contain the letters I, O or Q.';
  return null;
}

const OPERATIONAL: OperationalStatus[] = ['in_operation', 'workshop', 'standby', 'off_road', 'in_transit'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => ISO.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
const norm = (s: string) => s.trim().toUpperCase();

export interface ParsedImport<T> {
  rows: FleetImportRow[];
  accepted: T[];
  counts: Record<ImportRowStatus, number>;
}

function finish<T>(rows: FleetImportRow[], accepted: T[]): ParsedImport<T> {
  const counts: Record<ImportRowStatus, number> = { valid: 0, duplicate: 0, invalid: 0 };
  rows.forEach((r) => counts[r.status]++);
  return { rows, accepted, counts };
}

/** Throws with a plain message when the file itself is unusable (missing columns, too many rows). */
function readFile(text: string, required: readonly string[]) {
  if (text.length > 2_000_000) throw new Error('The file is larger than 2 MB. Split it into smaller files.');
  const { headers, rows } = csvToObjects(text.replace(/^﻿/, ''));
  const normalised = headers.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const missing = required.filter((h) => !normalised.includes(h));
  if (missing.length) throw new Error(`The file is missing required columns: ${missing.join(', ')}. Download the template to see the expected columns.`);
  if (rows.length === 0) throw new Error('The file has no data rows.');
  if (rows.length > IMPORT_MAX_ROWS) throw new Error(`Import at most ${IMPORT_MAX_ROWS.toLocaleString()} rows at a time.`);
  const remapped = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim().toLowerCase().replace(/\s+/g, '_'), (v ?? '').trim()])));
  return remapped;
}

export function parseVehicleImport(
  text: string,
  existing: { fleetNumber: string; registration: string; chassisNumber?: string }[],
  opts: { enabledTypes?: readonly VehicleType[]; currentYear: number },
): ParsedImport<VehicleInput> {
  const rows = readFile(text, VEHICLE_REQUIRED);
  const fleetNumbers = new Set(existing.map((v) => norm(v.fleetNumber)));
  const registrations = new Set(existing.map((v) => normaliseRegistration(v.registration)));
  const chassis = new Set(existing.map((v) => norm(v.chassisNumber ?? '')).filter(Boolean));
  const seenFleet = new Set<string>();
  const seenReg = new Set<string>();
  const seenChassis = new Set<string>();
  const out: FleetImportRow[] = [];
  const accepted: VehicleInput[] = [];

  rows.forEach((r, i) => {
    const line = i + 2;
    const g = (k: string) => r[k] ?? '';
    const label = [g('fleet_number'), g('registration')].filter(Boolean).join(' · ') || `Row ${line}`;
    const messages: string[] = [];
    for (const k of VEHICLE_REQUIRED) if (!g(k)) messages.push(`${k.replace(/_/g, ' ')} is required.`);
    const year = Number(g('year'));
    if (g('year') && (!Number.isInteger(year) || year < 1950 || year > opts.currentYear + 1)) messages.push(`year must be between 1950 and ${opts.currentYear + 1}.`);
    const type = VEHICLE_TYPES.find((t) => t.toLowerCase() === g('vehicle_type').toLowerCase());
    if (g('vehicle_type') && !type) messages.push(`vehicle type "${g('vehicle_type')}" is not recognised. Use one of: ${VEHICLE_TYPES.join(', ')}.`);
    else if (type && opts.enabledTypes && !opts.enabledTypes.includes(type)) messages.push(`vehicle type "${type}" is not enabled for your organisation.`);
    const fuel = g('fuel_type') ? FUEL_TYPES.find((f) => f.toLowerCase() === g('fuel_type').toLowerCase()) : type === 'Trailer' ? 'Not applicable' : 'Diesel';
    if (!fuel) messages.push(`fuel type "${g('fuel_type')}" is not recognised.`);
    const op = (g('operational_status') || 'in_operation').toLowerCase().replace(/\s+/g, '_') as OperationalStatus;
    if (!OPERATIONAL.includes(op)) messages.push(`operational status "${g('operational_status')}" is not recognised.`);
    if (g('registration').length > 20 || g('fleet_number').length > 40) messages.push('fleet number or registration is too long.');
    if (g('registration') && !/^[A-Z0-9][A-Z0-9 -]{1,19}$/i.test(g('registration'))) messages.push('registration may contain only letters, digits, spaces and hyphens.');
    const chassisMsg = chassisProblem(g('chassis_number'));
    if (chassisMsg) messages.push(chassisMsg);
    const values = Object.fromEntries(VEHICLE_COLUMNS.map((c) => [c, g(c)]));
    if (messages.length) return out.push({ line, status: 'invalid', label, messages, values });

    const fleetKey = norm(g('fleet_number'));
    const regKey = normaliseRegistration(g('registration'));
    const chassisKey = norm(g('chassis_number'));
    const dup = (m: string) => out.push({ line, status: 'duplicate', label, messages: [m], values });
    if (seenFleet.has(fleetKey)) return dup('Repeats a fleet number earlier in this file.');
    if (seenReg.has(regKey)) return dup('Repeats a registration number earlier in this file.');
    if (chassisKey && seenChassis.has(chassisKey)) return dup('Repeats a chassis number earlier in this file.');
    seenFleet.add(fleetKey);
    seenReg.add(regKey);
    if (chassisKey) seenChassis.add(chassisKey);
    if (fleetNumbers.has(fleetKey)) return dup('A vehicle with this fleet number is already registered.');
    if (registrations.has(regKey)) return dup('A vehicle with this registration is already registered.');
    if (chassisKey && chassis.has(chassisKey)) return dup('A vehicle with this chassis number is already registered.');

    accepted.push({
      fleetNumber: g('fleet_number'),
      registration: g('registration').toUpperCase(),
      make: g('make'),
      model: g('model'),
      year,
      chassisNumber: g('chassis_number').toUpperCase(),
      type: type!,
      fuelType: fuel as FuelType,
      department: g('department'),
      branch: g('branch'),
      driverId: null,
      operationalStatus: op,
      notes: '',
    });
    out.push({ line, status: 'valid', label, messages: [], values });
  });
  return finish(out, accepted);
}

export function parseDriverImport(text: string, existing: { employeeNumber: string; licenceNumber: string }[], today: string): ParsedImport<NewDriverInput> {
  const rows = readFile(text, DRIVER_REQUIRED);
  const employees = new Set(existing.map((d) => norm(d.employeeNumber)));
  const licences = new Set(existing.map((d) => norm(d.licenceNumber)));
  const seenEmp = new Set<string>();
  const seenLic = new Set<string>();
  const out: FleetImportRow[] = [];
  const accepted: NewDriverInput[] = [];

  rows.forEach((r, i) => {
    const line = i + 2;
    const g = (k: string) => r[k] ?? '';
    const label = [g('employee_number'), `${g('first_name')} ${g('last_name')}`.trim()].filter(Boolean).join(' · ') || `Row ${line}`;
    const messages: string[] = [];
    for (const k of DRIVER_REQUIRED) if (!g(k)) messages.push(`${k.replace(/_/g, ' ')} is required.`);
    const classes = g('licence_classes').split(/[;,\s]+/).filter(Boolean);
    const bad = classes.filter((c) => !(LICENCE_CLASSES as readonly string[]).includes(c));
    if (g('licence_classes') && (bad.length || !classes.length)) messages.push(`licence classes must be from ${LICENCE_CLASSES.join(', ')}, separated by semicolons.`);
    for (const k of ['licence_expiry', 'hire_date', 'defensive_driving_expiry', 'medical_certificate_expiry']) {
      if (g(k) && !validDate(g(k))) messages.push(`${k.replace(/_/g, ' ')} must be a date in the format YYYY-MM-DD.`);
    }
    if (g('hire_date') && validDate(g('hire_date')) && g('hire_date') > today) messages.push('hire date cannot be in the future.');
    if (g('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g('email'))) messages.push('email is not a valid address.');
    if (g('licence_number') && !/^[A-Z0-9][A-Z0-9 /-]{3,39}$/i.test(g('licence_number'))) messages.push('licence number must be 4–40 letters, digits, spaces, / or -.');
    if (g('phone') && !/^\+?[0-9 ()-]{7,20}$/.test(g('phone'))) messages.push('phone must be 7–20 digits, optionally starting with +.');
    const values = Object.fromEntries(DRIVER_COLUMNS.map((c) => [c, g(c)]));
    if (messages.length) return out.push({ line, status: 'invalid', label, messages, values });

    const empKey = norm(g('employee_number'));
    const licKey = norm(g('licence_number'));
    if (seenEmp.has(empKey) || seenLic.has(licKey)) return out.push({ line, status: 'duplicate', label, messages: ['Repeats an employee or licence number earlier in this file.'], values });
    seenEmp.add(empKey);
    seenLic.add(licKey);
    if (employees.has(empKey)) return out.push({ line, status: 'duplicate', label, messages: ['A driver with this employee number is already in the directory.'], values });
    if (licences.has(licKey)) return out.push({ line, status: 'duplicate', label, messages: ['A driver with this licence number is already in the directory.'], values });

    accepted.push({
      employeeNumber: g('employee_number'),
      firstName: g('first_name'),
      lastName: g('last_name'),
      licenceNumber: g('licence_number'),
      licenceClasses: [...new Set(classes)] as LicenceClass[],
      licenceExpiry: g('licence_expiry'),
      defensiveDrivingExpiry: g('defensive_driving_expiry') || undefined,
      medicalCertificateExpiry: g('medical_certificate_expiry') || undefined,
      department: g('department'),
      branch: g('branch'),
      phone: g('phone'),
      email: g('email'),
      hireDate: g('hire_date'),
      status: 'active',
      notes: '',
    });
    out.push({ line, status: 'valid', label, messages: [], values });
  });
  return finish(out, accepted);
}

/** CSV of the rows that were not imported, with the reason, for correction and re-import. */
export function failedRowsCsv(kind: ImportKind, rows: FleetImportRow[]): string {
  const cols = [...(kind === 'vehicles' ? VEHICLE_COLUMNS : DRIVER_COLUMNS)];
  const failed = rows.filter((r) => r.status !== 'valid');
  return toCsv(['line', 'status', 'reasons', ...cols], failed.map((r) => [r.line, r.status, r.messages.join(' '), ...cols.map((c) => r.values?.[c] ?? '')]));
}
