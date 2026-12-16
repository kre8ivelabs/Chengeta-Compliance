-- Driver-based traffic fine attribution: vehicle assignment history, offence
-- time and attribution fields on notices, an append-only attribution log and
-- attribution correction requests.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- AlterTable
ALTER TABLE "FineNotice" ADD COLUMN     "attributedAt" TIMESTAMP(3),
ADD COLUMN     "attributedBy" TEXT,
ADD COLUMN     "attributionAssignmentId" TEXT,
ADD COLUMN     "attributionCandidates" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "attributionConfidence" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "attributionMethod" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "attributionReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "attributionStatus" TEXT NOT NULL DEFAULT 'unassigned',
ADD COLUMN     "offenceAt" TIMESTAMP(3),
ADD COLUMN     "offenceTime" TEXT,
ADD COLUMN     "suggestedDriverId" TEXT;

-- CreateTable
CREATE TABLE "VehicleAssignment" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'active',
    "exclusive" BOOLEAN NOT NULL DEFAULT true,
    "evidence" TEXT NOT NULL DEFAULT 'recorded',
    "vehicleLabel" TEXT NOT NULL,
    "driverName" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "assignedBy" TEXT NOT NULL,
    "assignedById" TEXT,
    "endedBy" TEXT,
    "endedById" TEXT,
    "endReason" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FineAttributionEvent" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "fromDriverId" TEXT,
    "fromDriverName" TEXT,
    "toDriverId" TEXT,
    "toDriverName" TEXT,
    "method" TEXT NOT NULL,
    "assignmentId" TEXT,
    "reason" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "actor" TEXT NOT NULL,
    "actorId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FineAttributionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FineAttributionRequest" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "proposedDriverId" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "requestedBy" TEXT NOT NULL,
    "requestedById" TEXT,
    "resolvedBy" TEXT,
    "resolvedById" TEXT,
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FineAttributionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleAssignment_organisationId_vehicleId_startsAt_idx" ON "VehicleAssignment"("organisationId", "vehicleId", "startsAt");

-- CreateIndex
CREATE INDEX "VehicleAssignment_organisationId_driverId_startsAt_idx" ON "VehicleAssignment"("organisationId", "driverId", "startsAt");

-- CreateIndex
CREATE INDEX "FineAttributionEvent_organisationId_noticeId_at_idx" ON "FineAttributionEvent"("organisationId", "noticeId", "at");

-- CreateIndex
CREATE INDEX "FineAttributionRequest_organisationId_status_idx" ON "FineAttributionRequest"("organisationId", "status");

-- CreateIndex
CREATE INDEX "FineAttributionRequest_organisationId_noticeId_idx" ON "FineAttributionRequest"("organisationId", "noticeId");

-- CreateIndex
CREATE INDEX "FineNotice_organisationId_driverId_idx" ON "FineNotice"("organisationId", "driverId");

-- CreateIndex
CREATE INDEX "FineNotice_organisationId_attributionStatus_idx" ON "FineNotice"("organisationId", "attributionStatus");

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FineAttributionEvent" ADD CONSTRAINT "FineAttributionEvent_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FineAttributionEvent" ADD CONSTRAINT "FineAttributionEvent_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "FineNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FineAttributionRequest" ADD CONSTRAINT "FineAttributionRequest_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FineAttributionRequest" ADD CONSTRAINT "FineAttributionRequest_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "FineNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Exclusive assignments of one vehicle may never overlap, even for writes
-- that bypass the API. Periods are half-open: [startsAt, endsAt).
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_no_overlap"
  EXCLUDE USING gist ("organisationId" WITH =, "vehicleId" WITH =, tsrange("startsAt", "endsAt", '[)') WITH &&)
  WHERE (exclusive AND status <> 'void');

ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_period_check"
  CHECK ("endsAt" IS NULL OR "endsAt" > "startsAt");
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_status_check"
  CHECK (status IN ('active', 'ended', 'void') AND (status <> 'active' OR "endsAt" IS NULL) AND (status <> 'ended' OR "endsAt" IS NOT NULL));

