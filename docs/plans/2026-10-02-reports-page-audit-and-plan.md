# The Reports page: an audit against fintech app users' expectations, and a plan

Date: 2026-10-02. Status: research + plan. No code changed.
The analysis baseline is `origin/main` (`121104df`), not the working branch (see §1.1).

> **Status as of 2026-10-26.** The `feat/reports-analytics` branch did not go into `main` as a whole: by then `main`
> had rebuilt Reports itself (a Cash flow tab with leaderboards, chart-to-documents navigation, smart period
> comparison, Budget vs Actual templates and more). Carried over from the branch: honest exchange rates in Cash flow, comparison with the same
> period a year ago, the "refunds reduce their own category" option (off by default), savings rate,
> rolling periods in the document generator and deletion of old report files. The separate
> Spending/Income/Plan tabs, the transactions panel and the time columns were not carried over. The plan below is historical.

Tags have a separate path from a chart to transactions: clicking a tag in the Reports → Top tags chart opens `/tags/<id>` with an all-time summary, first and last day of use, months, categories, counterparties and a list of tagged transactions. Clicking a month narrows the list, not the summary. The list also includes rows excluded from the summary (transfers, duplicates, unconfirmed rows and rows of statements still being processed), so its total may differ from the metrics. The Top tags table remains without a link: its counting rules differ from those of the chart and the tag page. This is an exception to the statements below about the absence of drill-down, not an implementation of the Reports transactions panel from R1.1. See the [tag page](../../frontend/app/%28main%29/tags/%5Bid%5D/page.tsx) and the [chart click handler](../../frontend/app/%28main%29/statements/components/analytics/flow/SpendFlowChart.tsx).

## 1. Summary

The `/reports` page in Stoic Budget is a **document generator**, not a place where people look at their money. Six templates → PDF/Excel/CSV, preview, email schedules, file history, tax return. In `main` a **Cash flow** tab (Sankey + treemap + a table comparing with the previous period) has been added to them — it covers about half of what Monarch calls "Reports".

The Reddit data for 12 months is blunt: **in apps of this class the screen "where the money went this month by category, and how that compares with before" is the most used screen in the product**. Verbatim wording: "Cash flow tab is the reason I pay for Monarch", "my most used page across the entire platform", "I literally ONLY use the Cashflow screen". And just as blunt is what gets criticised: **you cannot drill from a chart into transactions**, **state is not preserved and cannot be shared as a link**, **an all-time default instead of the current month**, **no YoY/YTD or budget-vs-actual comparison**, **transfers and investments end up in expenses** (we already have this right — the main thing is not to break it).

What we are objectively strong at: transfers and investment contributions are excluded from aggregates by default, there is an "include transfers" toggle, there is comparison with the previous period, select all/none for categories, CSV, schedules sent through the user's SMTP, a tax block, 21 locales.

What is critically missing (in order of importance):

1. **Drill-down.** Not a single chart in Stoic Budget leads into transactions. This breaks the main scenario: "saw an anomaly → drilled in → fixed the category".
2. **Reports is not the place for analytics.** Insights live in the `/statements` side panel (Spend over time, Top spenders/merchants/categories), trends on the dashboard, net worth and forecast on their own pages. The user has no single place to go with the question "what is happening with my money".
3. **Cash flow state is not in the URL** — you cannot send a link, cannot bookmark it, it is lost on leaving the page. This is verbatim the No. 1 complaint about Monarch's new Reports.
4. **No period comparison deeper than "previous period"**: no YoY, YTD vs YTD, two arbitrary windows, no budget-vs-actual.
5. **Exported documents are not localised** — always English, with 21 locales in the interface (§6, B1). That is a bug, not a feature request.
6. **A missing exchange rate silently distorts the report**: in the Cash flow tab the amount turns into 0, and in downloadable documents it is converted at a rate of 1.0 (1 000 USD = 1 000 KZT in the PDF for the accountant). Neighbouring modules show such cases honestly (§6, B2).
7. **A store refund looks like income** until it is manually linked to an expense (§6, B10).

The plan below: phase R0 (a week) fixes the trust bugs and cheap parity, R1 (2–3 weeks) turns Reports into a workspace with drill-down, R2 (2–3 weeks) adds comparisons and budget-vs-actual, R3 (1–2 weeks) — saved reports, delivery, year in review.

### 1.1 An important note about branches

