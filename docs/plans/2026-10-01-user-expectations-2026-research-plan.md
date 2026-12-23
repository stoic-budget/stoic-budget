# What users of finance apps expect in 2026 and the plan for Stoic Budget

Date: 2026-10-01. Status: research + plan, nothing implemented.

## 1. Summary

The main user pains in 2026 are not about “one more feature” but about **trust and effort**: broken sync, AI categorization that spoils data and cannot be turned off, duplicates and transfers counted as expenses, fatigue from sorting transactions by hand, subscriptions with rising prices, tiers and ads inside a paid product, constant UI changes. In parallel, over the year the market (Monarch, YNAB, Copilot, Actual, Sure) has standardised a set: an AI assistant on top of the data, MCP access for external agents, receipt scanning with a line-item breakdown, cash flow forecasting with scenarios, goals with flexible funding, a public roadmap and release notes.

Stoic Budget has a strong base: file import, receipt OCR, rules + AI + learning, dedup, subscriptions, goals, budgets, invoices, ledger, VAT/income tax, an MCP server, a local LLM, 21 locales, self-hosting. The holes are exactly where people hurt most: there is no matching of transfers between accounts, no “inbox queue” with quick triage, no rollover in budgets, no cash flow forecast, no investments outside crypto, no push/offline, no expense capture via Telegram, no bank sync even as an option, and the interface shows 16 sections to everyone at once.

The plan below is split into four phases. Phase 0 (3–4 weeks) closes “trust in the data” and breaks nothing in the positioning. Phase 1 (6–8 weeks) removes the fatigue of manual work. Phase 2 (8–10 weeks) adds forward planning. Phase 3 (by decision) opens optional bank sync and a mobile layer.

## 2. Method and sources

Reddit is directly closed to tools (WebFetch, the built-in browser), and Pullpush explicitly forbids agent access. The data was taken from the Arctic Shift archive (public API), then threads were selected by hand and the top comments read.

| Source | Volume |
|---|---|
| Posts over 12 months (Oct 2025 – Sep 2026) | 11,356 posts: r/ynab 4000, r/MonarchMoney 3000, r/budget 2000, r/copilotmoney 684, r/smallbusiness 500, r/Bookkeeping 300, r/personalfinance 300, r/selfhosted 233, r/eupersonalfinance 162, r/povertyfinance 100, r/UKPersonalFinance 57, r/Fire 20 |
| Threads with comments read | 21 threads (top comments by score) |
| GitHub issues by +1 | actualbudget/actual, firefly-iii/firefly-iii, we-promise/sure (top 40 of each) |
| Hacker News 2025–2026 | 40 threads about personal finance apps, 5 read |
| Other | Trustpilot Monarch, Monarch/YNAB/Actual 2026 release notes, “what Reddit recommends” reviews, EU reviews, open banking providers |

Limitations. r/actualbudget is missing from the archive (covered by GitHub issues). Search over r/personalfinance partly ran into API timeouts. r/ynab and r/MonarchMoney are the loudest communities, so some themes (tiers, ads) are over-represented there. The post links below are to reddit.com; read them in a browser.

