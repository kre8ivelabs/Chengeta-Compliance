import type { Db } from './db.ts';
import type { Prisma } from '../generated/client.ts';
import { DEFAULT_PLANS } from '../../src/domain/entitlements.ts';

/**
 * Inserts the initial proposed plans (src/domain/entitlements.ts) when they do
 * not exist yet. Existing plans are left alone: once created, prices and
 * limits are changed only by CHENGETA staff in Platform Administration, with
 * a recorded reason, and never by a deployment.
 */
export async function ensurePlans(db: Db): Promise<void> {
  for (const p of DEFAULT_PLANS) {
    await db.plan.upsert({
      where: { code: p.code },
      update: {},
      create: {
        code: p.code,
        name: p.name,
        description: p.description,
        priceMinor: p.monthlyPriceMinor,
        annualPriceMinor: p.annualPriceMinor,
        currency: p.currency,
        maxVehicles: p.includedVehicles,
        maxUsers: p.includedUsers,
        additionalVehicleMinor: p.additionalVehicleMinor,
        customAgreement: p.customAgreement,
        features: [...p.modules],
        restrictions: p.restrictions,
        onboardingFeeMinor: p.onboardingFeeMinor,
        planFeatures: [...p.features],
        highlights: p.highlights as unknown as Prisma.InputJsonValue,
        trialDays: p.trialDays,
        version: p.version,
      },
    });
  }
  await db.commercialSettings.upsert({ where: { id: 'default' }, create: { id: 'default' }, update: {} });
}
