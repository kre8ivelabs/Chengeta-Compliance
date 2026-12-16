# CHENGETA Compliance: production readiness audit

Date: 16 December 2026. Branch `claude/combined-phase-4-7`, last commit `878793a`,
with 107 changed and new paths not yet committed (driver intelligence, website, pricing).

*Update, 16 December 2026: on the owner's approval this work was committed to the same branch as
separate commits (driver attribution and fines; website, pricing and enquiries; password reset fix;
this report and configuration templates). C3 is closed. Nothing was deployed.*

**Recommendation: A. NOT READY FOR PRODUCTION.**

The application code is in good shape for a controlled pilot:
- tenant isolation;
- access control;
- audit;
- trial;
- pricing.

All of that was tested against a real PostgreSQL database. It can't go live yet:
- there is no email delivery;
- there is no production infrastructure;
- the legal texts are drafts;
- the reviewed work is not committed.

The customer dashboard and reports don't work on the server yet.

Closing the four critical items (C1 to C4) makes it **B. ready for a controlled pilot**, with known
customers under a pilot agreement. Public launch also needs the high items (H1 to H7).

No penetration test was performed. The security checks below are scripted probes
and automated tests run by the development team. They are not an independent assessment.

## Evidence

Every check was run on 16 December 2026 against PostgreSQL 16 and the Express API in
this repository, using a development database.

| Check | Result |
|---|---|
| Server tests (vitest, real PostgreSQL) | 17 files, 242 tests passed |
| Frontend tests | 21 files, 162 passed; `tsc -b` clean; server `tsc` clean |
| Production builds | Demo build and API build succeed |
| Browser regression suites (18, Playwright, demonstration build and real API) | All pass (485 checks) |
| Owner bootstrap and Control Centre access journey (fresh database) | 34/34 |
| Website: 13 pages, desktop and mobile (console errors, overflow, broken links) | No problems |
| Website CTA destinations (424 links, desktop and mobile) | All correct |
| Accessibility: axe-core WCAG 2.1 A/AA on 13 pages, desktop and mobile, plus keyboard, focus, forms and mobile menu | 54/54, no violations |
| Website journey against the API (enquiry, Control Centre, legacy URLs, catalogue) | 22/22 |
| 14-day trial journey against the API (register, verify, onboarding, reminders, expiry, upgrade) | 78/78 |
| Security probes against the API | 56/57 (the one failure was the rate limiter refusing the probe itself) |
| Cross-tenant document probe | 7/7 |
| Customer acceptance journey, 18 steps, against the API | 56 pass, 3 fail (H1, H2) |
| Backup and restore drill (`pg_dump` to a new database) | Restored in 2 s: all tables, 33 triggers, 12 migrations, append-only rules active |
| Migration drift (`prisma migrate diff`) on two databases | None |
| `npm audit --omit=dev` (frontend and server) | 0 vulnerabilities |

## Findings

### CRITICAL: blocks launch

| ID | Finding | Evidence | Fix | Effort |
|---|---|---|---|---|
| C1 | **No email delivery.** Every email is recorded as `not_sent`. Production correctly refuses to return links in API responses. As a result, no new customer can confirm their email, no invitation reaches an employee, and no password can be reset. The trial can never start. | `server/src/email.ts`; `env.ts` refuses `EMAIL_LINKS_IN_RESPONSE` in production | Add a transactional email provider adapter, queue and retries. Configure SPF, DKIM and DMARC on the sending domain. | 3–5 days, plus provider account |
| C2 | **No production infrastructure.** The repository has no hosting, deployment, CI, TLS, domain, scheduled backups or monitoring. Backup and recovery exist only as a procedure (`docs/BACKEND.md`). | Repository inspection | Choose hosting. Set up managed PostgreSQL with point-in-time recovery and 35-day retention, TLS, a CI pipeline (tests, build, `prisma migrate deploy`), a secret store, and a quarterly restore drill. | 1–2 weeks |
| C3 | **Reviewed work is not committed.** 107 changed and new paths across two milestones exist only in this working copy, so no build is reproducible. | `git status` | Approve the release split (A: driver intelligence; B: catalogue and website; C: billing) and commit each release. | Owner decision |
| C4 | **Legal texts are drafts** (`TERMS_VERSION = 2026-12-draft`). The platform stores personal data: drivers' licences, contact details and fines. | `src/domain/trial.ts`, `/privacy`, `/terms` | Counsel review of the privacy notice and terms, and of obligations under Zimbabwe's data protection law (Cyber and Data Protection Act; registration with the authority). Add a data processing agreement for customers. | External |

