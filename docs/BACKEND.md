# CHENGETA Compliance API (server/)

The API is a Node.js (Express 5) service over PostgreSQL, using Prisma for
schema, migrations and queries. It is tenant-isolated on the server: every
request for organisation data is authorised against the caller's membership
before any query runs, and every query is scoped by `organisationId`.

The API uses the **same compliance engine** as the web app
(`src/domain/compliance`), so a score shown in the browser is the score the
API computes. There is one engine and one set of rules.

CHENGETA manages company compliance records. The API does not register
vehicles, transfer ownership, issue official documents, or connect to any
authority, insurer or payment provider.

## Running it

Requirements: Node.js 22+, PostgreSQL 14+.

```bash
cd server
npm install
cp .env.development.example .env   # then fill DOWNLOAD_SIGNING_SECRET and SEED_PASSWORD
npm run prisma:generate
npm run db:migrate                 # applies prisma/migrations
npm run db:seed                    # optional sample data (never in production)
npm run dev                        # http://localhost:4000
```

To run the web app against it, set `VITE_DATA_SOURCE=api` and
`VITE_API_BASE_URL=http://localhost:4000/api/v1` in the root `.env`, and set
`WEB_ORIGIN` in `server/.env` to the web app's origin.

Tests (`npm test` in `server/`) rebuild the `chengeta_test` database from the
migrations on each run. Override it with `TEST_DATABASE_URL`; the suite refuses
any database whose name does not end in `_test`.

## Environments

| File | Purpose |
|---|---|
| `server/.env.development.example` | Local development. |
| `server/.env.staging.example` | Staging. Values come from the platform's secret store. |
| `server/.env.production.example` | Production. Values come from the platform's secret store. |

Configuration is validated at start-up (`src/env.ts`). Staging and production
refuse to start with placeholder or development secrets, or with non-https
origins. No secret is committed, and the web app never receives one: the only
`VITE_*` values are the API URL and the data-source switch.

## Security model

