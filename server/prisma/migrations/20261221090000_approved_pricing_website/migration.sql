-- Approved pricing, plan features, price protection, terms acceptance and website enquiries.
--
-- Order matters:
--   1. Schema.
--   2. Price locks: every paid subscription (active, past due or suspended) keeps
--      the price it agreed to, read from its plan BEFORE the catalogue changes.
--      Trials have not agreed to a price and take the catalogue price when they convert.
--   3. Catalogue: plans still at the seeded proposal (version 1, never edited
--      by staff) move to the approved values, with a PricingChange record each.
--      Plans already edited in the Control Centre keep their values; only the new
--      planFeatures and highlights columns are filled.
-- Issued invoices store their own lines and are not touched.
-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "highlights" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "onboardingFeeMinor" INTEGER,
ADD COLUMN     "planFeatures" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "priceLock" JSONB;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "termsVersion" TEXT;

-- CreateTable
CREATE TABLE "Enquiry" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "organisation" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL,
    "planCode" TEXT,
    "fleetSize" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "notification" TEXT NOT NULL DEFAULT 'not_configured',
    "networkAddress" TEXT NOT NULL DEFAULT '',
    "idempotencyKey" TEXT,
    "handledBy" TEXT,
    "handledAt" TIMESTAMP(3),
    "notes" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Enquiry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Enquiry_reference_key" ON "Enquiry"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "Enquiry_idempotencyKey_key" ON "Enquiry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Enquiry_status_createdAt_idx" ON "Enquiry"("status", "createdAt");