### HIGH: must be resolved before public launch

| ID | Finding | Evidence | Fix | Effort |
|---|---|---|---|---|
| H1 | **Core modules are not on the server.** These answer `501 not_available`: the customer dashboard (the first screen after sign-in), reports, intelligence, finance, workflows, search, integrations, and parts of payments. The app says so honestly, but Professional's modules include workflows and finance. | `server/src/routes/notPorted.ts`; acceptance steps 6 and 15; dashboard shows "This module is not available on this server yet" | Port the dashboard summary and reports first, then finance and workflows. Until then, keep those modules marked "in development" in plan highlights. | 3–6 weeks |
| H2 | **Onboarding fees are advertised but never invoiced.** The pricing page says the fee is charged once when a paid subscription starts. The activation invoice for Professional was US$149.00, without the US$249.00 onboarding fee. | Acceptance step 17; `server/src/routes/billing.ts` (`/billing/activate`) | Add a one-off onboarding line to the first paid invoice, frozen at the plan version, with tests. Or remove the fee from the website until billing does it. Do not publish prices (`PUBLIC_PRICES_PUBLISHED`) until this is decided. | 1–2 days |
| H3 | **No error monitoring or alerting.** The API writes structured logs to stdout only. `/health` and `/health/ready` exist, but nothing watches them. | `server/src/app.ts` | Add an error tracker (server and browser), uptime checks on `/health/ready`, and alerts for 5xx rate, failed jobs and database availability. | 2–3 days |
| H4 | **Documents are stored on local disk** (`STORAGE_DIR`). There is no object-storage adapter, and files would be lost with the server. | `server/src/storage.ts` | Add object storage (private bucket, versioning, encryption) behind the existing `DocumentStorage` interface, and back it up with the database. | 3–5 days |
| H5 | **ZWG pricing and exchange-rate maker/checker approval are not built.** ZWG is correctly hidden ("not currently available") and no rate is hardcoded. | Pricing page; `zwg: null` | Release C1: a rate record with maker/checker approval and audit, then publish approved ZWG prices. | 1–2 weeks |
| H6 | **No independent penetration test.** | — | Commission one on the staging deployment before public launch. | External |
| H7 | **No live third-party integration.** PayMyFines, ZINARA, VID, ICEcash, insurers, brokers, payment gateways, SMS and WhatsApp all lack one (table below). Marketing copy is accurate about this. | `docs/INTEGRATIONS.md`, provider adapters | Pursue provider agreements. Keep the manual workflows and labels until each connection is authorised and tested. | External |

### MEDIUM: before or shortly after launch

