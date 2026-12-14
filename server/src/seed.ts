import { createDb } from './db.ts';
import { hashPassword } from './security.ts';
import { createDefaultSettings } from '../../src/domain/settings.ts';
import type { OrganisationRole } from '../../src/types/auth.ts';

/**
 * Development and staging seed. Creates plan definitions (without prices),
 * two sample organisations and one user per role. The password comes from
 * SEED_PASSWORD; nothing secret is committed. Refuses to run in production.
 */
const url = process.env.DATABASE_URL ?? 'postgresql://postgres@localhost:5433/chengeta_dev';
if (process.env.NODE_ENV === 'production') throw new Error('The seed never runs in production.');
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 12) throw new Error('Set SEED_PASSWORD (at least 12 characters) to seed sample users.');

const db = createDb(url);

/** Plan limits are configuration, editable by CHENGETA staff. Prices are left unset on purpose. */
const PLANS = [
  { code: 'starter', name: 'Starter', maxVehicles: 25, maxUsers: 5, features: ['compliance_register', 'documents', 'alerts'] },
  { code: 'professional', name: 'Professional', maxVehicles: 100, maxUsers: 20, features: ['compliance_register', 'documents', 'alerts', 'workflows', 'reports', 'finance'] },
  { code: 'enterprise', name: 'Enterprise', maxVehicles: 500, maxUsers: 100, features: ['compliance_register', 'documents', 'alerts', 'workflows', 'reports', 'finance', 'intelligence', 'integrations'] },
  { code: 'corporate', name: 'Corporate', maxVehicles: null, maxUsers: null, features: ['compliance_register', 'documents', 'alerts', 'workflows', 'reports', 'finance', 'intelligence', 'integrations', 'multi_entity'] },
];

const ROLES: [OrganisationRole, string, string][] = [
  ['organisation_admin', 'admin', 'Administrator'],
  ['compliance_manager', 'compliance', 'Compliance Manager'],
  ['fleet_manager', 'fleet', 'Fleet Manager'],
  ['finance_officer', 'finance', 'Finance Officer'],
  ['operations_manager', 'operations', 'Operations Manager'],
  ['auditor', 'auditor', 'Auditor'],
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const inDays = (n: number) => iso(new Date(Date.now() + n * 86_400_000));

async function main() {
  const hash = await hashPassword(password!);
  for (const p of PLANS) await db.plan.upsert({ where: { code: p.code }, create: p, update: { name: p.name, maxVehicles: p.maxVehicles, maxUsers: p.maxUsers, features: p.features } });
  const professional = await db.plan.findUniqueOrThrow({ where: { code: 'professional' } });

  await db.user.upsert({
    where: { email: 'platform.support@chengeta.example' },
    create: { email: 'platform.support@chengeta.example', firstName: 'Platform', lastName: 'Support', jobTitle: 'CHENGETA Support', passwordHash: hash, platformAdmin: true },
    update: {},
  });

  for (const [slug, name, short, city] of [
    ['harare', 'Sample Logistics (Private) Limited', 'SLG', 'Harare'],
    ['bulawayo', 'Second Sample Transport (Private) Limited', 'SST', 'Bulawayo'],
  ] as const) {
    if (await db.organisation.findFirst({ where: { name } })) continue;
    const org = await db.organisation.create({ data: { name, shortName: short, industry: 'Transport & logistics', city, fleetSize: '26-100' } });
    const settings = createDefaultSettings({ legalName: name, tradingName: name.replace(' (Private) Limited', ''), registrationNumber: '', taxNumber: '', industry: 'Transport & logistics', address: '', city, country: 'Zimbabwe', phone: '', email: '' });
    await db.organisationSettings.create({ data: { organisationId: org.id, data: { ...settings, departments: ['Operations', 'Distribution'], updatedBy: 'System' } as object } });
    await db.subscription.create({ data: { organisationId: org.id, planId: professional.id, status: 'trialing', trialEndsAt: new Date(Date.now() + 30 * 86_400_000) } });

    for (const [role, prefix, title] of ROLES) {
      const email = `${prefix}.${slug}@chengeta.example`;
      const user = await db.user.upsert({ where: { email }, create: { email, firstName: title.split(' ')[0]!, lastName: slug === 'harare' ? 'Moyo' : 'Ncube', jobTitle: title, passwordHash: hash }, update: {} });
      await db.membership.create({ data: { userId: user.id, organisationId: org.id, role } });
    }

    const driver = await db.driver.create({
      data: { organisationId: org.id, firstName: 'Tendai', lastName: 'Sample', employeeNumber: 'EMP-001', licenceNumber: 'SAMPLE-001', licenceClasses: ['2', '4'], department: 'Operations', hireDate: '2021-03-01' },
    });
    const vehicles = await Promise.all(
      [1, 2, 3].map((n) =>
        db.vehicle.create({
          data: { organisationId: org.id, fleetNumber: `FL-${String(n).padStart(3, '0')}`, registration: `SAMPLE${n}`, make: 'Isuzu', model: 'NPR', year: 2020, type: 'Light commercial vehicle', fuelType: 'Diesel', department: 'Operations', driverId: n === 1 ? driver.id : null },
        }),
      ),
    );
    // Captured records start as pending verification. Nothing here claims to be verified.
    for (const [i, v] of vehicles.entries()) {
      await db.complianceRecord.create({ data: { organisationId: org.id, vehicleId: v.id, category: 'vehicle_licence', reference: `LIC-${i + 1}`, issuer: 'ZINARA', issueDate: inDays(-200), expiryDate: inDays([20, 120, -5][i]!), officer: 'Seed' } });
      await db.complianceRecord.create({ data: { organisationId: org.id, vehicleId: v.id, category: 'insurance', reference: `POL-${i + 1}`, issuer: 'Sample insurer', issueDate: inDays(-100), expiryDate: inDays(265), officer: 'Seed', details: { currency: 'USD' } } });
    }
    await db.complianceRecord.create({ data: { organisationId: org.id, driverId: driver.id, category: 'driver_licence', reference: driver.licenceNumber, issuer: 'Central Vehicle Registry (CVR)', issueDate: inDays(-700), expiryDate: inDays(400), officer: 'Seed' } });
    console.log(`Seeded ${name}`);
  }
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