The current working branch `feat/smart-import-formulas-entity-imports` is **59 commits behind `main`**. On it `backend/src/modules/reports/` contains `spend-flow.service.ts` / `spend-flow.util.ts` (an uncommitted "Top spenders Sankey"), and there is no Cash flow tab at all. The screenshot that started the conversation shows four tabs — so the stand is running from this branch, not from `main`, and there is no Cash flow tab there. The whole audit below is against `main`; before any work the branch needs to be brought up to date.

## 2. What Reports is today (from the code)

Files: `frontend/app/(main)/reports/`, `backend/src/modules/reports/`.

### Templates tab
[page.tsx](../../frontend/app/%28main%29/reports/page.tsx) assembles six templates: P&L, Balance Sheet, Cash Flow Statement, Expense by Category, Transaction Register, Monthly Summary. A card expands [ReportGenerator.tsx](../../frontend/app/%28main%29/reports/components/ReportGenerator.tsx): period presets, two dates, format (excel/pdf/csv), filters by wallet and category ([ReportScopeFilters.tsx](../../frontend/app/%28main%29/reports/components/ReportScopeFilters.tsx)), for Cash Flow — day/week/month grouping, "Preview" and "Generate & Download" buttons. The preview is tabular ([ReportPreview.tsx](../../frontend/app/%28main%29/reports/components/ReportPreview.tsx)), built with the same `buildParams` as the file, so it cannot diverge from the download. Balance Sheet is not a document but a separate interactive screen ([BalanceSheet.tsx](../../frontend/app/%28main%29/reports/components/BalanceSheet.tsx), 749 lines).

Document data: `loadReportRows` (`backend/src/modules/reports/reports.service.ts:2952`) — transactions for the period, `isDuplicate: false`, **`transferPairId: IsNull()`** (line 2973), conversion into the workspace currency using a rate map.

### Cash flow tab (only in `main`)
[CashFlowView.tsx](../../frontend/app/%28main%29/reports/components/cash-flow/CashFlowView.tsx) + `GET /reports/cash-flow-map` ([cash-flow-map.service.ts](../../backend/src/modules/reports/cash-flow-map.service.ts), the pure part in [cash-flow-map.util.ts](../../backend/src/modules/reports/cash-flow-map.util.ts)).

What is there: period (4 presets + two dates), a "Compare with the period before" toggle, an "Include transfers and investments" toggle, root category chips with All/None buttons, CSV export. Income / Spending / Net (+ Transfers) cards. A "Where the money went" Sankey (income sources → total → categories → subcategories), a "Spending by size" treemap that expands subcategories on click, a "By category" table with "this period / previous period / change" columns.

What is missing: account filter, grouping by merchant, transaction list, drill-down, savings rate, state in the URL, a chart over time (monthly columns).

### Schedules / History / Tax return tabs
[report-schedules.service.ts](../../backend/src/modules/reports/report-schedules.service.ts): daily/weekly/monthly cadence, the period is always the **last completed one** (on the 1st you get the whole previous month, not a chunk of the current one), the next run is the nearest **06:00 UTC** (line 68), the email is sent through the workspace's SMTP with an attachment. History is a list + re-download ([ReportHistory.tsx](../../frontend/app/%28main%29/reports/components/ReportHistory.tsx)). Tax return is a separate large block ([TaxReturnView.tsx](../../frontend/app/%28main%29/reports/components/TaxReturnView.tsx)).

### Where else analytics lives
`/statements` side panel: Spend over time (calendar), Top spenders, Top merchants, Top categories, Tables reports. Dashboard: Trends tab (daily trend + category donut for the selected month), CashFlowCard, MonthlyHistoryCard. Separate pages: `/net-worth` (its own 1M/3M/6M/1Y/all ranges + ATH), `/forecast`, `/budgets`, `/advice`, `/roi`. In total — **at least four different period controls** on different screens and no single "analytics" entry point.

## 3. Method and sources

Reddit is not directly accessible (see `reddit-research-recipe`), the data was taken from the Arctic Shift archive, then the top comments of threads were read by hand.

| Source | Volume |
|---|---|
| r/MonarchMoney | 4000 posts (2025-11-24 → 2026-10-02), comments of 6 threads read |
| r/ynab | 4000 posts, comments of 5 threads read |
| r/copilotmoney | 687 posts |
| r/budget | 4000 posts |
| GitHub issues by `reactions-+1` | actualbudget/actual, firefly-iii/firefly-iii, we-promise/sure — selection by the words report/chart/sankey/analytics/dashboard |
| Monarch documentation | "Using Reports" (updated 2026-09-22), Cash Flow section |
| Third-party extensions | MM-Tweaks for Monarch Money (what people buy on the side) |