| ID | Finding | Fix |
|---|---|---|
| M1 | Rate limits are held in memory per API instance. A global limit of 300 requests per minute per address could affect many staff behind one office address. | Use a shared store (or the load balancer) once there is more than one instance; set `RATE_LIMIT_PER_MINUTE` from real traffic. |
| M2 | List endpoints are not paginated. `/vehicles` and `/drivers` return everything; fines and compliance records are capped silently at 5,000. Measured at 1,003 vehicles and 20 concurrent clients: median 320 ms, 95th percentile 446 ms, about 50 requests per second. | Add cursor pagination and server-side filters before onboarding fleets above about 1,000 vehicles. |
| M3 | 24 tables carry `organisationId` without a foreign key, including payments, invoices, tickets and audit tables. There are no orphan rows today, and the API enforces tenancy. 5 of these tables have no index on it (FineDispute, OutboundEmail, PlatformAuditEvent, RegistrationAttempt, TicketMessage). | Add foreign keys with `ON DELETE RESTRICT` for financial tables, keeping audit tables free of cascades. Add the indexes. |
| M4 | The application's database role must not own the tables. A table owner can disable the append-only triggers. The development role is a superuser. | Create separate migration and runtime roles in production; the runtime role gets DML only. |
| M5 | Uploads are checked by extension, file signature and size (HTML, SVG, executables and disguised files are refused), but not scanned for malware. | Scan on upload, or before download, with a quarantine status. |
| M6 | Customer sessions last 12 hours with no idle timeout. Staff sessions have a 60-minute idle timeout. | Add an optional idle timeout per organisation. |
| M7 | Data retention: the document retention setting (default 7 years) exists, but archival and purge are manual. | Scheduled retention job, with an export to cold storage for audit rows. |
| M8 | Enterprise quotations go through the enquiry form and staff record custom terms. There is no quotation document workflow in the Control Centre. | Release C2. |

### LOW: future improvements

- The server runs TypeScript through `tsx` at start. Compile it for production to start faster and fail earlier.
- MFA is optional for customer accounts. Offer an organisation policy to require it.
- The seed script refuses `production`, but not `staging`. Keep staging seeded only on purpose.

## Fixed during this audit