| Control | Where | Notes |
|---|---|---|
| Sessions | `routes/auth.ts`, `middleware/auth.ts` | Random 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in staging/production). Only its SHA-256 is stored. Logout revokes the session server-side. |
| Passwords | `security.ts` | scrypt (N=2^15) with a per-user salt. Unknown accounts take the same time to reject. |
| Login protection | `routes/auth.ts` | Lockout after `LOGIN_MAX_ATTEMPTS` failures for `LOGIN_LOCK_MINUTES`; per-IP rate limit; one generic error message for every failure. |
| CSRF | `middleware/security.ts` | State-changing requests need `X-Requested-With: chengeta-web` (forces a CORS preflight) and a matching `Origin` when present. |
| CORS | `middleware/security.ts` | Credentialed CORS for `WEB_ORIGIN` only. |
| Tenant isolation | `middleware/auth.ts` (`requireTenant`), `tenant.ts` | `X-Organisation-Id` must name an organisation where the caller has an active membership. A foreign or made-up organisation gets the same 403. Every lookup filters on `organisationId`, so another organisation's record id returns 404, whether it is in the URL or the body. |
| RBAC | `access/rbac.ts`, `access/middleware.ts`, `context.ts` (`requirePermission`) | Dotted permissions (`vehicles.create`, `fines.payment.verify`, …) from `src/domain/permissions.ts`, resolved from the member's default or custom role on every request. Reads need the module's read permission (`routePolicy`); writes check a route-specific permission. Custom roles cannot hold permissions their creator lacks or any platform permission. The web app's checks are for display only; the API decides. See `docs/RBAC-ENTITLEMENTS.md`. |
| Verification | `routes/compliance.ts` | Capturing a record or uploading a document never verifies it. Verification is a separate action needing `compliance.verify` (records) or `documents.verify` (documents), and it is audited. |
| Audit trail | `audit.ts`, migration `audit_append_only` | Append-only. A database trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` on `AuditEvent`, so even code that bypasses the API cannot change history. There are no audit write routes. |
| Documents | `routes/documents.ts`, `storage.ts` | Type is decided from file content (magic bytes), not the name or browser. Size is limited. Files are stored privately under random names with a SHA-256 checked on download. Downloads use a signed, short-lived link bound to one user and organisation, and the user's session and membership are checked again. Every link request is audited. Deletion is a soft delete, with a reason, and is blocked for documents supporting a current record. |
| Platform roles | `src/domain/platformPermissions.ts`, `platform.ts` | Five CHENGETA staff roles (Super Administrator, Operations, Finance, Support Officer, Auditor). Every `/platform` route checks the caller's role permission on the server; sensitive actions (suspension, pricing, terms, payment confirmation, voids, staff changes) require a recorded reason of 10–500 characters and are written to the platform audit log. Public registration can never create a staff account. |
| Support access | `routes/organisation.ts`, `routes/support.ts` | CHENGETA platform administrators have no access to customer data by default. A customer's organisation administrator grants time-limited (max 72 h), read-only access, with or without document files, and can revoke it. Every request made under a grant is written to the customer's audit trail. |
| Plan entitlements | `access/entitlements.ts`, `access/middleware.ts`, `commercial.ts` | Every organisation route maps to one of 30 modules. Plan modules, add-ons and staff overrides (`OrganisationModuleEntitlement`) give 403 `not_in_plan` outside them. The configurable lifecycle policy gives 402 `subscription_restricted` or `subscription_inactive` by subscription state. Vehicle and user limits still apply. Limits and prices come from the `Plan` table and its versioned history and are not changed by module edits. |
| Access audit | `access/audit.ts`, migration `module_entitlements_rbac` | Append-only `AccessAuditEvent` for role, permission, membership, entitlement and policy changes, refused requests, sensitive exports and support access, with actor type, before/after, reason and request id. Secret-like keys are redacted. |
| CHENGETA billing | `routes/billing.ts`, `routes/platformAdmin.ts`, migration `phase7_onboarding_billing_support` | A customer's reported payment reference only marks the invoice `payment_reported`. A subscription becomes active only when CHENGETA finance confirms the money against the invoice (with a reason), which records a receipt and a ledger credit. Issued invoices are frozen by a database trigger; payments, pricing changes, subscription and ticket history are append-only. There is no customer wallet or stored balance. |
| Headers | `app.ts` | Helmet, a `default-src 'none'` CSP for API responses, no `X-Powered-By`. |
| Errors | `app.ts` | Clients get `{ code, message, details? }`; server errors are logged with a request id and never expose stack traces. |
| Health | `routes/health.ts` | `/health` (liveness) and `/health/ready` (database). They reveal no versions or configuration. |

### Rate limiting caveat

The limiter in `middleware/security.ts` keeps counts in memory, which is
correct for one API instance. With several instances behind a load balancer,
apply the limits at the load balancer or move the counters to a shared store
(for example Redis). Set `TRUST_PROXY` to the number of proxies in front of
the API so client addresses are read correctly.

### Malware scanning

No scanner is connected. Uploaded documents carry `scanStatus:
"not_configured"`, and the web app shows that. Connect a scanner (for
example ClamAV or a cloud scanning service) in `routes/documents.ts` before
accepting files from untrusted parties.

### Email

No email provider is integrated yet. Every message the API would send
(verification, invitations, password resets, staff set-password links) is
stored in `OutboundEmail` with status `not_sent`, and responses say
`emailSent: false`; nothing ever claims a message was delivered.

- Invitation links are returned to the inviting administrator, who passes
  them on over a trusted channel. Staff set-password links are returned to the
  super administrator who created the account.
- Verification and reset links are returned in the response **only** when
  `EMAIL_LINKS_IN_RESPONSE=true`, which the server refuses in staging and
  production. In production, customers without a provider must ask CHENGETA
  support to confirm their address.
- To connect a provider, deliver the `OutboundEmail` rows from a worker (or in
  `src/email.ts`) and mark them sent; no route needs to change.

## API coverage

Implemented on the server, and covered by integration tests:

- Auth: login, logout, session; email verification (`POST /auth/activate`,
  `POST /auth/verification`); password reset (`/auth/password/forgot`,
  `/auth/password/reset`); invitations (`GET /auth/invitations/:token`,
  `POST /auth/invitations/:token/accept`).
- Registration: `POST /registrations` (public, rate limited, optional
  `Idempotency-Key`; retries return the first result, duplicates of the
  administrator email, organisation name or registration number get 409).
- `GET /organisations/mine`.
- Members: `GET /members`, `POST /members/invitations`,
  `GET /members/invitations`, `POST /members/invitations/:id/renew|revoke`,
  `PATCH /members/:id` (role, custom role, status; last administrator protected;
  no self-change; no escalation), `GET /members/:id/access`.
- Access: `GET /access/me`, `GET /access/permissions`, `GET /access/audit`.
- Roles: `GET /roles`, `POST /roles`, `PATCH /roles/:id` (edit, retire, restore).
- Platform entitlements: `GET /platform/entitlements`,
  `PUT /platform/plans/:code/modules`, `PUT /platform/addons/:code`,
  `GET|POST /platform/organisations/:id/entitlements`,
  `POST /platform/organisations/:id/entitlements/:entitlementId/revoke`,
  `PUT /platform/access-policy`, `GET /platform/access-audit`.
- Onboarding: `GET /onboarding`, `POST /onboarding/steps/:step` (save and resume).
- Imports: `POST /imports/vehicles|drivers` (`dryRun`, `fileName`, column
  `mapping`), `GET /imports`, `GET /imports/:id`,
  `GET /imports/:id/failed-rows.csv`.
- Vehicles:
  - list, get, create, update (chassis validation and duplicate check), bulk status;
  - driver assignment;
  - records, evaluation, documents, activity.
- Drivers:
  - list, get, create (with first licence and certificate records), update;
  - records, evaluation, documents, activity.
- Compliance:
  - `GET /compliance/records`, `GET /compliance/profiles`;
  - create, renew, correct and verify records.
- Documents: upload, list, review, soft delete, signed download links.
- Audit: `GET /audit` (paged, filterable, read-only).
- `GET/PATCH /settings`, `GET /subscription`.
- CHENGETA billing (customer): `GET /billing`, `POST/DELETE /billing/plan-change`,
  `POST /billing/activate`, `POST /billing/cancellation`,
  `POST /billing/invoices/:id/payment-reference`.
- Help and support (customer): `GET /help/articles`, `GET/POST /support/tickets`,
  `GET /support/tickets/:id`, `POST /support/tickets/:id/comments|close|reopen`,
  `GET /support-access`, `POST /support-access/requests/:id/grant|decline`,
  `POST /support-access/grants/:id/revoke`.
- Platform administration (`/platform`, CHENGETA staff, permission per route):
  - `GET /me`, `GET /overview`, `GET /organisations`, `GET /organisations/:id`;
  - `POST /organisations/:id/status`, `POST /organisations/:id/members/:userId/unlock`;
  - `POST /organisations/:id/subscription` (extend trial, change plan, custom terms, module overrides, cancel, reinstate);
  - `GET /pricing`, `GET /commercial`, `PUT /plans/:code`, `PUT /commercial-settings`;
  - `GET /invoices`, `POST /invoices/:id/confirm-payment|reject-report|void`;
  - `GET /staff`, `GET /support/tickets`, `GET/PATCH /support/tickets/:id`, `POST /support/tickets/:id/comments` (replies and internal notes);
  - `GET /support-access`, `POST /support-access/requests`;
  - `GET /audit`, `GET /health`, `GET/POST /users`, `PATCH /users/:id`;
  - `POST /jobs/subscription-cycle`.
- Payments (the money path; see "Payments" below):
  - obligations: record, verify (by a second person), cancel with ledger reversal;
  - payment requests from verified obligations, one per beneficiary and currency;
  - approval and rejection under the organisation's maker-checker policy;
  - payment attempts with `Idempotency-Key`, status lookup, signed provider notifications;
  - direct payments to a beneficiary's own channel, confirmed by a second person;
  - refunds (request, approve by another person, complete), receipts, ledgers, approval policy;
  - platform: provider evidence and modes, beneficiaries, webhook log.
- Compliance operations (WS12, plan module `compliance_operations`):
  - insurance: `GET/POST /insurance/insurers`, `PUT /insurance/insurers/:id`,
    the same for `/insurance/brokers`, `GET/POST /insurance/claims`,
    `POST /insurance/claims/:id/status` (claim flow enforced);
  - tolls: `GET/POST /tolls/accounts` (no balances, never "connected"),
    `GET/POST /tolls/transactions`, `POST /tolls/transactions/import`
    (dry run first; duplicate references refused per account),
    `POST /tolls/transactions/reconcile`;
  - VID: `GET/POST /inspections`, `POST /inspections/:id/outcome` (a pass
    captures a roadworthiness record that still needs verification),
    `POST /inspections/:id/cancel`, `POST /inspections/:id/actions/:actionId/complete`.
- Alerts and notifications (plan module `renewals`): `GET /alerts`,
  `GET /alerts/summary`, `GET/PATCH /alerts/:id`, `POST /alerts/:id/acknowledge`,
  `POST /alerts/:id/comments`, `PUT /alerts/rules`, `GET /notifications/log`,
  `GET /notifications`, `POST /notifications/read|read-all`. Alerts are
  reconciled from stored data with the shared rules in `src/domain/alerts.ts`
  under a per-organisation advisory lock; email, SMS and WhatsApp attempts
  are logged "not sent" until a provider is configured.
- Fleet compliance check (WS13): `POST /compliance/checks` (permission
  `compliance.check`; one run at a time per organisation),
  `GET /compliance/checks`, `GET /compliance/checks/:id`,
  `GET /compliance/checks/:id/export.csv` (permission `compliance.export`,
  audited). Each run stores its summary, the policy in force and one
  finding per vehicle. Every finding carries its source (Live / verified,
  Imported, Manually recorded, Pending verification, Not connected,
  Stale / unavailable), when it was last checked and recorded, and whether
  an external source was consulted. "Live" requires an integration in
  state Live (`server/src/integrationStatus.ts`); none is Live, so no result
  claims a government or provider system was consulted.
- Traffic fines (module `traffic_fines`): `GET /fines/summary`,
  `GET /fines/notices` (filters `q`, `paymentStatus`, `verification`,
  `disputeStatus`, `vehicleId`), `GET /fines/notices/:id`, `POST /fines/notices`,
  `POST /fines/notices/import` (dry run first), `PATCH /fines/notices/:id`
  (resets verification), `POST /fines/notices/:id/verify`,
  `POST /fines/notices/:id/cancel`, `POST /fines/notices/:id/payments`
  (official-portal handoff; `Idempotency-Key` header required, a replay
  returns the same attempt, a second key while one is open is refused),
  `POST /fines/attempts/:id/status`, `POST /fines/notices/:id/receipts`,
  `POST /fines/receipts/:id/verification` (maker-checker: the recorder cannot
  verify), `POST /fines/notices/:id/disputes`, `POST /fines/disputes/:id/status`,
  `GET /fines/payments`, `GET /fines/export.csv` (audited),
  `GET /fines/providers`, `PUT /fines/providers/:code/connection`,
  `POST /fines/providers/:code/health`. A notice is Paid only when an
  official receipt is verified by a second person; CHENGETA holds no funds.
  PayMyFines is Not connected and has no API: see
  [PAYMYFINES_ASSESSMENT.md](PAYMYFINES_ASSESSMENT.md). Open notices raise an
  `outstanding_fine` alert with escalation, only for plans with the module.
- Health checks.

Not yet available on the server. These answer
`501 not_available`, and the web app shows "not available on this server"
instead of data:

- dashboard summary;
- integrations, intelligence, finance, workflows, reports, search;
- payments centre overview, statement import, fee schedule, quotations,
  reconciliation;
- in CHENGETA billing administration: service fees and service invoices,
  manually issued invoices, credit notes, CHENGETA refunds and provider
  settlement records. In API mode the web app hides these actions and says
  they are not yet available.

In demonstration mode all of these work in the browser from the dedicated
mock services. The mock services define the request and response contracts
(`src/services/*`), and the shared domain modules (`src/domain/*`: alerts,
workflows, finance, intelligence, history) are already importable by the
server, so porting a module means writing its routes and tables, not its
rules.

## Tests

`server/test/`:

| Suite | Covers |
|---|---|
| `tenant-isolation.test.ts` | Foreign organisation header is rejected the same as a made-up one. Another organisation's ids in URLs and bodies return 404. Nothing in the other organisation changes. Uploads cannot target or be linked to another organisation. Audit and organisation lists are scoped. |
| `rbac.test.ts` | Permission matrix for vehicle writes, verification and audit reads. Auditor is read-only. Capture is never verification. 401 without a session. |
| `security.test.ts` | Audit immutability in the database. No audit write routes. Upload type and size checks. Private storage and signed links (other user, no session, tampered, expired, forged). Retention rules on delete. Renewal history. Validation. CSRF. Cookie flags. Lockout. Login rate limit. Security headers. CORS. Logout revocation. Plan limit. Read-only after trial. Support access (none by default; read-only; scoped; audited; revocable). Health. |
| `access.test.ts` | Plan modules, legacy keys, add-ons and overrides with audit; expired overrides; customers cannot change entitlements; plan module edits keep prices and use an optimistic lock; lifecycle states (trial and past due full, suspended/cancelled/expired restricted, restore); configurable policy; Finance Officer and Auditor matrices; refused requests audited; custom roles (immediate effect, escalation refused, database CHECK on platform permissions, last administrator, retire rules, cross-organisation role refused, composite foreign key); deactivation revokes sessions; support grant read-only without exports; organisation administrators get no platform access; access audit append-only with redaction. |
| `env.test.ts` | Configuration validation and production safeguards. |
| `onboarding.test.ts` | Registration creates one organisation, administrator and trial and never a staff account; idempotent retries; duplicate administrator, name and registration number refused, also under a race; CORS allows `Idempotency-Key`; verification before inviting; single-use activation links; invitation acceptance, expiry, withdrawal (including from the users list); invite permissions, user limits and staff separation; last-administrator protection; password reset ends sessions; onboarding save and resume. |
| `imports.test.ts` | Column mapping; dry run creates nothing; duplicate fleet numbers, registrations and chassis numbers (in the file and in the register); chassis and driver validation; capacity limits; import history and failed-row CSV; permissions and tenant isolation of import history. |
| `billing.test.ts` | Ended trial is read-only but billing stays reachable; activation waits for finance confirmation and never follows a customer report; upgrades with prorated invoices and scheduled downgrades with usage checks; only billing managers change plans; past due, suspension after the grace period and recovery on confirmed payment; issued invoices immutable when prices change (also against direct SQL); rejecting unmatched reports and voiding with a reason; full-balance confirmation; admin view restricted to finance and pricing staff. |
| `platform.test.ts` | Ticket isolation by organisation; the full support workflow with internal notes never shown to customers, reopening and its window; support access none by default, read-only under a grant, gone after expiry; customers kept out of `/platform`; each staff role's permissions; suspension with a reason makes the organisation read-only; organisation metadata without customer records; module entitlements enforced by the API; staff account management; cross-tenant attempts by header, id and query. |
| `operations.test.ts` | Insurance directory per organisation; claims only under a policy held for the vehicle and only along the claim flow; toll accounts never connected and without balances; duplicate transaction references refused, dry-run imports change nothing, replayed files import nothing; reconciliation needs a vehicle or a note; a VID pass creates a roadworthiness record that is still pending verification; failures need defects; alert reconciliation is idempotent and isolated; resolution needs a note; no email/SMS/WhatsApp attempt is ever logged as delivered; plan modules enforced. |
| `fleetCheck.test.ts` | Eligible vehicles only; every source Not connected and never Live; pending, manually recorded and missing requirements labelled as such with last-checked dates; history and audit per organisation; CSV export neutralises formulas and needs the export permission; auditors cannot run checks; a concurrent second run is refused. |
| `fines.test.ts` | Notices recorded unverified and matched to vehicles; duplicate references refused; CSV import dry run; summary per currency; export audited; payment refused while unverified or disputed; Idempotency-Key replay returns the same attempt and a second key is refused; opening the portal or "awaiting receipt" never marks Paid; failed attempts need a note; the receipt recorder cannot verify it and only a second person makes the notice Paid; duplicate receipt numbers and future dates refused; mismatched amounts need a reason; upheld disputes need an official reference and cancel the notice; PayMyFines Not connected with health unavailable; credentials encrypted, never returned, and refused without `PROVIDER_SECRET_KEY`; no email, SMS or WhatsApp logged as delivered; cross-organisation access 404; outstanding-fine alerts only with the module; plans without the module get 403. |
| `payments.test.ts` | Unverified amounts never payable; recorder cannot verify; one request per beneficiary and currency; no double requesting; maker-checker above the limit; auditor cannot approve; `Idempotency-Key` required, replayed, and safe under concurrent duplicates; nothing paid without a signed notification; forged and stale signatures rejected and logged; replays ignored; partial, failed and retried payments; unbuilt providers refused; direct payments need a second person; refunds need a different approver and reopen obligations; ledger append-only and USD/ZWG only at the database level; tenant isolation; audit entries; only staff change providers; live mode refused without evidence; simulator refused in production. |

## Payments

Money is held in integer minor units. Every row has one currency (USD or
ZWG, enforced by database constraints); balances are computed per currency
and never added together.

- **Only confirmed money counts.** A request becomes paid only through
  `applyOutcome` (`src/payments/engine.ts`), reached from a signed provider
  notification, a provider status lookup, or a second person confirming a
  direct payment. A browser redirect to a "success" page changes nothing.
- **Idempotency.** `POST /payments/requests/:id/transactions` and
  `/direct-payments` need an `Idempotency-Key` header. The key is unique per
  organisation in the database, so a retried or double-clicked request
  returns the original transaction.
- **Concurrency.** Money-changing operations run in serializable
  transactions with retries, and payment requests carry a version that every
  status change must match.
- **Webhooks.** `POST /api/v1/webhooks/payments/:providerId` takes the raw
  body, outside the session and CSRF checks, and is rate limited. Every
  notification is logged (`WebhookEvent`), valid or not. A processed event id
  is stored in `ProcessedWebhook` (primary key), so a replay cannot apply twice.
- **Providers.** `src/payments/providers.ts` puts each provider behind one
  interface. Only the built-in simulator is implemented. Paynow, Payonify,
  Pesepay and EcoCash report whether their credentials are present in the
  environment, but refuse payments with `503 provider_not_implemented` until
  their integrations are built, tested in sandbox and certified. Live mode
  also needs a signed agreement, certification and a live test recorded by
  CHENGETA staff (`modeBlocker`). See `docs/PAYMENT_PROVIDERS.md`.
- **Secrets.** Merchant credentials and the simulator signing key come only
  from the server environment (`.env.*.example`). They are never stored in
  the database, returned by the API or present in the web app.
- **Settlement.** CHENGETA collects only its own invoices. A third party is
  paid through a provider only under a recorded settlement arrangement
  (`provider_split` with an arrangement reference); otherwise the customer
  pays the beneficiary directly and records the receipt.
- **Simulator.** `PAYMENT_SIMULATOR_ENABLED=true` (development and staging
  only; refused in production) enables the simulator provider and
  `POST /payments/simulator/transactions/:id/outcome`, which sends a signed
  notification through the same receiver.

## Backup and disaster recovery

Recommended targets for production:

| Item | Target |
|---|---|
| Recovery point objective (RPO) | 15 minutes |
| Recovery time objective (RTO) | 4 hours |

**Database**

- Use a managed PostgreSQL service with automated daily snapshots and point-in-time recovery (WAL archiving).
- Keep backups for at least 35 days.
- Also take a weekly logical dump (`pg_dump --format=custom`) to storage in a second region, encrypted, with a separate access key.

**Documents**

- Store document files in an object store with versioning, server-side encryption and replication to a second region.
- Match the retention to the organisation's document retention setting (default 7 years).
- Never make the bucket public; the API is the only reader.

**Secrets**

- Keep `DOWNLOAD_SIGNING_SECRET` and the database credentials in the platform's secret store, with a recorded rotation procedure.
- Rotating the signing secret only invalidates outstanding download links, which are short-lived.

**Restore drill (quarterly)**

1. Restore the latest snapshot to an isolated environment.
2. Run `npm run db:migrate` (expect "no pending migrations").
3. Check `/health/ready`.
4. Sign in as a test user and open a vehicle profile and a document.
5. Confirm the newest audit entries are present.
6. Record the time taken against the RTO.

**Incident steps**

1. Stop writes by scaling the API to zero.
2. Restore the database to a point before the incident.
3. Restore documents from object versions.
4. Bring the API back.
5. Tell affected customers.

The audit trail cannot be edited, so the record of what happened before the incident is preserved.

**Audit retention**

- Audit rows are never deleted by the application.
- To archive rows past the organisation's audit retention period, export them to cold storage. Then use a database role that is allowed to disable the trigger, in a reviewed maintenance window.

## Phase 7 operations

### Migration

`20261215090000_phase7_onboarding_billing_support` adds registrations,
email tokens, invitations, the email outbox, import batches, subscription
events, CHENGETA invoices and payments, commercial settings and pricing
history, support tickets with messages and events, and support access
requests. It backfills existing data (platform administrators become super
administrators; existing users are treated as verified) and installs
integrity triggers: issued invoices cannot change their lines, totals,
currency or number, a void invoice stays void, invoices cannot be deleted,
and payments, pricing changes, subscription events and ticket history are
append-only. Apply it with `npm run db:migrate` before starting the new
version.

### Start-up and scheduled work

- On start the API inserts any missing default plans and the default
  commercial settings (`ensurePlans`). It never overwrites prices CHENGETA
  has edited.
- Every `SUBSCRIPTION_CYCLE_MINUTES` (default 60; `0` disables) the API runs
  the subscription cycle: ends trials, applies scheduled plan changes, renews
  periods with a renewal invoice, marks overdue invoices, moves unpaid
  subscriptions to past due and then to suspended after the grace period, and
  restores them once payment is confirmed. With several API instances, run it
  on one instance only, or call `POST /platform/jobs/subscription-cycle` from
  a scheduler and set `SUBSCRIPTION_CYCLE_MINUTES=0` elsewhere. The cycle is
  idempotent.

### Configuration added

| Variable | Default | Purpose |
|---|---|---|
| `REGISTRATION_RATE_LIMIT_PER_HOUR` | 10 | Public registrations per IP per hour. |
| `SUBSCRIPTION_CYCLE_MINUTES` | 60 | Interval of the subscription cycle; 0 disables it on this instance. |
| `INVITATION_TTL_DAYS` | 7 | Invitation link lifetime. |
| `VERIFICATION_TTL_HOURS` | 48 | Email verification link lifetime. |
| `EMAIL_LINKS_IN_RESPONSE` | false | Development and test only; refused in staging and production. |
| `PROVIDER_SECRET_KEY` | unset | 32 bytes, base64. Encrypts provider credentials (AES-256-GCM). Without it, credentials cannot be stored (503). Keep it in the secret manager, never in the web build. |
| `MFA_SECRET_KEY` | unset (required in staging/production) | 32 bytes, base64, different from `PROVIDER_SECRET_KEY`. Encrypts TOTP secrets. Without it, platform staff cannot sign in (503 `mfa_not_configured`). |
| `MFA_CHALLENGE_MINUTES` / `MFA_MAX_ATTEMPTS` / `MFA_RATE_LIMIT_PER_MINUTE` | 10 / 5 / 10 | Second-step window, wrong codes before the challenge ends, code checks per minute per address. |
| `REAUTH_WINDOW_MINUTES` | 10 | Sensitive actions need a password-and-code confirmation this recent. |
| `STAFF_SESSION_TTL_HOURS` / `STAFF_IDLE_MINUTES` | 8 / 60 | Staff session length ("remember me" does not apply) and idle timeout. |

### First staff account (owner bootstrap)

There is no web endpoint that creates or recovers a Super Admin, and no
default owner credentials. On the server, with the server's environment
(including `MFA_SECRET_KEY`), run once:

```bash
npm run owner:bootstrap -- --email owner@example.com --first-name Ada --last-name Moyo --operator "Your name" --yes
```

It refuses if any super administrator already exists, records the step in
the platform audit trail and the security trail (critical), and prints a
one-time set-password link (24 hours) once. Hand it to the owner over a
trusted channel. Setting the password confirms the email address; the first
sign-in then forces authenticator enrolment and shows ten recovery codes once.

Owner recovery (lost password or authenticator), also only from the server:

```bash
npm run owner:recover -- --email owner@example.com --reason "Lost authenticator phone" --operator "Your name" --yes
```

It removes the owner's factors and recovery codes, ends every session,
disables the old password and prints a new one-time link. Other staff are
recovered by a super administrator in the control centre (Security → Reset
two-step), which also needs a reason and a fresh re-authentication.

Later staff accounts are created in the control centre → Staff. Registration
through the website can never create staff, and the database refuses staff
accounts holding customer memberships (and the reverse). See
`docs/UNIFIED-LOGIN.md` for the sign-in, MFA and elevation design, and
`docs/WEBSITE-TRIAL.md` for the public website, self-service registration and
the 14-day free trial.

