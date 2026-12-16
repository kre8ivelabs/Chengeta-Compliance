
-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "requestId" TEXT;

-- AlterTable
ALTER TABLE "CommercialSettings" ADD COLUMN     "accessPolicy" JSONB;

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "customRoleId" TEXT;

-- CreateTable
CREATE TABLE "CustomRole" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "permissions" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdById" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganisationModuleEntitlement" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "moduleId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "effect" TEXT NOT NULL,
    "addonCode" TEXT,
    "reason" TEXT NOT NULL,
    "grantedById" TEXT,
    "grantedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "revokedBy" TEXT,
    "revokeReason" TEXT,

    CONSTRAINT "OrganisationModuleEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModuleAddon" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "modules" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedBy" TEXT NOT NULL DEFAULT 'System',

    CONSTRAINT "ModuleAddon_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "AccessAuditEvent" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "actor" TEXT NOT NULL,
    "organisationId" TEXT,
    "action" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "outcome" TEXT NOT NULL DEFAULT 'success',
    "requestId" TEXT,
    "ip" TEXT,

    CONSTRAINT "AccessAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomRole_organisationId_status_idx" ON "CustomRole"("organisationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CustomRole_id_organisationId_key" ON "CustomRole"("id", "organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomRole_organisationId_name_key" ON "CustomRole"("organisationId", "name");

-- CreateIndex
CREATE INDEX "OrganisationModuleEntitlement_organisationId_revokedAt_idx" ON "OrganisationModuleEntitlement"("organisationId", "revokedAt");

-- CreateIndex
CREATE INDEX "AccessAuditEvent_organisationId_at_idx" ON "AccessAuditEvent"("organisationId", "at");

-- CreateIndex
CREATE INDEX "AccessAuditEvent_action_at_idx" ON "AccessAuditEvent"("action", "at");

-- CreateIndex
CREATE INDEX "AccessAuditEvent_actorId_at_idx" ON "AccessAuditEvent"("actorId", "at");

-- CreateIndex
CREATE INDEX "Membership_customRoleId_idx" ON "Membership"("customRoleId");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_customRoleId_organisationId_fkey" FOREIGN KEY ("customRoleId", "organisationId") REFERENCES "CustomRole"("id", "organisationId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRole" ADD CONSTRAINT "CustomRole_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganisationModuleEntitlement" ADD CONSTRAINT "OrganisationModuleEntitlement_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written: constraints, append-only rules and data migration.
-- Reversal: see docs/RBAC-ENTITLEMENTS.md section "Rolling back". No row is
-- deleted and no existing member's role changes.
-- ---------------------------------------------------------------------------

ALTER TABLE "CustomRole" ADD CONSTRAINT "CustomRole_status_check" CHECK ("status" IN ('active', 'retired'));
-- Platform permissions are a separate catalogue and can never sit in an organisation role.
ALTER TABLE "CustomRole" ADD CONSTRAINT "CustomRole_no_platform_permissions" CHECK (array_to_string("permissions", ',') NOT LIKE '%platform%');
ALTER TABLE "OrganisationModuleEntitlement" ADD CONSTRAINT "OrganisationModuleEntitlement_source_check" CHECK ("source" IN ('addon', 'override'));
ALTER TABLE "OrganisationModuleEntitlement" ADD CONSTRAINT "OrganisationModuleEntitlement_effect_check" CHECK ("effect" IN ('grant', 'revoke'));
ALTER TABLE "OrganisationModuleEntitlement" ADD CONSTRAINT "OrganisationModuleEntitlement_reason_check" CHECK (length(trim("reason")) >= 10);
ALTER TABLE "AccessAuditEvent" ADD CONSTRAINT "AccessAuditEvent_actorType_check" CHECK ("actorType" IN ('user', 'platform_staff', 'support', 'system'));
ALTER TABLE "AccessAuditEvent" ADD CONSTRAINT "AccessAuditEvent_outcome_check" CHECK ("outcome" IN ('success', 'denied'));

-- An entitlement row may only be ended (revokedAt set once), never edited or deleted.
CREATE OR REPLACE FUNCTION chengeta_entitlement_frozen() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'module entitlements are never deleted; revoke them instead';
  END IF;
  IF OLD."revokedAt" IS NOT NULL
     OR NEW."organisationId" <> OLD."organisationId" OR NEW."moduleId" <> OLD."moduleId"
     OR NEW."source" <> OLD."source" OR NEW."effect" <> OLD."effect" OR NEW."reason" <> OLD."reason"
     OR NEW."grantedBy" <> OLD."grantedBy" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'module entitlements can only be revoked once';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "OrganisationModuleEntitlement_frozen" BEFORE UPDATE OR DELETE ON "OrganisationModuleEntitlement" FOR EACH ROW EXECUTE FUNCTION chengeta_entitlement_frozen();

-- The access audit trail is append-only, like AuditEvent.
CREATE TRIGGER access_audit_no_update BEFORE UPDATE OR DELETE ON "AccessAuditEvent" FOR EACH ROW EXECUTE FUNCTION audit_event_immutable();
CREATE TRIGGER access_audit_no_truncate BEFORE TRUNCATE ON "AccessAuditEvent" FOR EACH STATEMENT EXECUTE FUNCTION audit_event_immutable();

-- Data: expand the retired package keys in Plan.features into module ids, with the
-- same coverage. Payments and quotations were available on every plan before
-- this milestone, so every plan keeps them. Prices are not touched.
CREATE OR REPLACE FUNCTION chengeta_expand_modules(f TEXT[]) RETURNS TEXT[] AS $$
  SELECT COALESCE(array_agg(DISTINCT m ORDER BY m), ARRAY[]::TEXT[]) FROM (
    SELECT unnest(CASE x
      WHEN 'compliance_register' THEN ARRAY['vehicles', 'drivers', 'compliance']
      WHEN 'renewals' THEN ARRAY['renewals', 'alerts']
      WHEN 'compliance_operations' THEN ARRAY['zinara', 'insurance', 'tolls', 'inspections', 'permits']
      WHEN 'finance' THEN ARRAY['finance', 'reconciliation']
      WHEN 'api_access' THEN ARRAY['enterprise_api', 'webhooks', 'developer_portal']
      ELSE ARRAY[x] END) AS m
    FROM unnest(f) AS x
  ) s;
$$ LANGUAGE sql IMMUTABLE;

UPDATE "Plan" SET "features" = chengeta_expand_modules("features" || ARRAY['payments', 'quotations']);

-- Existing per-organisation overrides (Subscription.moduleOverrides {add, remove, reason, by})
-- become override rows. The JSON column is kept unchanged for rollback.
INSERT INTO "OrganisationModuleEntitlement" ("id", "organisationId", "moduleId", "source", "effect", "reason", "grantedBy", "createdAt")
SELECT gen_random_uuid()::text, s."organisationId", m, 'override', e.effect,
       CASE WHEN length(trim(COALESCE(s."moduleOverrides"->>'reason', ''))) >= 10 THEN s."moduleOverrides"->>'reason'
            ELSE 'Migrated from the earlier module override record.' END,
       COALESCE(NULLIF(s."moduleOverrides"->>'by', ''), 'CHENGETA staff (migrated)'),
       COALESCE((s."moduleOverrides"->>'at')::timestamptz, now())
FROM "Subscription" s
CROSS JOIN LATERAL (
  SELECT 'grant' AS effect, jsonb_array_elements_text(COALESCE(s."moduleOverrides"->'add', '[]'::jsonb)) AS k
  UNION ALL
  SELECT 'revoke', jsonb_array_elements_text(COALESCE(s."moduleOverrides"->'remove', '[]'::jsonb))
) e
CROSS JOIN LATERAL unnest(chengeta_expand_modules(ARRAY[e.k])) AS m
WHERE s."moduleOverrides" IS NOT NULL AND jsonb_typeof(s."moduleOverrides") = 'object';

-- Starter add-on bundles, without prices. CHENGETA staff edit or retire them.
INSERT INTO "ModuleAddon" ("code", "name", "description", "modules") VALUES
  ('traffic_fines', 'Traffic fines', 'Traffic notices, disputes and official-portal payment handoff.', ARRAY['traffic_fines']),
  ('reports', 'Reports and exports', 'Standard reports and scheduled exports.', ARRAY['reports']),
  ('finance', 'Finance and reconciliation', 'Finance analytics and reconciliation.', ARRAY['finance', 'reconciliation']),
  ('integrations', 'Provider integrations', 'Connections to authorised providers.', ARRAY['integrations'])
ON CONFLICT ("code") DO NOTHING;
