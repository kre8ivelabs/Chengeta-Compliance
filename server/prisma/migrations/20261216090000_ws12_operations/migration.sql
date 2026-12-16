-- CreateTable
CREATE TABLE "Insurer" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "claimsPhone" TEXT NOT NULL DEFAULT '',
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Insurer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Broker" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Broker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsuranceClaim" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "driverId" TEXT,
    "policyRecordId" TEXT NOT NULL,
    "claimNumber" TEXT NOT NULL,
    "insurerReference" TEXT,
    "type" TEXT NOT NULL,
    "incidentDate" TEXT NOT NULL,
    "reportedDate" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "claimedMinor" INTEGER NOT NULL,
    "claimedCurrency" TEXT NOT NULL,
    "settledMinor" INTEGER,
    "settledCurrency" TEXT,
    "excessMinor" INTEGER,
    "excessCurrency" TEXT,
    "status" TEXT NOT NULL DEFAULT 'reported',
    "history" JSONB NOT NULL DEFAULT '[]',
    "documentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsuranceClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TollAccount" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountReference" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TollAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TollTransaction" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "referenceKey" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "registration" TEXT,
    "cardNumber" TEXT,
    "vehicleId" TEXT,
    "category" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "importBatchId" TEXT,
    "receiptDocumentId" TEXT,
    "reconciliation" TEXT NOT NULL DEFAULT 'unmatched',
    "reconciliationNote" TEXT,
    "reconciledBy" TEXT,
    "reconciledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TollTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Inspection" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "scheduledDate" TEXT NOT NULL,
    "station" TEXT NOT NULL,
    "bookingReference" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "result" TEXT,
    "completedDate" TEXT,
    "certificateReference" TEXT,
    "certificateRecordId" TEXT,
    "examiner" TEXT,
    "defects" JSONB NOT NULL DEFAULT '[]',
    "reinspectionOfId" TEXT,
    "notes" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alert" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "category" TEXT,
    "vehicleId" TEXT,
    "driverId" TEXT,
    "sourceId" TEXT NOT NULL,
    "stage" TEXT,
    "priority" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "assigneeId" TEXT,
    "dueDate" TEXT NOT NULL,
    "escalationLevel" INTEGER NOT NULL DEFAULT 0,
    "resolvedAt" TIMESTAMP(3),
    "history" JSONB NOT NULL DEFAULT '[]',
    "comments" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationAttempt" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "alertId" TEXT NOT NULL,
    "alertTitle" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "recipientId" TEXT,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertSync" (
    "organisationId" TEXT NOT NULL,
    "reconciledAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AlertSync_pkey" PRIMARY KEY ("organisationId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Insurer_organisationId_name_key" ON "Insurer"("organisationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Broker_organisationId_name_key" ON "Broker"("organisationId", "name");

-- CreateIndex
CREATE INDEX "InsuranceClaim_organisationId_vehicleId_idx" ON "InsuranceClaim"("organisationId", "vehicleId");

-- CreateIndex
CREATE UNIQUE INDEX "InsuranceClaim_organisationId_claimNumber_key" ON "InsuranceClaim"("organisationId", "claimNumber");

-- CreateIndex
CREATE UNIQUE INDEX "TollAccount_organisationId_provider_accountReference_key" ON "TollAccount"("organisationId", "provider", "accountReference");

-- CreateIndex
CREATE INDEX "TollTransaction_organisationId_date_idx" ON "TollTransaction"("organisationId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TollTransaction_accountId_referenceKey_key" ON "TollTransaction"("accountId", "referenceKey");

-- CreateIndex
CREATE INDEX "Inspection_organisationId_vehicleId_idx" ON "Inspection"("organisationId", "vehicleId");

-- CreateIndex
CREATE INDEX "Alert_organisationId_status_idx" ON "Alert"("organisationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Alert_organisationId_key_key" ON "Alert"("organisationId", "key");

-- CreateIndex
CREATE INDEX "NotificationAttempt_organisationId_at_idx" ON "NotificationAttempt"("organisationId", "at");

-- CreateIndex
CREATE INDEX "NotificationAttempt_organisationId_recipientId_idx" ON "NotificationAttempt"("organisationId", "recipientId");

-- AddForeignKey
ALTER TABLE "Insurer" ADD CONSTRAINT "Insurer_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Broker" ADD CONSTRAINT "Broker_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TollAccount" ADD CONSTRAINT "TollAccount_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TollTransaction" ADD CONSTRAINT "TollTransaction_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TollTransaction" ADD CONSTRAINT "TollTransaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TollAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Inspection" ADD CONSTRAINT "Inspection_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationAttempt" ADD CONSTRAINT "NotificationAttempt_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

