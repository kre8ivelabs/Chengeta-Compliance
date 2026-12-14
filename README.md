# CHENGETA Compliance — Frontend

Enterprise vehicle compliance management platform by **CHENGETA TECHNOLOGIES**.
*PROTECT. MANAGE. COMPLY.*

> CHENGETA Compliance manages an organisation's compliance **records, documents, reminders and workflows**.
> It is not a government registration system and does not issue ZINARA, VID, insurance or other official documents.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build
```

Requires Node.js 20+.

### API server

`server/` holds the REST API (Node.js, Express, PostgreSQL, Prisma) with server-side tenant isolation, role checks, an append-only audit trail and private document storage. It also runs customer registration and onboarding, CSV imports, CHENGETA subscriptions and invoices (activated only after finance confirms payment), help-desk tickets and platform administration with CHENGETA staff roles. No email provider is connected yet: links are recorded, not sent. It uses the same compliance engine as the web app (`src/domain`). See [docs/BACKEND.md](docs/BACKEND.md) for setup, the security model, API coverage, tests and backup/recovery.

```bash
cd server && npm install && npm run db:migrate && npm run dev   # http://localhost:4000
npm --prefix server test                                        # integration tests (needs PostgreSQL)
```

## Configuration

Copy `.env.example` to `.env`. Only public, non-secret values belong there — every `VITE_*` value ships in the browser bundle.

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | REST API base URL (e.g. `https://api.example.com/api/v1`) |
| `VITE_DATA_SOURCE` | `mock` (in-browser demonstration services) or `api` |

## Demonstration mode (`VITE_DATA_SOURCE=mock`)

- No real accounts exist. Sign in with any email and a password of 8+ characters.
- An email whose local part starts with `platform.` (e.g. `platform.admin@example.com`) signs in as a CHENGETA platform administrator, which reveals Platform Administration.
- Token pages accept any token: `/invitation?token=demo`, `/reset-password?token=demo`, `/activate?token=demo`.
- All figures are generated sample data, labelled "Demonstration data" in the UI. No external integration is connected.
- Changes you make (vehicles, drivers, renewals, uploads) are held in memory and reset when the page reloads.
- Uploaded files are validated and their metadata recorded, but file contents are discarded. Opening a document explains that files are not stored in demonstration mode.
- The email prefix picks the demo role, to try permissions:

  | Prefix | Role | Can do |
  |---|---|---|
  | *(none)* | Organisation administrator | Everything |
  | `compliance.` | Compliance manager | Update and verify records, upload documents |
  | `fleet.` | Fleet manager | Edit vehicles and drivers, assign, update records (unverified), upload |
  | `operations.` | Operations manager | Edit vehicles, assign drivers, upload |
  | `finance.` | Finance officer | Upload documents |
  | `auditor.` | Auditor | Read and export only |

## Architecture

```
src/
  app/           App, router, route guards, providers, contexts (auth, organisation, shell)
  components/    Shared design system: ui/, layout/, navigation/, forms/, tables/, charts/, feedback/, brand/
  features/      Feature modules (auth, dashboard, vehicles, compliance, drivers, documents, modules, notifications, account, errors)
  services/      api/ (HTTP client, errors), auth/, mock/ (demonstration data + mock services), domain services
  constants/     Routes, navigation, labels, planned module scopes
  schemas/       Zod validation schemas
  types/         Shared TypeScript types (API contracts)
  hooks/ utils/ styles/ config/
```

Each service exposes one interface with a mock and an HTTP implementation, chosen by `VITE_DATA_SOURCE`. UI components never import mock data directly.

### Security notes for backend integration

- Sessions are expected in an **httpOnly, Secure, SameSite cookie**. The HTTP client sends `credentials: 'include'` and never stores tokens in JavaScript.
- The `X-Organisation-Id` header is a **hint only**. The API must verify tenant membership and enforce RBAC on every request — frontend route guards and permission checks are for user experience only.
- Documents must be served through short-lived, access-checked URLs; never public object URLs.
- CSV exports neutralise spreadsheet formula injection.

## Delivery status

| Phase | Scope | Status |
|---|---|---|
| 1 | Design system, shell, sidebar, top bar, auth pages | Done |
| 2 | Executive Dashboard | Done |
| 3 | Vehicle Register, Compliance Profiles, Driver Management | Done |
| 4–7 | Compliance operations, documents & finance, reports, administration | Routes exist and show the planned scope; not yet built |

### Phase 3 notes

- The **Vehicle Register** is an internal company asset register. It does not register vehicles, transfer ownership or issue documents with any authority.
- Compliance records capture what an authority or provider issued (ZINARA, VID, insurers, permit issuers). CHENGETA does not issue or verify anything with them.
- A **renewal** creates a new record and keeps the old one as history. A **correction** edits the current record and logs each changed field.
- Required compliance categories per vehicle type are defaults in `src/constants/requirements.ts`. In production the backend decides what is required.
- Backend endpoints the HTTP services expect: `/vehicles`, `/vehicles/:id/{compliance-records,documents,activity}`, `/vehicles/bulk/operational-status`, `/drivers`, `PUT|DELETE /vehicles/:id/driver`, `/compliance/profiles`, `POST /compliance/records`, `/compliance/records/:id/{renew,correct}`, `POST /documents`, `POST /documents/:id/download-url`.
