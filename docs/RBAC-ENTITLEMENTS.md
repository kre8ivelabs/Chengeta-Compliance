# Module entitlements and role-based access control

This document covers the central access model: which modules an organisation may use, which actions each user may take, and how both are enforced.
Section 1 is the Stage 1 audit that came before any code change.
Later sections describe what is implemented.

## 1. Stage 1 audit: what existed before this milestone

| Area | What was there | Gap |
| --- | --- | --- |
| Module ids | 11 coarse "package" keys (`compliance_register`, `compliance_operations`, `api_access`, …) in `src/domain/entitlements.ts`, stored in `Plan.features`. | Too coarse for the 30-module catalogue: one key covered vehicles, drivers and compliance together. No category metadata. |
| Plan entitlements | `Plan.features` plus a `Subscription.moduleOverrides` JSON `{add, remove}` written by platform staff (`set_modules`). | No add-on concept. No history table: only the last override was kept. No staff screen for per-plan modules. |
| Lifecycle | `assertWritable` made suspended, cancelled and expired subscriptions read-only. The past-due grace period (`CommercialSettings.pastDueGraceDays`) was already configurable. | No per-state policy. Expired was treated like suspended. Restrictions could not be configured. |
| Module enforcement | `assertModule` (403 `not_in_plan`) applied only to `/vehicles`, `/drivers`, `/compliance`, `/documents`, operations, fleet check, fines and alerts. | Payments, members, billing, support and exports had no module check. Plan restrictions used 403 instead of a distinct code. |
| Permissions | 25 colon-style write permissions (`vehicles:write`, …) in `src/domain/permissions.ts`, shared by the frontend and server. | No read permissions: every member could read everything. `vehicles:write` covered create, update and delete together. No custom roles. The Finance Officer held `billing:manage`, which allowed plan changes. |
| Frontend role | `usePermission` used `user.role`, which is the role in the user's *first* membership. | Wrong for users who belong to more than one organisation. |
| Route protection | `ModuleGate` hid pages outside the plan. | No permission-based page protection. No subscription-state screen. |
| Audit | Append-only `AuditEvent` for business records and `PlatformAuditEvent` for staff actions. | Failed authorisations were not recorded. No request correlation id or actor type. Role and entitlement changes went only to free-text platform audit. |
| Platform separation | Separate `platformRole` with its own permission set. Support access uses a time-limited, scoped, audited `SupportAccessGrant`. | Already sound. Kept as is. |
| Safeguards | The last active administrator is protected. Members cannot change their own role. | Already present. Extended to custom roles. |

## 2. Decisions

- **One engine.** `src/domain/modules.ts`, `src/domain/permissions.ts` and `src/domain/access.ts` are pure, shared modules. The server services (`server/src/access/*`) and the frontend hooks both use them. A future Enterprise API will reuse the same services.
- **Data is preserved.** A migration expands the legacy package keys stored in `Plan.features` into the new module ids, with the same coverage, and moves existing JSON overrides into rows. Pricing is not touched.
- **Existing members keep their system role.** No one is promoted. A custom role is only ever assigned explicitly.
- **Permissions are resolved from the database on every request.** A role change or deactivation therefore takes effect on the member's next request, without waiting for their session to expire.

## 3. Architecture

Every request to the organisation API passes the same checks, in this order:

