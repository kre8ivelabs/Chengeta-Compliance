import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createDb, type Db } from '../src/db.ts';
import { loadEnv, type Env } from '../src/env.ts';
import { hashPassword } from '../src/security.ts';
import { encryptMfaSecret } from '../src/secrets.ts';
import { stepAt, totpAt } from '../src/auth/totp.ts';
import type { OrganisationRole } from '../../src/types/auth.ts';
import type { PlatformStaffRole } from '../../src/domain/platformPermissions.ts';
import { ALL_MODULES } from '../../src/domain/entitlements.ts';
import { TIERED_FEATURES } from '../../src/domain/access.ts';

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
    MFA_RATE_LIMIT_PER_MINUTE: '1000',
    RATE_LIMIT_PER_MINUTE: '100000',
    REGISTRATION_RATE_LIMIT_PER_HOUR: '1000',
    EMAIL_LINKS_IN_RESPONSE: 'true',
    // Test-only key; real keys come from the deployment environment.
    MFA_SECRET_KEY: Buffer.alloc(32, 7).toString('base64'),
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
export async function createOrg(db: Db, opts: { maxVehicles?: number | null; maxUsers?: number | null; modules?: string[]; planFeatures?: string[] } = {}): Promise<Fixture> {
  hash ??= await hashPassword(PASSWORD);
  const tag = randomUUID().slice(0, 8);
  const org = await db.organisation.create({ data: { name: `Org ${tag}`, shortName: tag } });
  const plan = await db.plan.create({ data: { code: `plan-${tag}`, name: `Plan ${tag}`, maxVehicles: opts.maxVehicles ?? null, maxUsers: opts.maxUsers ?? null, features: opts.modules ?? [...ALL_MODULES], planFeatures: opts.planFeatures ?? [...TIERED_FEATURES] } });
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

/** Known TOTP secret for test staff accounts (base32). */
export const TEST_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
export const totpNow = (secret = TEST_TOTP_SECRET, offsetSteps = 0) => totpAt(secret, stepAt(Date.now()) + offsetSteps);

/** An active staff account with a confirmed authenticator (TEST_TOTP_SECRET), unless mfa is false. */
export async function createPlatformAdmin(db: Db, role: PlatformStaffRole = 'super_admin', opts: { mfa?: boolean } = {}): Promise<string> {
  hash ??= await hashPassword(PASSWORD);
  const email = `platform.${role}.${randomUUID().slice(0, 8)}@chengeta.example`;
  const u = await db.user.create({ data: { email, firstName: 'Staff', lastName: role, passwordHash: hash, platformAdmin: true, platformRole: role, emailVerifiedAt: new Date() } });
  if (opts.mfa !== false) await db.mfaFactor.create({ data: { userId: u.id, type: 'totp', secretEnc: encryptMfaSecret(testEnv(), TEST_TOTP_SECRET), confirmedAt: new Date() } });
  return email;
}

/** Secrets of accounts that enrolled through signIn (the rest use TEST_TOTP_SECRET). */
const enrolledSecrets = new Map<string, string>();

let helperDb: Db | null = null;
/** Lets the same test account sign in several times within one 30-second step (codes are otherwise single-use). */
async function allowCodeReuse(email: string) {
  helperDb ??= createDb(process.env.DATABASE_URL!);
  await helperDb.mfaFactor.updateMany({ where: { user: { email } }, data: { lastUsedStep: null } });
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
  if (res.body.data?.mfa) {
    // Staff (and customers with a factor) complete the second step, as the web app does.
    const web = (r: request.Test) => r.set('X-Requested-With', 'chengeta-web').set('Origin', WEB);
    if (res.body.data.mfa.stage === 'enrol') {
      const setup = await web(agent.post('/api/v1/auth/mfa/totp/setup'));
      if (setup.status !== 201) throw new Error(`MFA setup failed for ${email}: ${setup.status} ${JSON.stringify(setup.body)}`);
      enrolledSecrets.set(email, setup.body.data.secret);
      const c = await web(agent.post('/api/v1/auth/mfa/totp/confirm')).send({ code: totpNow(setup.body.data.secret) });
      if (c.status !== 200) throw new Error(`MFA enrolment failed for ${email}: ${c.status} ${JSON.stringify(c.body)}`);
    } else {
      await allowCodeReuse(email);
      const v = await web(agent.post('/api/v1/auth/mfa/verify')).send({ code: totpNow(enrolledSecrets.get(email)) });
      if (v.status !== 200) throw new Error(`MFA failed for ${email}: ${v.status} ${JSON.stringify(v.body)}`);
    }
  }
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
/**
 * Registers an organisation and confirms its administrator's email through the
 * activation link, which starts the free trial. Returns the organisation id,
 * the body sent and the activation response.
 */
export async function registerAndActivate(app: ReturnType<typeof createApp>, body = registration()) {
  const reg = await request(app).post('/api/v1/registrations').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send(body);
  if (reg.status !== 201) throw new Error(`registration failed: ${reg.status} ${JSON.stringify(reg.body)}`);
  const token = new URL(reg.body.data.verification.link).searchParams.get('token')!;
  const act = await request(app).post('/api/v1/auth/activate').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send({ token });
  if (act.status !== 200) throw new Error(`activation failed: ${act.status} ${JSON.stringify(act.body)}`);
  return { orgId: reg.body.data.organisation.id as string, body, activation: act.body.data };
}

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
      email: `office@${tag}.test.example`,
      fleetSize: 'small',
      departments: ['Operations'],
      branches: ['Harare'],
    },
    administrator: { firstName: 'Ada', lastName: `Admin ${tag}`, email: over.email ?? `admin@${tag}.test.example`, jobTitle: '', password: PASSWORD },
    planCode: over.plan ?? 'starter',
    acceptedTerms: true,
  };
}

