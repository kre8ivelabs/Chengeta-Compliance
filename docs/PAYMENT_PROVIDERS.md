# Payment provider evaluation

Status: **no payment provider is integrated.** CHENGETA Compliance has no live
or sandbox payment processing. The only working provider is the built-in
simulator, which moves no money and is refused in production.

This page records what was checked before choosing an integration. Every
capability below is either taken from the provider's public material (cited)
or marked **to confirm** in the merchant agreement. The app does not assume a
provider supports payouts, refunds or split settlement until that is
confirmed (`src/domain/payments/providers.ts`, `capabilities`).

## Summary

| Provider | Public developer documentation | Checkout | Status lookup | Notifications | Refunds | Payouts / split settlement | In the app |
|---|---|---|---|---|---|---|---|
| Paynow | Yes: developers.paynow.co.zw, official SDKs | Hosted checkout and mobile express checkout (per docs) | Poll URL (per docs) | Result URL with a SHA-512 hash (per docs; `paynowHash` in `src/domain/payments/webhooks.ts`) | To confirm | To confirm | Not configured. Adapter not built. |
| Payonify | Marketing site only (payonify.co.zw); no public API reference found | Advertises hosted and embedded checkout and a charge API | To confirm | Advertises webhooks | Advertises refunds; to confirm | Advertises payouts; to confirm | Not configured. Adapter not built. |
| Pesepay | None found during evaluation | To confirm | To confirm | To confirm | To confirm | To confirm | Not configured. Adapter not built. |
| EcoCash (direct merchant API) | No official public reference found. Secondary sources only (a mctaba.com article, the open-source tusomx/ecocash library on GitHub) describe a developer portal with sandbox and certification. | EcoCash push payment (secondary sources) | To confirm | To confirm | To confirm | Not applicable / to confirm | Not configured. Adapter not built. |

Secondary sources are not a basis for implementation. EcoCash details must
come from EcoCash under a merchant agreement.

## What must happen before any live payment

For each provider chosen:

1. Sign the merchant agreement. Record the date in Platform administration →
   Payments & settlements ("Merchant agreement signed").
2. Confirm in writing which channels, currencies, refund, payout and
   settlement operations are supported. Update the provider's capabilities.
3. For any third-party beneficiary paid through the provider, sign a
   settlement arrangement and record its reference on the beneficiary
   (`provider_split`). Without it, customers pay the beneficiary directly.
4. Build the adapter in `server/src/payments/providers.ts`:
   `createCheckout`, `lookup` and `verifyNotification` (signature or hash
   check on the raw body).
5. Put the credentials in the server's secret store as environment variables
   (`PAYNOW_*`, `PAYONIFY_*`, `PESEPAY_*`, `ECOCASH_*`; see
   `server/.env.*.example`). Never in the database or the web app.
6. Test in the provider's sandbox, then switch the provider to sandbox mode.
7. Complete the provider's certification and record the date.
8. Run a live test transaction and record the date. Only then does the app
   allow live mode (`modeBlocker`).

## CHENGETA's role

- CHENGETA collects only its own subscription and service invoices.
- CHENGETA does not hold customer funds, run a wallet, or pay authorities,
  insurers or toll operators on a customer's behalf unless a provider
  settles directly to them under a recorded arrangement.
- A payment is marked paid only on a signed provider notification, a
  provider status lookup, or confirmation of a direct payment by a second
  person. A redirect to a success page is never evidence of payment.