1. **Authentication** (`requireAuthentication`, `server/src/middleware/auth.ts`). No valid session gives `401`.
2. **Organisation membership** (`requireOrganisationMembership` = `requireTenant`). The `X-Organisation-Id` header must name an organisation where the user has an active membership. Otherwise the answer is `403`. Platform staff are members of no organisation. They get a workspace only through an active, customer-approved support grant, with the read-only `SUPPORT_PERMISSIONS`.
3. **Module entitlement and subscription state** (`routePolicy` → `requireModuleEntitlement`, `server/src/access/middleware.ts`). `moduleForPath` maps the route to one of the 30 modules. The entitlement service resolves that module's state for the organisation.
4. **Permission** (`routePolicy` for reads, `requirePermission(...)` inside each route for writes). Permissions are loaded from the database on every request. A role change, custom-role edit or deactivation therefore applies to the member's next request.
5. **Resource ownership.** Every query is scoped by `organisationId` (`tenantOf(req)`). `requireResourceOwnership` is the reusable form. A record in another organisation answers `404`, never `403`, so its existence is not revealed.
6. **Workflow rules** stay in the domain services, for example: no self-verification of fine receipts, the approval policy for payments, and `assertWritable` for read-only subscriptions.

### Response codes

| Status | `code` | Meaning |
| --- | --- | --- |
| 401 | `unauthorised` | Not signed in, or the session was revoked (for example on deactivation). |
| 403 | `forbidden` | Signed in, but not a member of the organisation or missing the permission. |
| 403 | `not_in_plan` | The module is not in the plan, an add-on or an override. Kept at 403 for backward compatibility with existing clients. |
| 402 | `subscription_restricted` | The module is unavailable in the current subscription state. Data is kept. |
| 402 | `subscription_inactive` | Read-only state: reading and exporting work, changes do not. |
| 402 | `account_suspended` | CHENGETA suspended the account. |
| 404 | `not_found` | Not found, or outside the caller's organisation. |

Every 402 and 403 is written to `AccessAuditEvent` with outcome `denied` (`recordDenial`). This write never fails the request.

### Code map

| Concern | Shared (pure) | Server | Frontend |
| --- | --- | --- | --- |
| Module catalogue | `src/domain/modules.ts` | — | `src/constants/navigation.ts` maps every page to a module |
| Permissions and default roles | `src/domain/permissions.ts` | `server/src/access/rbac.ts` (`memberAccess`) | `usePermission`, `usePermissions`, `CanPerformAction` |
| Entitlements and lifecycle | `src/domain/access.ts` (`resolveEntitlements`, `moduleRefusal`) | `server/src/access/entitlements.ts`: `getOrganisationEntitlements`, `hasModuleAccess`, `hasFeatureAccess`, `getAvailableModules`, `getOrganisationPlan`, `validateSubscriptionAccess`, `getEntitlementRestrictions` | `useModuleEntitlement`, `useFeatureEntitlement`, `CanAccessModule` |
| Enforcement | — | `server/src/access/middleware.ts` | `ModuleGate` (ProtectedRoute) and `Sidebar` |
| Access audit | — | `server/src/access/audit.ts` | Users & Roles, Access history tab |
| Customer administration | — | `server/src/routes/roles.ts`, `access.ts`, `members.ts` | `src/features/admin/AccessAdmin.tsx`, `UsersPage.tsx` |
| Platform administration | — | `server/src/routes/platformEntitlements.ts` | `src/features/platform/PlatformEntitlements.tsx` |

The demonstration build applies the same pure functions in `src/services/mock/access.mock.ts`. Frontend checks only shape the interface; the API enforces every rule.

### Entitlement resolution

`resolveEntitlements` combines these sources in order:

1. Always-available modules: dashboard, notifications, organisation settings, user management, subscription and billing, support.
2. Plan modules (`Plan.features`).
3. Live add-on and override grants (`OrganisationModuleEntitlement`).
4. Live override revocations, which always win. Always-available modules cannot be revoked.

Rows that have expired or been revoked are ignored. The subscription state then gives each entitled module one of these states: `available`, `read_only`, `restricted` or `not_entitled`.

## 4. Subscription lifecycle

The policy is stored in `CommercialSettings.accessPolicy`. Staff with `platform:config:manage` edit it under Platform → Modules & access. Missing or invalid values fall back to these defaults:

