# Integrations workspace

Route: `/admin/integrations`. Configuring, synchronising, enabling and disabling need the `integrations:manage` permission. Other roles can view the page and its activity history but cannot change anything.

## Statuses

| Status | Meaning |
| --- | --- |
| Not configured | No settings or credentials have been saved. |
| Demonstration mode | The module shows labelled demonstration data. No provider is contacted. |
| Pending authorisation | Settings are saved. The server has not yet verified the connection with the provider. |
| Connected | The server has verified the connection with the provider. Only the backend can set this status. |
| Synchronisation error | The last attempt to reach the provider failed. The error is shown on the card. |
| Disabled | No data is exchanged, and notifications on this channel are logged as disabled. |

In demonstration mode no integration can become Connected. Saving a configuration moves it to Pending authorisation. A sync attempt with no backend records a Synchronisation error, except for demonstration integrations, which record that no data was exchanged.

## Integrations

| Key | Provider | Until connected, use |
| --- | --- | --- |
| `zinara_records` | ZINARA (needs authorised access) | Manual records on the ZINARA page |
| `vid_bookings` | Vehicle Inspection Department (needs authorised access) | Manual bookings and outcomes on the Inspections page |
| `icecash` | ICEcash | CSV statement import on the Tolls page |
| `insurer_feed`, `broker_feed` | Insurer or broker | Manual policies and claims on the Insurance page |
| `email`, `sms`, `whatsapp` | Messaging providers | In-app notifications. External notifications are logged as "Not sent – provider not configured" |
| `payment_gateway` | Licensed payment provider | Invoices are paid outside CHENGETA. CHENGETA never holds funds |

## Secrets

- Configuration keys that look like secrets (`secret`, `password`, `token`, `key`) are rejected.
- Secrets go in the separate secret field. That field is sent once to the server and stored encrypted.
- The browser only ever sees `secretConfigured: true`. The mock service discards the secret value.
- No credentials are kept in frontend code or in Vite environment variables.

## Adapter contract

The service contract is `integrationService` in `src/services/operationsService.ts`: list, configure, sync and setEnabled. The mock implementation in `services/mock/integrations.mock.ts` defines its shape.

The backend implements the same routes:
- `GET /integrations`
- `PUT /integrations/:id/config`
- `POST /integrations/:id/sync`
- `POST /integrations/:id/enabled`

Each provider adapter verifies its credentials before it reports Connected. Every change is written to the audit log.