Raw data: `scratchpad/posts.jsonl` (the session's temporary folder), collection script `collect_reddit.sh`.

## 3. What hurts users in 2026 (ranked)

### 3.1 Bank sync is unreliable, and without it the app “doesn't live”

The most frequent theme in all communities, and nobody is happy with any provider.

- “Account syncing is the product” — a family leaves Monarch because of dropouts; the top reply: everyone sits on Plaid/MX/Finicity, there is nowhere to run. [r/MonarchMoney, 143↑/72 comments](https://www.reddit.com/r/MonarchMoney/comments/1vujxdx/account_syncing_is_the_product/)
- Trustpilot Monarch (2.3★): “accounts disconnect every 3–4 weeks”, “transactions missing and never recorded”, “silent failures of incorrect data”.
- Copilot: small banks and credit unions drop off, a manual reconnect is needed.
- UK: “Importing via Open Banking needs servers… even Actual Budget can no longer provide import as no one is prepared to provide it for free”. GoCardless Bank Account Data is closed to new accounts. [r/UKPersonalFinance, 47↑/92](https://www.reddit.com/r/UKPersonalFinance/comments/1sww8oq/alternatives_to_emma_budgeting_app/)
- HN: “the moat that I can't cross is the integration with my bank accounts”; Plaid pay-as-you-go ≈ $0.30/connection/month, SimpleFIN Bridge $15/year, Enable Banking is free in “restricted production” for your own accounts.
- A positive example: Monarch “switch provider without starting over” — the provider is chosen at account level. [181↑/47](https://www.reddit.com/r/MonarchMoney/comments/1wsfbv1/now_live_get_the_best_connection_for_your_bank/)

Stoic Budget: no banking APIs by design (README “What Stoic Budget is NOT”). This is a deliberate position, but it has to be compensated by best-in-class file import and, at a minimum, by discussing optional “bring your own provider” sync (section 6, phase 3).

### 3.2 AI categorization and merchant renaming spoil data, and cannot be turned off

- “Automatic categorization keeps getting worse… AI slop that can't be turned off. I already set up rules myself so why are you bypassing them”. [r/MonarchMoney, 118↑/53](https://www.reddit.com/r/MonarchMoney/comments/1tch4tb/automatic_categorization_keeps_getting_worse/)
- “McDonald's Los Angeles CA” renamed to “Los Angeles CA”; people ask for an option to disable renaming and always keep the original string. [90↑/62](https://www.reddit.com/r/MonarchMoney/comments/1uq0hl4/why_is_merchant_renaming_so_bad_option_to_disable/)
- YNAB publicly changed its algorithm: a single one-off exception no longer overrides the payee's category, 2 of the last 3 transactions are needed. [372↑/66](https://www.reddit.com/r/ynab/comments/1vrt3ac/update_were_adjusting_how_autocategorization_works/)
- Copilot: rules cannot be seen or edited in the UI, only through support.
- Expectation: rules are deterministic and primary, AI is a fallback, the answer to “why was it categorized this way” is visible, there is a global off switch, the original merchant is kept.

Stoic Budget: has rules, an AI classifier, per-merchant learning (`category-learning`), embeddings. Missing: an explicit priority order in the UI, a “why” explanation, a global AI switch for categorization, protection of learning against one-off exceptions, bulk reclassification (TODO in `backend/src/modules/classification/services/classification.service.ts:658`).

### 3.3 Duplicates and transfers between own accounts are counted as expenses

- Monarch: “duplicate transaction bug with shared cards”, a separate product post about disappearing edits and duplicates. [100↑/47](https://www.reddit.com/r/MonarchMoney/comments/1uqy1ey/disappearing_edits_and_duplicate_transactions/)
- Dollarwise “double or triple counts expenditures… counts everything leaving an account as expenditure”. [r/povertyfinance, 43↑](https://www.reddit.com/r/povertyfinance/comments/1t1j7j7/if_you_are_here_please_dont_fall_into_trash/)
- YNAB: a transfer to a brokerage account is shown as spending, the “income vs expense” report is useless. [311↑/79](https://www.reddit.com/r/ynab/comments/1t3orb1/thank_you_ynab_for_this_extremely_unhelpful_chart/)
- Sure issues: “Expenses doubling (transfers to a credit account counted as expenses)”, “Treat investment contributions as transfers”. Firefly: “Money Transfer Fees”.
- YNAB: “pair transactions for reimbursements” (I paid, my partner returned half). [32↑/45](https://www.reddit.com/r/ynab/comments/1q49vl9/wishlist_of_features_for_2026/)

Stoic Budget: fingerprint and cross-statement dedup exist. Missing: pair matching of transfers between accounts (a search for `transfer` in `modules/transactions` comes up empty), no “expense ↔ reimbursement” link.

### 3.4 Fatigue from manual triage: “keeping everything categorized feels like work”

- HN: “I usually quit after a few months because keeping everything categorized and up to date feels like work, not help… the only features that mattered were reliable import, simple rules, and a clean mobile UI”.
- r/ynab “You ever just… let yourself go?” — 151 unsorted transactions, burnout after 17 years. Life hacks from the comments: sort by payee and assign in bulk, on vacation put everything into one “Vacation” category. [209↑/72](https://www.reddit.com/r/ynab/comments/1u2hcnr/you_ever_justlet_yourself_go/)
- r/personalfinance: “the ones that expect constant manual input tend to get abandoned”. [27↑/113](https://www.reddit.com/r/personalfinance/comments/1v6d2jj/if_you_actually_stuck_with_a_budgeting_app_what/)
- The market's answer: YNAB Card Mode (swipe to approve/skip), bulk select on the approve screen. [157↑/77](https://www.reddit.com/r/ynab/comments/1wivgst/introducing_card_mode_an_additional_way_to_review/)

Stoic Budget: statement/receipt stages exist on the server (“Needs review”). Missing: a single inbox with keyboard/swipe triage, bulk actions by payee, confidence-based auto-approve and an “N waiting for review” digest.

### 3.5 Receipts, splits and family purchases

- “Pour one out for all of those trying to split and categorize your spouse's Target and Walmart purchases”. Amazon splits one order into 3 charges. [202↑/30](https://www.reddit.com/r/ynab/comments/1uk9tdx/its_the_end_of_the_month/)
- Monarch Receipt Scanner: photo → match to a transaction → line-item breakdown into categories. Copilot redid split on the web.
- r/Bookkeeping: invoices pasted into the body of an email rather than attached. [12↑](https://www.reddit.com/r/Bookkeeping/comments/1tdz2c2/best_way_to_extract_invoices_embedded_in_email/)
- r/selfhosted: people look for a tool that pulls line items out of a receipt and calculates grocery spending by category (29↑).

Stoic Budget: receipts with line items, GPS, Gmail/IMAP, `receipt.transactionId`. Need to verify that receipt-to-transaction matching and auto-split by line-item category work end to end, and that an HTML email body is parsed as a receipt.

### 3.6 Subscriptions, annual bills and price increases

- “Budgeting yearly subscriptions is maddening” — the price rises every year, people keep a “bills buffer” and add 5–10% on top. [200↑/47](https://www.reddit.com/r/ynab/comments/1tddcxi/budgeting_yearly_subscriptions_is_maddening/)
- Monarch recurring: “so bad even for identical monthly charges”, people ask to turn off the nagging “review as recurring” suggestions. [86↑](https://www.reddit.com/r/MonarchMoney/comments/1vtntd8/how_is_the_recurring_merchants_feature_so_bad/), [89↑/52](https://www.reddit.com/r/MonarchMoney/comments/1v5eibr/can_recurring_just_be_turned_off/)
- “Cost of a subscription per use” went down better than “cancel Netflix”. [r/budget, 191↑](https://www.reddit.com/r/budget/comments/1uepobi/instead_of_monthly_price_i_worked_out_what_each/)
- Business: “paid for the same software twice” — two people renewed one subscription in different ways. [r/Bookkeeping, 109↑](https://www.reddit.com/r/Bookkeeping/comments/1of1x8l/boss_said_we_need_to_communicate_more_after_we/)
- Irregular large bills break a monthly budget; the UK answer is “pots” and saving every month. [r/budget, 106↑/84](https://www.reddit.com/r/budget/comments/1wghyuv/how_do_you_budget_for_the_huge_expenses_that_only/), [r/UKPF](https://www.reddit.com/r/UKPersonalFinance/comments/1rnws4f/how_do_people_deal_with_bills_that_all_fall_on/)
- People want a calendar of upcoming charges. [r/ynab, 60↑/34](https://www.reddit.com/r/ynab/comments/1shkqxe/calendar_feature/)

Stoic Budget: subscription detection and the `price_changed` status exist. Missing: notifications about the delta and the annual effect, duplicate subscription detection, “cost per use”, an accumulating (“sinking fund”) budget, a charge calendar, a switch for suggestions.

### 3.7 Budget mechanics

- Rollover of overspending into the next month — “my only complaint”. [57↑/67](https://www.reddit.com/r/ynab/comments/1pzrlz0/my_only_complaint_with_ynab_is_the_inability_to/); Sure issue “carry overspend forward”.
- A goal of the type “refill by X up to Y, start again after spending” — the most popular wishlist item (65↑ in comments).
- Subcategories/sub-goals. [155↑/66](https://www.reddit.com/r/ynab/comments/1pjga6j/feature_request_subcategories/)
- “Vacation mode”, a “buffer” category, a warning that an operation will take the account negative.

Stoic Budget: category limits per period with 80/100% alerts, goals with a plan. Missing: rollover, a “refill up to” goal; subcategories exist in the entity (`category.parentId`) but are not used in budgets.

### 3.8 Forward planning: forecast, retirement, net worth

- “I would love to see what my expenses would look like next month at current trajectory”. [29↑/62](https://www.reddit.com/r/ynab/comments/1p10yz0/i_love_some_ynab_but_i_would_love_to_see_what_my/)
- Monarch: Forecasting with scenarios, retirement planning as a core expectation (360↑/56), users write their own net worth projections and FIRE engines on top of the data (199↑, 132↑). Self-hosted: Ignidash (ProjectionLab alternative, 159↑), Wealthfolio (789↑), Assets.
- Net worth: date ranges between 1Y and All (248↑/50), all-time high (90↑/38), “Mint-style history”.
- UK: “model my known future cashflows and play with scenarios” before retirement.

Stoic Budget: net worth over balance accounts, trends and “commitments” on the dashboard, a goal plan. Missing: cash flow forecast, scenarios, investments outside crypto, ranges/ATH on the net worth chart.

### 3.9 Partner/family

- “Wife approved finance app”: the partner is overwhelmed by Actual; the answers that work are a monthly “money meeting” with 10–15 transactions to go through, and a Telegram bot the wife forwards receipts and screenshots to (42↑). [r/selfhosted, 132↑/84](https://www.reddit.com/r/selfhosted/comments/1uv0pze/)
- r/personalfinance: “app I can use with my wife, both phones synced”. Monarch family sharing produces duplicates on shared cards.

Stoic Budget: workspaces, roles, invites exist. Telegram only sends reports, it does not accept expenses. No “simple mode” for the second member.

### 3.10 Trust: tiers, ads, UI churn, transparency

- YNAB: ads for a book/merch inside a paid app, layoffs, T&C — the biggest threads of the year (683↑/307, 421↑, 406↑, 240↑, 221↑). [example](https://www.reddit.com/r/ynab/comments/1tx8296/between_firing_half_their_marketing_staff_the_ad/)
- Monarch Plus at $299: “withholding features for more money” (460↑/174), “upsell ad in the middle of transaction view” (362↑/68), “It should be Home and Business, not Core and Plus” (212↑). [1](https://www.reddit.com/r/MonarchMoney/comments/1sr0abo/withholding_features_for_more_money/), [2](https://www.reddit.com/r/MonarchMoney/comments/1sray6s/upsell_ad_in_the_middle_of_transaction_view/), [3](https://www.reddit.com/r/MonarchMoney/comments/1stkav9/it_shouldnt_be_core_and_plus_it_should_be_home/)
- YNAB UI: “stop needlessly changing the UI”, the routine “Clear” action is hidden behind “Show more”, people ask to turn off animations. [205↑/128](https://www.reddit.com/r/ynab/comments/1uvq4ec/when_will_ynab_stop_needlessly_changing_the_ui/)
- What people value: detailed release notes (194↑), a public roadmap (182↑), the team being active in the community.
- Copilot: a year without noticeable features → churn.

For self-hosted OSS this is an advantage by default, but it has to be spelled out: an in-app changelog, a roadmap, UI stability principles.

### 3.11 Privacy, local-first, AI with access to money

- HN over the year: a wave of “local-first”, “E2E encrypted”, “no cloud”, “MCP server only”, “no AI features, just an MCP server” finance apps.
- Monarch MCP + Claude: delight (142↑/90, 107↑/81) and worry (“AI guessing numbers”, “can't undo changes”), then MCP was paused (271↑/71). Copilot launched MCP, an unofficial MCP appeared. [1](https://www.reddit.com/r/MonarchMoney/comments/1u3yv9u/i_have_claude_connected_to_my_account/), [2](https://www.reddit.com/r/MonarchMoney/comments/1vsrcyg/mcp_update_still_paused/)
- r/personalfinance: “budgeting app that does not sell data?”. r/selfhosted harshly rejects “vibe-coded” finance apps after reviewing authentication code (Monize, 204 comments).

Stoic Budget: MCP server, local LLM in the browser, egress guard, secret encryption, account export/deletion. Needed: documented MCP with read/write scopes, an audit of AI actions with rollback, “AI does not make up numbers” as an explicit property, a public security posture page.

### 3.12 Reports

- “Analytics are lacking… I'd appreciate Sankeys” (38↑), “Sankey diagram plz” (31↑), Actual Sankey feedback (11 +1). Monarch added a treemap and cash flow home. Income comparison widgets (112↑). “Select all/none” filters (35↑). Excluding transfers and investments from income vs expense.

Stoic Budget: reports, spend-over-time, Sankey exists for goals (plan-vs-actual). Missing: cash flow Sankey, treemap, period comparison, a “without transfers” toggle.

### 3.13 Small business and bookkeeping

- QuickBooks: prices up 30%/year, Desktop is dying, people look for alternatives (Wave, Zoho, GnuCash). [40↑/73](https://www.reddit.com/r/smallbusiness/comments/1usxd7g/i_need_to_change_my_bookkeeping_software/)
- Bank reconciliation 3 hours/month → bank feeds + rules + matching to invoices/bills. [19↑/32](https://www.reddit.com/r/Bookkeeping/comments/1rli6vj/reducing_bank_reconciliation_time_from_3_hours_to/)
- “Revenue up, bank account empty” — AR aging, cash vs accrual, runway. [38↑/82](https://www.reddit.com/r/smallbusiness/comments/1sl6m0a/how_does_revenue_keep_going_up_but_my_bank/)
- “Recurring vendors mess my cash flow”, “how many subscriptions to run a business”, double payments.
- Friday admin takes 3.5 hours instead of “an hour”: collecting data from the CRM/invoices/bank.

Stoic Budget: invoices, payables/receivables, VAT, ledger. Missing: a reconciliation screen (statement row ↔ invoice/bill), AR aging, runway, duplicate payables detection.

### 3.14 Simplicity and mobile

- “almost all budgeting apps are super complicated”, “beginner free simple”. Firefly: “painful to maintain”, Actual: “fast, clean, intuitive”. Actual on mobile is PWA only, Firefly has no official app, Copilot has no Android.
- Monarch's answer on tiers: split Home and Business.

Stoic Budget: 16 navigation items for everyone, no service worker/offline/push, `electron/` is empty.

## 4. Where the market is going (2026 releases)

| Player | What it shipped over the year |
|---|---|
| Monarch | AI Assistant with weekly recap, Contextual Insights, Goals 3.0 (flexible funding, spend from goals, avalanche/snowball), Forecasting with scenarios, Receipt Scanner with line items and email forwarding, treemap/cash flow reports, equity compensation, choice of sync provider, MCP (beta → pause), SOC 2 Type II, Plus tier $299 |
| YNAB | Plan Reset, Card Mode, CSV converter in file import, “2 of 3” auto-categorization, credit card payment matching, Hide Amounts, transaction editor redesign; in parallel — in-app ads, price increase |
| Copilot | Web app, Money Assistant (beta), MCP (beta), 2FA, split on the web; complaints about the pace |
| Actual | Age of Money/Payee Locations stable, SimpleFIN/Enable Banking/Akahu/Pluggy providers, SSRF protection for sync, frontend plugins (feedback) |
| Sure (Maybe fork) | SimpleFIN/Enable Banking/SnapTrade, requests: rollover, manual exchange rates, sub-accounts, several ledgers per user |
| Indie/HN | local-first, E2E, MCP-only, “forecast instead of track”, no-subscription |

## 5. Map “expectation → Stoic Budget → action”

| # | Expectation | Stoic Budget today | Action (phase) |
|---|---|---|---|
| 1 | Transfers between accounts are not an expense | no pair matching | Transfer pairing (F0) |
| 2 | Rules are primary, AI can be turned off, “why” is visible | components exist, no order/explanation/switch | Categorization trust (F0) |
| 3 | The original merchant is kept | check for a `transaction.rawDescription` equivalent | F0 |
| 4 | No silent duplicates, edits do not disappear | dedup exists | Regression tests + “why a duplicate” UI (F0) |
| 5 | Changelog, roadmap, stable UI | no in-app changelog | F0 (cheap) |
| 6 | Fast queue triage, bulk by payee, auto-approve | stages exist, no inbox | Review inbox (F1) |
| 7 | Receipt → transaction → split by line items | partial | Receipt match + auto-split (F1) |
| 8 | Telegram capture of expenses/receipts | reports only | Telegram inbound (F1) |
| 9 | Subscriptions: price delta, duplicates, calendar, cost per use, quiet | `price_changed` exists | Subscriptions 2.0 (F1) |
| 10 | Rollover, “refill up to”, subcategories in budgets | none | Budget mechanics (F1) |
| 11 | Simple mode / Home vs Business | 16 sections for everyone | Workspace profile (F1) |
| 12 | Cash flow forecast 30/90/365, safe-to-spend, scenarios | commitments horizon | Forecast (F2) |
| 13 | Investments and retirement accounts in net worth, ranges, ATH | crypto only | Investments v1 (F2) |
| 14 | Sankey/treemap, period comparison, “without transfers” | partial | Reports (F2) |
| 15 | MCP with scopes, AI audit, undo | MCP exists, no scopes/audit | MCP/AI trust (F2) |
| 16 | Bank reconciliation, AR aging, runway, duplicate payables | invoices/payables exist | SMB pack (F2) |
| 17 | Optional bank sync | none by design | Provider plugin (F3, owner's decision) |
| 18 | PWA offline + push, mobile capture | no SW | Mobile layer (F3) |
| 19 | Multi-currency: original currency + base, manual rates | FX exists | Audit, targeted fixes (F3) |
| 20 | OFX/QIF/CAMT.053/MT940 formats | none | Import formats (F3) |

## 6. Plan by phase

Estimates: S ≤ 3 days, M ≤ 2 weeks, L > 2 weeks. Each item: why (reference to section 3), what, where, how to verify. Domains with rules in `.claude/rules/*` (security, database, idempotency, api-standards) are mandatory for all items.

### Phase 0. Trust in the data (3–4 weeks)

**0.1 Matching transfers between accounts (M).** Pain 3.3.
What: a service that, per workspace, looks for pairs of transactions of opposite sign with equal amounts (for different currencies — at the day's rate ± 2%) within a ±3 day window on different accounts/statements and marks them with `transferPairId`; type → `transfer`; exclusion from expense/income in all aggregates (dashboard, reports, budgets, insights); manual “link/unlink” in the transaction UI; the transfer fee (difference in amounts) is a separate row in the “Fees” category (the Firefly case).
Where: `backend/src/modules/transactions/services/` (new `transfer-pairing.service.ts`), column migration, filters in `dashboard.service.ts`, `reports`, `budgets`, `insights`; UI in `frontend/app/(main)/statements/transactions`.
Verification: unit on pairs (same currency, FX, date window, refusal when there are three candidates), e2e: two statements with a transfer → spend does not grow; the income vs expense report is unchanged by a transfer to a brokerage account.

**0.2 “Expense ↔ reimbursement” link (S).** Pain 3.3.
What: `reimbursementOfId` on the transaction, show net in reports; UI “mark as a refund for…”.
Verification: unit + e2e on net in spend-over-time.

**0.3 Transparent categorization (M).** Pain 3.2.
What: (a) a fixed order: manual category > rule > per-merchant learning > AI, the order is shown in settings; (b) on a transaction, a `categorySource` field + “why” (which rule/which precedent); (c) workspace-level switches: “AI categorization”, “AI merchant renaming”, “learning”; (d) per-merchant learning accepts a new category only with 2 of the last 3 confirmations (YNAB's rule); (e) `rawDescription` is always kept and shown on hover; (f) bulk reclassification — close the TODO in `classification.service.ts:658` with idempotency and audit.
Where: `backend/src/modules/classification/`, `entities/category-learning.entity.ts`, `entities/transaction.entity.ts`, workspace settings.
Verification: unit: a one-off exception does not change the default; a rule beats AI; disabled AI is not called (client mock). UI test: “why” is displayed.

**0.4 Duplicate regressions (S).** Pain 3.3.
What: golden cases: Amazon split shipment (3 charges for one order are not collapsed), re-uploading the same statement (collapsed), equal amounts on one day on different cards (not collapsed). In the duplicates UI show the reason (fingerprint/cross-statement/confidence).
Where: `backend/src/modules/parsing/services/intelligent-deduplication.service.ts`, `transactions/services/cross-statement-deduplication.service.ts`, `frontend/app/transactions/duplicates/`.

**0.5 Changelog and principles (S).** Pain 3.10.
What: `CHANGELOG.md` + a “What's new” page in the app (markdown from the repo), a public roadmap as `docs/ROADMAP.md`; a “UI stability principles” document: routine actions are not hidden behind an extra tap, there is a “reduce motion/density” setting, no upsell blocks.
Where: `website/`, `frontend/app/settings`.

### Phase 1. Less manual work (6–8 weeks)

**1.1 Review inbox (L).** Pain 3.4.
What: a single “Needs review” queue (transactions without a category/with low confidence, receipts without an amount, suspected duplicates, suggested subscriptions), keyboard triage (j/k, digits for categories, Enter to approve), on mobile — swipe cards (a Card Mode analogue), bulk by payee (“all 7-Eleven → Fast food”), “vacation mode” (everything for dates X–Y → category), auto-approve when `categorySource ∈ {rule, manual-learning≥N}` and confidence ≥ threshold, a weekly “N waiting for review” digest (digest infrastructure already exists).
Where: new page `frontend/app/(main)/review`, backend `statements/stage` + a new queue list endpoint, `notifications` digest.
Verification: e2e: 20 transactions are triaged from the keyboard without a mouse; the digest contains the counter.

**1.2 Receipt → transaction → split (M).** Pain 3.5.
What: automatic matching of a receipt to a transaction (amount ± 1%, date ± 3 days, merchant by normalised name); when there are line items — a suggestion to split by line-item categories in one click; matching several Amazon charges to one order from an email; parsing the HTML body of an email as a receipt (not only attachments) in Gmail/IMAP.
Where: `modules/receipts/services/receipt-processor.service.ts`, `receipt-category.service.ts`, `transactions/dto/split-transaction.dto.ts`, `modules/gmail`, `open-protocol-integrations` (IMAP).
Verification: golden tests on 5 email formats; e2e “Target receipt with 3 categories → 3 splits”.

**1.3 Telegram inbound (M).** Pain 3.9.
What: the bot accepts a receipt photo, a PDF, the text “coffee 4.50” and a forwarded screenshot; creates a receipt/manual expense in Needs review bound to the workspace user; replies with the recognised amount and “ok/category/delete” buttons. This also gives the partner a “simple mode”.
Where: `backend/src/modules/telegram/` (currently only report commands), reuse the `receipts` pipeline and `data-entry`.
Verification: integration test with a Telegram API mock; idempotency by `message_id`.

**1.4 Subscriptions 2.0 (M).** Pain 3.6.
What: price change notification with the delta and annual effect; duplicate detection (one vendor, two payment sources / two workspace members); “cost per use” (a manual use counter or a link to a tag); a calendar of upcoming charges (month/week) with payables and invoices; a “don't suggest recurring” toggle; a sinking fund recommendation: annual bill → monthly saving in the budget.
Where: `modules/subscriptions`, `notifications`, a new calendar page (or a tab in `subscriptions`).

**1.5 Budget mechanics (M).** Pain 3.7.
What: a rollover option (carry over underspend/overspend) per budget; a goal type “refill up to Y by X per period”; a budget on a parent category aggregates its children (`category.parentId` already exists); a warning “this operation will take the account negative” on manual entry.
Where: `entities/budget.entity.ts`, `modules/budgets`, `modules/goals/goal-plan.service.ts`.
Verification: unit on rollover by month, on a refill goal after spending.

**1.6 Workspace profile: Home / Business (M).** Pain 3.14, 3.10.
What: a profile is chosen when creating a workspace; Home hides invoices, payables, ledger, tax, custom tables, roi; Business shows everything; switching in settings without data loss; 5 screens at most in onboarding for Home.
Where: `frontend/app/components/navigation/helpers/navigation-config.ts` (there is already an `experimental` flag), `entities/workspace.entity.ts`.

### Phase 2. Forward planning (8–10 weeks)

**2.1 Cash flow forecast (L).** Pain 3.8.
What: a balance projection for 30/90/365 days from subscriptions, payables/receivables, invoices, goals, budgets and category averages; “safe to spend until payday”; scenarios (“if I remove X”, “if income drops 20%”); minimum balance and the date of the cash gap; for business — runway.
Where: a new `forecast` module (a pure function over data, so it can be tested without a DB), a dashboard widget, a page in `budgets` or a separate one.
Verification: unit on deterministic scenarios; snapshot tests.

**2.2 Investments v1 (L).** Pain 3.8.
What: investment/retirement accounts with manual positions (ticker, quantity, price) and manual/imported valuations; prices from a free source with a cache and egress guard; contributions to such accounts = transfers; net worth: ranges 1M/3M/6M/1Y/3Y/5Y/All, ATH with date, breakdown by asset class. No brokerage APIs.
Where: `modules/balance`, `modules/net-worth`, extension of `balance-account.entity.ts`.

**2.3 Reports (M).** Pain 3.12.
What: cash flow Sankey (income → categories → subcategories), treemap, period comparison, an “exclude transfers and investments” toggle, select all/none filters, export.
Where: `modules/reports`, `frontend/app/(main)/reports`; reuse the Sankey from goals.

**2.4 MCP and AI as a trusted agent (M).** Pain 3.11.
What: API keys and MCP with scopes (`read:transactions`, `write:categories`, ...), every AI/MCP action is an audit event with rollback (`modules/audit/rollback` already exists), MCP documentation on the site with Claude Code/Desktop examples, a security posture page (threat model, what is encrypted, what leaves the server, how to disable AI entirely). A principle in chat: numbers only from tool results, no eyeballed estimates.
Where: `modules/api-keys`, `mcp-server/`, `modules/audit`, `website/`.

**2.5 SMB pack (L).** Pain 3.13.
What: a reconciliation screen: statement rows ↔ invoices/payables with auto-match by amount/date/counterparty and manual confirmation; AR/AP aging (0–30/31–60/61–90/90+); reminders to invoice debtors (dunning) with templates; duplicate payables detection (same counterparty, amount, ±7 days); a “business subscriptions” report by vendor.
Where: `modules/invoices`, `modules/payables`, `modules/ledger`, new page `statements/reconcile`.

### Phase 3. By the owner's decision

**3.1 Optional bank sync through the user's provider (L).** Pain 3.1.
This contradicts the current README. Proposed wording: “Stoic Budget does not run its own bank integration; you can connect your own provider account”. A `BankSyncProvider` interface with a first implementation SimpleFIN (open protocol, $15/year, North America, already the standard for Actual/Sure) and a second one Enable Banking (EU/UK, free restricted production for your own accounts, the user's keys). Import goes through the existing `import` pipeline as a “virtual statement”, so dedup/rules/stages are reused. The provider is chosen at account level (as in Monarch). Mandatory: SSRF protection (Actual had such a bug), keys in encrypted settings, the ability to turn it off.
Where: new `modules/bank-sync`, `modules/import`.

**3.2 Mobile layer (M).** Pain 3.14.
What: a service worker with an app shell cache and an offline queue for manual expenses and receipt photos (synced when the network appears); Web Push for budget alerts, price change, “N waiting for review”; an “add expense” home screen shortcut. A native wrapper (Capacitor) — only if the PWA is not enough.
Where: `frontend/app/manifest.ts` (there is a comment there: “add a worker only once there is a real offline story”), `modules/notifications` (a new `push` channel).

**3.3 Import formats (M).** Pain 3.1 (for those without sync).
What: OFX/QFX, QIF, CAMT.053, MT940 parsers; CSV presets for 20 popular EU/UK/US banks with auto-detection by headers; “forward a statement to an import@… address” via IMAP.
Where: `modules/parsing/parsers/`.

**3.4 Multi-currency (S).** 
Audit: the original amount/currency is stored on the transaction and visible in the UI; the workspace base currency for roll-ups; manual rate correction; a missing rate does not silently convert at 1.0 (a Sure bug). Targeted fixes.

## 7. What not to do (anti-patterns from the complaints)

- Do not enable AI merchant renaming by default and do not lose the original string.
- Do not make recurring/insight suggestions that cannot be turned off.
- Do not hide routine actions (approve, clear, category) behind an extra tap for the sake of “cleanliness”.
- Do not change the placement of basic elements without release notes and an “old view” period.
- Do not introduce “features for an extra fee” tiers or any upsell blocks inside working screens.
- Do not count transfers/investments as expenses in any report “by default”.
- Do not let AI write to the data without audit and rollback.

## 8. Open questions for the owner

1. Positioning: do we stay “files and receipts” or allow optional bank sync through the user's provider (phase 3.1)? The priority of 3.3 depends on this.
2. Target segment of phase 1: the Home profile (couples, self-hosted enthusiasts) or Business (freelancers/micro-business)? The plan is built so that phases 0–1 are useful to both, phase 2.5 only to business.
3. Regions: the native parsers are currently KZ/IL. If the target is EU/UK, the format pack (3.3) and Enable Banking matter more than SimpleFIN.
4. Investments: are manual positions + prices enough (2.2), or is a brokerage integration needed (I do not recommend it before phase 3)?

## 9. Sources

Reddit (via the Arctic Shift archive, links to the originals are in the text), GitHub issues: [actualbudget/actual](https://github.com/actualbudget/actual/issues), [firefly-iii/firefly-iii](https://github.com/firefly-iii/firefly-iii/issues), [we-promise/sure](https://github.com/we-promise/sure/issues). Hacker News: [Ask HN: What frustrates you most about personal finance apps?](https://news.ycombinator.com/item?id=46566663), [Trackm thread about providers](https://news.ycombinator.com/item?id=47406569), [Cadence Money: no AI, just MCP](https://news.ycombinator.com/item?id=49097110). Releases: [Monarch Winter Release](https://www.monarch.com/blog/winter-release), [Monarch release notes 2026](https://releasebot.io/updates/monarch), [YNAB What's New](https://www.ynab.com/whats-new), [Actual 26.8.0](https://actualbudget.org/blog/release-26.8.0/). Reviews and feedback: [Trustpilot Monarch](https://www.trustpilot.com/review/www.monarchmoney.com), [Budget apps Reddit recommends 2026](https://getfinny.app/blog/best-budget-apps-reddit-recommends-2026), [Best budgeting apps Europe 2026](https://getfinny.app/blog/best-budgeting-apps-europe-2026), [Free & indie open banking APIs 2026](https://www.openbankingtracker.com/guides/free-open-banking-apis), [GoCardless alternatives when signups are disabled](https://dev.to/johnfrandsen/gocardless-bank-account-data-alternatives-what-to-use-when-signups-are-disabled-326d), [Copilot review 2026](https://pocketclear.app/blog/copilot-money-review-2026.html), [Firefly III review](https://www.expensesorted.com/blog/147_firefly_iii).
