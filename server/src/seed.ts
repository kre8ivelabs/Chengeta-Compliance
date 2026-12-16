import { createDb } from './db.ts';
import { hashPassword } from './security.ts';
import { createDefaultSettings } from '../../src/domain/settings.ts';
import { DEFAULT_PLANS } from '../../src/domain/entitlements.ts';
import { ensureProviders } from './routes/payments.ts';
import { ensurePlans } from './plans.ts';
import { PLATFORM_ROLE_LABEL } from '../../src/domain/platformPermissions.ts';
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
  await ensurePlans(db);
  // Development databases created before plan versioning: fill the new fields of plans nobody has edited.
  for (const p of DEFAULT_PLANS) {
    await db.plan.updateMany({ where: { code: p.code, version: 1, updatedBy: 'System' }, data: { description: p.description, priceMinor: p.monthlyPriceMinor, currency: p.currency, maxVehicles: p.includedVehicles, maxUsers: p.includedUsers, additionalVehicleMinor: p.additionalVehicleMinor, customAgreement: p.customAgreement, features: [...p.modules], restrictions: p.restrictions, trialDays: p.trialDays } });
  }
  // Plans no longer offered stay for existing subscriptions but cannot be chosen.
  await db.plan.updateMany({ where: { code: { notIn: DEFAULT_PLANS.map((p) => p.code) } }, data: { active: false } });
  // CHENGETA collects only its own invoices. Third-party beneficiaries are added by staff once arrangements exist.
  await db.beneficiary.upsert({ where: { id: 'ben-chengeta' }, create: { id: 'ben-chengeta', name: 'CHENGETA TECHNOLOGIES', type: 'chengeta', settlement: 'chengeta_collection', currencies: ['USD', 'ZWG'] }, update: {} });
  await ensureProviders(db);
  const professional = await db.plan.findUniqueOrThrow({ where: { code: 'professional' } });

  // One CHENGETA staff account per platform role (sample accounts for development and staging).
  for (const [prefix, role] of [['platform.admin', 'super_admin'], ['platform.operations', 'operations_admin'], ['platform.developer', 'developer'], ['platform.finance', 'finance_admin'], ['platform.support', 'support_officer'], ['platform.auditor', 'auditor']] as const) {
    const email = `${prefix}@chengeta.example`;
    await db.user.upsert({
      where: { email },
      create: { email, firstName: 'Platform', lastName: PLATFORM_ROLE_LABEL[role].replace('Platform ', ''), jobTitle: PLATFORM_ROLE_LABEL[role], passwordHash: hash, platformAdmin: true, platformRole: role, emailVerifiedAt: new Date() },
      update: { platformAdmin: true, platformRole: role },
    });
  }

  for (const [slug, name, short, city] of [
    ['harare', 'Sample Logistics (Private) Limited', 'SLG', 'Harare'],
    ['bulawayo', 'Second Sample Transport (Private) Limited', 'SST', 'Bulawayo'],
  ] as const) {
    if (await db.organisation.findFirst({ where: { name } })) continue;
    const org = await db.organisation.create({ data: { name, shortName: short, industry: 'Transport & logistics', city, fleetSize: 'medium', normalisedName: name.toLowerCase() } });
    const settings = createDefaultSettings({ legalName: name, tradingName: name.replace(' (Private) Limited', ''), registrationNumber: '', taxNumber: '', industry: 'Transport & logistics', address: '', city, country: 'Zimbabwe', phone: '', email: '' });
    await db.organisationSettings.create({ data: { organisationId: org.id, data: { ...settings, departments: ['Operations', 'Distribution'], updatedBy: 'System' } as object } });
    await db.subscription.create({ data: { organisationId: org.id, planId: professional.id, status: 'trialing', trialEndsAt: new Date(Date.now() + 30 * 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });

    for (const [role, prefix, title] of ROLES) {
      const email = `${prefix}.${slug}@chengeta.example`;
      const user = await db.user.upsert({ where: { email }, create: { email, firstName: title.split(' ')[0]!, lastName: slug === 'harare' ? 'Moyo' : 'Ncube', jobTitle: title, passwordHash: hash, emailVerifiedAt: new Date() }, update: {} });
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
    // Assignment history behind the current driver, so notices can be matched to who drove at the time.
    await db.vehicleAssignment.create({
      data: { organisationId: org.id, vehicleId: vehicles[0]!.id, driverId: driver.id, startsAt: new Date(Date.now() - 90 * 86_400_000), status: 'active', vehicleLabel: `${vehicles[0]!.fleetNumber} · ${vehicles[0]!.registration}`, driverName: `${driver.firstName} ${driver.lastName}`, reason: 'Sample assignment.', assignedBy: 'Seed' },
    });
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
