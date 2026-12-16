-- Phase 7: onboarding, invitations, imports, CHENGETA billing (ledger A), support, platform roles.

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "accountStatus" TEXT NOT NULL DEFAULT 'active',
ADD COLUMN     "normalisedName" TEXT,
ADD COLUMN     "registrationNumber" TEXT,
ADD COLUMN     "suspendedReason" TEXT;

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "additionalVehicleMinor" INTEGER,
ADD COLUMN     "annualPriceMinor" INTEGER,
ADD COLUMN     "customAgreement" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "restrictions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "trialDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updatedBy" TEXT NOT NULL DEFAULT 'System',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "billingPeriod" TEXT NOT NULL DEFAULT 'monthly',
ADD COLUMN     "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "currentPeriodStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "customTerms" JSONB,
ADD COLUMN     "moduleOverrides" JSONB,
ADD COLUMN     "scheduledChange" JSONB,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "platformRole" TEXT;

-- CreateTable
CREATE TABLE "CommercialSettings" (
    "id" TEXT NOT NULL,
    "annualDiscountPercent" INTEGER NOT NULL DEFAULT 10,
    "paymentTermsDays" INTEGER NOT NULL DEFAULT 14,
    "pastDueGraceDays" INTEGER NOT NULL DEFAULT 14,
    "manualPaymentInstructions" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedBy" TEXT NOT NULL DEFAULT 'System',

    CONSTRAINT "CommercialSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingChange" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "changes" JSONB NOT NULL,
    "reason" TEXT NOT NULL,

    CONSTRAINT "PricingChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationAttempt" (
    "idempotencyKey" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistrationAttempt_pkey" PRIMARY KEY ("idempotencyKey")
);

-- CreateTable
CREATE TABLE "EmailToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "OrgRole" NOT NULL,
    "department" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "invitedById" TEXT NOT NULL,
    "invitedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboundEmail" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT,
    "to" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'not_sent',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboundEmail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT NOT NULL DEFAULT '',
    "mapping" JSONB,
    "totalRows" INTEGER NOT NULL,
    "created" INTEGER NOT NULL,
    "duplicates" INTEGER NOT NULL,
    "invalid" INTEGER NOT NULL,
    "failedRows" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionEvent" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "summary" TEXT NOT NULL,

    CONSTRAINT "SubscriptionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionInvoice" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "planCode" TEXT,
    "planName" TEXT,
    "pricingVersion" INTEGER,
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueDate" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "subtotalMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "paidMinor" INTEGER NOT NULL DEFAULT 0,
    "creditedMinor" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'issued',
    "paymentReference" TEXT,
    "paymentReportedAt" TIMESTAMP(3),
    "paymentReportedBy" TEXT,
    "paidAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoicePayment" (
    "id" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "confirmation" TEXT NOT NULL,
    "confirmedById" TEXT NOT NULL,
    "confirmedBy" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoicePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportTicket" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdById" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "assigneeId" TEXT,
    "assignee" TEXT,
    "resolution" TEXT,
    "firstResponseAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "escalatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketMessage" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "text" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketEvent" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'public',

    CONSTRAINT "TicketEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportAccessRequest" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "platformUserId" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "requestedEmail" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "grantId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportAccessRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailToken_tokenHash_key" ON "EmailToken"("tokenHash");

-- CreateIndex
CREATE INDEX "EmailToken_userId_purpose_idx" ON "EmailToken"("userId", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_organisationId_idx" ON "Invitation"("organisationId");

-- CreateIndex
CREATE INDEX "ImportBatch_organisationId_createdAt_idx" ON "ImportBatch"("organisationId", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionEvent_organisationId_at_idx" ON "SubscriptionEvent"("organisationId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionInvoice_number_key" ON "SubscriptionInvoice"("number");

-- CreateIndex
CREATE INDEX "SubscriptionInvoice_organisationId_idx" ON "SubscriptionInvoice"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoicePayment_receiptNumber_key" ON "InvoicePayment"("receiptNumber");

-- CreateIndex
CREATE INDEX "InvoicePayment_organisationId_idx" ON "InvoicePayment"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoicePayment_invoiceId_reference_key" ON "InvoicePayment"("invoiceId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "SupportTicket_number_key" ON "SupportTicket"("number");

-- CreateIndex
CREATE INDEX "SupportTicket_organisationId_idx" ON "SupportTicket"("organisationId");

-- CreateIndex
CREATE INDEX "SupportTicket_assigneeId_idx" ON "SupportTicket"("assigneeId");

-- CreateIndex
CREATE INDEX "TicketMessage_ticketId_idx" ON "TicketMessage"("ticketId");

-- CreateIndex
CREATE INDEX "TicketEvent_ticketId_idx" ON "TicketEvent"("ticketId");

-- CreateIndex
CREATE INDEX "SupportAccessRequest_organisationId_idx" ON "SupportAccessRequest"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "Organisation_normalisedName_key" ON "Organisation"("normalisedName");

-- CreateIndex
CREATE UNIQUE INDEX "Organisation_registrationNumber_key" ON "Organisation"("registrationNumber");


-- ---------------------------------------------------------------------
-- Hand-written: backfills, constraints and append-only rules.
-- ---------------------------------------------------------------------

-- Existing staff accounts keep full rights; existing customer accounts predate verification.
UPDATE "User" SET "platformRole" = 'super_admin' WHERE "platformAdmin" = true AND "platformRole" IS NULL;
UPDATE "User" SET "emailVerifiedAt" = "createdAt" WHERE "emailVerifiedAt" IS NULL AND "status" = 'active';
UPDATE "Organisation" SET "normalisedName" = lower(regexp_replace(trim("name"), '\s+', ' ', 'g'))
  WHERE "normalisedName" IS NULL
    AND lower(regexp_replace(trim("name"), '\s+', ' ', 'g')) NOT IN (
      SELECT lower(regexp_replace(trim("name"), '\s+', ' ', 'g')) FROM "Organisation" GROUP BY 1 HAVING count(*) > 1);
UPDATE "Subscription" SET "status" = 'trialing' WHERE "status" NOT IN ('trialing','active','past_due','suspended','cancelled','expired');

ALTER TABLE "User" ADD CONSTRAINT "User_platformRole_check"
  CHECK ("platformRole" IS NULL OR ("platformAdmin" = true AND "platformRole" IN ('super_admin','operations_admin','finance_admin','support_officer','auditor')));
ALTER TABLE "User" ADD CONSTRAINT "User_status_check" CHECK ("status" IN ('invited','pending_verification','active','deactivated'));
ALTER TABLE "Organisation" ADD CONSTRAINT "Organisation_accountStatus_check" CHECK ("accountStatus" IN ('active','suspended'));
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_status_check" CHECK ("status" IN ('trialing','active','past_due','suspended','cancelled','expired'));
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_billingPeriod_check" CHECK ("billingPeriod" IN ('monthly','annual'));
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_status_check" CHECK ("status" IN ('open','assigned','in_progress','waiting_for_customer','escalated','resolved','closed'));
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_priority_check" CHECK ("priority" IN ('low','normal','high','urgent'));
ALTER TABLE "TicketMessage" ADD CONSTRAINT "TicketMessage_visibility_check" CHECK ("visibility" IN ('public','internal'));
ALTER TABLE "SubscriptionInvoice" ADD CONSTRAINT "SubscriptionInvoice_amounts_check"
  CHECK ("currency" IN ('USD','ZWG') AND "paidMinor" >= 0 AND "creditedMinor" >= 0 AND "paidMinor" + "creditedMinor" <= GREATEST("totalMinor", 0));
ALTER TABLE "SubscriptionInvoice" ADD CONSTRAINT "SubscriptionInvoice_status_check"
  CHECK ("status" IN ('issued','partially_paid','payment_reported','paid','overdue','void'));
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_amount_check" CHECK ("amountMinor" > 0 AND "currency" IN ('USD','ZWG'));
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_kind_check" CHECK ("kind" IN ('vehicles','drivers'));

-- An issued invoice keeps the lines, totals and prices it was issued with.
CREATE OR REPLACE FUNCTION chengeta_invoice_frozen() RETURNS trigger AS $$
BEGIN
  IF NEW."lines" IS DISTINCT FROM OLD."lines" OR NEW."totalMinor" <> OLD."totalMinor" OR NEW."subtotalMinor" <> OLD."subtotalMinor"
     OR NEW."currency" <> OLD."currency" OR NEW."number" <> OLD."number" OR NEW."organisationId" <> OLD."organisationId"
     OR NEW."pricingVersion" IS DISTINCT FROM OLD."pricingVersion" OR NEW."issuedAt" <> OLD."issuedAt" THEN
    RAISE EXCEPTION 'Issued invoices cannot be changed; issue a credit note instead.';
  END IF;
  IF OLD."status" = 'void' THEN RAISE EXCEPTION 'A void invoice cannot be changed.'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "SubscriptionInvoice_frozen" BEFORE UPDATE ON "SubscriptionInvoice" FOR EACH ROW EXECUTE FUNCTION chengeta_invoice_frozen();
CREATE OR REPLACE FUNCTION chengeta_no_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% rows cannot be deleted.', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;
CREATE TRIGGER "SubscriptionInvoice_no_delete" BEFORE DELETE ON "SubscriptionInvoice" FOR EACH ROW EXECUTE FUNCTION chengeta_no_delete();

-- Append-only history tables (same rule as AuditEvent and LedgerEntry).
CREATE OR REPLACE FUNCTION chengeta_append_only() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only.', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;
CREATE TRIGGER "PricingChange_append_only" BEFORE UPDATE OR DELETE ON "PricingChange" FOR EACH ROW EXECUTE FUNCTION chengeta_append_only();
CREATE TRIGGER "InvoicePayment_append_only" BEFORE UPDATE OR DELETE ON "InvoicePayment" FOR EACH ROW EXECUTE FUNCTION chengeta_append_only();
CREATE TRIGGER "SubscriptionEvent_append_only" BEFORE UPDATE OR DELETE ON "SubscriptionEvent" FOR EACH ROW EXECUTE FUNCTION chengeta_append_only();
CREATE TRIGGER "TicketEvent_append_only" BEFORE UPDATE OR DELETE ON "TicketEvent" FOR EACH ROW EXECUTE FUNCTION chengeta_append_only();
CREATE TRIGGER "TicketMessage_append_only" BEFORE UPDATE OR DELETE ON "TicketMessage" FOR EACH ROW EXECUTE FUNCTION chengeta_append_only();
CREATE TRIGGER "ImportBatch_append_only" BEFORE UPDATE OR DELETE ON "ImportBatch" FOR EACH ROW EXECUTE FUNCTION chengeta_append_only();
CREATE TRIGGER "PricingChange_truncate" BEFORE TRUNCATE ON "PricingChange" FOR EACH STATEMENT EXECUTE FUNCTION chengeta_append_only();
CREATE TRIGGER "InvoicePayment_truncate" BEFORE TRUNCATE ON "InvoicePayment" FOR EACH STATEMENT EXECUTE FUNCTION chengeta_append_only();
