# WS12–WS17: audit, dependency map and implementation sequence

Audit taken at commit `b9db0ee` (branch `claude/combined-phase-4-7`). This file
is kept up to date as each workstream lands; the "Status" column says what is
true now, not what is planned.

## 1. What exists at the start

### Database (PostgreSQL via Prisma, `server/prisma/schema.prisma`)

| Area | Models |
|---|---|
| Tenancy and people | `Organisation`, `User`, `Membership`, `Session`, `Invitation`, `EmailToken`, `RegistrationAttempt` |
| Fleet | `Vehicle`, `Driver` |
| Compliance | `ComplianceRecord` (categories: vehicle licence / ZINARA, insurance, roadworthiness / VID, permit, road user charge, toll card, driver licence, defensive driving, medical certificate, documentation), `Document` |
| Audit | `AuditEvent` (append-only trigger), `PlatformAuditEvent` |
| Settings | `OrganisationSettings` (policy, reminder days, automation rules, permit categories, notification channels) |
| Commercial | `Plan`, `Subscription`, `SubscriptionEvent`, `SubscriptionInvoice`, `InvoicePayment`, `CommercialSettings`, `PricingChange` |
| Payments engine | `Beneficiary`, `PaymentProviderConfig`, `Obligation`, `PaymentRequest`, `PaymentTransaction`, `PaymentReceipt`, `PaymentRefund`, `LedgerEntry`, `WebhookEvent`, `ProcessedWebhook`, `PaymentApprovalPolicy`, `Counter` |
| Support | `SupportTicket`, `TicketMessage`, `TicketEvent`, `SupportAccessGrant`, `SupportAccessRequest` |
| Onboarding | `ImportBatch`, `OutboundEmail` |

### Server endpoints already persistent
Auth, registration, invitations, organisation and settings, members, vehicles,
drivers, compliance records (capture, renew, correct, verify), documents
(upload, review, signed download), onboarding and imports, billing, support,
platform administration, payments (requests, providers, webhooks, receipts).

### Endpoints that answered 501 (`server/src/routes/notPorted.ts`)
`/dashboard`, `/alerts`, `/notifications`, `/insurance`, `/tolls`,
`/inspections`, `/integrations`, `/intelligence`, `/finance`, `/workflows`,
`/reports`, `/search`, and parts of `/payments` (overview, obligations import,
fee schedule, quotations, reconciliation).

### Frontend
Every one of those screens exists and works in demonstration mode. The HTTP
client contracts are already written in `src/services/*Service.ts`; in API mode
the screens received the 501.

## 2. Dependency map

```
Vehicle / Driver / ComplianceRecord / Document / AuditEvent / Settings   (exist)
        │
        ├── WS12 Insurance claims, toll accounts + transactions, VID inspections
        │        │            (inspection pass → roadworthiness ComplianceRecord, pending)
        │        └── Alerts + notification log  ← needs inspections + tolls + records
        │
        ├── WS16 Integration gateway (registry, lifecycle, credentials, health, audit)
        │        │
        ├── WS13 Fleet compliance check  ← needs records, documents, inspections,
        │        │                          and integration status for "source"
        │        └── check history + export
        │
        ├── WS14 Traffic notices (monitoring only)  ← vehicles, drivers, documents,
        │                                             integration status
        │
        └── WS15 Intelligence  ← compliance checks (trend history), records,
                                  toll / claim / notice expenditure

WS17 hardening cuts across all of them (email, storage scanning, rate limits,
job locks, backups, monitoring, deployment).
```

## 3. Sequence

1. **WS12** server routes for insurance, tolls, inspections and alerts against
   the contracts the web app already uses; document lifecycle status. Tests.
2. **WS13** fleet compliance check (server engine, history, export, web page).
3. **WS16** integration gateway (so "Not Connected" is a fact read from the
   database, not a label).
4. **WS14** traffic notices.
5. **WS15** intelligence and management reports from stored history.
6. **WS17** hardening.

Each step is committed and pushed separately with its tests.

## 4. Rules carried through every step

- Every query is scoped by `organisationId`; ids from another organisation are 404.
- Permissions are checked on the server (`requirePermission`) and plan modules
  with `assertModule`.
- A record or document is compliant only after a permissioned verification.
  Uploading, importing or reporting a payment never verifies anything.
- No result says a government or provider system was consulted unless an
  integration in state **Live** returned it. Today none is Live.
- CHENGETA never collects or holds traffic fines or other third-party funds.

## 5. Progress

| Step | Status | Commit |
|---|---|---|
| WS12 insurance, tolls, VID, alerts, notifications, document lifecycle | Done: server, tests, API-mode browser run | `fdf7b33` |
| WS13 fleet compliance check | Done: shared engine, server, history, CSV export, web page, tests, API-mode browser run | `ab64b57` |
| WS14 traffic notices | Superseded by the traffic fines and PayMyFines brief | |
| Traffic fines and PayMyFines handoff | Done: notices, dashboard, official-portal handoff, receipts (maker-checker), disputes, alerts, provider record; server, tests, API-mode browser run. PayMyFines remains Not connected | see git log |
| Central module entitlements and RBAC | Done, not yet committed: 30-module catalogue, entitlement service and lifecycle policy, dotted permissions with custom roles, backend enforcement on every organisation route, access audit, customer and platform administration screens; see `docs/RBAC-ENTITLEMENTS.md` | pending approval |
| WS15 intelligence | Not started | |
| WS16 integration gateway | Not started; `liveCategories()` returns none until it lands | |
| WS17 hardening | Not started | |
