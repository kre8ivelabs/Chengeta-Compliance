import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createDb, type Db } from '../src/db.ts';
import { loadEnv, type Env } from '../src/env.ts';
import { hashPassword } from '../src/security.ts';
import type { OrganisationRole } from '../../src/types/auth.ts';
import type { PlatformStaffRole } from '../../src/domain/platformPermissions.ts';
import { ALL_MODULES } from '../../src/domain/entitlements.ts';

export const PASSWORD = 'integration-test-password';
export const WEB = 'http://localhost:5173';

export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.DATABASE_URL!,
    WEB_ORIGIN: WEB,
    DOWNLOAD_SIGNING_SECRET: 'test-signing-secret-0123456789abcdef0123',
    STORAGE_DIR: mkdtempSync(join(tmpdir(), 'chengeta-docs-')),
    LOGIN_MAX_ATTEMPTS: '3',
    LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
    RATE_LIMIT_PER_MINUTE: '100000',
    REGISTRATION_RATE_LIMIT_PER_HOUR: '1000',
    EMAIL_LINKS_IN_RESPONSE: 'true',
    ...overrides,
  });
}

let hash: string | null = null;

export interface Fixture {
  orgId: string;
  users: Record<OrganisationRole, string>;
  vehicleId: string;
  driverId: string;
  recordId: string;
}

/** Creates an organisation with one user per role, one vehicle, one driver and one record. */
export async function createOrg(db: Db, opts: { maxVehicles?: number | null; maxUsers?: number | null; modules?: string[] } = {}): Promise<Fixture> {
  hash ??= await hashPassword(PASSWORD);
  const tag = randomUUID().slice(0, 8);
  const org = await db.organisation.create({ data: { name: `Org ${tag}`, shortName: tag } });
  const plan = await db.plan.create({ data: { code: `plan-${tag}`, name: `Plan ${tag}`, maxVehicles: opts.maxVehicles ?? null, maxUsers: opts.maxUsers ?? null, features: opts.modules ?? [...ALL_MODULES] } });
  await db.subscription.create({ data: { organisationId: org.id, planId: plan.id, status: 'active' } });
  const roles: OrganisationRole[] = ['organisation_admin', 'compliance_manager', 'fleet_manager', 'finance_officer', 'operations_manager', 'auditor'];
  const users = {} as Record<OrganisationRole, string>;
  for (const role of roles) {
    const email = `${role}.${tag}@test.example`;
    const u = await db.user.create({ data: { email, firstName: role, lastName: tag, passwordHash: hash, emailVerifiedAt: new Date() } });
    await db.membership.create({ data: { userId: u.id, organisationId: org.id, role } });
    users[role] = email;
  }
  const driver = await db.driver.create({ data: { organisationId: org.id, firstName: 'D', lastName: tag, employeeNumber: `E-${tag}`, licenceNumber: `L-${tag}`, licenceClasses: ['4'], department: 'Ops', hireDate: '2020-01-01' } });
  const vehicle = await db.vehicle.create({ data: { organisationId: org.id, fleetNumber: `F-${tag}`, registration: `R${tag}`.toUpperCase(), make: 'Isuzu', model: 'NPR', year: 2020, type: 'Truck', fuelType: 'Diesel', department: 'Ops' } });
  const record = await db.complianceRecord.create({ data: { organisationId: org.id, vehicleId: vehicle.id, category: 'vehicle_licence', reference: 'LIC-1', issuer: 'ZINARA', issueDate: '2026-01-01', expiryDate: '2027-06-30' } });
  return { orgId: org.id, users, vehicleId: vehicle.id, driverId: driver.id, recordId: record.id };
}

export async function createPlatformAdmin(db: Db, role: PlatformStaffRole = 'super_admin'): Promise<string> {
  hash ??= await hashPassword(PASSWORD);
  const email = `platform.${role}.${randomUUID().slice(0, 8)}@chengeta.example`;
  await db.user.create({ data: { email, firstName: 'Staff', lastName: role, passwordHash: hash, platformAdmin: true, platformRole: role, emailVerifiedAt: new Date() } });
  return email;
}

export function setup(envOverrides: Record<string, string> = {}) {
  const env = testEnv(envOverrides);
  const db = createDb(env.DATABASE_URL);
  const app = createApp({ db, env, log: () => {} });
  return { env, db, app };
}

/** A signed-in client that sends the headers the web app sends. */
export async function signIn(app: ReturnType<typeof createApp>, email: string, orgId?: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  const h = (r: request.Test) => {
    r.set('X-Requested-With', 'chengeta-web').set('Origin', WEB);
    if (orgId) r.set('X-Organisation-Id', orgId);
    return r;
  };
  return {
    agent,
    get: (p: string) => h(agent.get(`/api/v1${p}`)),
    post: (p: string, body?: object) => h(agent.post(`/api/v1${p}`)).send(body ?? {}),
    put: (p: string, body?: object) => h(agent.put(`/api/v1${p}`)).send(body ?? {}),
    patch: (p: string, body?: object) => h(agent.patch(`/api/v1${p}`)).send(body ?? {}),
    del: (p: string, body?: object) => h(agent.delete(`/api/v1${p}`)).send(body ?? {}),
    upload: (p: string) => h(agent.post(`/api/v1${p}`)),
    withOrg: (other: string) => ({ get: (p: string) => agent.get(`/api/v1${p}`).set('X-Organisation-Id', other) }),
  };
}

export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

export const vehicleBody = (n: string) => ({ fleetNumber: `N-${n}`, registration: `NEW${n}`, make: 'Toyota', model: 'Hilux', year: 2022, type: 'Light commercial vehicle', fuelType: 'Diesel', department: 'Ops' });

/** A complete public registration body with unique names. */
export function registration(tag = randomUUID().slice(0, 8), over: { email?: string; name?: string; regNo?: string; plan?: string } = {}) {
  return {
    organisation: {
      legalName: over.name ?? `Registered Fleet ${tag} (Private) Limited`,
      tradingName: '',
      shortName: 'RF',
      registrationNumber: over.regNo ?? `REG/${tag}`,
      taxNumber: '',
      industry: 'Transport & logistics',
      address: '1 Test Road',
      city: 'Harare',
      country: 'Zimbabwe',
      phone: '',
      email: `office.${tag}@test.example`,
      fleetSize: 'small',
      departments: ['Operations'],
      branches: ['Harare'],
    },
    administrator: { firstName: 'Ada', lastName: `Admin ${tag}`, email: over.email ?? `admin.${tag}@test.example`, jobTitle: '', password: PASSWORD },
    planCode: over.plan ?? 'starter',
  };
}