| State | Default access | Notes |
| --- | --- | --- |
| Trial | Full | Cannot be changed. When a trial ends unpaid, it is treated as Expired. |
| Active | Full | Cannot be changed. |
| Past due | Full | During the existing grace period (`CommercialSettings.pastDueGraceDays`, unchanged). Once an unpaid invoice is older than the grace period, the subscription is treated as Suspended on the next request, before the billing sync records it. |
| Suspended | Restricted | Only the retained modules can be read. |
| Cancelled | Restricted | Takes effect at the end of the paid-through period, when the status becomes cancelled. |
| Expired | Restricted | |
| Account suspended by CHENGETA | Read-only | The stricter of this and the subscription state applies. |

- Retained modules by default: vehicles, drivers, compliance, documents, renewals, alerts and payments. Exports of retained modules stay allowed while restricted.
- Billing, support, settings and user management are always available.
- No data is deleted. Restoring the subscription restores access on the next request.

## 5. Default role matrix

Organisation Administrators hold every organisation permission and no platform permission. The other roles hold only what their job needs. This table is generated from `ROLE_PERMISSIONS`.

| Permission | Admin | Compliance | Fleet | Operations | Finance | Auditor |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| **Vehicle register** | | | | | | |
| `vehicles.read` View vehicles | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `vehicles.create` Add vehicles | ✓ |  | ✓ | ✓ |  |  |
| `vehicles.update` Edit vehicles | ✓ |  | ✓ | ✓ |  |  |
| `vehicles.delete` Archive or delete vehicles | ✓ |  | ✓ |  |  |  |
| `vehicles.export` Export and import vehicle data | ✓ | ✓ | ✓ |  |  | ✓ |
| **Driver directory** | | | | | | |
| `drivers.read` View drivers | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `drivers.create` Add drivers | ✓ |  | ✓ |  |  |  |
| `drivers.update` Edit drivers | ✓ |  | ✓ |  |  |  |
| `drivers.delete` Archive or delete drivers | ✓ |  | ✓ |  |  |  |
| `drivers.assign` Assign drivers to vehicles | ✓ |  | ✓ | ✓ |  |  |
| **Compliance profiles** | | | | | | |
| `compliance.read` View compliance records | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `compliance.create` Add compliance records | ✓ | ✓ | ✓ |  |  |  |
| `compliance.update` Update, renew and correct compliance records | ✓ | ✓ | ✓ |  |  |  |
| `compliance.verify` Verify compliance records and documents | ✓ | ✓ |  |  |  |  |
| `compliance.check` Run the fleet compliance check | ✓ | ✓ | ✓ | ✓ |  |  |
| `compliance.export` Export compliance check results | ✓ | ✓ | ✓ |  |  | ✓ |
| **Document Centre** | | | | | | |
| `documents.read` View documents | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `documents.upload` Upload documents | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| `documents.update` Edit document details | ✓ | ✓ | ✓ |  |  |  |
| `documents.verify` Review documents | ✓ | ✓ |  |  |  |  |
| `documents.delete` Delete documents | ✓ |  |  |  |  |  |
| `documents.export` Export document lists | ✓ | ✓ |  |  |  |  |
| **Alerts and reminders** | | | | | | |
| `alerts.read` View alerts and renewals | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `alerts.manage` Acknowledge, assign and resolve alerts | ✓ | ✓ | ✓ | ✓ |  |  |
| **Insurance** | | | | | | |
| `insurance.read` View insurance and claims | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `insurance.manage` Manage insurers, brokers and claims | ✓ | ✓ |  |  | ✓ |  |
| **Tolls** | | | | | | |
| `tolls.read` View toll accounts and transactions | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `tolls.manage` Record, import and reconcile tolls | ✓ |  | ✓ | ✓ | ✓ |  |
| **Inspections** | | | | | | |
| `inspections.read` View inspections | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `inspections.manage` Schedule and record inspections | ✓ | ✓ | ✓ | ✓ |  |  |
| **Permits** | | | | | | |
| `permits.read` View permits | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Traffic fines** | | | | | | |
| `fines.read` View traffic fines | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `fines.create` Record and import traffic notices | ✓ | ✓ | ✓ | ✓ |  |  |
| `fines.update` Edit and cancel traffic notices | ✓ | ✓ | ✓ | ✓ |  |  |
| `fines.verify` Verify notices on the official portal | ✓ | ✓ |  |  |  |  |
| `fines.dispute.manage` Manage fine disputes | ✓ | ✓ | ✓ | ✓ |  |  |
| `fines.payment.initiate` Start official-portal payment and upload receipts | ✓ |  |  |  | ✓ |  |
| `fines.payment.verify` Verify fine payment receipts | ✓ | ✓ |  |  | ✓ |  |
| `fines.export` Export traffic fines | ✓ | ✓ | ✓ |  | ✓ | ✓ |
| `fines.attribution.manage` Confirm and correct the driver of traffic notices | ✓ | ✓ | ✓ |  |  |  |
| `fines.attribution.request` Request a driver identification or correction | ✓ | ✓ | ✓ | ✓ |  |  |
| **Payments Centre** | | | | | | |
| `payments.read` View payments, receipts and ledgers | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `payments.initiate` Record obligations and raise payment requests | ✓ | ✓ |  |  | ✓ |  |
| `payments.verify` Approve payments and refunds | ✓ |  |  |  | ✓ |  |
| `payments.reconcile` Reconcile payments | ✓ |  |  |  | ✓ |  |
| `payments.export` Export payment records | ✓ |  |  |  | ✓ | ✓ |
| `payments.policy.manage` Change the payment approval policy | ✓ |  |  |  |  |  |
| **Finance analytics** | | | | | | |
| `finance.read` View finance analytics | ✓ |  |  |  | ✓ | ✓ |
| `finance.manage` Manage budgets and exchange rates | ✓ |  |  |  | ✓ |  |
| `finance.reports.export` Export financial reports | ✓ |  |  |  | ✓ | ✓ |
| **Reports and exports** | | | | | | |
| `reports.read` View reports | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `reports.create` Create and schedule reports | ✓ | ✓ |  |  |  |  |
| `reports.export` Export reports | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Compliance intelligence** | | | | | | |
| `intelligence.read` View compliance intelligence | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Renewal workflows** | | | | | | |
| `workflows.read` View workflows | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `workflows.manage` Start and advance workflows | ✓ | ✓ | ✓ | ✓ |  |  |
| **Integrations** | | | | | | |
| `integrations.read` View integrations | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `integrations.manage` Configure integrations | ✓ |  |  |  |  |  |
| **Developer portal** | | | | | | |
| `api.applications.manage` Manage API applications | ✓ |  |  |  |  |  |
| `api.credentials.manage` Manage API credentials | ✓ |  |  |  |  |  |
| **Enterprise API** | | | | | | |
| `api.usage.read` View API usage | ✓ |  |  |  |  |  |
| **Webhooks** | | | | | | |
| `api.webhooks.manage` Manage webhooks | ✓ |  |  |  |  |  |
| **Users and roles** | | | | | | |
| `users.read` View users | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `users.invite` Invite users | ✓ |  |  |  |  |  |
| `users.update` Change users' roles and details | ✓ |  |  |  |  |  |
| `users.deactivate` Deactivate and reactivate users | ✓ |  |  |  |  |  |
| `roles.read` View roles | ✓ | ✓ |  |  |  | ✓ |
| `roles.create` Create custom roles | ✓ |  |  |  |  |  |
| `roles.update` Edit custom roles | ✓ |  |  |  |  |  |
| `roles.delete` Retire custom roles | ✓ |  |  |  |  |  |
| `roles.manage` Assign roles to users | ✓ |  |  |  |  |  |
| **Organisation settings** | | | | | | |
| `organisation.settings.read` View organisation settings | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `organisation.settings.manage` Change organisation settings and alert rules | ✓ |  |  |  |  |  |
| `audit.read` View the audit log | ✓ | ✓ |  |  |  | ✓ |
| `support_access.manage` Approve and revoke CHENGETA support access | ✓ |  |  |  |  |  |
| **Subscription and billing** | | | | | | |
| `subscription.read` View subscription and invoices | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `subscription.manage` Change plan, activate or cancel the subscription | ✓ |  |  |  |  |  |
| `subscription.invoices.pay` Record subscription invoice payments | ✓ |  |  |  | ✓ |  |
| **Help and support** | | | | | | |
| `support.read` View support tickets | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `support.write` Raise and update support tickets | ✓ | ✓ | ✓ | ✓ | ✓ |  |

