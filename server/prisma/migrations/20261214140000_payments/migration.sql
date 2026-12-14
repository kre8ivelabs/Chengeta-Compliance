-- CreateTable
CREATE TABLE "Beneficiary" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "settlement" TEXT NOT NULL,
    "providerId" TEXT,
    "arrangementReference" TEXT,
    "instructions" TEXT NOT NULL DEFAULT '',
    "currencies" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Beneficiary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentProviderConfig" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "mode" TEXT NOT NULL DEFAULT 'not_configured',
    "channels" TEXT[],
    "capabilities" JSONB NOT NULL,
    "currencies" TEXT[],
    "agreementSignedAt" TIMESTAMP(3),
    "certificationCompletedAt" TIMESTAMP(3),
    "liveTestPassedAt" TIMESTAMP(3),
    "feePercent" DOUBLE PRECISION,
    "feeFixedMinor" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT NOT NULL DEFAULT 'System',

    CONSTRAINT "PaymentProviderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Obligation" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "vehicleLabel" TEXT,
    "beneficiaryId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "penaltiesMinor" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceDetail" TEXT NOT NULL DEFAULT '',
    "verification" TEXT NOT NULL DEFAULT 'unverified',
    "verifiedBy" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "paidMinor" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'outstanding',
    "createdById" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Obligation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRequest" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceNumber" TEXT NOT NULL,
    "beneficiaryId" TEXT NOT NULL,
    "beneficiaryName" TEXT NOT NULL,
    "settlement" TEXT NOT NULL,
    "allocations" JSONB NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "paidMinor" INTEGER NOT NULL DEFAULT 0,
    "refundedMinor" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "approvalsRequired" INTEGER NOT NULL DEFAULT 0,
    "approvals" JSONB NOT NULL DEFAULT '[]',
    "history" JSONB NOT NULL DEFAULT '[]',
    "requestedById" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "requestedByEmail" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTransaction" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "paymentRequestId" TEXT NOT NULL,
    "paymentReference" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "providerName" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "providerReference" TEXT,
    "checkoutUrl" TEXT,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "providerFeeMinor" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'initiated',
    "confirmation" TEXT,
    "failureReason" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "reconciledAt" TIMESTAMP(3),
    "settlementBatchId" TEXT,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signatureValid" BOOLEAN NOT NULL,
    "outcome" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "transactionId" TEXT,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessedWebhook" (
    "providerId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessedWebhook_pkey" PRIMARY KEY ("providerId","eventId")
);

-- CreateTable
CREATE TABLE "PaymentReceipt" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectNumber" TEXT NOT NULL,
    "beneficiaryName" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "providerReference" TEXT,
    "paymentReference" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedBy" TEXT NOT NULL,
    "confirmation" TEXT NOT NULL,

    CONSTRAINT "PaymentReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRefund" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "paymentRequestId" TEXT NOT NULL,
    "transactionId" TEXT,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "route" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentApprovalPolicy" (
    "organisationId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT NOT NULL,

    CONSTRAINT "PaymentApprovalPolicy_pkey" PRIMARY KEY ("organisationId")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "ledger" TEXT NOT NULL,
    "organisationId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "debitMinor" INTEGER NOT NULL DEFAULT 0,
    "creditMinor" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL,
    "relatedId" TEXT,
    "correctsEntryId" TEXT,
    "createdBy" TEXT NOT NULL,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Counter" (
    "name" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "Obligation_organisationId_idx" ON "Obligation"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRequest_reference_key" ON "PaymentRequest"("reference");

-- CreateIndex
CREATE INDEX "PaymentRequest_organisationId_idx" ON "PaymentRequest"("organisationId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_organisationId_idx" ON "PaymentTransaction"("organisationId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_paymentRequestId_idx" ON "PaymentTransaction"("paymentRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_organisationId_idempotencyKey_key" ON "PaymentTransaction"("organisationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "WebhookEvent_providerId_eventId_idx" ON "WebhookEvent"("providerId", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentReceipt_number_key" ON "PaymentReceipt"("number");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentReceipt_transactionId_key" ON "PaymentReceipt"("transactionId");

-- CreateIndex
CREATE INDEX "PaymentReceipt_organisationId_idx" ON "PaymentReceipt"("organisationId");

-- CreateIndex
CREATE INDEX "PaymentRefund_organisationId_idx" ON "PaymentRefund"("organisationId");

-- CreateIndex
CREATE INDEX "LedgerEntry_organisationId_ledger_idx" ON "LedgerEntry"("organisationId", "ledger");


-- Ledger entries are append-only. Corrections are new rows that reverse an
-- earlier entry (correctsEntryId); nothing is ever updated or deleted.
CREATE OR REPLACE FUNCTION ledger_entry_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger entries are append-only (% rejected)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entry_no_update
  BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION ledger_entry_immutable();

CREATE TRIGGER ledger_entry_no_truncate
  BEFORE TRUNCATE ON "LedgerEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION ledger_entry_immutable();

-- Money invariants enforced by the database as well as the API.
ALTER TABLE "LedgerEntry" ADD CONSTRAINT ledger_amounts CHECK ("debitMinor" >= 0 AND "creditMinor" >= 0 AND ("debitMinor" > 0 OR "creditMinor" > 0));
ALTER TABLE "LedgerEntry" ADD CONSTRAINT ledger_currency CHECK ("currency" IN ('USD', 'ZWG'));
ALTER TABLE "Obligation" ADD CONSTRAINT obligation_amounts CHECK ("amountMinor" > 0 AND "penaltiesMinor" >= 0 AND "paidMinor" >= 0 AND "paidMinor" <= "amountMinor" + "penaltiesMinor");
ALTER TABLE "Obligation" ADD CONSTRAINT obligation_currency CHECK ("currency" IN ('USD', 'ZWG'));
ALTER TABLE "PaymentRequest" ADD CONSTRAINT request_amounts CHECK ("amountMinor" > 0 AND "paidMinor" >= 0 AND "refundedMinor" >= 0 AND "refundedMinor" <= "paidMinor" AND "paidMinor" <= "amountMinor");
ALTER TABLE "PaymentRequest" ADD CONSTRAINT request_currency CHECK ("currency" IN ('USD', 'ZWG'));
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT transaction_amount CHECK ("amountMinor" > 0);
ALTER TABLE "PaymentRefund" ADD CONSTRAINT refund_amount CHECK ("amountMinor" > 0);

-- CreateTable
CREATE TABLE "PlatformAuditEvent" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "organisationId" TEXT,
    "summary" TEXT NOT NULL,

    CONSTRAINT "PlatformAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE TRIGGER platform_audit_no_update
  BEFORE UPDATE OR DELETE ON "PlatformAuditEvent"
  FOR EACH ROW EXECUTE FUNCTION ledger_entry_immutable();
