-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "lastSeenAt" TIMESTAMP(3),
ADD COLUMN     "mfaFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mfaVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "reauthAt" TIMESTAMP(3),
ADD COLUMN     "stage" TEXT NOT NULL DEFAULT 'full';

-- CreateTable
CREATE TABLE "MfaFactor" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'Authenticator app',
    "secretEnc" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "lastUsedStep" BIGINT,
    "disabledAt" TIMESTAMP(3),

    CONSTRAINT "MfaFactor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MfaRecoveryCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "MfaRecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityEvent" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT,
    "actorId" TEXT,
    "sessionId" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "requestId" TEXT,
    "summary" TEXT NOT NULL,
    "detail" JSONB,

    CONSTRAINT "SecurityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformElevation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "permissions" TEXT[],
    "reason" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "startsAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "PlatformElevation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MfaFactor_userId_idx" ON "MfaFactor"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MfaRecoveryCode_codeHash_key" ON "MfaRecoveryCode"("codeHash");

-- CreateIndex
CREATE INDEX "MfaRecoveryCode_userId_idx" ON "MfaRecoveryCode"("userId");

-- CreateIndex
CREATE INDEX "SecurityEvent_at_idx" ON "SecurityEvent"("at");

-- CreateIndex
CREATE INDEX "SecurityEvent_type_at_idx" ON "SecurityEvent"("type", "at");

-- CreateIndex
CREATE INDEX "SecurityEvent_userId_at_idx" ON "SecurityEvent"("userId", "at");

-- CreateIndex
CREATE INDEX "PlatformElevation_userId_status_idx" ON "PlatformElevation"("userId", "status");

-- AddForeignKey
ALTER TABLE "MfaFactor" ADD CONSTRAINT "MfaFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MfaRecoveryCode" ADD CONSTRAINT "MfaRecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformElevation" ADD CONSTRAINT "PlatformElevation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------
-- WS13.1: unified login, MFA, security monitoring, developer elevation.
-- ---------------------------------------------------------------------

-- New platform role: Platform Developer (technical permissions only).
ALTER TABLE "User" DROP CONSTRAINT "User_platformRole_check";
ALTER TABLE "User" ADD CONSTRAINT "User_platformRole_check"
  CHECK ("platformRole" IS NULL OR ("platformAdmin" = true AND "platformRole" IN ('super_admin','operations_admin','developer','finance_admin','support_officer','auditor')));
-- A staff account always carries a role, so no staff account is left with undefined permissions.
ALTER TABLE "User" ADD CONSTRAINT "User_platformAdmin_role_check" CHECK ("platformAdmin" = false OR "platformRole" IS NOT NULL);

-- One identity system, two kinds of account: CHENGETA staff never hold
-- customer memberships, and customer accounts never become staff. This holds
-- for every code path, including ones that bypass the API.
CREATE OR REPLACE FUNCTION membership_not_staff() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" WHERE id = NEW."userId" AND "platformAdmin") THEN
    RAISE EXCEPTION 'CHENGETA staff accounts cannot hold organisation memberships'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER membership_not_staff
  BEFORE INSERT OR UPDATE OF "userId" ON "Membership"
  FOR EACH ROW EXECUTE FUNCTION membership_not_staff();

CREATE OR REPLACE FUNCTION staff_without_membership() RETURNS trigger AS $$
BEGIN
  IF NEW."platformAdmin" AND NOT OLD."platformAdmin" AND EXISTS (SELECT 1 FROM "Membership" WHERE "userId" = NEW.id) THEN
    RAISE EXCEPTION 'customer accounts cannot become CHENGETA staff accounts'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER staff_without_membership
  BEFORE UPDATE OF "platformAdmin" ON "User"
  FOR EACH ROW EXECUTE FUNCTION staff_without_membership();

ALTER TABLE "Session" ADD CONSTRAINT "Session_stage_check" CHECK ("stage" IN ('full','mfa','mfa_enrolment'));

ALTER TABLE "MfaFactor" ADD CONSTRAINT "MfaFactor_type_check" CHECK ("type" IN ('totp'));
-- At most one active factor of each type per person.
CREATE UNIQUE INDEX "MfaFactor_one_active_per_type" ON "MfaFactor" ("userId", "type") WHERE "disabledAt" IS NULL AND "confirmedAt" IS NOT NULL;

ALTER TABLE "SecurityEvent" ADD CONSTRAINT "SecurityEvent_severity_check" CHECK ("severity" IN ('info','warning','high','critical'));

-- The security trail is append-only, like the audit trails.
CREATE TRIGGER security_event_no_update
  BEFORE UPDATE OR DELETE ON "SecurityEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_event_immutable();
CREATE TRIGGER security_event_no_truncate
  BEFORE TRUNCATE ON "SecurityEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_event_immutable();

-- Elevation never reaches billing, subscriptions, pricing, staff accounts,
-- security administration or customer support grants, lasts at most four
-- hours and is never approved by the person who asked for it.
ALTER TABLE "PlatformElevation" ADD CONSTRAINT "PlatformElevation_status_check" CHECK ("status" IN ('pending','approved','rejected','revoked'));
ALTER TABLE "PlatformElevation" ADD CONSTRAINT "PlatformElevation_permissions_check"
  CHECK (cardinality("permissions") > 0 AND "permissions" <@ ARRAY['platform:organisations:read','platform:support:read','platform:audit:read','platform:integrations:manage']::text[]);
ALTER TABLE "PlatformElevation" ADD CONSTRAINT "PlatformElevation_minutes_check" CHECK ("minutes" BETWEEN 15 AND 240);
ALTER TABLE "PlatformElevation" ADD CONSTRAINT "PlatformElevation_not_self_check" CHECK ("decidedById" IS NULL OR "decidedById" <> "userId");
ALTER TABLE "PlatformElevation" ADD CONSTRAINT "PlatformElevation_window_check"
  CHECK ("expiresAt" IS NULL OR ("startsAt" IS NOT NULL AND "expiresAt" <= "startsAt" + ("minutes" * interval '1 minute')));

-- Staff sessions created before MFA existed are ended: every staff member
-- signs in again and enrols a second factor.
UPDATE "Session" SET "revokedAt" = now()
  WHERE "revokedAt" IS NULL AND "userId" IN (SELECT id FROM "User" WHERE "platformAdmin");
