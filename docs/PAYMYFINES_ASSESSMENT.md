# PayMyFines integration assessment

Assessment date: 15 December 2026. Re-check before any integration work.

## What was checked

Public web searches for official PayMyFines / ZRP integration material:
developer documentation, an API reference, a business or fleet bulk-lookup
facility, published terms for third-party access.

## What is verified (from public reporting of ZRP statements)

| Finding | Source |
|---|---|
| ZRP names `www.paymyfines.co.zw` and `www.paymyfines.gov.zw` as the official sites for checking and paying traffic fines. Reports also list `payfines.co.zw` and `payfines.gov.zw`. | [The Herald via Zimbabwe Situation](https://www.zimbabwesituation.com/news/errant-motorists-start-receiving-notifications/), [Mhepo](https://www.mhepo.com/2026/11/harare-smart-traffic-management-system.html) |
| Fines detected by the Smart Traffic Management System cameras are notified to the registered owner by mobile phone, with a link to the violation details. | [The Zimbabwean](https://www.thezimbabwean.co/2026/10/smart-traffic-cameras-go-live-motorists-to-get-violations-by-phone/), [ZimDaily](https://www.zimdaily.com/article/news-2026-10-18-traffic-cameras-4-8-million/) |
| ZRP states that **no agents have been contracted to collect fines on its behalf**, physically or electronically, and warns against third-party sites. | [Zimbabwe Situation](https://www.zimbabwesituation.com/news/errant-motorists-start-receiving-notifications/), [TechBytes](https://techbytes.africa/police-launch-websites-for-motorists-to-check-camera-detected-traffic-fines/) |
| Payment is through the official portals, mobile banking and ZRP traffic offices; fines may be payable in USD or the ZiG equivalent at the official rate (single, less established source). | [3-mob](https://3-mob.com/news/zrp-smart-traffic-management-system-how-to-find-out-the-status-of-your-fines/), [Mhepo](https://www.mhepo.com/2026/11/harare-smart-traffic-management-system.html) |

## What is not verified

- **No public API, developer portal or documentation was found.**
- No published process for an organisation or software provider to obtain
  access, credentials, a sandbox or payment-status callbacks.
- No bulk lookup for fleet owners.
- Whether the portals issue a receipt number that can be checked
  independently, and in what format.

## Decision

1. CHENGETA does **not** connect to PayMyFines. Its connection stays
   **Not connected** until ZRP (or its appointed operator) grants written
   authorisation, credentials and documentation, and the adapter is tested
   against them.
2. Notices are recorded by the organisation from the official SMS or portal,
   or imported from a file, and marked **Unverified** until a person checks
   them on the official portal.
3. Payment is an **official-link handoff**: an authorised user opens the
   official portal in a new tab with the notice reference to pay there.
   CHENGETA never collects, holds or forwards fine money, never sees card
   details, and is not a ZRP agent.
4. A notice becomes **Paid** only when an official receipt is recorded and
   verified by a second person, or, once a Live integration exists, when the
   provider confirms payment. Opening the link, or a user saying they paid,
   moves it only to *Pending payment* or *Payment processing*.
5. No scraping, CAPTCHA automation, credential sharing or impersonation.

## Adapter

`server/src/fines/providers.ts` defines the interface an authorised
integration would implement (`lookupNotices`, `getNotice`,
`initiatePayment`, `verifyPayment`, `getReceipt`, `health`). The PayMyFines
adapter implements only `officialPaymentUrl()`; every other method refuses
with `provider_not_connected`. Credentials, when issued, are stored
encrypted on the server (`FineProviderConnection.credentialCiphertext`),
never returned to the browser, and never logged.

## To move forward

Request from ZRP / the portal operator: written authorisation for
organisation-level access, API documentation, sandbox credentials, the
receipt verification method, and data-protection terms. Record the evidence
on the connection; platform staff move it through the lifecycle
(Under review → Agreement signed → Sandbox → Testing → Approved → Live).

## What is built (December 2026)

Completed functionality, tested against PostgreSQL and in the production web
build against the API:

- Notice register per organisation: manual entry, CSV import with dry run,
  duplicate detection on the normalised reference, vehicle matching by
  registration, driver attribution confirmed by a named person.
- Verification against the official portal is a recorded human decision,
  with who and when; correcting a notice resets it.
- Dashboard: outstanding, paid, disputed and unverified counts; verified
  outstanding amount per currency (USD and ZWG never added); trend by offence
  month; by vehicle, department and branch. Search, filters, sorting and an
  audited CSV export.
- Official-portal handoff with an idempotency key, payment attempts, official
  receipts with maker-checker verification, disputes with an official
  reference for every decision, and a full payment and receipt history.
- Notifications: in-app for new, failed, paid and dispute events, plus an
  `outstanding_fine` alert with escalation. Email, SMS and WhatsApp are logged
  as not sent until a provider is configured.
- Provider connection record: Not connected, evidence, review request,
  encrypted credential storage, health check (reports unavailable).

Integration placeholders, not working connections:

- PayMyFines lookup, notice retrieval, payment initiation, payment status and
  receipt retrieval. The adapter refuses each with `provider_not_connected`.
  No CHENGETA screen or API response claims a live lookup or payment.
- Organisations can only request review (Not connected to Under review).
  No endpoint moves a connection further yet; that becomes a CHENGETA staff
  action in the integration gateway (WS16), and Live will be refused until
  the provider publishes an authorised API that has been tested with issued
  credentials.

Deployment note: existing plans are not changed automatically. Platform
administrators add the `traffic_fines` module to the plans that should
include it (new installations get it on Professional and above).
