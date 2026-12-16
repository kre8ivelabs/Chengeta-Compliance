-- AlterTable
ALTER TABLE "CommercialSettings" ADD COLUMN     "trialPolicy" JSONB;

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "activatedAt" TIMESTAMP(3),
ADD COLUMN     "registrationEmailDomain" TEXT,
ADD COLUMN     "registrationIp" TEXT,
ADD COLUMN     "requestedPlanCode" TEXT,
ADD COLUMN     "trialReview" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "trialReviewNote" TEXT,
ADD COLUMN     "trialReviewedAt" TIMESTAMP(3),
ADD COLUMN     "trialReviewedBy" TEXT,
ADD COLUMN     "trialRiskFlags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Plan" ALTER COLUMN "trialDays" SET DEFAULT 14;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "trialRemindersSent" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "trialStartedAt" TIMESTAMP(3);


-- ---------------------------------------------------------------- manual
-- A self-registered organisation waits for email verification (and, when
-- flagged, staff review) before its trial starts.
ALTER TABLE "Organisation" DROP CONSTRAINT "Organisation_accountStatus_check";
ALTER TABLE "Organisation" ADD CONSTRAINT "Organisation_accountStatus_check" CHECK ("accountStatus" IN ('pending_activation','pending_review','active','suspended'));
ALTER TABLE "Organisation" ADD CONSTRAINT "Organisation_trialReview_check" CHECK ("trialReview" IN ('none','pending','approved','declined'));
-- Reminders are 7, 3 and 1 days before the end; 0 is the expiry notice.
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_trialRemindersSent_check" CHECK ("trialRemindersSent" <@ ARRAY[0,1,3,7]);
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_trial_window_check" CHECK ("trialStartedAt" IS NULL OR "trialEndsAt" IS NULL OR "trialEndsAt" > "trialStartedAt");

-- Catalogue plans never edited by CHENGETA staff move to the 14-day trial.
-- Plans staff have changed keep their recorded trial length.
UPDATE "Plan" SET "trialDays" = 14 WHERE "trialDays" = 30 AND "updatedBy" = 'System';

-- Existing trials started when their organisation registered.
UPDATE "Subscription" s SET "trialStartedAt" = o."createdAt"
FROM "Organisation" o WHERE o."id" = s."organisationId" AND s."trialEndsAt" IS NOT NULL AND s."trialStartedAt" IS NULL AND s."trialEndsAt" > o."createdAt";