Counts: organisation_admin 78, compliance_manager 45, fleet_manager 43, operations_manager 33, finance_officer 35, auditor 28 of 78

Key rules, covered by tests in `src/domain/__tests__/permissions.test.ts` and `server/test/access.test.ts`:

- **Finance Officer** can view fines, start a fine payment, read payments, report and pay CHENGETA invoices, and export financial reports. They cannot delete vehicles, manage users or roles, change the plan, verify compliance, or verify a receipt they uploaded themselves.
- **Auditor** holds only read and export permissions. They cannot create, change, delete, pay, verify, manage users or manage roles.
- **Narrower reads than before.** Before this milestone every member could read every page. Now each module needs its read permission. Finance pages (`finance.read`) are limited to Administrators, Finance Officers and Auditors. Integrations, intelligence and every operational module stay readable by all default roles.
- **Only administrators** hold `subscription.manage`, `roles.manage`, `users.invite` and `support_access.manage`.

## 6. Custom roles

Administrators with `roles.create` define custom roles. A role has a name, a description and permissions, and it is active or retired. The server records who created it and when, and keeps a version for optimistic locking.

- **Effect.** A member with a custom role gets exactly its permissions, in place of their default role's. A retired role grants nothing.
- **No privilege escalation.** You can only create, edit or assign a role whose permissions you hold yourself. You cannot change the role of a member who holds permissions you lack.
- **No platform permissions.** A database CHECK constraint keeps platform permissions out of every organisation role.
- **Tenant isolation.** A composite foreign key `(customRoleId, organisationId)` means a membership can only reference a role of its own organisation.
- **Retiring.** A role cannot be retired while members hold it (`409`). Roles are never deleted, and a retired role can be restored.
- **Safeguards.** The last active full administrator cannot be demoted or deactivated (checked inside a serialisable transaction). Members cannot change their own role or status. Deactivating a member with no other active membership revokes their sessions.