-- Assignment history is kept: rows are never deleted, never moved to another
-- organisation, vehicle or driver, and a voided row is final.
CREATE OR REPLACE FUNCTION vehicle_assignment_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'vehicle assignment history cannot be deleted (% rejected)', TG_OP USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."organisationId" <> OLD."organisationId" OR NEW."vehicleId" <> OLD."vehicleId" OR NEW."driverId" <> OLD."driverId" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'the vehicle, driver and organisation of an assignment cannot be changed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status = 'void' THEN
    RAISE EXCEPTION 'a voided assignment cannot be changed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vehicle_assignment_no_delete BEFORE UPDATE OR DELETE ON "VehicleAssignment"
  FOR EACH ROW EXECUTE FUNCTION vehicle_assignment_protect();
CREATE TRIGGER vehicle_assignment_no_truncate BEFORE TRUNCATE ON "VehicleAssignment"
  FOR EACH STATEMENT EXECUTE FUNCTION vehicle_assignment_protect();

-- The attribution log is append-only, like the audit trail.
CREATE OR REPLACE FUNCTION fine_attribution_event_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'fine attribution events are append-only (% rejected)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fine_attribution_event_no_update BEFORE UPDATE OR DELETE ON "FineAttributionEvent"
  FOR EACH ROW EXECUTE FUNCTION fine_attribution_event_immutable();
CREATE TRIGGER fine_attribution_event_no_truncate BEFORE TRUNCATE ON "FineAttributionEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION fine_attribution_event_immutable();

-- Carry the current driver of each vehicle into the history. When the audit
-- trail shows when that driver was assigned, the assignment starts then and
-- counts as recorded. Otherwise the start is unknown: it is set to when the
-- vehicle was added and marked inferred, so notices that depend on it go to
-- review instead of being linked automatically.
INSERT INTO "VehicleAssignment" ("id", "organisationId", "vehicleId", "driverId", "startsAt", "status", "exclusive", "evidence", "vehicleLabel", "driverName", "reason", "assignedBy", "history", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, v."organisationId", v.id, d.id,
       COALESCE(a.at, v."createdAt"), 'active', true,
       CASE WHEN a.at IS NULL THEN 'inferred' ELSE 'recorded' END,
       v."fleetNumber" || ' · ' || v.registration, d."firstName" || ' ' || d."lastName",
       CASE WHEN a.at IS NULL THEN 'Current driver when assignment history began; start date not known.' ELSE 'Current driver when assignment history began; start taken from the audit trail.' END,
       'Assignment history migration',
       jsonb_build_array(jsonb_build_object('at', now(), 'actor', 'Assignment history migration', 'action', 'carried_over')),
       now(), now()
FROM "Vehicle" v
JOIN "Driver" d ON d.id = v."driverId" AND d."organisationId" = v."organisationId"
LEFT JOIN LATERAL (
  SELECT e.at FROM "AuditEvent" e
  WHERE e."organisationId" = v."organisationId" AND e."vehicleId" = v.id AND e."driverId" = d.id AND e.action = 'assigned'
  ORDER BY e.at DESC LIMIT 1
) a ON true;

-- Existing notices. A driver recorded on a verified notice stays linked, as a
-- reviewer's decision. The rest wait for matching against the history.
UPDATE "FineNotice" SET
  "attributionStatus" = 'matched', "attributionMethod" = 'legacy_verified', "attributionConfidence" = 'confirmed',
  "attributionReason" = 'Driver recorded when the notice was verified, before automatic matching.',
  "suggestedDriverId" = "driverId", "attributedAt" = "updatedAt", "attributedBy" = "driverVerifiedBy"
WHERE "driverId" IS NOT NULL;

UPDATE "FineNotice" SET
  "attributionStatus" = 'manual_review',
  "attributionReason" = 'Recorded before automatic driver matching. Run matching to check the assignment history.'
WHERE "driverId" IS NULL;