Limitation: for large subreddits 4000 posts is the pagination ceiling in my script, so the window is about 10 months, not 12. The raw data is in the session scratchpad, not in the repository.

## 4. What users expect

### 4.1 One click to "current month by category + comparison"
Monarch turned Cash Flow into a tab inside Reports (the separate page formally remained) — and got the two most painful product threads of the year (["Why removing cash flow tab?"](https://www.reddit.com/r/MonarchMoney/comments/1vksxn1/), 67↑/64, ["Cash flow Reports — Monarch is officially losing it's mind"](https://www.reddit.com/r/MonarchMoney/comments/1vohjqo/), 110↑/44). What people attacked was not the move itself but the loss of habits: the default period, state preservation, one click to the view they need.

Verbatim from the top comments:
- “I use the cashflow function all the time over any other Monarch feature… not being able to filter on the current month and see months over time like cashflow” (86↑)
- “Under reports it starts with the stupid Sankey with 20 years data… useless” (51↑)
- “It's insane to take away functionality and then tell users they can create a custom report to get it back” (38↑)
- “Cash flow tab is the reason I pay for Monarch. Remove it, and I am out” (13↑)
- “I'm a busy mom and not going to go through the hassle of learning how to create some kind of custom view!” (8↑)

Conclusion: a built-in view that opens right away beats a report builder. The default is the current month, not "all time".

### 4.2 Drill-down from a chart into transactions
At Monarch this is the core mechanism: "Click a bar, slice, or block. Selecting part of any chart filters the page to the transactions that make it up", plus a **Breakdown | Transactions** switch below the chart. Firefly has the issue "Clicking on report graphs should show the transactions behind". MM-Tweaks sells "drill into the transactions behind every total" as a feature.

A separate motive: people use the report **as a data cleaning tool**. "I use cash flow quite often. It also helps me spot some incorrect categorizations" (11↑), "I use it daily (to find MM errors in classifying transaction)" (51↑). So the drill-down has to allow fixing the category in place.

### 4.3 State: link, bookmark, going "back"
- “The back button resetting the selected month (and going back to all time totals) is incredibly frustrating” (27↑)
- “if I can't access it on mobile or via a bookmark this is going to be a massive downgrade” (11↑)
- “report settings aren't retained across different tabs and browser sessions” (9↑)

Monarch also has the opposite extreme: filters "stick" across tabs and sessions, and their own troubleshooting article starts with "the cause is almost always a filter that's still applied". The right answer: state in the URL + a visible row of active filters + one-button reset.

### 4.4 Period comparison: MoM, YoY, YTD, budget-vs-actual
["YoY reporting is severely lacking"](https://www.reddit.com/r/ynab/comments/1q0e3n5/) (59↑): "Compare YTD actuals plus budget to full year budget to see how you are tracking for the year" (32↑), "Jan 1 I laid out a budget for the year, now on Dec 31 I want to compare how I did" (8↑), "ability to choose two time windows… and see how each category changed on both a percentage and numerical basis" (2↑, but this is the most precise statement of the request).

Actual Budget by upvotes: "Custom Reports" (163 👍), "Projected Balances Report" (140), "report on category balance" (61), "Annual Budget vs. Spend Report for Enhanced Variance Analysis" (24), "Add 'Budgeted' type to Custom Report generator" (25).

MM-Tweaks, the very first item: "Trends Report — compare months, quarters, and years, and separate fixed from flexible spending".

### 4.5 Choosing the chart type and the grouping dimension
Monarch: a chart selector (Sankey / Trend Bars / Pie / Breakdown / Treemap) and a separate grouping selector (Category / Group / Category & Group / Merchant / owner / business entity / Fixed-Flexible). At Copilot the most popular request is ["Sankey diagram plz"](https://www.reddit.com/r/copilotmoney/comments/1pw0f2j/) (31↑). At YNAB — "percentage of income, not just percentage of spend" (94↑/30).

### 4.6 The same filters and ranges on all charts
- “The fact that they made changes to add the 'standard' filters used everywhere else but didn't include a date range option or the ability to save views sums up how I feel about Monarch” (19↑)
- “Breakdown chart only has options for Monthly, Quarterly, and Annually. Weird. They should just give them the same time options” (17↑)
- YNAB: two separate posts "Request to allow filtering of accounts/categories like other graphs for new Income vs. Spending graph".
- [A post about net worth ranges](https://www.reddit.com/r/MonarchMoney/comments/1vfhz6b/) — 248↑/50, "This is my number 1 request" (88↑).

### 4.7 The numbers must add up
The most widespread complaint about reports in general is transfers and investment contributions counted as expenses: ["Thank you YNAB for this extremely unhelpful chart"](https://www.reddit.com/r/ynab/comments/1t3orb1/) (311↑/79), "sending money to tracking accounts for investing makes this pretty crazy" (110↑), "my investments are counted as spending!!! I wish I could toggle what is counted as 'spending'" (4↑).

Sure (a Maybe fork) has collected the whole set of pitfalls we must not repeat: "Discrepancy in totals between Transactions list and Expenses/Sankey charts", "Expense pie chart omits categories where net amount is positive (income transactions offset expenses)", "Category chart deep-links filter by name, not ID", "Treat investment contributions as transfers instead of expenses".

**Here we are in good shape**: `transferPairId IS NULL` in both report data sources, investment contributions are marked `TransferPairKind.INVESTMENT` and drop out too (`investments.service.ts:296`), full refunds are recorded as a pair and drop out, partial ones are honestly counted gross. This needs to be locked down with tests, not lost.

### 4.8 Basic chart hygiene
[“New Features are Great, but Please Fix the Charts!”](https://www.reddit.com/r/MonarchMoney/comments/1t650yq/) (59↑/27): “minimum 20-25% empty space above the largest plotted point”, “Label the charts with meaningful dollar figure and time chunk. Charting 101”, “putting notes/milestones into chart”, “allow the x axis to be $0 like Empower does”.

### 4.9 Year in review and sharing
"Do you ever do a 'year in review' of your finances?" (26↑/24), a request to Monarch's product team for a "wrapped" format: "highlights from the year, most common merchants, categories… make it fun, make it shareable". Monarch can export a chart as an image (Download PNG) and share it through the system share sheet.

### 4.10 Reports in an AI chat
In 2026 Copilot launched a beta "see charts, right in the Money Assistant" (21↑). The workaround people already use: "download the csv… copy/paste both files into Claude/ChatGPT and ask it what you want to know" (6↑). We have a chat, MCP and a local LLM — this is a direction where we need not be the ones catching up.

## 5. The "expectation → Stoic Budget → verdict" map

| # | Expectation | Stoic Budget today | Verdict |
|---|---|---|---|
| 1 | A built-in "current month by category" view in one click | Cash flow opens on "this month", but is hidden in the second Reports tab | partial |
| 2 | Click on a chart → transactions | nowhere | **no** |
| 3 | Breakdown ↔ Transactions switch below the chart | no | **no** |
| 4 | State in the URL, bookmark, going "back" | `useState` in `useCashFlowMap` | **no** |
| 5 | Comparison with the previous period | yes (toggle + Δ column) | **yes** |
| 6 | YoY / YTD / two arbitrary dates | no | **no** |
| 7 | Budget vs actual | not in reports (budgets are a separate page) | **no** |
| 8 | Choice of chart type (pie/bars/treemap/sankey) | Sankey + treemap, no choice | partial |
| 9 | Grouping: category / group / merchant | only category→subcategory; income by counterparty top-N | partial |
| 10 | Separate Spending and Income tabs | no | **no** |
| 11 | Columns over time (monthly trend) | on the dashboard, not in Reports | partial |
| 12 | Filter by account/wallet in analytics | in templates, not in Cash flow | partial |
| 13 | Filter by merchant / tag / amount | no | **no** |
| 14 | A single set of period presets | three different controls on three screens | **no** |
| 15 | Savings rate on screen | only in the Monthly Summary Excel template | partial |
| 16 | Transfers and investments are not expenses | yes, by default, with a toggle | **yes, better than the market** |
| 17 | Saved reports | no | **no** |
| 18 | Scheduling an arbitrary report | only the 6 templates, email only | partial |
| 19 | Chart image export | no (CSV exists) | **no** |
| 20 | Localised downloadable documents | only Balance Sheet (ru/en/kk) | **bug** |
| 21 | It is visible that some amounts were not converted | no: Cash flow counts them as zero, documents use rate 1.0 | **bug** |
| 21a | A store refund is not counted as income | counted as income until linked manually | **bug** |
| 21b | Income broken down by category | only top-6 counterparties | partial |
| 22 | Year in review / wrapped | no | no |
| 23 | Charts in the AI chat | no | no |

## 6. Bugs and gaps found in the code

**B1. Downloadable documents are always in English.** `GenerateReportDto.locale` is restricted to `@IsIn(['ru','en','kk'])` ([generate-report.dto.ts:36](../../backend/src/modules/reports/dto/generate-report.dto.ts#L36)) and the comment honestly says "Only Balance Sheet uses this". `ReportGenerator` does not pass a locale at all, and neither does `ReportSchedules`. Titles and table headers are hardcoded: `title: 'Profit & Loss (P&L)'` (`reports.service.ts:3036`), `'Revenue'`, `'Expenses'`, `'Metric'`, `'Value'`, `'Savings rate, %'`, `'Uncategorized'` (line 2993). Meanwhile a dictionary for all 21 locales already exists — [report-export.translations.ts](../../backend/src/modules/reports/report-export.translations.ts) — but is used only by the old `/reports/export`. A German or Japanese user receives an English PDF by email.

**B2. A missing exchange rate silently corrupts the figures — in two different ways.**

- Cash flow tab: `cash-flow-map.service.ts:185–193` — `getRateOrNull(...) ?? 0`, then `amount * rate`. The amount **disappears** from the Sankey, the treemap and the table, with nothing to mark it.
- Documents: `buildRateMap` calls `exchangeRatesService.getRate`, which, when there is no rate, writes a warning to the log and **returns 1** ([exchange-rates.service.ts:66-71](../../backend/src/modules/exchange-rates/exchange-rates.service.ts#L66)). That is, 1 000 USD turn into 1 000 KZT in a PDF the user sends to their accountant. Right next to it the code itself has a comment explaining why this must not be done ("a silent 1 turns 1,000 USD into 1,000 EUR on a declaration") — which is why the tax module uses `getRateOrNull`, and reports do not.

For comparison, how it is done correctly in neighbouring modules: `dashboard.service.ts:300`, `balance.service.ts:784`, `net-worth.service.ts:262` collect `missingRates` and show them in the UI. This is exactly the class of bugs behind the Sure issue "Discrepancy in totals between Transactions list and Sankey charts".

**B3. Cash flow state is not in the URL.** `useCashFlowMap` keeps the filters in `useState`; the tab is in `useState` too (only `?tab=tax` is read from the URL). You cannot send a link to a report, cannot bookmark it, and on returning from a category page everything is reset.

**B4. No drill-down anywhere.** Neither in `CashFlowView`, nor in the treemap (a click only expands subcategories), nor in Top merchants / Top categories / Top spenders. The technical prerequisite is missing too: `GET /transactions` (`transactions.controller.ts:67`) accepts one `categoryId`, dates, type, currency — but not several categories, not a counterparty, not a wallet and not "without transfers".

**B5. Sankey labels are translated into 2 languages out of 21.** `LABELS` in `cash-flow-map.service.ts` contains only `en` and `ru`; `kk`, `de`, `fr`, … get the English "Other sources", "Left over", "Transfers & investments" inside a translated page (while the frontend `cf*` keys in `page.content.ts` are translated).

**B6. Schedules live in UTC.** `computeNextRunAt` always sets 06:00 UTC (lines 68 and 89), the workspace timezone is ignored. The email subject is `` `${schedule.templateId}: ${from} — ${to}` `` (line 232), so the user receives an email "pnl: 2026-09-01 — 2026-09-30".

**B7. No retention for report files.** `report_history` is only written to; there is neither record deletion nor cleanup of the directory (`resolveReportsDir`). A daily schedule piles up a file a day forever — for self-hosted that is disk growth with no off switch.

**B8. Different period presets on different screens.** Reports — 4 presets (`report-period-presets.ts`: this month, last month, this quarter, YTD), net worth — its own set (1M/3M/180D/1Y/all), spend-over-time — its own. There is no "last 30 days", no "last 12 months", no "all time".

**B9. The account filter exists in templates but not in Cash flow.** The scenario "exclude savings accounts so interest does not spoil the picture" (a verbatim request from a Monarch thread) cannot be done.

**B10. Store refunds inflate income.** In `cash-flow-map.util.ts` all incoming rows go into `incomeBySource` by counterparty, while expenses are counted gross: `sumExpenses` takes only `type === 'expense'`. The "expense ↔ reimbursement" link exists ([transfer-pairing.service.ts:235](../../backend/src/modules/transactions/services/transfer-pairing.service.ts#L235)), but it is **manual** — the user has to pick a candidate. An unlinked refund for a jacket looks like "income from Zara", while the jacket expense stays in the category in full. This is exactly what people write about in YNAB threads ("refunds/reimbursements = direct to category"), and what is behind the Sure issue about a pie chart ignoring categories with a positive net. Plus a small thing nearby: income sources are grouped only by counterparty and hard-capped at six (`maxSources = 6`) — there is no grouping of income by category at all.

**B11. A one-sided transfer stays an expense (found on a stand on 2026-10-02).** The exclusion of transfers rests on `transferPairId`: only rows for which a pair was found drop out. A transfer to an account that is not in Stoic Budget (savings at another bank, brokerage, cash) gets no pair and stays an expense forever. On the Keller Design Studio demo data this is plain to see: 51 rows in the "Internal transfers" category, not one paired, €87 718 — and this is **the largest expense item in the report**, so the Sankey tells an untruth in exactly the place that irritates users most (§4.7).

The fix: a "this category is not spending" flag on the category (like Monarch's "exclude from reports") or a manual "this is a transfer" mark on a row without a second leg. Both mean a column in the DB, a migration and the `db-approved` label, so it is split out into R1 as a separate item and needs the owner's decision.

## 7. Plan

Estimates: S ≤ 3 days, M ≤ 2 weeks, L > 2 weeks. The rules in `.claude/rules/*` (api-standards, database, security, frontend-perf) are mandatory. Any work starts with bringing `main` into the working branch (§1.1).

### Phase R0. Trust and cheap parity (S, ~a week)

**R0.1 Localise documents (B1).** Move the titles of documents, sections and columns of all six templates into a dictionary for 21 locales, modelled on `report-export.translations.ts`; remove `IsIn(['ru','en','kk'])`; pass the locale from `ReportGenerator` and from the schedule (the field already exists on the entity).
Verification: unit for dictionary selection and fallback to `en`; e2e — the P&L template PDF for `de` contains a German title; a schedule with `locale: 'ja'` returns a Japanese Excel.

**R0.2 Show unconvertible amounts (B2).** Switch both `cash-flow-map.service` and `buildRateMap` to `getRateOrNull`, collect the list of currencies without a rate and return `missingRates` (as in dashboard/balance/net-worth). In `CashFlowView` — a banner "N transactions in CHF not counted: no rate" with a link to manual rate entry; in the document — a line in the header "Not converted: 3 transactions in CHF". Reports must have no default rate of 1.0: it is the first thing that will make a report wrong, and unnoticeably so.
Verification: unit — a transaction in a currency without a rate neither disappears nor is converted at 1.0, but lands in `missingRates`; a UI test for the banner; a golden test of a document with a missing rate.

**R0.3 Cash flow state in the URL (B3).** Tab, period, `compare`, `includeTransfers`, categories — in the query string; extend `?tab=` to all tabs, not just `tax`. Above the chart — a row of active filters with "Reset".
Verification: a test that following a link restores the filters; that going "back" from the transactions page does not lose the period.

**R0.4 A single period control (B8).** One presets module (last 7/30/90 days, this month, last month, this quarter, YTD, last 12 months, last year, all time) and one selection component; apply in Reports, net-worth, spend-over-time, forecast.
Verification: unit for the boundaries of each preset (including February and the year change); a snapshot test of the component.

**R0.5 Savings rate and transaction count in the Cash flow summary (S).** A fourth card next to Income / Spending / Net, the formula already exists in `buildMonthlySummaryDocument`.

**R0.6 Human-friendly schedules (B6).** Run time in the workspace timezone; email subject and body with the template name in the recipient's locale, the period and a link to the History tab.
Verification: unit for `computeNextRunAt` with a timezone (including the switch to summer time); a test of the email subject.

**R0.7 Report retention (B7).** A cron that cleans up files and history records older than N days (default in the app settings), marking the record as "file deleted, can be regenerated". A ready model is [storage-trash.scheduler.ts](../../backend/src/modules/storage/storage-trash.scheduler.ts) (`@Cron('0 3 * * *')`, TTL from settings, 0 = do not clean).
Verification: unit for selecting stale records; an integration test that downloading a deleted file returns a clear error rather than a 500.

**R0.8 Refunds not as income (S→M, B10).** Minimum: an incoming row with an expense-type category is subtracted from that category instead of going into income sources; a "Refunds as negative expenses" toggle next to "Include transfers". Further (in R1): a suggestion in the review inbox to link a refund to an expense when an incoming amount matches a recent expense by amount and counterparty — automation is more dangerous here than a hint.
Verification: unit — a refund of 100 on a purchase of 300 gives 200 in the category and does not change income; a test that with the toggle off the behaviour is as before.

### Phase R1. Reports as a workspace (L, 2–3 weeks)

**R1.1 Drill-down into transactions (L).** Below the chart — a **Breakdown | Transactions** switch. Clicking a Sankey node, a treemap tile or a table row filters the lower part. From the list you can change the category and mark as duplicate without leaving the page.
Backend: `GET /reports/cash-flow-map/transactions` with the same filters as the map (period, several categories, wallets, counterparty, `includeTransfers`), pagination, the same exclusion rules — so that the totals in the list **match the chart** by construction. The alternative is to extend `GET /transactions`, but then the exclusion rules would have to be duplicated; a separate endpoint reusing `loadRows` is preferable.
Verification: a test "the sum in the transaction list equals the value of the Sankey node" on a fixture with a transfer, a refund and multiple currencies; e2e "click a category → list → change category → chart recalculated".

**R1.2 Spending and Income tabs (M).** A chart selector (pie, ranked bars, treemap, columns over time) and a grouping selector (category / parent category / merchant / wallet). The Sankey stays only in Cash flow.
Verification: unit for the aggregates of each grouping; a test "income in Income equals income in the Cash flow summary for the same period".

**R1.3 A shared set of filters (M).** Period, accounts/wallets, categories, merchants, amount from/to — one component for all tabs, select all/none, a visible row of active filters. We are not promising grouping by tags yet: the `Tag` entity and `TransactionTagsService` exist, but tags are barely surfaced in the transactions UI — that is a separate prerequisite.

**R1.0 One-sided transfers (S→M, B11).** A "not spending" flag on the category (a migration, needs `db-approved`), taken into account in all aggregates alongside `transferPairId`; in the UI — a checkbox in the category dialog and a hint in the report "category excluded from spending". Without it drill-down would show the user a list of transfers under the heading "expenses".
Verification: unit — a flagged category appears neither in expense.total, nor in the Sankey, nor in the comparison; e2e for recalculation after the flag is removed.

**R1.4 Columns over time (M).** Income/expense by month (stacked and grouped), clicking a column narrows the period of the lower part. The axis starts at zero, labels carry currency and period, no excess air at the top (§4.8).

### Phase R2. Comparisons and plans (M–L, 2–3 weeks)

**R2.1 Period comparison (M).** Modes: previous period (exists), month over month, year over year, YTD vs YTD, two arbitrary dates. A table by category with Δ and Δ%, sorted by size of change, clicking a row → transactions of both periods.
Verification: unit for leap years and months of different lengths; a test that YoY for an incomplete current month compares comparable windows.

**R2.2 Budget vs actual (M).** A "plan/actual/variance" report by category for the period and YTD, taking rollover into account (the mechanics already exist in `modules/budgets`), with the conclusion "we are ahead/behind by X".
Verification: unit for a category with and without rollover; e2e for the annual summary.

**R2.3 Forecast on top of trends (S).** A forecast line from `modules/forecast` over the time columns, with a clear "actual | forecast" boundary.

**R2.4 Share of income (S).** A switch "in currency / in % of expenses / in % of income" on the Spending and Cash flow tabs (a YNAB request, 94↑).

### Phase R3. Saved reports, delivery, year in review (M, 1–2 weeks)

**R3.1 Saved reports (M).** An entity modelled on `storage_views` (`userId` + `workspaceId` + `name` + `jsonb` with the filters), a list on the Reports page, "open / rename / delete", the ability to make one report the starting one. Important: saved reports are an **addition** to the built-in views, not a replacement (§4.1).

**R3.2 Scheduling a saved report (S).** Remove the "only six templates" restriction; add a Telegram channel (the bot already exists) next to email.

**R3.3 Export (S).** A PNG of the chart (`echarts.getDataURL`) and a CSV of the transactions behind the current report.

**R3.4 Year in review (M).** One page per year: top merchants, top categories, savings rate, the most expensive month and day, comparison with last year, export as an image. A cheap way to get what people go to other apps' "wrapped" for.

### Phase R4. At the owner's discretion

**R4.1 Reports as the single point of analytics.** Move Spend over time, Top merchants, Top categories, Top spenders from the `/statements` side panel into Reports as grouping and chart modes (keep the links in the side panel as shortcuts to the corresponding saved view). This removes duplication and gives one answer to the question "where do I go to look".

**R4.2 Charts in the chat.** An AI chat answer can contain a chart and a "show transactions" button, with numbers coming only from tool results. It compares favourably with the Copilot beta in that we have a local model and MCP.

## 8. What not to do

- Do not build a report builder instead of built-in views: "we took away the feature and told users to rebuild it as a custom report" is Monarch's most expensive mistake of the year.
- Do not open a report on "all time" by default. The default is the current month.
- Do not make filters invisibly "sticky". Either they are in the URL and visible as a row, or they do not exist.
- Do not keep different period presets and different controls on different screens.
- Do not count transfers and investment contributions as expenses in any report by default (correct today — lock it down with tests).
- Do not show an amount part of which was silently lost because of a missing rate.
- Do not hide routine actions (changing a category from a report, resetting a filter) behind an extra click.

## 9. Owner's decisions (2026-10-02)

The questions are closed: "we make Reports the place for analytics, move the insights there, and do it the way users would ideally want".

1. **Positioning.** Reports is the place for analytics. Tabs: Overview (the former Cash flow) / Spending / Income / Comparison, documents are a single "Documents" tab (templates + schedules + history), Tax return stays its own tab. A release notes entry is required.
2. **The insights move.** Spend over time, Top spenders, Top merchants, Top categories become modes inside Reports; the `/statements` side panel keeps shortcuts to the corresponding views, so as not to break habits and bookmarks.
3. **Editing data from a report — yes**, as part of R1.1: changing the category directly from the drill-down. This is the main scenario people live in reports for.
4. **Tags — yes**, but as a prerequisite: grouping by tags appears only after tags are surfaced in the transactions UI (today the entity exists, there is almost no interface). Moved to R2.
5. **Business profile**: the P&L mode in Overview is enabled for workspaces with a business profile, without a separate plan.

Order of work: R0 → R1 → R2 → R3, branch `feat/reports-analytics` from `main`.

## 10. Sources

Reddit (via the Arctic Shift archive): [Why removing cash flow tab?](https://www.reddit.com/r/MonarchMoney/comments/1vksxn1/), [Cash flow Reports — Monarch is officially losing it's mind](https://www.reddit.com/r/MonarchMoney/comments/1vohjqo/), [New in Reports on web: treemap and a new home for Cash Flow](https://www.reddit.com/r/MonarchMoney/comments/1vh5vwd/), [Date range options on the net worth chart](https://www.reddit.com/r/MonarchMoney/comments/1vfhz6b/), [Anyone else miss Mint's net worth history chart?](https://www.reddit.com/r/MonarchMoney/comments/1tzypuq/), [Please Fix the Charts](https://www.reddit.com/r/MonarchMoney/comments/1t650yq/), [Thank you YNAB for this extremely unhelpful chart](https://www.reddit.com/r/ynab/comments/1t3orb1/), [The Income v. Spending graph is really wrong](https://www.reddit.com/r/ynab/comments/1rfan27/), [Analytics are lacking](https://www.reddit.com/r/ynab/comments/1rfyeg3/), [YoY reporting is severely lacking](https://www.reddit.com/r/ynab/comments/1q0e3n5/), [Breakdown as a percentage of income](https://www.reddit.com/r/ynab/comments/1t384pk/), [Sankey diagram plz](https://www.reddit.com/r/copilotmoney/comments/1pw0f2j/).
Documentation: [Monarch — Using Reports](https://help.monarch.com/hc/en-us/articles/21846787088916-Using-Reports).
GitHub: [actualbudget/actual](https://github.com/actualbudget/actual/issues), [firefly-iii/firefly-iii](https://github.com/firefly-iii/firefly-iii/issues), [we-promise/sure](https://github.com/we-promise/sure/issues).
Extensions: [MM-Tweaks for Monarch Money](https://paresi.net/MonarchMoneyTweaks/).
