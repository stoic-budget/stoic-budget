# The Net worth page: competitors, user requests, our gaps — research and plan

> User quotes here were translated back from Russian notes, so they are not the authors' exact words.

Date: 2026-10-02. Status: research + code audit. No code changed, nothing implemented.

## 1. Summary

Our net worth page computes **the right quantity in the right way**: it takes data from the balance sheet itself (`balance_accounts` + `balance_snapshots`) instead of introducing a parallel notion of assets; every point of the curve is converted at the rate of **its own day**, and currencies without a rate are honestly surfaced in a `missingRates` warning. None of the competitors studied does this — most recalculate the whole history at today's rate, and for a multi-currency user that is a quiet lie. This is our main asset on this page, and it is worth protecting.

Then the problems start, and the first two are not about features but about the fact that **the curve is not true**:

1. **The series always has 13 points, whatever the period** ([net-worth.service.ts:93](../../backend/src/modules/net-worth/net-worth.service.ts#L93)). On "All" with five years of history that is one point per five months: dips and peaks simply disappear, and the "current minus first" difference is computed from the same coarsened points. On "30D" it is a point every 2.3 days. This very thing (sampling on long periods) is what gets the loudest complaints in r/MonarchMoney, and ours is worse than theirs.
2. **History can be neither viewed, nor fixed, nor imported.** There is only `PUT /reports/balance/snapshot` — write one value for one date ([balance.controller.ts:60](../../backend/src/modules/balance/balance.controller.ts#L60)). There is no list of an account's history, no deleting a point, no importing history from a file. The second largest cluster of complaints on Reddit is about exactly this: one sync failure, one transfer, one migration — and the spike stays in the chart forever. Monarch has an answer to it ("download the balance history CSV, fix it, upload it back"), we do not.

The third problem is not about data but about language. The default chart of accounts is **corporate, in the Kazakh-Russian style**: “I. Non-current assets”, “II. Current assets”, “III. Cash” and exactly **one** liability line — “II. Borrowed capital” ([balance-default-accounts.ts](../../backend/src/modules/balance/balance-default-accounts.ts)). This shows on the screenshot: "Asset allocation: III. Cash 77.48%, I. Non-current assets 17.52%, II. Current assets 5%". A private user does not think in such categories; all competitors slice into Cash / Investments / Retirement / Real estate / Vehicles and Credit cards / Loans / Mortgage. With us, a mortgage, a car loan and cards have to be created by hand inside "Borrowed capital".

What users want most (by strength of reaction on Reddit, see §4): an arbitrary date range (248 upvotes, "my number 1 request" — 88), an assets/liabilities split like in Mint (169), the ability to repair history (dozens of "how do I remove this bump" posts), a forward projection (third-party projections on top of Monarch get 199 and 132), milestones ("hit $1M" is the dominant genre in FIRE subs). Separately: **the all-time high, which we already have in main, got a cold reception from the community** — 87 "pointless", 75 "don't want to see that I'm 20% below the peak", 41 "let me turn it off". That is an argument for making it switchable rather than rolling it out further.

An important caveat about the state of the code: the `feat/smart-import-formulas-entity-imports` branch, on which the stand from your screenshot runs, **has fallen behind `origin/main`**. main already has the 180d/3y ranges, the all-time high, the split by asset class and the investments card; the stand does not have them. The whole audit below is against `origin/main`, line numbers are from there.

## 2. Method and sources

Reddit is not reachable directly (blocked both in WebFetch and in the built-in browser; pullpush forbids agent access) — the data comes from the Arctic Shift archive, followed by manual sampling and reading of posts and comments. Web search covered competitors' product pages, help centres and reviews.

| Source | Posts downloaded | Relevant | Window |
|---|---|---|---|
| r/MonarchMoney (search "net worth") | 100 | 100 | 2026-04 – 2026-09 |
| r/MonarchMoney (unfiltered slice) | 600 | 25 | 2026-08 – 2026-09 |
| r/copilotmoney (search "net worth") | 39 | 39 | 2024-01 – 2026-10 |
| r/copilotmoney (unfiltered slice) | 600 | 6 | 2025-12 – 2026-08 |
| r/ynab | 600 | 8 | 2026-07 – 2026-09 |
| r/financialindependence | 500 | 46 | 2026-06 – 2026-10 |
| r/Fire | 500 | 25 | 2026-09 – 2026-10 |
| r/FIREyFemmes | 300 | 18 | 2026-07 – 2026-09 |
| r/Bogleheads | 500 | 16 | 2026-09 – 2026-10 |
| r/ProjectionLab | 298 | 298 | 2026-04 – 2026-10 |
| r/selfhosted | 500 | 0 | last 500 posts |
| **Total** | **4 537** | **581** | |
| Comments | 7 threads read in full (53 / 38 / 32 / 27 / 12 / 9 / 2) | | |

Kubera has no subreddit as a product community (`r/kubera` is a manhwa), so for Kubera, Empower, Wealthfolio, ProjectionLab, getquin and Finanzfluss Copilot the data comes from product pages, help centres and reviews.

Limitations: the sample leans towards the US (Monarch/Copilot/Empower are American products), European and Kazakh users are barely represented in it. I did not open the page live in a logged-in UI — only your screenshot and the code.

## 3. What we have now (audit against `origin/main`)

**Backend** — `GET /reports/net-worth?range=`:

| What | Where | Note |
|---|---|---|
| Ranges 30d / 90d / 180d / 1y / 3y / 5y / all | [net-worth.service.ts:75](../../backend/src/modules/net-worth/net-worth.service.ts#L75) | more presets than Monarch (it has 5), but no arbitrary one |
| A series of 13 points for any range | [net-worth.service.ts:93](../../backend/src/modules/net-worth/net-worth.service.ts#L93) | the main defect, see §6 G2 |
| The last snapshot is carried forward | [net-worth.service.ts:531](../../backend/src/modules/net-worth/net-worth.service.ts#L531) | an account keeps the last value entered — correct |
| Conversion at each day's rate + `missingRates` | [net-worth.service.ts:175](../../backend/src/modules/net-worth/net-worth.service.ts#L175) | an advantage over all competitors |
| Change over the period and % | [net-worth.service.ts:245](../../backend/src/modules/net-worth/net-worth.service.ts#L245) | `%` is hidden if the start is ≤ 0 — correct |
| All-time high over 37 points of the whole history | [net-worth.service.ts:269](../../backend/src/modules/net-worth/net-worth.service.ts#L269) | cannot be turned off |
| Split by balance sheet sections | `buildBreakdown` | the sections are corporate, see §6 G1 |
| Split by asset class (investments + cash + other) | [net-worth.service.ts:340](../../backend/src/modules/net-worth/net-worth.service.ts#L340) | computed **at today's price**, no history of classes |
| Risk / capital role per asset line, share of risky | `byRisk`, `byRole`, `riskyPercent` | no competitor has an equivalent |
| Cash derived from wallets or statements | [balance.service.ts:303](../../backend/src/modules/balance/balance.service.ts#L303) | running sum `credit − debit`, no filter by transaction type |
| The investment account snapshot is written when prices are refreshed | [investments.service.ts:359](../../backend/src/modules/investments/investments.service.ts#L359) | **no cron** — history is only as dense as how often the button is pressed |

**Frontend** — `/net-worth`: a big number, the delta for the period, an ATH line, a warning about currencies without a rate, an area chart (Recharts, per-point tooltip, Y axis hidden with an auto domain — [NetWorthArea.tsx:51](../../frontend/app/components/charts/NetWorthArea.tsx#L51)), today's "Assets" and "Liabilities" as numbers, an Allocation card (balance sheet sections), an Asset classes card, an Investments card (holdings, adding, refreshing prices), a Risk card (risk/role selects on every asset line). The period lives in `useState` (`frontend/app/(main)/net-worth/hooks/useNetWorth.ts:104`) — not in the URL, cannot be shared as a link, resets when you come back to the page.

What the page lacks altogether: an account filter, a "do not count in net worth" flag, an assets/liabilities split on the chart, an explanation of "what changed", a projection, goals and milestones, export, an arbitrary range.

## 4. What users ask for

Topics are sorted by strength of reaction (upvotes / comments), examples in brackets.

**1. An arbitrary date range and intermediate presets — the loudest request.**
“It's once again time for my semi-annual post requesting additional date range options on the net worth chart” — 248/50, the author has been asking for years and never got an answer. Top comment: “This is my number 1 request” (88). “With many users beginning to have multi-year histories, having custom cutoffs for 18 months, 2 years, or whatever is important” (46). “I imported Mint data going back to 2008” (21). People separately ask for "1D" (13) and to "save the default view". Copilot has the same: “Can we get All Time for graphs” (19), “Have the devs stated why the stats only go back 1 year?” (13), “Net worth chart for > 1Y?”.

**2. An assets/liabilities split (nostalgia for Mint).**
“Anyone else miss Mint's net worth history chart?” — 169/32. The substance is in a comment with 41 upvotes: "the chart had a breakdown into plus and minus (green/red) — you could see when you carried more debt or had more assets, not just the net difference".

**3. Repairing history and bringing it along when moving.**
A cluster of dozens of posts: “Anyway to fix this bump in my net worth history?” (a transfer between accounts got doubled), “Any way to fix dip in investment account balance” (a 401k returned 0 for one day — 8/16), “Having trouble removing old net worth data points” (15/21), “Net Worth Graph Issue” — deleted and re-created a loan, the chart dropped by 54%, “Networth graph needs to be editable”, “Manually backfill history”, “Almost perfect, just missing historical account balance import”, “401K provider changed and now lost over a year of copilot history” (9/13), "if I move from Simplifi to Monarch, how do I keep my net worth history" (from two different people within a month). The community's working answer: “Download the balance spreadsheet, fix the dates and balances and then upload the new saved spreadsheet” (36).

**4. A forward projection.**
“I built a free net worth projection tool that syncs with Monarch” — 199/57. “I built a FIRE planning engine on top of Monarch — the plan updates itself from real data” — 132/87. That is, people are prepared to write and install third-party tools just to get a forecast attached to the actual curve. Plus “Projected Net Worth” in r/copilotmoney.

**5. Milestones and emotion.**
The dominant genre of posts in FIRE subs: “Two Year Update: I crossed $1M net worth today!!!” (453/66), “31M just hit $1 Million Today” (162), “Just hit $1m milestone!!” (229), “Networth hit 500k yesterday” (78), “Hit 100k in investments yesterday!” (61), “When did your Net Worth break the "ceiling"?”. The flip side of the same emotion: “How did you train yourself to stop looking at your net worth tracker every day? I'm in the "boring middle"” — so the product has to be able to be **calm**, not egging people on.

**6. "What exactly changed".**
"The most painful thing in the current net worth UI is understanding what changed over the last day or two when a big dip happened. You can assume it's investments, but sometimes it isn't, and digging takes too long. I'd like to see the change across all parts of net worth at once". Nobody has this — so it is an opportunity.

**7. Contributions versus market growth.**
“Saved $0 in the last 2 years, NW is up by $1M” (79/53) — it matters to the person that the growth is not their doing. r/Bogleheads: “How are you calculating your actual return against the index when you deposit every month?” (16/61). Wealthfolio sells exactly this: “separate portfolio gains from other asset changes”.

**8. What counts as what.**
“How do you categorize your emergency fund and short term cash — Cash or Investments?” — money market funds are pulled in as investments and inflate the portfolio. “Reflect current value of defined benefit pension plan in net worth”. “Company Equity Tracker: Net Worth?” — options have to be shown in net worth after tax, otherwise “irrationally excited”; the person created a separate account with −40% by hand. “Home equity calculation” — house minus mortgage in one line.

**9. Small interface things that annoy.**
“Please add scrubbing behavior on the spending chart, just like the net worth chart” (31) — dragging a finger across the chart on mobile. “Can we get a net worth widget?” (48). “Please also allow the axis to be $0 like Empower does. It puts things into an important perspective” (11). “Percent Swings vs Value Swing” (16) and “Net worth amount change instead of percentage?” — an absolute/percent switch. “Smooth my net worth chart” (22/12).

**10. All-time high — contentious.**
The post “Show Our All-Time-High Net Worth” (90/38) collected almost unanimously negative comments: “I feel like this has almost no purpose except curiosity” (87), “i'd hate to see my all time high and be 20% away from it” (75), "in your own chart the previous ATH was yesterday, and the one before that the day before yesterday" (71), “no thanks, market has its ups and downs” (48), “I want to be able to turn this off if it becomes a thing” (41). And separately: “Before this please let me choose time frames between 1 year and all time” (13) — people would rather have ranges built instead of the ATH.

## 5. What competitors can do

| | Monarch | Copilot | Empower | Kubera | Wealthfolio | Ghostfolio | **Stoic Budget (main)** |
|---|---|---|---|---|---|---|---|
| Arbitrary range | ✗ (5 presets) | ✗ | ✓ exact dates | ✓ | ✓ | partial | ✗ (7 presets) |
| Assets/liabilities split on the chart | ✓ Breakdown | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ |
| Editing balance history | ✓ (web, 90 days) | ✗ | ✗ | ✓ | ✓ | ✓ | ✗ |
| Importing history from a file | ✓ CSV | ✗ | ✗ | ✓ | ✓ | ✓ | ✗ |
| Account filter / exclusion | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| Net worth projection | ✗ | ✗ | ✓ Monte Carlo | ✓ Fast Forward | ✓ Monte Carlo | basic | ✗ (there is a cash forecast on another page) |
| Contributions vs market growth | ✗ | ✗ | partial | ✓ IRR | ✓ explicit | ✓ | ✗ |
| TWR / IRR, index comparison | ✗ | ✗ | ✓ You Index | ✓ IRR vs S&P/tickers | ✓ TWR+MWR | ✓ | ✗ |
| Asset classes | ✓ groups | ✓ | ✓ | ✓ | ✓ class/sector/geo | ✓ class/sector/geo | ✓ (today only) |
| Multi-currency at the day's rate | ✗ | ✗ | ✗ | ✓ multi-currency | ✓ | ✓ | **✓ + an explicit warning about rate gaps** |
| Automatic valuation of real estate/cars | ✓ address/VIN | ✗ | ✗ | ✓ Zillow/Redfin | ✗ | ✗ | ✗ |
| Home screen widget | ✗ | ✓ | ✗ | ✗ | — | — | ✗ |
| Risk/capital role per line | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | **✓** |

Briefly on each:

- **Monarch Money** — the leader on "where is my money now". Net worth lives on the Accounts page: a line (Performance) and assets-up/liabilities-down bars (Breakdown), presets 1M/3M/6M/1Y/All. The main hole is the lack of an arbitrary range, and it is their best-known unfixed pain. But there is balance history editing and history CSV download/upload, plus Mint data import — that is what holds the migrants.
- **Copilot Money** — a pretty showcase for the Apple ecosystem, a home screen widget, but the history is short (complaints "stats only go back a year"), no manual backfill.
- **Empower Personal Dashboard** — the free benchmark precisely for the chart: arbitrary dates, account selection, a zero-based axis, daily detail for 90 days, a Monte Carlo retirement planner. It pays for this with ads for its own advisers.
- **Kubera** ($249/year) — "everything else": real estate via Zillow/Redfin, cars, crypto wallets, private equity, domains, collectibles. IRR with a benchmark against S&P/tickers, "Fast Forward" — a net worth projection in today's money with inflation and taxes, handing access to a beneficiary. Zero budgeting.
- **Wealthfolio** — a local open source desktop app, but the most mature on metrics: TWR and MWR/IRR, an explicit separation of contributions and withdrawals from market performance, arbitrary ranges, allocation by class/sector/geography, rebalancing.
- **Ghostfolio** — a self-hosted portfolio tracker: allocation, dividends, returns; it is not about debts or budgets.
- **ProjectionLab** — pure scenario planning and Monte Carlo over manually entered data; people connect it to Monarch with home-made bridges.
- **Firefly III / Actual Budget** — self-hosted neighbours: the former has double-entry bookkeeping and net worth as a side widget, the latter envelopes; net worth visualisation is weak in both.
- **getquin / Finanzfluss Copilot** — European, multi-currency, strong at connecting brokers (Trade Republic, Scalable, DEGIRO), but these are portfolio trackers, not a household balance sheet.

## 6. Gap map

Severity: **A** — the curve shows something untrue or cannot be repaired; **B** — the user does not understand or cannot do what everyone else can; **C** — a missed opportunity to stand out.

| # | Gap | Sev | Evidence | Cost |
|---|---|---|---|---|
| G1 | Corporate chart of accounts: “I. Non-current assets”, one liability line | B | [balance-default-accounts.ts](../../backend/src/modules/balance/balance-default-accounts.ts), your screenshot | M |
| G2 | 13 points for any period — peaks and dips are lost | A | [:93](../../backend/src/modules/net-worth/net-worth.service.ts#L93); “sampling is really bad on longer timeframes” | M |
| G3 | No arbitrary range, YTD, 1D; period not in the URL | B | 248/50 + 88 | S |
| G4 | No assets/liabilities split on the chart | B | 169/32 | S |
| G5 | History cannot be viewed/deleted/imported | A | [balance.controller.ts:60](../../backend/src/modules/balance/balance.controller.ts#L60); the "how to remove the bump" cluster | M |
| G6 | Investment prices refresh only on a button, no cron, no price history backfill | A | [investments.service.ts:359](../../backend/src/modules/investments/investments.service.ts#L359), the controller has only `POST /refresh-prices` | M |
| G7 | Transfers between wallets may produce a false dip/bump | A (to be checked) | `credit − debit` with no filter by type, [balance.service.ts:334](../../backend/src/modules/balance/balance.service.ts#L334); “Net worth dips when transferring between accounts” | S |
| G8 | No explanation of "what changed over the period" | C | a top complaint that competitors have not solved | L |
| G9 | No split into "contributions vs revaluation/exchange rate" | C | 79/53; 16/61; Wealthfolio sells this | L |
| G10 | No projection on the page itself | C | 199/57, 132/87 | L |
| G11 | No milestones or target line | C | the whole "hit $1M" genre of posts | S |
| G12 | ATH cannot be turned off | B | 87 / 75 / 41 against | XS |
| G13 | No account filter or "do not count" flag | B | everyone has it; the options case | S |
| G14 | Y axis hidden, auto domain, no zero base, no %/absolute switch | B | 11 + 16 | S |
| G15 | No net worth export (the balance sheet has export) and no digest | C | widget requests (48) | S |
| G16 | Asset classes are computed at today's price — no history of classes | B | [:340](../../backend/src/modules/net-worth/net-worth.service.ts#L340) | M |

## 6a. Status: phase 0 done (branch `feat/net-worth-truth`, not pushed)

The work was done in a separate worktree off `origin/main` (the shared tree has 201 changed files that are not mine). Checks: backend unit tests — 16 failed suites / 133 tests, exactly as many as on a clean `origin/main` (these are tests that need a real Postgres, and suites missing dependencies in the dev image); my new ones — 33 green, not a single new failure. Frontend `reports/` tests — 21 failures both on my branch and on main, my 4 new ones green. e2e `net-worth-truth` — 5 of 5 against a real database.

| # | What was done | Commit |
|---|---|---|
| G2 | The series is computed **day by day**, thinned for the wire keeping the extremes (min and max of each bucket, ≤200 points). A one-day dip is visible on a five-year chart; the change over the period is taken from the real first and last day of the window; the all-time high is the real peak with its date, not the best of 37 samples | `c7b4456c` |
| — | A prerequisite for G2: `getRateCurve` — one rate curve per currency instead of a rate query for every day (otherwise the daily calculation = thousands of calls); manual workspace rates keep priority, the last day still goes through `getRateQuote` | `b36889a2` |
| G7 | Both legs of a transfer are counted from the day the money left. The "money is nowhere for a day" dip is gone. Reimbursements (`reimbursement`) are deliberately left with two dates — there the money really was outside the account | `1119fc61` |
| G5 | Balance history became an object: `GET /reports/balance/accounts/:id/history`, `DELETE .../history/:date` (idempotent), `POST .../history` — CSV/XLSX import (headers in en/ru, Excel dates, `1 234,56`, UTF-8). Both writes are audited, the auto-computed line is still not editable | `164700f7` |
| G5 (UI) | A clock next to an editable balance line opens its history: the list of days, deleting a day, importing a file. Deleting updates both the sheet and the net worth chart | `b3106615` |
| G6 | A daily holdings revaluation cron: before, prices moved only on a button press. A snapshot can now be written by the system rather than by "a user who was not there" — the audit shows `system` | `4728c8e4` |
| — | e2e against a real Postgres for all four claims of the phase; removing the transfer alignment makes the test fail | `f0411989` |

**What was deliberately not done from phase 0.**

- **Backfill of investment price history** (part of G6) and **the split by asset class as of a date** (G16). A holding has neither a purchase date nor a quantity history — only the current `quantity` and `price`. The value of the portfolio on a past date can only be computed by assuming today's quantity was there five years ago too; that is not a backfill but an invention, and it is exactly such numbers that cannot be explained later. An honest backfill needs a lot history (buys/sells by date) — separate work at the level of phase 2, and until then there is already a manual way: importing the investment account's value history from a file (G5).

**Noticed along the way, not touched:** `frontend/app/(main)/reports/components/BalanceAccountRow.tsx` is a dead duplicate: `BalanceSheet.tsx` draws the rows itself, only types are imported from this file.

## 6b. Status: phase 1 (branch `feat/net-worth-truth`, the same)

The §9.1 question is decided: the personal chart of accounts is a preset for the Home profile, existing workspaces switch with a button.

| # | What was done | Commit |
|---|---|---|
| G1 | **A personal chart of accounts** for the Home profile: Cash / Investments / Retirement / Real estate / Vehicles / Other assets and Credit cards / Loans / Mortgage / Other debt. The sections are leaves, the value is entered straight into them. The Business profile stays on the accounting chart. The codes `ASSET_CASH` and `ASSET_INVESTMENTS` are kept: cash and investment accounts are looked up by them | `ac230031` |
| G1 | A household already set up on the accounting chart is offered the switch: nothing with a value is deleted, an accounting line keeps its name and whole history and moves under the nearest personal section, empty headings are removed. Running it again does nothing. The banner appears only where it applies | `ac230031`, `f2ead184` |
| G3 | **An arbitrary date range** (users' request #1), 1D and YTD presets, the window **in the address bar** — it can be shared as a link and does not reset when you come back to the page | `99053c49`, `37d1f796` |
| G4 | **A "Value / Assets and debt" switch**: assets up from the axis, debts down. The series carries both sides of every day | `99053c49`, `37d1f796` |
| G14 | A visible Y axis with compact ticks and an "Axis from zero" switch | `dc24bfce` |
| G12 | **The ATH can be switched off and is off by default**, the choice is remembered on the device | `dc24bfce` |

| G13 | **An account filter**: the "Accounts" menu removes a line from the whole page at once — from the curve, the totals, the split, risk and asset classes together with its holdings. The choice is in the address bar | `3a7a72a0`, `ef45a2c3` |

The view filter (`?exclude=<ids>`) works on top of the persistent **Count in net worth** setting in the account form (`wallets.includeInNetWorth`, `true` by default, including for existing accounts). A switched-off account is excluded from all net worth calculations **for the whole history**, not only from the day it was switched: the curve is recalculated with the current setting. The account list and the account page show "Not in net worth", the net worth page shows the number of excluded accounts with a link to Accounts ([AccountFormDrawer.tsx](../../frontend/app/(main)/accounts/components/AccountFormDrawer.tsx), [computed-lines.ts](../../backend/src/modules/net-worth/computed-lines.ts)).

The setting also applies to the dashboard's Net worth / Balances and the other consumers of the shared net worth service, but not to the account's own balance, cash flow, budgets, reports, the accounting balance sheet or the forecast. It excludes only the account's money or debt: investments, crypto, metals and real estate live in separate balance lines and are excluded with the page filter, not with the brokerage account's switch.

**Phase 1 is closed.** The only thing from §7 not done is the "₸ / %" switch — it belongs with the other small things, but none of the threads read demanded it the way they did the rest.

## 6c. Status: phase 2 (branch `feat/net-worth-truth`, the same)

| # | What was done | Commit |
|---|---|---|
| G8 | **"What changed it"** — a waterfall for the window, in two cuts at once: which line moved and what exactly moved it — money, market or exchange rate. A decomposition with no remainder: for a line worth `A` in its own currency at rate `R`, `A₁R₁ − A₀R₀ = (A₁−A₀)·R₀ + A₁·(R₁−R₀)` — the first term is "what the line did", the second "what the rate did" | `5019a01e`, `f35bf4d9` |
| G9 | **Contributions versus growth**: money put into an investment account is recognised by the linked contribution transactions and counted as a move, not as income. An internal transfer collapses (left cash, arrived in the account), so "Money" is what came from outside | `5019a01e` |
| G11 | **The nearest milestone** and the date by which the current pace will reach it. A 1, 2, 5 × 10ⁿ ladder — it lands on the numbers people name (100k, 200k, 500k, 1M), in any currency. A falling chart gets no date | `124b87cc` |
| — | **Savings rate** from the same arithmetic: what came in over the period against what stayed. Income is counted on the day it arrives at that day's rate; a transfer between counted accounts or a reimbursement is not counted as income. Income into an account excluded from net worth is not counted; a transfer from it to a counted account counts as income, the reverse transfer only reduces what stayed. This is the net worth page's rule; the dashboard savings KPI and the cash flow in Reports keep all accounts, so the rates may differ. Zero income → no rate (not "0 %"); overspending → a negative rate | `4cbf3e5a`; [net-worth-attribution.ts](../../backend/src/modules/net-worth/net-worth-attribution.ts) |

**What phase 2 does not have:** a target line from the goals module and a notification on crossing a milestone. The notification means a stored "which milestone has already been reported", a daily job and idempotency; a separate pass, not an add-on to the display.

**Checks (final).** Backend `tsc` clean; unit tests — 16 suites / 133 tests red, exactly as many as on a clean `origin/main` (they need a real Postgres or are missing dependencies in the dev image), 3630 green against 3576 on main, that is **54 new green and not a single new failure**; e2e `net-worth-truth` — 8 of 8 against a real database; frontend `tsc` clean, Biome and ESLint without errors; frontend net-worth and reports tests — the same pre-existing failures as on main, 21 new green. The key tests were checked by mutation: even sampling instead of keeping the extremes fails 4 of the 5 "one-day dip" cases; removing the transfer alignment fails the e2e; "contribution = move" fails if all movement is counted as money. **None of this was opened live in a logged-in UI.**

## 6d. Live check (2026-10-03)

The page was finally opened in a logged-in UI — a separate stand from the worktree (a copy of the dev database, a demo account, 127.0.0.1:3042, so that cookies would not clobber the session on :3002). Everything that was built works: the daily curve with a visible one-day dip, the ranges 1D…All, the "Value / Assets and debt" switch, the "Accounts" filter, the arbitrary range, the visible Y axis, the "Axis from zero" and "Show the all-time high" chips, the milestone line, the warning about a currency without a rate, the "What changed it" card with lines that add up.

Four things turned up that neither types nor tests had seen (fixed in `329ad22a`):

1. **The whole gain was put down to "Exchange rate"** if there was no rate yet at the start of the window: `rate(from)` returns 0, and the formula assigned everything to the rate difference. The rate is now credited only with movement between two *known* rates; when one end is unknown, it is revaluation.
2. **Switching to the personal chart of accounts renamed nothing.** Codes shared by both charts were only re-hung under the new section, so the personal balance sheet still had “III. Cash” and “Retained earnings (uncovered loss)” — that is, exactly the accounting vocabulary all of this was done to get rid of. Now the shared codes get personal names and order.
3. **Authorized and additional capital** stayed on the home balance sheet. Empty ones are removed, ones with an entered value stay.
4. **"Balance difference" always hung on the home balance sheet**: a household has no balancing side, and the difference between assets and debts is net worth, not books that fail to balance. `profile` was added to the `/reports/balance/sheet` response, the warning stayed only where the balance sheet has to balance.

And one long-standing one: **MUI paints `ToggleButton` almost black regardless of the palette**, so all range labels were invisible on a dark background. This was there before me — nobody had simply opened the page in the dark theme with this component.

Separately, not about code: **the disk is full to the brim** (less than 1 GB free). 89.6 GB is taken by the `lumio_frontend_next` volume — the `.next` dev cache of the main stand, 70 GB by the docker build cache. Because of this the frontend `tsc` dies with `Aborted (core dumped)`; the backend checks fine (`tsc` 0, 73 tests green). The stand I started has been torn down.

## 7. Plan

The ordering principle: first stop lying (phase 0), then speak the user's language (phase 1), then explain (phase 2), then look ahead (phase 3). Phases 2 and 3 are pointless unless 0 and 1 are done: a forecast on top of a 13-point curve with spikes that cannot be cleared out is a pretty lie.

### Phase 0 — the curve has to be true

1. **Proper series resolution.** Build the series by day (or by week for long ranges) and thin it for drawing while keeping the extremes: bucket → `min`, `max`, last point. The number of points depends on the range, not a constant.
   *verify:* a unit test on 5 years of history with one one-day dip of −30% — the dip is visible on `all`; a snapshot test on the response size (the response must not grow by an order of magnitude).
2. **Balance history as an object.** `GET /reports/balance/accounts/:id/history`, `DELETE` of a point, CSV history import/export (the same mechanics as Monarch: download — fix — upload). All audited, like other balance edits.
   *verify:* e2e — upload a 3-year CSV, see the `all` curve; delete an outlier point; make sure the audit recorded both operations and that another workspace is not visible.
3. **Daily investment price refresh + backfill.** A cron once a day (bearing in mind that Stooq serves history) and a price history backfill when a holding is added, so the curve does not start at the date of the first click.
   *verify:* add a holding with a purchase date a year ago → in the `1y` series it makes a non-zero contribution with the correct dynamics.
4. **Check transfers.** A repro test: a transfer between two wallets, legs on adjacent dates → how far the curve dipped. If there is a dip, exclude paired transfers from `getCashSeries` (the pairing mechanism already exists since phase 0 of "data trust").
   *verify:* a test "a transfer does not change net worth on any of the days".
5. **Asset classes with history** (follows from items 1 and 3): compute `byAssetClass` as of a date, not only for today.
   *verify:* a test — selling a holding a month ago changes the split as of a month ago.

### Phase 1 — the page in the user's language

6. **A personal chart of accounts for the Home profile.** Preset: Cash / Investments / Retirement / Real estate / Vehicles / Other assets and Credit cards / Loans / Mortgage / Other debt. Keep the Business profile on the current corporate chart. For existing workspaces — a migration at the user's choice, not automatic.
   *verify:* on a new Home workspace the Allocation card reads without accounting vocabulary; nothing changed on a Business workspace; the balance sheet still balances.
7. **A Performance | Breakdown switch**: the net value line ↔ assets-up / liabilities-down bars.
   *verify:* on data with debt you can see a period when the debt grew.
8. **Ranges:** arbitrary dates, YTD, 1D; the period and chart mode go in the URL.
   *verify:* a link from the stand opens for another user in the same view.
9. **A filter by balance lines + a persistent Count in net worth switch** in the account form.
   *verify:* a switched-off account disappears from all net worth numbers for the whole history, including the ATH and the splits, but stays in its own balance and in Reports; the page filter works on top of the setting.
10. **Axis and units:** a visible Y axis, a "from zero / auto" switch, a "₸ / %" switch.
    *verify:* a visual test in light and dark theme + at 390px.
11. **ATH — switchable, off by default** (or move it into the tooltip of the maximum point).
    *verify:* the setting survives a reload; when off, the line disappears.

### Phase 2 — explaining (our differentiator)

12. **A "what changed net worth over the period" waterfall**: by balance lines, split into "money" (contributions, repayments, spending) and "revaluation" (asset prices, exchange rates). The FX contribution on its own line, because we are multi-currency at the day's rate, and without it a rate jump reads as earnings.
    *verify:* the sum of the waterfall lines equals `change` to the penny; a test on a workspace with two currencies.
13. **Milestones and a goal.** The nearest round threshold on the chart + a target line from the goals module (including the FIRE number as a special case) + "at the current pace — by date Y".
    *verify:* crossing a milestone produces a notification exactly once (idempotency).
14. **Savings rate for the period** next to the curve — from the same waterfall (money/income).

### Phase 3 — forward

15. **A projection on the chart:** a dashed line forward, three scenarios, on top of the existing forecast engine plus an expected return per asset class.
16. **IRR/XIRR for investments and an index comparison** — covers the Bogleheads request "how to compute my return with monthly top-ups".
17. **Net worth export (CSV/PDF)** and a monthly digest through the push/Telegram we already have — our realistic answer to the widget request.

Order-of-magnitude estimate: phase 0 is the main engineering work (series, history, cron); phase 1 is mostly UI plus one chart of accounts migration; phase 2 is the most valuable and the most expensive to think through (the waterfall needs a common model of "where the change came from"); phase 3 is an add-on.

## 8. What we deliberately do not do

- **Automatic valuation of real estate and cars (Zillow/Redfin/VIN)** — there is no coverage for Kazakhstan and the EU, and a half measure is worse than nothing.
- **Comparison with other users / percentiles by age** — requires collecting and aggregating other people's financial data; for a self-hosted product this is both technically meaningless and reputationally dangerous.
- **A dead man's switch / handing access to a beneficiary** (a Kubera feature) — a separate big conversation about law and liability, not now.
- **A daily push "your net worth today"** — directly contradicts the request "how to stop looking at the tracker every day". The digest is monthly.

## 9. Open questions

1. **Chart of accounts.** Do we make the personal preset the default for the Home profile and offer existing workspaces a migration — or keep the corporate one as the only one, with users building personal categories themselves? The scope of phase 1 depends on this.
2. **Storing history.** Compute the series on the fly with thinning (cheaper on space, more CPU on every request) or materialise daily net worth snapshots into a separate table (faster, but needs recalculation when the past is edited)?
3. **ATH.** Off by default, left on, or removed altogether? The Monarch community was against it, but our audience is different.
4. **Expected return for the projection** — set by the user, taken from workspace history, or hard-coded conservative defaults per class?
5. **FX in the waterfall.** Show the rate revaluation as a separate line always, or only when it exceeds a threshold? For KZT it will be the biggest line in some months.
6. **Priority relative to the rest.** This page is currently a showcase which, judging by your screenshot, you visit; but phase 0 overlaps with the balance and investments modules. Do it in full, or take only items 1 and 4 from phase 0 (series resolution and transfers) and postpone balance history?
