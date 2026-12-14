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
| RBAC | `context.ts` (`requirePermission`) | Uses the shared permission matrix in `src/domain/permissions.ts`. The web app's checks are for display only; the API decides. |
| Verification | `routes/compliance.ts` | Capturing a record or uploading a document never verifies it. Verification is a separate action needing `compliance:verify`, and it is audited. |
| Audit trail | `audit.ts`, migration `audit_append_only` | Append-only. A database trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` on `AuditEvent`, so even code that bypasses the API cannot change history. There are no audit write routes. |
| Documents | `routes/documents.ts`, `storage.ts` | Type is decided from file content (magic bytes), not the name or browser. Size is limited. Files are stored privately under random names with a SHA-256 checked on download. Downloads use a signed, short-lived link bound to one user and organisation, and the user's session and membership are checked again. Every link request is audited. Deletion is a soft delete, with a reason, and is blocked for documents supporting a current record. |
| Support access | `routes/organisation.ts` | CHENGETA platform administrators have no access to customer data by default. A customer's organisation administrator grants time-limited (max 72 h), read-only access, with or without document files, and can revoke it. Every request made under a grant is written to the customer's audit trail. |
| Plan entitlements | `entitlements.ts` | The vehicle limit and read-only state after an ended trial are enforced on the server. Limits come from the `Plan` table; prices are not set in code. |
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

Password reset and invitations need an email provider. Until one is
configured, those endpoints answer `501 email_not_configured`; they never
claim a message was sent.

## API coverage

Implemented on the server, and covered by integration tests:

- Auth: login, logout, session.
- `GET /organisations/mine`.
- Vehicles:
  - list, get, create, update, bulk status;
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
- `GET/PATCH /settings`, `GET /members`, `GET /subscription`.
- Support access: customer grants and revocation; platform organisation list; access requests.
- Payments (the money path; see "Payments" below):
  - obligations: record, verify (by a second person), cancel with ledger reversal;
  - payment requests from verified obligations, one per beneficiary and currency;
  - approval and rejection under the organisation's maker-checker policy;
  - payment attempts with `Idempotency-Key`, status lookup, signed provider notifications;
  - direct payments to a beneficiary's own channel, confirmed by a second person;
  - refunds (request, approve by another person, complete), receipts, ledgers, approval policy;
  - platform: provider evidence and modes, beneficiaries, webhook log.
- Health checks.

Not yet available on the server. These answer
`501 not_available`, and the web app shows "not available on this server"
instead of data:

- dashboard summary, alerts and renewals, notifications;
- insurance (insurers, brokers, claims), tolls, inspections;
- integrations, intelligence, finance, workflows, reports, search;
- payments centre overview, statement import, fee schedule, quotations,
  reconciliation, and CHENGETA billing (`/billing`: subscriptions, invoices,
  credit notes) and pricing administration.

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
| `env.test.ts` | Configuration validation and production safeguards. |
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