| Fix | Files |
|---|---|
| Contact form labels were not attached to their inputs. They now use the FormField ids, and focus moves to the first invalid field. | `src/features/marketing/pages/ContactPage.tsx` |
| Text contrast below WCAG AA on the public pages. Body text now uses `ink.subtle` (#5B6B80) and eyebrows use #0756A5. Palette colours are unchanged for non-text uses. | `tailwind.config.ts`, marketing pages, registration, auth layout |
| The logo's accessible name did not include its visible text; the skip link did not move focus; the mobile menu did not close on Escape; the comparison table could not be scrolled from the keyboard; one inline link was marked by colour alone. | `MarketingLayout.tsx`, `Logo.tsx`, `components.tsx`, `PricingPage.tsx` |
| **Password reset race.** Two simultaneous requests with one link both succeeded. The token is now claimed with a guarded update, and a test proves only one succeeds (it fails without the fix). | `server/src/routes/accounts.ts`, `server/test/onboarding.test.ts` |
| The production and staging templates lacked `MFA_SECRET_KEY`, `PROVIDER_SECRET_KEY` and the staff session settings (production requires `MFA_SECRET_KEY`). | `server/.env.production.example`, `server/.env.staging.example` |

## Security audit results

The live probes below ran against the API; automated tests cover the same areas.

| Area | Result |
|---|---|
| Authentication | Anonymous access to every tenant and platform route returns 401. A forged session cookie is refused. Login errors don't reveal whether an account exists. There are lockout and login rate limits. Staff require MFA. |
| Tenant isolation | Changing `X-Organisation-Id` to another organisation returns 403. Another organisation's vehicle, driver, document, download link or fine returns 404. An `organisationId` in the query or body is ignored. Update and delete of another organisation's records are refused, and the database is unchanged. |
| Authorisation | Auditors cannot create records or invite administrators. Customer administrators get 403 on `/platform/*`. Self-promotion to staff is refused. Developer staff are refused finance, organisation, user and pricing routes. Support needs a customer-approved, time-limited grant. |
| Sessions | Server-side revocation on logout; "sign out other sessions" works; expired sessions are refused; tokens are stored hashed. Cookies are `HttpOnly`, `SameSite`, and `Secure` in production. |
| Password reset | Same response for unknown addresses; single-use hashed tokens with a 1-hour expiry; rate limited; all sessions end on reset. The race condition is fixed (above). |
| CSRF and CORS | A state change without the client header, or from another origin, is refused. Preflight from another origin gets no Allow-Origin. |
| Injection and validation | SQL, NoSQL, path and markup strings cause no 5xx errors, no data from other organisations, and no damage (the ORM uses parameterised queries; inputs are validated with zod). Malformed JSON returns 400 with no stack trace. Bodies over 1 MB return 413. |
| XSS | Markup is stored as text and React renders it as text. The only `dangerouslySetInnerHTML` is the JSON-LD from build-time constants. The API answers JSON only, with `default-src 'none'`. |
| Uploads | HTML, SVG, executables and HTML renamed to `.pdf` are refused (415). A path in a file name never reaches the storage key. Downloads use short-lived signed links checked against membership, with `nosniff`, `attachment` and `no-store`. |
| Exposure | No hashes, secrets or MFA material in responses. Health endpoints reveal no configuration. No `X-Powered-By`. HSTS, frame and nosniff headers are present. |
| Rate limiting | Enquiries, registration, login, MFA, password reset and the global API limit are all active (in memory; see M1). |
| Privileged auditing | Platform, access, security, pricing, ledger and invoice history are append-only in the database (triggers reject UPDATE and DELETE). Reasons are required for sensitive staff actions. |
| Dependencies | `npm audit`: 0 known vulnerabilities in production dependencies. |

## Database and recovery

- **Migrations.** 12 migrations, applied cleanly with no drift on two databases.
  - The new pricing migration is additive: new nullable columns and a new table, with no drops or renames.
  - It locks every paid subscription's price **before** changing the catalogue.
  - Plans edited by staff keep their values, and issued invoices are not touched.
  - Every plan only gains modules, so no customer loses access.
- **Integrity.** 41 foreign keys, and no orphan rows in the 24 tables without one (M3). Business tables cascade from Organisation, but no code path deletes an organisation. Audit tables have no foreign key, so their history survives.
- **Audit preservation.** Append-only triggers on 17 tables, verified again after the restore drill.
- **Backup and restore.**
  - A `pg_dump` to a new database restored in 2 seconds with every table, trigger and migration.
  - A scheduled backup does not exist yet (C2).
  - Never run a migration in production without a verified backup from the same day.

## Billing and commercial

| Item | Status |
|---|---|
| Essential $59, Professional $149, Business $349 a month; Enterprise by quotation | Verified from `/public/plans` and the website |
| Annual $637.20, $1,609.20, $3,769.20 (12 × monthly × 0.90 exactly) | Verified |
| Extra vehicle $3.50, $3.00, $2.50 | Verified in the catalogue |
| Onboarding $99, $249, $499 | Shown in the catalogue, **not invoiced** (H2) |
| PayMyFines features in Professional, Business and Enterprise only | Enforced by the API: Essential gets 403 on driver-fine attribution and bulk processing; allowed after upgrading |
| Trial: starts only after email confirmation, exactly 14 days, no card, no automatic charge at expiry, data preserved and read-only after expiry | Verified (trial journey and acceptance test) |
| Upgrade | Immediate. A part-period invoice is raised for paid subscriptions, and the new price is locked. |
| Downgrade | Scheduled for the period end, and refused if usage exceeds the target plan. |
| Cancellation | At the period end, with access until then. It can be withdrawn. |
| Activation | Invoice issued; the subscription becomes active only after CHENGETA finance confirms the bank transfer (with MFA). |
| Price protection | Paid subscriptions keep their agreed price through `priceLock`, tested with a catalogue change. Invoices are frozen in the database. |
| Enterprise | Customers cannot select Enterprise themselves (409); staff record custom terms. |
| USD and ZWG | USD live. ZWG hidden until rate approval exists (H5). |
| Subscription payments | Bank transfer with manual confirmation. No payment gateway is live; CHENGETA holds no funds. |

## Integrations

| Integration | Status |
|---|---|
| PayMyFines | **Mocked / handoff only.** No authorised API access; the app links to the official portal and records the official receipt. Awaiting provider authorisation. |
| ZINARA licensing | Planned, awaiting authorised access. Manual records. |
| VID inspections | Planned, awaiting authorised access. Manual bookings. |
| ICEcash tolls | Planned. CSV statement import works. |
| Insurers and brokers | Planned. Manual policies and claims work on the server. |
| Payment gateways (Paynow, Pesepay, Payonify, EcoCash) | Planned. Adapters answer "not integrated"; credentials can be stored encrypted; the simulator is refused in production. |
| Email | **Not integrated (C1).** |
| SMS, WhatsApp | Not integrated. In-app notifications work. |

None is live. No screen presents a mock as a live connection: `liveCategories()` always returns an empty set.

## Production configuration checklist

Server variables (values in a secret store, never in the repository):

- [ ] `NODE_ENV=production`, `PORT`, `TRUST_PROXY` (number of proxies in front)
- [ ] `DATABASE_URL`: managed PostgreSQL 16 over TLS, runtime role without table ownership (M4)
- [ ] `WEB_ORIGIN` and `PUBLIC_API_URL` (https; enforced at start)
- [ ] `DOWNLOAD_SIGNING_SECRET` (random, at least 32 bytes)
- [ ] `MFA_SECRET_KEY` and `PROVIDER_SECRET_KEY` (32 bytes base64 each, different; enforced)
- [ ] `STORAGE_DIR` on a persistent, backed-up volume, until object storage exists (H4)
- [ ] `EMAIL_LINKS_IN_RESPONSE=false` (enforced) and an email provider (C1)
- [ ] `PAYMENT_SIMULATOR_ENABLED=false` (enforced)
- [ ] `PUBLIC_PRICES_PUBLISHED=true` only after H2 is decided
- [ ] `ENQUIRY_NOTIFY_EMAIL` (optional); `SUBSCRIPTION_CYCLE_MINUTES` (one instance only, or an external scheduler)
- [ ] Owner account created with `src/scripts/owner.ts bootstrap` (no web endpoint exists)

Web build variables:

- [ ] `VITE_DATA_SOURCE=api` and `VITE_API_BASE_URL`
- [ ] `VITE_SITE_ENV=production` and `VITE_SITE_URL`: enables indexing, canonical links and the sitemap. The build fails if the site configuration is incomplete.
- [ ] `VITE_SITE_*` contact details only once confirmed; no invented details
- [ ] Hosting serves `dist/<path>/index.html` for public pages and `dist/app-shell.html` otherwise

Infrastructure:

- [ ] Domain and DNS records:
  - web;
  - API;
  - SPF, DKIM and DMARC for email.
- [ ] TLS with HSTS.
- [ ] Backups:
  - daily with point-in-time recovery, 35-day retention;
  - weekly encrypted dump to a second region;
  - quarterly restore drill.
- [ ] Monitoring:
  - error tracking (server and browser);
  - uptime on `/health/ready`;
  - alerts on 5xx errors, the database and jobs.
- [ ] CI: tests and typecheck, then build, then `prisma migrate deploy` with a backup taken first, then deploy. Staging first, with production on approval.

## Remaining work (estimate)

| Path | Items | Estimate |
|---|---|---|
| To a controlled pilot | C1 to C4, H2 decision, H3, H4 | About 3–4 weeks of development and operations, plus legal review and owner approvals |
| To public launch | Add H1, H5, H6, H7 progress, M1 to M4 | A further 6–10 weeks, plus external provider agreements and the penetration test |

Nothing here was committed, pushed or deployed, and no production system was touched.
Scratch databases created for the drills were dropped afterwards.
