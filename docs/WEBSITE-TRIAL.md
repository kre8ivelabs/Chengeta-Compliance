# Public website and 14-day free trial

The public website and the self-service trial run in the existing CHENGETA
Compliance web app and API. They use the existing registration,
organisation, subscription, entitlement, authentication, notification and
audit systems. There is no second login, customer table or subscription table.

## Routes

| Route | Page | Notes |
|---|---|---|
| `/` | Home | Signed-in users go to their workspace instead. |
| `/product` | Platform overview | `/platform` is the staff Control Centre, so the overview uses `/product`. |
| `/features`, `/solutions`, `/pricing`, `/about`, `/contact`, `/faq` | Marketing pages | Content in `src/features/marketing/content.ts` and `site/src/content.ts`. |
| `/privacy`, `/terms` | Legal pages | Drafts. They need legal review before launch. |
| `/register` | Registration (2 steps) | Organisation, then administrator. `?plan=` preselects a plan. |
| `/register/verify` | Check-your-email / confirmation | With `?token=`, it confirms the email and starts the trial. `/activate` shows the same page. |
| `/login`, `/onboarding` | Existing pages | Login offers a new confirmation link when activation is required. |

The code is in `src/features/marketing/` (layout, pages, SEO, site config) and
`src/features/onboarding/` (RegisterPage, VerifyEmailPage, TrialBanner).

## Trial lifecycle

1. **Registration** (`POST /registrations`). This creates the organisation and
   its administrator. The organisation's `accountStatus` is
   `pending_activation`. **No subscription and no trial are created.** The
   server records:
   - the requested plan;
   - the email domain;
   - the network address;
   - eligibility signals (see Abuse prevention below).

   It then records a confirmation email. No provider is configured, so the
   email is recorded as `not_sent`. A development server returns the link only
   with `EMAIL_LINKS_IN_RESPONSE=true`.
2. **Before confirmation.** Sign-in is refused with `activation_required` and
   a `login_refused_pending_activation` security event. Tenant routes refuse
   members of a pending organisation.
3. **Confirmation** (`POST /auth/activate`). This runs in one serializable
   transaction:
   - The single-use token is claimed with a guarded update.
   - The email is marked verified.
   - The organisation either moves to `pending_review` (if flagged), or a
     `trialing` subscription is created. `trialStartedAt` is set to now, and
     `trialEndsAt` is now plus `plan.trialDays` (14) × 24 h, in UTC.

   The server records a subscription event, an organisation audit event and a
   platform audit event. A second subscription is impossible: activation
   checks for one and claims the organisation with a guarded update.
4. **During the trial.** Modules are the chosen plan's modules plus the
   always-available ones (dashboard, notifications, settings, users, billing,
   support). Trial entitlements are not Enterprise. `GET /trial` gives the
   customer:
   - status;
   - start and end;
   - days remaining (server-computed, rounded up);
   - modules.

   The app shows these in `TrialBanner`, in the viewer's local time.
5. **Reminders.** Reminders are due at 7, 3 and 1 days left, and on expiry.
   They are sent by the subscription cycle (`SUBSCRIPTION_CYCLE_MINUTES`, or
   `POST /platform/jobs/subscription-cycle`). Each one is recorded once in
   `Subscription.trialRemindersSent`. Each creates an in-app notification
   (`delivered`) and an email attempt recorded as
   `not_sent_provider_not_configured`. **No email or SMS is sent** until a
   provider is configured.
6. **Expiry.** The existing lifecycle applies: the status becomes `expired`
   and records are read-only. Billing, support and account settings stay
   available, and data is kept.
7. **Upgrade.** The existing activation flow is used: an activation invoice,
   then payment confirmation by finance. The subscription becomes `active`
   only when payment is confirmed, and that restores write access. No card is
   taken and nothing is charged automatically.

## Abuse prevention

- Email confirmation is required before any trial starts. Tokens are
  single-use, expire, and are superseded by newer links.
- Duplicates are refused: an existing administrator email or organisation
  name returns 409. Idempotency keys make retries safe.
- Registration and resend endpoints are rate-limited per network address
  (`REGISTRATION_RATE_LIMIT_PER_HOUR`). Resend answers 202 whether or not the
  account exists, and issues at most one live link per account every two
  minutes.