## 7. Platform administration

The Modules & access tab, and the Modules button on each organisation, let staff do the following. Each change needs a reason of at least 10 characters and is recorded with the staff member, organisation or plan, before and after values, and a timestamp:

- change which modules a plan includes (`platform:pricing:manage`, optimistic lock on the plan version, prices untouched);
- create and edit add-ons, which are module bundles without prices;
- grant or withdraw a module, or enable an add-on, for one organisation, optionally until a date (`platform:subscriptions:manage`);
- end an entitlement. Rows are never edited or deleted (database trigger);
- edit the lifecycle policy (`platform:config:manage`).

Customers cannot change entitlements: the routes sit under `/platform` and need a platform role.

## 8. Audit

`AccessAuditEvent` is append-only: triggers reject UPDATE, DELETE and TRUNCATE. Each event records:

- actor type and id;
- organisation;
- action, resource type and id;
- before and after values;
- reason;
- outcome;
- request (correlation) id;
- IP address.

`redact()` removes any key that looks like a secret, password, token or credential before an event is stored.

Recorded actions include:

- role create, edit and retire;
- permission grants and revocations within roles;
- member role changes, invitations, deactivations and reactivations;
- plan entitlement changes, add-ons, overrides, policy changes and subscription access changes;
- refused requests (`authorisation_denied`, `subscription_access_denied`);
- sensitive exports (`sensitive_export`);
- support access use (`support_access_used`).

