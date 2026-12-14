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
export async function createOrg(db: Db, opts: { maxVehicles?: number | null } = {}): Promise<Fixture> {
  hash ??= await hashPassword(PASSWORD);
  const tag = randomUUID().slice(0, 8);
  const org = await db.organisation.create({ data: { name: `Org ${tag}`, shortName: tag } });
  const plan = await db.plan.create({ data: { code: `plan-${tag}`, name: `Plan ${tag}`, maxVehicles: opts.maxVehicles ?? null, features: [] } });
  await db.subscription.create({ data: { organisationId: org.id, planId: plan.id, status: 'active' } });
  const roles: OrganisationRole[] = ['organisation_admin', 'compliance_manager', 'fleet_manager', 'finance_officer', 'operations_manager', 'auditor'];
  const users = {} as Record<OrganisationRole, string>;
  for (const role of roles) {
    const email = `${role}.${tag}@test.example`;
    const u = await db.user.create({ data: { email, firstName: role, lastName: tag, passwordHash: hash } });
    await db.membership.create({ data: { userId: u.id, organisationId: org.id, role } });
    users[role] = email;
  }
  const driver = await db.driver.create({ data: { organisationId: org.id, firstName: 'D', lastName: tag, employeeNumber: `E-${tag}`, licenceNumber: `L-${tag}`, licenceClasses: ['4'], department: 'Ops', hireDate: '2020-01-01' } });
  const vehicle = await db.vehicle.create({ data: { organisationId: org.id, fleetNumber: `F-${tag}`, registration: `R${tag}`.toUpperCase(), make: 'Isuzu', model: 'NPR', year: 2020, type: 'Truck', fuelType: 'Diesel', department: 'Ops' } });
  const record = await db.complianceRecord.create({ data: { organisationId: org.id, vehicleId: vehicle.id, category: 'vehicle_licence', reference: 'LIC-1', issuer: 'ZINARA', issueDate: '2026-01-01', expiryDate: '2027-06-30' } });
  return { orgId: org.id, users, vehicleId: vehicle.id, driverId: driver.id, recordId: record.id };
}

export async function createPlatformAdmin(db: Db): Promise<string> {
  hash ??= await hashPassword(PASSWORD);
  const email = `platform.${randomUUID().slice(0, 8)}@chengeta.example`;
  await db.user.create({ data: { email, firstName: 'Support', lastName: 'Staff', passwordHash: hash, platformAdmin: true } });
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
