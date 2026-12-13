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

## Architecture

```
src/
  app/           App, router, route guards, providers, contexts (auth, organisation, shell)
  components/    Shared design system: ui/, layout/, navigation/, forms/, tables/, charts/, feedback/, brand/
  features/      Feature modules (auth, dashboard, modules, notifications, account, errors)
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
| 3–7 | Fleet, compliance operations, documents & finance, reports, administration | Routes exist and show the planned scope; not yet built |
