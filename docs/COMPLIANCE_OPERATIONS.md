# Compliance operations modules (Phase 4)

These modules record and track company compliance. They do not issue licences, permits, certificates or insurance cover, and they do not approve inspections. Each page shows a notice saying this.

All modules use the one per-organisation dataset (`services/mock/db.ts`) and the shared compliance engine (`src/domain/compliance`). A record's status always comes from the engine. Uploading a document never makes a requirement compliant: the record stays **Pending verification** until a user with `compliance.verify` verifies it.

## Modules

| Route | Module | What it does |
| --- | --- | --- |
| `/zinara` | ZINARA | Register of vehicle licences, road user charges and toll cards. A payments ledger shows totals per currency. |
| `/permits` | Permits | Permit register filtered by category. Categories can be configured (`organisation.settings.manage`). |
| `/insurance` | Insurance | Policies, premiums by insurer per currency, claims with a status workflow, and insurer and broker directories. |
| `/tolls` | ICEcash and tolls | Toll accounts and cards, manual and CSV-imported transactions, categories, expenditure per currency, and reconciliation (match, dispute, exclude). |
| `/inspections` | VID inspections | Bookings, outcomes, failures with corrective actions, re-inspections, history and certificate references. |
| `/renewals` | Renewals and alerts | Alert queue, notification log and alert rules. |
| `/documents` | Document centre | Every document, with review, audited download, soft delete and organisation-level uploads. |

## Rules enforced in the service layer

- **No balances.** Toll accounts have no balance field. The UI shows "Not available" until a provider connection exists.
- **Currencies stay separate.** Every amount carries its currency (USD or ZWG). Totals are grouped by currency and never added together (`components/ui/MoneyTotals.tsx`).
- **Transaction import** (`domain/csv.ts`, `domain/tolls.ts`):
  - Limits are 2 MB and 5,000 rows.
  - Required columns are checked.
  - Duplicates are detected within the file and against existing references for the account.
  - A dry run reports ready, duplicate and invalid rows before anything is saved.
  - CSV export guards against formula injection.
- **Reconciliation.** A suggested vehicle match (card first, then registration) is only a suggestion until a user confirms it. Disputing or excluding a transaction requires a note.
- **Inspections.** A pass or conditional pass records the certificate number and expiry that the user enters. It creates or renews a roadworthiness record as **Pending verification**. A fail requires defects, and a re-inspection can only follow a fail.
- **Claims.** Allowed transitions are defined in `domain/claims.ts`. The incident date must fall inside the policy period. Settling requires an amount. Rejecting or withdrawing requires a note.

## Alerts and renewals

- `domain/alertCandidates.ts` builds alert candidates from engine results. Candidate types: missing and rejected requirements, renewals, pending verification, missing documents, outstanding payments, failed inspections, and unmatched transactions (one alert per account).
- `domain/alerts.ts` reconciles candidates with existing alerts by a de-duplication key. Running it again creates nothing new.
- A renewal alert moves through the stages 90, 60, 30, 14 and 7 days, expiry, and after expiry. When the record is renewed, the alert resolves automatically.
- Each alert can be assigned, prioritised, acknowledged, commented on, resolved (with a note) and reopened. Every change is audited.
- **Notifications.** Each channel is logged honestly:
  - In-app notifications are delivered.
  - Email, SMS and WhatsApp are logged as **Not sent – provider not configured** unless a provider is connected.
  - A disabled channel is logged as disabled.
- **Rules.** Per-kind rules (enabled, channels, assignee role, escalation days) can be edited by users with `organisation.settings.manage`.

## Permissions

Every mutation calls `requirePermission` and writes an audit entry.

- Auditors are read-only.
- Verification requires `compliance.verify`.
- Export requires `reports.export`.

These frontend checks only shape the user interface. The backend (WS5) enforces the same matrix on the server.

## Tests

- **Unit:** `src/domain/__tests__/operations.test.ts` covers candidates, de-duplication and stage advance, automatic resolution on renewal, CSV parsing, toll validation and matching, and claim transitions.
- **Browser:** the browser workflow checks covered idempotent alerts, the import dry run, reconciliation, booking an inspection through to a pending certificate, claims, permit categories, document verification and role restrictions. These checks run outside the repository; they move into the repository's end-to-end suite in WS7.
