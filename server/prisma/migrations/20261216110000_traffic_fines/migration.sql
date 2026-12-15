-- AlterTable
ALTER TABLE "NotificationAttempt" ADD COLUMN     "subjectId" TEXT,
ADD COLUMN     "subjectType" TEXT NOT NULL DEFAULT 'alert',
ALTER COLUMN "alertId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "FineProvider" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "officialUrl" TEXT NOT NULL,
    "apiAvailable" BOOLEAN NOT NULL DEFAULT false,
    "assessment" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FineProvider_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "FineProviderConnection" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "providerCode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'not_connected',
    "credentialCiphertext" TEXT,
    "credentialHint" TEXT,
    "evidence" TEXT,
    "lastHealthAt" TIMESTAMP(3),
    "lastHealthStatus" TEXT,
    "lastError" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FineProviderConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FineNotice" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "noticeReference" TEXT NOT NULL,
    "referenceKey" TEXT NOT NULL,
    "vehicleId" TEXT,
    "registration" TEXT NOT NULL,
    "driverId" TEXT,
    "driverVerifiedBy" TEXT,
    "offenceDescription" TEXT NOT NULL,
    "offenceCode" TEXT,
    "offenceDate" TEXT NOT NULL,
    "noticeDate" TEXT NOT NULL,
    "location" TEXT,
    "amountMinor" INTEGER,
    "currency" TEXT,
    "amountVerified" BOOLEAN NOT NULL DEFAULT false,
    "verification" TEXT NOT NULL DEFAULT 'unverified',
    "paymentStatus" TEXT NOT NULL DEFAULT 'outstanding',
    "disputeStatus" TEXT NOT NULL DEFAULT 'none',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "providerCode" TEXT NOT NULL DEFAULT 'paymyfines',
    "officialReceiptRef" TEXT,
    "lastVerifiedAt" TIMESTAMP(3),
    "lastVerifiedBy" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "history" JSONB NOT NULL DEFAULT '[]',
    "recordedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FineNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinePaymentAttempt" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'handoff_opened',
    "channel" TEXT NOT NULL DEFAULT 'official_portal',
    "officialUrl" TEXT NOT NULL,
    "providerReference" TEXT,
    "initiatedBy" TEXT NOT NULL,
    "initiatedById" TEXT,
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinePaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinePaymentRecord" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "attemptId" TEXT,
    "evidence" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "paidAt" TEXT NOT NULL,
    "documentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending_verification',
    "recordedBy" TEXT NOT NULL,
    "recordedById" TEXT,
    "verifiedBy" TEXT,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinePaymentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FineDispute" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "reason" TEXT NOT NULL,
    "officialReference" TEXT,
    "outcome" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "openedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FineDispute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FineProviderConnection_organisationId_providerCode_key" ON "FineProviderConnection"("organisationId", "providerCode");

-- CreateIndex
CREATE INDEX "FineNotice_organisationId_paymentStatus_idx" ON "FineNotice"("organisationId", "paymentStatus");

-- CreateIndex
CREATE INDEX "FineNotice_organisationId_vehicleId_idx" ON "FineNotice"("organisationId", "vehicleId");

-- CreateIndex
CREATE UNIQUE INDEX "FineNotice_organisationId_referenceKey_key" ON "FineNotice"("organisationId", "referenceKey");

-- CreateIndex
CREATE INDEX "FinePaymentAttempt_noticeId_idx" ON "FinePaymentAttempt"("noticeId");

-- CreateIndex
CREATE UNIQUE INDEX "FinePaymentAttempt_organisationId_idempotencyKey_key" ON "FinePaymentAttempt"("organisationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "FinePaymentRecord_noticeId_idx" ON "FinePaymentRecord"("noticeId");

-- CreateIndex
CREATE UNIQUE INDEX "FinePaymentRecord_organisationId_receiptNumber_key" ON "FinePaymentRecord"("organisationId", "receiptNumber");

-- CreateIndex
CREATE INDEX "FineDispute_noticeId_idx" ON "FineDispute"("noticeId");

-- AddForeignKey
ALTER TABLE "FineProviderConnection" ADD CONSTRAINT "FineProviderConnection_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FineProviderConnection" ADD CONSTRAINT "FineProviderConnection_providerCode_fkey" FOREIGN KEY ("providerCode") REFERENCES "FineProvider"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FineNotice" ADD CONSTRAINT "FineNotice_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinePaymentAttempt" ADD CONSTRAINT "FinePaymentAttempt_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "FineNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinePaymentRecord" ADD CONSTRAINT "FinePaymentRecord_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "FineNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FineDispute" ADD CONSTRAINT "FineDispute_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "FineNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Provider catalogue. apiAvailable stays false: no public, documented API was found (docs/PAYMYFINES_ASSESSMENT.md).
INSERT INTO "FineProvider" ("code", "name", "officialUrl", "apiAvailable", "assessment", "assessedAt")
VALUES ('paymyfines', 'PayMyFines (ZRP official portal)', 'https://www.paymyfines.gov.zw/', false,
        'No public API, developer documentation or third-party access process was found. ZRP states no agents are contracted to collect fines. Notices are recorded manually and payment is made by the organisation on the official portal.',
        '2026-12-15T00:00:00Z')
ON CONFLICT ("code") DO NOTHING;
