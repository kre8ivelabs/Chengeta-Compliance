# Unified login, MFA and the platform control centre (WS13.1)

One identity system (`User`, `Session`), one login page (`/login`), two
workspaces. The account type is always derived on the server from
PostgreSQL; role, organisation, account type or permissions sent by a
browser are ignored.

| Account type | Source | Workspace | Second factor |
|---|---|---|---|
| CHENGETA Super Admin / Owner | `platformRole = super_admin` | `/control-centre` | Required |
| Platform Operations | `operations_admin` | `/control-centre` | Required |
| Platform Developer | `developer` | `/control-centre` | Required |
| Platform Finance | `finance_admin` | `/control-centre` | Required |
| Platform Support | `support_officer` | `/control-centre` | Required |
| Platform Auditor | `auditor` | `/control-centre` | Required |
| Customer Organisation Administrator | `organisation_admin` membership | `/dashboard` | Optional |
| Customer Organisation Employee | any other membership | `/dashboard` | Optional |

`src/domain/accountTypes.ts` holds the mapping; `GET /auth/session` returns
`accountType`, `workspace` and `mfa`. The web app picks the landing screen
from `workspace`; every `/platform` API route checks its platform permission
independently, so typing a URL changes nothing. Readable paths such as
`/control-centre/staff` or `/control-centre/security` open the matching section.
The Control Centre was at `/platform` in the web app until December 2026; old
`/platform?tab=…` and `/platform/<section>` links redirect there, and `/platform`
is now the public platform overview. API paths (`/api/v1/platform/…`) are unchanged.

## Sign-in

1. `POST /auth/login` checks the password (rate limit, lockout, one generic error).
2. Staff, and customers who enrolled, get a **pending** session (10 minutes)
   that authenticates nothing: every other route answers `401 mfa_required`.
3. `POST /auth/mfa/verify` with an authenticator code or a one-time recovery
   code, or (staff without a factor) `POST /auth/mfa/totp/setup` then
   `/confirm`, which returns ten recovery codes once.
4. The session becomes full with a **new token** (no fixation). A staff
   session without a verified second factor is never treated as signed in.

Codes are RFC 6238 TOTP (SHA-1, 30 s, ±1 step), each accepted once. Five
wrong codes end the challenge. TOTP secrets are encrypted with
`MFA_SECRET_KEY` (AES-256-GCM); recovery codes are stored as SHA-256 hashes;
passwords use scrypt. WebAuthn/passkeys are **not implemented**.

Cookies: `httpOnly`, `Secure` and `SameSite=Strict` in staging/production
(`Lax` in development). Staff sessions last at most 8 hours and end after 60
idle minutes.

## Sensitive actions

Creating or changing staff, resetting a staff member's MFA, approving
elevation, replacing or turning off a factor and new recovery codes require a
password-and-code confirmation within 10 minutes (`POST /auth/reauth`;
`403 reauth_required` otherwise). The web app asks in a dialog and retries.
Staff cannot remove their last factor (downgrade protection). A role change
ends the person's sessions.

## Platform Developer

Default permissions: health, technical status (`/platform/technical`:
migrations, configuration flags, never secrets) and asking for elevation. No
billing, subscriptions, pricing, staff accounts, customer users or customer
data. Elevation: the developer asks for one or more of organisation directory
(read), support queue (read), audit metadata (read) or integration settings,
for 15–240 minutes with a reason; a super administrator (not the requester)
approves after re-authenticating. It ends by itself; either side can end it
early. Every request made while elevated is a security event. A database
constraint refuses any other permission, self-approval and longer windows.

## Security monitoring

`SecurityEvent` (append-only trigger) records sign-ins and failures, lockouts,
MFA challenges, failures, lockouts, enrolment, reset and removal, recovery
code use, re-authentication, new devices, session revocation and idle expiry,
password reset requests and completions, staff and customer role and status
changes, owner bootstrap and recovery, elevation requests, decisions and use,
and customer accounts refused on `/platform`. Details are redacted; passwords,
tokens, codes and secrets are never written. Security notices to the account
owner are recorded in `OutboundEmail` as `not_sent`: no email provider is
integrated yet. The control centre's Security section shows events, staff MFA
status and elevation requests (Super Admin, Auditor).

## Owner provisioning

See `docs/BACKEND.md` → First staff account: `npm run owner:bootstrap` and
`npm run owner:recover`, server-side only.
