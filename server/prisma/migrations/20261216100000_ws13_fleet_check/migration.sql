-- CreateTable
CREATE TABLE "ComplianceCheck" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "trigger" TEXT NOT NULL DEFAULT 'web',
    "ranBy" TEXT NOT NULL,
    "ranById" TEXT,
    "options" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "policySnapshot" JSONB NOT NULL,
    "vehiclesAssessed" INTEGER NOT NULL,
    "fleetScore" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ComplianceCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceCheckVehicle" (
    "id" TEXT NOT NULL,
    "checkId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "fleetNumber" TEXT NOT NULL,
    "registration" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "risk" TEXT NOT NULL,
    "issues" INTEGER NOT NULL,
    "finding" JSONB NOT NULL,

    CONSTRAINT "ComplianceCheckVehicle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ComplianceCheck_organisationId_startedAt_idx" ON "ComplianceCheck"("organisationId", "startedAt");

-- CreateIndex
CREATE INDEX "ComplianceCheckVehicle_checkId_idx" ON "ComplianceCheckVehicle"("checkId");

-- CreateIndex
CREATE INDEX "ComplianceCheckVehicle_organisationId_vehicleId_idx" ON "ComplianceCheckVehicle"("organisationId", "vehicleId");

-- AddForeignKey
ALTER TABLE "ComplianceCheck" ADD CONSTRAINT "ComplianceCheck_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceCheckVehicle" ADD CONSTRAINT "ComplianceCheckVehicle_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "ComplianceCheck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