`AuditEvent` (business records) now also stores the request id. Customers read their history under Users & Roles → Access history (`audit.read`). Staff use `GET /platform/access-audit`.

## 9. Database changes and rollback

Migration `server/prisma/migrations/20261217090000_module_entitlements_rbac`:

- **New tables:** `CustomRole`, `OrganisationModuleEntitlement`, `ModuleAddon` and `AccessAuditEvent`.
- **New nullable columns:** `Membership.customRoleId`, `CommercialSettings.accessPolicy` and `AuditEvent.requestId`.
- **Data:**
  - `Plan.features` legacy keys are expanded to module ids with the same coverage. Payments and quotations, which were previously available on every plan, are added to every plan.
  - `Subscription.moduleOverrides` JSON is copied into override rows. The JSON column itself is left unchanged.
  - Four add-on bundles are seeded without prices (`ON CONFLICT DO NOTHING`).
  - No membership role is changed.

### Rolling back

The migration only adds. To revert:

1. Deploy the previous application version. Old code ignores the new tables and columns.
2. Collapse the module ids in `Plan.features` back to the legacy keys the old code reads. This is safe to run more than once:

   ```sql
   UPDATE "Plan" SET "features" = ARRAY(SELECT DISTINCT k FROM unnest(
     CASE WHEN "features" @> ARRAY['vehicles','drivers','compliance'] THEN ARRAY['compliance_register'] ELSE ARRAY[]::text[] END ||
     CASE WHEN "features" @> ARRAY['renewals'] THEN ARRAY['renewals'] ELSE ARRAY[]::text[] END ||
     CASE WHEN "features" && ARRAY['zinara','insurance','tolls','inspections','permits'] THEN ARRAY['compliance_operations'] ELSE ARRAY[]::text[] END ||
     CASE WHEN "features" @> ARRAY['finance'] THEN ARRAY['finance'] ELSE ARRAY[]::text[] END ||
     CASE WHEN "features" && ARRAY['enterprise_api','webhooks','developer_portal'] THEN ARRAY['api_access'] ELSE ARRAY[]::text[] END ||
     ARRAY(SELECT unnest("features") INTERSECT SELECT unnest(ARRAY['traffic_fines','reports','workflows','intelligence','integrations']))
   ) AS k);
   ```

3. Optionally drop the new tables and columns. Keep a backup first: the access audit trail is evidence.

Overrides made before the migration are still in `Subscription.moduleOverrides`. The new code no longer reads that column. The existing staff action `set_modules` still writes it alongside the rows, so after a rollback the old code sees the current overrides. Grants made through the new screens (add-ons, dated overrides) exist only as rows and are not visible to the old code.

## 10. Deployment

1. Back up the database.
2. `npx prisma migrate deploy` (from `server/`).
3. Deploy the server, then the web build.

- **Configuration:** no new environment variables. The lifecycle policy lives in the database and the defaults apply until staff save one.
- **After deployment:** check under Platform → Modules & access that each plan's modules match the commercial terms. Prices are not changed by this milestone.

## 11. Enterprise API (designed for, not implemented)

The Enterprise API is not implemented in this milestone. It is designed to reuse the same services:

- `getOrganisationEntitlements` and `hasModuleAccess` for the `enterprise_api` module and the per-resource modules;
- the permission catalogue for API-key scopes, where a key's scopes must be a subset of the issuing administrator's permissions (`escalationsIn`);
- `AccessAuditEvent` with an `api_client` actor type, which will need a CHECK constraint change;
- `routePolicy` for path-to-module mapping.

The `enterprise_api`, `webhooks` and `developer_portal` modules exist in the catalogue and in the Enterprise plan, but no pages or endpoints exist for them yet.
