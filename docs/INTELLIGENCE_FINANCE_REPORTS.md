# Intelligence, finance, workflows and reports (Phase 5)

All figures are calculated from records held in CHENGETA by shared domain functions in `src/domain/`. The backend uses the same functions. Nothing is estimated or randomised.

## Compliance intelligence (`/intelligence`)

- **Scores.** The organisation, fleet, driver, department and vehicle-type scores are the plain average of the vehicle and driver scores, so each vehicle or driver counts once. Each score comes from the engine's evaluation in `domain/compliance/evaluate.ts`.
- **Explanation.** `categoryImpact` (in `domain/intelligence.ts`) shows the average points each requirement removes. Together these impacts add up to the gap between 100 and the score.
- **Risk ranking.** Lists vehicles and drivers above low risk, with the engine's reasons and their weakest requirements.
- **History.** `domain/history.ts` rebuilds each month end from record history. A renewal never overwrites a record, so the record in effect on a date can be identified. A record counts as verified only from the date it was verified. Past points apply today's rules to the records of that time. The page says so.
- **Filters.** Department, vehicle type, and 6, 12 or 24 months of history. A vehicle-type filter leaves drivers out, and the page says so.

## Executive dashboard

- Department and vehicle-type filters apply to every figure on the dashboard.
- Statuses come from the engine, including missing and rejected items.
- The trend comes from record history, not random history.
- Renewals due and completed come from record expiry and renewal links.
- **Expenditure** comes from recorded payments and is shown per currency. The old USD-only total, which mixed currencies, has been removed.

## Finance and reconciliation (`/finance`)

- **Ledger.** Built from three sources:
  - payments on compliance records (amount or premium, in the record's currency);
  - toll transactions;
  - insurance excess on approved claims.
- **Not counted as spend.** Card top-ups move money onto a toll account, so counting them would count the same money twice. Disputed and excluded transactions are also left out.
- **Summaries.** Each currency gets its own summary: total, outstanding, items without a receipt, and breakdowns by category, department and month.
- **Exchange rates.** A user with `finance.manage` can record a rate, with its source and date. The overview then shows an indicative equivalent next to each total, always with the rate and source beside it. Totals are never merged. Without a rate, no conversion is shown.
- CHENGETA records payments. It does not process them or hold funds.

## Workflows (`/compliance/workflows`)

- **Templates.** Defined in `domain/workflows.ts`: licence, insurance, roadworthiness, permit and driver document renewals, failed inspection follow-up, and rejected document correction.
- **Coverage.** Every renewable requirement has a template; a unit test checks this.
- **Starting a workflow.** A workflow starts from an alert in the alert dialog. Starting one moves an open alert to In progress. Only one workflow can be active per alert.
- **Steps:**
  - are completed in order, and cannot be skipped or completed twice;
  - must be completed by the assigned role, or by an organisation administrator;
  - some require a note.
- **Cancelling** requires a reason.
- **Templates are configurable.** Users with `organisation.settings.manage` can enable or disable a template and set its target days.
- Every start, step and cancellation is audited.

## Reporting centre (`/reports`)

There are 11 reports:
- fleet compliance;
- department compliance;
- renewals due and overdue;
- missing, rejected and unverified items;
- driver compliance;
- insurance register;
- claims register;
- toll expenditure and reconciliation;
- VID inspection history;
- compliance expenditure;
- audit trail (needs `audit.read`).

Each report has a preview with summary figures, and can be exported to CSV or PDF (`reports.export`).

- Money columns carry their currency, and totals are per currency.
- Every export is recorded in the audit trail.
- **PDFs** are built in the browser with jsPDF 4, loaded only when a PDF is requested. They carry the organisation, the parameters, who generated the report and when, and a footer saying the report is not an official document of any authority, insurer or payment provider.
- **CSV exports** guard against formula injection in text cells.

## Fixes made in this workstream

- **Mobile overflow.** Screen-reader-only header labels inside scrolling tables could escape their scroll container and widen the page on mobile. All table scroll wrappers are now positioned, so the labels stay inside.
- **CSV numbers.** The CSV formula guard no longer turns negative numbers into text.

## Tests

- **Unit:** `src/domain/__tests__/intelligence.test.ts` covers history, impacts, grouping, risk ranking, item rate, per-currency totals, conversion only with a recorded rate, workflow ordering, roles, notes and template coverage.
- **Browser** (run outside the repository until WS7):
  - dashboard filters and per-currency expenditure;
  - intelligence drill-down and table view;
  - exchange-rate validation and display;
  - ledger CSV;
  - a workflow from start to cancel;
  - all 11 reports;
  - a valid PDF, CSV with disclaimer, and the audited export;
  - role visibility for the fleet manager and auditor;
  - no horizontal overflow at 390 px.