- Trial eligibility rules are stored in `CommercialSettings.trialPolicy` and
  edited in the Control Centre with a reason and an audit record:
  - self-service on or off;
  - review disposable email domains;
  - trials per email domain within a window;
  - registrations per network address per day;
  - domains always reviewed.
- A flagged registration is never blocked automatically. It waits in
  `pending_review` with its data kept, and a security event is recorded.
  Staff approve (the trial starts) or decline, with a reason.
- **The network address alone holds a registration only at twice the limit or
  more.** Offices and mobile carriers share addresses, so below that it is
  shown as a signal only.

## Control Centre: Free trials tab

`/platform?tab=trials` requires `platform:organisations:read` to view.

- **Metrics:**
  - registrations;
  - awaiting email confirmation;
  - waiting for review;
  - active;
  - ending within 3 days;
  - ended;
  - converted to paid, with conversion rate.
- **Rows:**
  - organisation;
  - administrator and whether their email is confirmed;
  - registered and activated dates;
  - stage and plan;
  - trial window and days left;
  - signals.
- **Actions:** each action needs a reason of at least 10 characters and writes
  a platform audit event. The API enforces the permissions.

  | Action | Permission |
  |---|---|
  | Review (approve or decline) | `platform:subscriptions:manage` |
  | Extend | `platform:subscriptions:manage` |
  | End trial | `platform:subscriptions:manage` |
  | Convert to paid (issues an activation invoice) | `platform:billing:manage` |
  | Change eligibility rules | `platform:subscriptions:manage` |
  | History (platform audit entries for the organisation) | — |

Staff see organisation details and status only. Customer records still need a
customer-approved support grant.

## SEO and build

- Page metadata is in `src/features/marketing/pages.ts`. It is used at runtime
  by `useSeo` and at build time by `scripts/site-seo-plugin.ts`.
- `vite build` writes the following:
  - one HTML file per public page (`dist/<path>/index.html`), with title,
    description, robots, canonical, Open Graph and Twitter tags;
  - `dist/app-shell.html` (noindex). Serve it for every other route.
  - `robots.txt` and, for an indexable build, `sitemap.xml`.
- A build is indexable only with `VITE_SITE_ENV=production` and
  `VITE_SITE_URL`. A production build with an incomplete website configuration
  fails. Other builds are noindex, and `robots.txt` disallows all.
- Structured data (Organization, SoftwareApplication, FAQPage) contains only
  configured facts. An address appears only when
  `VITE_SITE_ADDRESS_VERIFIED=true`.
- Analytics (GA4) load only with `VITE_SITE_GA4_ID` and the visitor's consent.

**Hosting.** Serve `dist/<path>/index.html` for the public paths and
`dist/app-shell.html` for every other path (the signed-in app).

## Configuration needed before launch

| Item | Where |
|---|---|
| Canonical domain, contact email or form endpoint, phone, response time | `VITE_SITE_*` (see `.env.example`) |
| Analytics ID (optional) | `VITE_SITE_GA4_ID` |
| Approved prices | Plans in the Control Centre, then `PUBLIC_PRICES_PUBLISHED=true` |
| Email provider | Not built. Until one exists, confirmation links and reminders are recorded, not sent. |
| Legal review of the privacy and terms pages | — |
| Company address (only if it is to be published) | `VITE_SITE_ADDRESS_*` |

## What is live, placeholder or demonstration

- **Live (API and PostgreSQL):**
  - registration;
  - email confirmation (link recorded, not emailed);
  - trial start and expiry;
  - reminders (in-app);
  - entitlements;
  - upgrade through activation invoice and payment confirmation;
  - Control Centre trial management;
  - eligibility rules;
  - public plan catalogue (without prices).
- **Placeholder:**
  - contact details and form (shown only when configured);
  - prices ("Pricing to be confirmed");
  - privacy and terms drafts;
  - email and SMS delivery.
- **Demonstration:**
  - the dashboard image on the home page, which is a screenshot of the
    demonstration workspace and is labelled as such;
  - the demonstration build (`VITE_DATA_SOURCE=mock`), which simulates the
    same flow in the browser and shows the confirmation link on screen.
