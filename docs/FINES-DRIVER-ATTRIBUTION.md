# Driver-based traffic fines: assignment history and automatic driver matching

This extends the existing traffic fines module (`server/src/routes/fines.ts`, `src/features/fines`). It does not add a second fines module, payment engine, driver register or vehicle register.

## Principle

A traffic notice is linked to the driver who was **assigned to the vehicle at the offence date and time**. It is never linked to whoever drives the vehicle today. When the system cannot be sure, it does not choose a driver. It says why and sends the notice for review.

A linked driver is not a finding of fault. Drivers can dispute a notice or ask for a correction, and the notice, its history and its payments are never erased.

## Data model (migration `20261220090000_driver_fine_attribution`)

| Object | Purpose |
|---|---|
| `VehicleAssignment` | Who was assigned to which vehicle, from `startsAt` to `endsAt` (open means current). Fields: `exclusive` or shared, `evidence` (`recorded` or `inferred`), status `active`/`ended`/`void`, reason, who recorded it and who ended it, plus a JSON history. |
| `FineNotice` (extended) | `offenceTime`, `offenceAt`, `attributionStatus`, `attributionMethod`, `attributionConfidence`, `attributionReason`, `attributionAssignmentId`, `suggestedDriverId`, `attributionCandidates`, `attributedAt`, `attributedBy`. The existing `driverId` is reused as the linked driver. |
| `FineAttributionEvent` | Append-only log of every automatic match, confirmation, correction, assignment and request decision. |
| `FineAttributionRequest` | A request to identify or correct the driver, with its decision. |

Database protections:
- **Overlap.** The PostgreSQL exclusion constraint `VehicleAssignment_no_overlap` (btree_gist) stops two exclusive assignments overlapping on one vehicle. Void rows are exempt.
- **Assignment history.** A trigger blocks deleting or truncating assignments, moving an assignment to another organisation, vehicle or driver, and editing a void row. Mistakes are voided with a reason.
- **Attribution events.** A trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` on `FineAttributionEvent`.

The backfill is cautious:
- Each vehicle's current driver becomes an active assignment. Its start comes from the audit log's latest "assigned" entry when there is one (`recorded`). Otherwise it is assumed from the vehicle's creation date (`inferred`, shown as "Start assumed").
- Notices that already had a driver keep it, marked `legacy_verified`.
- Every other existing notice goes to `manual_review`.

## Matching algorithm (`src/domain/fineAttribution.ts`, shared by server and demo)

1. **Offence instant.** The offence date plus time is read as Central Africa Time (UTC+02:00, no daylight saving). With no time, the engine considers the whole local day.
2. **Vehicle not found.** If the registration matches no vehicle in the organisation, the result is `unverified` and the reviewer is asked to check the registration. Registrations are looked up only inside the notice's own organisation, so the same plate in another organisation is never used.
3. **Relevant periods.** Only the vehicle's non-void assignments covering the instant (or overlapping the day) count.
4. **No period applies.** The result is `unassigned`, and the reason names the neighbouring periods ("the previous assignment ended …").
5. **One driver applies:**
   - if the start date is only assumed (`inferred`): `manual_review`;
   - if the notice is not yet verified: `unverified`, with the driver kept only as `suggestedDriverId` and the notice not linked;
   - otherwise: `matched`, with confidence `high` (time given) or `medium` (date only).
6. **Several drivers apply** (a shared vehicle, or a handover that day with no offence time): `ambiguous`, listing every candidate.

Decisions made by a reviewer (`reviewer_confirmed`, `reviewer_corrected`, `reviewer_assigned`, `reviewer_unassigned`, `legacy_verified`) are never overridden by automatic re-matching. Matching runs again in these cases:
- after a notice is created, imported, edited or verified;
- after any assignment change on the vehicle;
- when someone asks for it ("Re-run matching").

Editing a notice's vehicle or offence date/time clears any earlier decision and matches it again, because the old decision no longer applies.

## Reviewing and correcting

`POST /fines/notices/:id/attribution` (`fines.attribution.manage`). Every action needs a reason of at least 5 characters and is audited:
- `confirm`: accept the suggested driver or one of the candidates;
- `correct`: link a different driver;
- `assign`: link a driver after investigation (for example from a trip sheet);
- `unassign`: record that there is no identifiable driver;
- `rematch`: clear the decision and match again.

Each action shows the earlier link and the evidence, and appends an event.

Requests from staff:
- `POST /fines/notices/:id/attribution-requests` (`fines.attribution.request`) submits a request. Each requester can have one open request per notice.
- `POST /fines/attribution-requests/:id/decision` (`fines.attribution.manage`) accepts or rejects it. The requester cannot decide their own request.
- `POST /fines/attribution-requests/:id/withdraw` lets the requester withdraw it.

Verification:
- `POST /fines/notices/:id/verify` still verifies the amount and the notice.
- Setting the driver there now also requires `fines.attribution.manage`. Without it the driver comes from the assignment history.

## Payments stay as they were

- **Bulk payment.** `POST /fines/payments/bulk` (`fines.payment.initiate`, `Idempotency-Key`, 1–100 notices) opens the official-portal handoff for each payable notice. It reuses the single-notice checks: verified, amount verified, no open dispute, no open attempt. Totals are reported per currency and never combined. It never marks anything paid.
- **Paid status.** A notice becomes Paid only when a second person verifies the official receipt, as before. Driver attribution never changes payment status.

## Driver view

- `GET /fines/drivers/:driverId` returns:
  - totals: linked, outstanding, paid, disputed, not verified and suggested-only;
  - the verified outstanding amount for each currency;
  - the driver's notices, including those only suggested;
  - their vehicles, payments and receipts, and the identification log.
- Assignment history endpoints:
  - `GET /vehicles/:id/assignments` and `GET /drivers/:id/assignments`;
  - `POST /vehicles/:id/assignments` (record a past period);
  - `POST /vehicles/:id/assignments/:aid/end`, `…/void` and `…/confirm-start`.
  - All need `drivers.assign`.

## Interface

- **Fines Centre:**
  - Overview: a second row of tiles for linked, no driver, awaiting review and needs verification.
  - Notices list: filters for driver, vehicle, driver link and offence date; a Driver column; row selection for bulk payment.
  - New **Drivers** tab: outstanding by driver, with repeat notices (3 or more in 12 months, labelled as not a finding).
  - New **Review** tab: the review queue and open requests.
- **Notice panel:** a driver identification section with actions, requests and the log.
- **Driver profile:**
  - new **Traffic fines** tab with filters for date, vehicle, fine status and payment status;
  - assignment history on the Vehicles tab.
- **Vehicle profile:** assignment history on the Overview tab.

## Permissions

| Permission | Granted to |
|---|---|
| `fines.attribution.manage` (sensitive) | administrator, compliance manager, fleet manager |
| `fines.attribution.request` | administrator, compliance manager, fleet manager, operations manager |

All checks are on the server. The client only hides controls.

## Known limitations

- **Time zone.** It is fixed at Central Africa Time. There is no per-organisation time-zone setting yet.
- **Driver self-service.** Drivers are not platform users yet, because there is no link between a driver and a user account. Disputes and correction requests are raised by staff holding `fines.attribution.request`. A driver portal belongs to the Driver Management phase.
- **Deadlines.** Notices have no official payment due date, so deadline reminders are not generated.
- **Backfill.** Only each vehicle's current driver is reconstructed. Earlier periods must be recorded from dispatch logs or trip sheets ("Record past assignment").
- **Imports.** Notifications are not sent for each imported row. The import summary is the notice.