-- ---- 2. Price locks for paid subscriptions ----
UPDATE "Subscription" s
SET "priceLock" = jsonb_build_object(
      'monthlyPriceMinor', p."priceMinor",
      'annualPriceMinor', p."annualPriceMinor",
      'additionalVehicleMinor', p."additionalVehicleMinor",
      'pricingVersion', p."version",
      'lockedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'reason', 'Price agreed before the December 2026 pricing change.')
FROM "Plan" p
WHERE s."planId" = p."id" AND s."priceLock" IS NULL AND s."status" IN ('active', 'past_due', 'suspended') AND p."customAgreement" = false;

-- ---- 3. Approved catalogue ----
-- Essential (starter)

UPDATE "Plan" SET "planFeatures" = ARRAY[]::TEXT[], "highlights" = '[{"text":"Fleet and digital vehicle management","availability":"available"},{"text":"Basic driver management","availability":"available"},{"text":"Compliance management","availability":"available"},{"text":"Basic traffic fines register","availability":"available"},{"text":"Basic claims management","availability":"available"},{"text":"Tasks and reminders","availability":"available"},{"text":"Standard reporting","availability":"in_development"}]'::jsonb WHERE "code" = 'starter';

WITH before AS (SELECT * FROM "Plan" WHERE "code" = 'starter' AND "version" = 1 AND "updatedBy" = 'System'),
changed AS (UPDATE "Plan" p SET "name" = 'Essential', "description" = 'Core fleet compliance records, renewals and a basic fines register for small fleets.', "priceMinor" = 5900, "annualPriceMinor" = NULL, "maxVehicles" = 10, "maxUsers" = 5, "additionalVehicleMinor" = 350, "onboardingFeeMinor" = 9900, "features" = ARRAY['vehicles', 'drivers', 'compliance', 'documents', 'renewals', 'alerts', 'zinara', 'insurance', 'tolls', 'inspections', 'permits', 'traffic_fines', 'payments', 'quotations', 'reports']::TEXT[], "restrictions" = ARRAY['No PayMyFines workflow, driver-fine attribution or bulk fine processing', 'No renewal workflows or financial reporting']::TEXT[], "version" = p."version" + 1, "updatedBy" = 'Approved pricing (December 2026)', "updatedAt" = NOW() FROM before b WHERE p."id" = b."id" RETURNING p.*, b."name" AS "oldName", b."priceMinor" AS "oldPrice", b."maxVehicles" AS "oldVehicles", b."maxUsers" AS "oldUsers", b."additionalVehicleMinor" AS "oldExtra", b."features" AS "oldModules")
INSERT INTO "PricingChange" ("id", "at", "actorId", "actor", "subject", "version", "changes", "reason")
SELECT gen_random_uuid()::text, NOW(), 'system', 'Approved pricing (December 2026)', 'Plan ' || c."name", c."version",
  jsonb_build_array(
    jsonb_build_object('field', 'name', 'from', to_jsonb(c."oldName")::text, 'to', to_jsonb(c."name")::text),
    jsonb_build_object('field', 'priceMinor', 'from', COALESCE(to_jsonb(c."oldPrice")::text, 'null'), 'to', COALESCE(to_jsonb(c."priceMinor")::text, 'null')),
    jsonb_build_object('field', 'maxVehicles', 'from', COALESCE(to_jsonb(c."oldVehicles")::text, 'null'), 'to', COALESCE(to_jsonb(c."maxVehicles")::text, 'null')),
    jsonb_build_object('field', 'maxUsers', 'from', COALESCE(to_jsonb(c."oldUsers")::text, 'null'), 'to', COALESCE(to_jsonb(c."maxUsers")::text, 'null')),
    jsonb_build_object('field', 'additionalVehicleMinor', 'from', COALESCE(to_jsonb(c."oldExtra")::text, 'null'), 'to', COALESCE(to_jsonb(c."additionalVehicleMinor")::text, 'null')),
    jsonb_build_object('field', 'onboardingFeeMinor', 'from', 'null', 'to', COALESCE(to_jsonb(c."onboardingFeeMinor")::text, 'null')),
    jsonb_build_object('field', 'features', 'from', to_jsonb(c."oldModules")::text, 'to', to_jsonb(c."features")::text)
  ),
  'Approved pricing structure (December 2026). Applies to new subscriptions; paid subscriptions keep their agreed price (price lock) and issued invoices are unchanged.'
FROM changed c;

-- Professional (professional)

UPDATE "Plan" SET "planFeatures" = ARRAY['fine_portal_handoff', 'fine_driver_attribution', 'fine_bulk_processing', 'fine_verification_disputes']::TEXT[], "highlights" = '[{"text":"Everything in Essential","availability":"available"},{"text":"Full driver management","availability":"available"},{"text":"Advanced traffic fines management","availability":"available"},{"text":"PayMyFines management workflows","availability":"available"},{"text":"Historical driver-fine attribution","availability":"available"},{"text":"Fine verification and disputes","availability":"available"},{"text":"Bulk fine processing","availability":"available"},{"text":"Receipt verification","availability":"available"},{"text":"Advanced claims management","availability":"in_development"},{"text":"Compliance exposure reporting","availability":"in_development"},{"text":"Financial reporting","availability":"in_development"},{"text":"Department and branch reporting","availability":"available"}]'::jsonb WHERE "code" = 'professional';

WITH before AS (SELECT * FROM "Plan" WHERE "code" = 'professional' AND "version" = 1 AND "updatedBy" = 'System'),
changed AS (UPDATE "Plan" p SET "name" = 'Professional', "description" = 'Full driver and traffic fines management with PayMyFines workflows for growing fleets.', "priceMinor" = 14900, "annualPriceMinor" = NULL, "maxVehicles" = 30, "maxUsers" = 15, "additionalVehicleMinor" = 300, "onboardingFeeMinor" = 24900, "features" = ARRAY['vehicles', 'drivers', 'compliance', 'documents', 'renewals', 'alerts', 'zinara', 'insurance', 'tolls', 'inspections', 'permits', 'traffic_fines', 'payments', 'quotations', 'reports', 'workflows', 'finance']::TEXT[], "restrictions" = ARRAY['No risk intelligence, executive command centre or reconciliation']::TEXT[], "version" = p."version" + 1, "updatedBy" = 'Approved pricing (December 2026)', "updatedAt" = NOW() FROM before b WHERE p."id" = b."id" RETURNING p.*, b."name" AS "oldName", b."priceMinor" AS "oldPrice", b."maxVehicles" AS "oldVehicles", b."maxUsers" AS "oldUsers", b."additionalVehicleMinor" AS "oldExtra", b."features" AS "oldModules")
INSERT INTO "PricingChange" ("id", "at", "actorId", "actor", "subject", "version", "changes", "reason")
SELECT gen_random_uuid()::text, NOW(), 'system', 'Approved pricing (December 2026)', 'Plan ' || c."name", c."version",
  jsonb_build_array(
    jsonb_build_object('field', 'name', 'from', to_jsonb(c."oldName")::text, 'to', to_jsonb(c."name")::text),
    jsonb_build_object('field', 'priceMinor', 'from', COALESCE(to_jsonb(c."oldPrice")::text, 'null'), 'to', COALESCE(to_jsonb(c."priceMinor")::text, 'null')),
    jsonb_build_object('field', 'maxVehicles', 'from', COALESCE(to_jsonb(c."oldVehicles")::text, 'null'), 'to', COALESCE(to_jsonb(c."maxVehicles")::text, 'null')),
    jsonb_build_object('field', 'maxUsers', 'from', COALESCE(to_jsonb(c."oldUsers")::text, 'null'), 'to', COALESCE(to_jsonb(c."maxUsers")::text, 'null')),
    jsonb_build_object('field', 'additionalVehicleMinor', 'from', COALESCE(to_jsonb(c."oldExtra")::text, 'null'), 'to', COALESCE(to_jsonb(c."additionalVehicleMinor")::text, 'null')),
    jsonb_build_object('field', 'onboardingFeeMinor', 'from', 'null', 'to', COALESCE(to_jsonb(c."onboardingFeeMinor")::text, 'null')),
    jsonb_build_object('field', 'features', 'from', to_jsonb(c."oldModules")::text, 'to', to_jsonb(c."features")::text)
  ),
  'Approved pricing structure (December 2026). Applies to new subscriptions; paid subscriptions keep their agreed price (price lock) and issued invoices are unchanged.'
FROM changed c;

-- Business (business)

UPDATE "Plan" SET "planFeatures" = ARRAY['fine_portal_handoff', 'fine_driver_attribution', 'fine_bulk_processing', 'fine_verification_disputes']::TEXT[], "highlights" = '[{"text":"Everything in Professional","availability":"available"},{"text":"Advanced driver risk and repeat-offence intelligence","availability":"in_development"},{"text":"Driver and vehicle risk trends","availability":"in_development"},{"text":"Executive Compliance Command Centre","availability":"in_development"},{"text":"Advanced financial intelligence","availability":"in_development"},{"text":"Multi-department management","availability":"available"},{"text":"Advanced bulk operations","availability":"in_development"},{"text":"Reconciliation","availability":"in_development"},{"text":"Advanced audit capabilities","availability":"in_development"},{"text":"API and integration capabilities","availability":"in_development"},{"text":"Priority support","availability":"available"}]'::jsonb WHERE "code" = 'business';

WITH before AS (SELECT * FROM "Plan" WHERE "code" = 'business' AND "version" = 1 AND "updatedBy" = 'System'),
changed AS (UPDATE "Plan" p SET "name" = 'Business', "description" = 'Risk intelligence, executive oversight and integrations for established fleets.', "priceMinor" = 34900, "annualPriceMinor" = NULL, "maxVehicles" = 100, "maxUsers" = 30, "additionalVehicleMinor" = 250, "onboardingFeeMinor" = 49900, "features" = ARRAY['vehicles', 'drivers', 'compliance', 'documents', 'renewals', 'alerts', 'zinara', 'insurance', 'tolls', 'inspections', 'permits', 'traffic_fines', 'payments', 'quotations', 'reports', 'workflows', 'finance', 'reconciliation', 'intelligence', 'integrations', 'enterprise_api', 'webhooks', 'developer_portal']::TEXT[], "restrictions" = ARRAY[]::TEXT[], "version" = p."version" + 1, "updatedBy" = 'Approved pricing (December 2026)', "updatedAt" = NOW() FROM before b WHERE p."id" = b."id" RETURNING p.*, b."name" AS "oldName", b."priceMinor" AS "oldPrice", b."maxVehicles" AS "oldVehicles", b."maxUsers" AS "oldUsers", b."additionalVehicleMinor" AS "oldExtra", b."features" AS "oldModules")
INSERT INTO "PricingChange" ("id", "at", "actorId", "actor", "subject", "version", "changes", "reason")
SELECT gen_random_uuid()::text, NOW(), 'system', 'Approved pricing (December 2026)', 'Plan ' || c."name", c."version",
  jsonb_build_array(
    jsonb_build_object('field', 'name', 'from', to_jsonb(c."oldName")::text, 'to', to_jsonb(c."name")::text),
    jsonb_build_object('field', 'priceMinor', 'from', COALESCE(to_jsonb(c."oldPrice")::text, 'null'), 'to', COALESCE(to_jsonb(c."priceMinor")::text, 'null')),
    jsonb_build_object('field', 'maxVehicles', 'from', COALESCE(to_jsonb(c."oldVehicles")::text, 'null'), 'to', COALESCE(to_jsonb(c."maxVehicles")::text, 'null')),
    jsonb_build_object('field', 'maxUsers', 'from', COALESCE(to_jsonb(c."oldUsers")::text, 'null'), 'to', COALESCE(to_jsonb(c."maxUsers")::text, 'null')),
    jsonb_build_object('field', 'additionalVehicleMinor', 'from', COALESCE(to_jsonb(c."oldExtra")::text, 'null'), 'to', COALESCE(to_jsonb(c."additionalVehicleMinor")::text, 'null')),
    jsonb_build_object('field', 'onboardingFeeMinor', 'from', 'null', 'to', COALESCE(to_jsonb(c."onboardingFeeMinor")::text, 'null')),
    jsonb_build_object('field', 'features', 'from', to_jsonb(c."oldModules")::text, 'to', to_jsonb(c."features")::text)
  ),
  'Approved pricing structure (December 2026). Applies to new subscriptions; paid subscriptions keep their agreed price (price lock) and issued invoices are unchanged.'
FROM changed c;

-- Enterprise (enterprise)

UPDATE "Plan" SET "planFeatures" = ARRAY['fine_portal_handoff', 'fine_driver_attribution', 'fine_bulk_processing', 'fine_verification_disputes']::TEXT[], "highlights" = '[{"text":"Custom vehicle allowances","availability":"available"},{"text":"Custom user allowances","availability":"available"},{"text":"Multi-entity organisation management","availability":"available"},{"text":"Advanced permissions","availability":"available"},{"text":"Custom integrations","availability":"in_development"},{"text":"Custom workflows","availability":"in_development"},{"text":"Dedicated onboarding","availability":"available"},{"text":"Custom reporting","availability":"in_development"},{"text":"Enterprise support arrangements","availability":"available"}]'::jsonb WHERE "code" = 'enterprise';

WITH before AS (SELECT * FROM "Plan" WHERE "code" = 'enterprise' AND "version" = 1 AND "updatedBy" = 'System'),
changed AS (UPDATE "Plan" p SET "name" = 'Enterprise', "description" = 'Designed for large organisations and complex fleet operations, under a custom quotation.', "priceMinor" = NULL, "annualPriceMinor" = NULL, "maxVehicles" = NULL, "maxUsers" = NULL, "additionalVehicleMinor" = NULL, "onboardingFeeMinor" = NULL, "features" = ARRAY['vehicles', 'drivers', 'compliance', 'documents', 'renewals', 'alerts', 'zinara', 'insurance', 'tolls', 'inspections', 'permits', 'traffic_fines', 'payments', 'quotations', 'reports', 'workflows', 'finance', 'reconciliation', 'intelligence', 'integrations', 'enterprise_api', 'webhooks', 'developer_portal']::TEXT[], "restrictions" = ARRAY[]::TEXT[], "version" = p."version" + 1, "updatedBy" = 'Approved pricing (December 2026)', "updatedAt" = NOW() FROM before b WHERE p."id" = b."id" RETURNING p.*, b."name" AS "oldName", b."priceMinor" AS "oldPrice", b."maxVehicles" AS "oldVehicles", b."maxUsers" AS "oldUsers", b."additionalVehicleMinor" AS "oldExtra", b."features" AS "oldModules")
INSERT INTO "PricingChange" ("id", "at", "actorId", "actor", "subject", "version", "changes", "reason")
SELECT gen_random_uuid()::text, NOW(), 'system', 'Approved pricing (December 2026)', 'Plan ' || c."name", c."version",
  jsonb_build_array(
    jsonb_build_object('field', 'name', 'from', to_jsonb(c."oldName")::text, 'to', to_jsonb(c."name")::text),
    jsonb_build_object('field', 'priceMinor', 'from', COALESCE(to_jsonb(c."oldPrice")::text, 'null'), 'to', COALESCE(to_jsonb(c."priceMinor")::text, 'null')),
    jsonb_build_object('field', 'maxVehicles', 'from', COALESCE(to_jsonb(c."oldVehicles")::text, 'null'), 'to', COALESCE(to_jsonb(c."maxVehicles")::text, 'null')),
    jsonb_build_object('field', 'maxUsers', 'from', COALESCE(to_jsonb(c."oldUsers")::text, 'null'), 'to', COALESCE(to_jsonb(c."maxUsers")::text, 'null')),
    jsonb_build_object('field', 'additionalVehicleMinor', 'from', COALESCE(to_jsonb(c."oldExtra")::text, 'null'), 'to', COALESCE(to_jsonb(c."additionalVehicleMinor")::text, 'null')),
    jsonb_build_object('field', 'onboardingFeeMinor', 'from', 'null', 'to', COALESCE(to_jsonb(c."onboardingFeeMinor")::text, 'null')),
    jsonb_build_object('field', 'features', 'from', to_jsonb(c."oldModules")::text, 'to', to_jsonb(c."features")::text)
  ),
  'Approved pricing structure (December 2026). Applies to new subscriptions; paid subscriptions keep their agreed price (price lock) and issued invoices are unchanged.'
FROM changed c;
