# Precious metals in Stoic Budget: demand research and implementation plan

> User quotes here were translated back from Russian notes, so they are not the authors' exact words.

Date: 2026-10-04. Research author: Claude (at Symon's request).

## 0. What exactly was researched (clarifying the wording)

The request said “учет рекдозмемельных металов” (Russian with a garbled word, roughly "accounting for ... metals"; the word resembles "rare-earth"). It was treated as two different questions,
because the verdict depends on the reading:

1. **Precious metals (physical precious metals)** — gold, silver, platinum,
   palladium as coins/bars/scrap. This is a real retail asset that people
   hold and want to see in their wealth. **The main subject of this document.**
2. **Rare earth metals (rare earths)** — neodymium, dysprosium and the like. There is no retail
   spot market: "there is no retail spot market where you can buy neodymium oxide
   the way you buy ounces of gold", and all retail exposure goes through mining
   company shares and funds such as REMX. So **for Stoic Budget this is not a separate feature**:
   REMX and MP Materials are already covered by the existing `stock` / `etf` classes
   in `investment_holdings`. No separate tracking is required — **verdict: no**.

From here on only precious metals are discussed.

## 1. Verdict

**Needed. But in a narrow form: "ounces in — share of wealth out", not a numismatic catalogue.**

Briefly, why:

- Demand shows up reproducibly in apps of our class in particular (wealth and net worth
  tracking), not in budgeting apps. In r/MonarchMoney a search for "gold" gives **9 separate
  threads** with literally the same request: "let me enter the weight in ounces and value it
  at spot within investments and net worth". In r/ynab (envelope budgeting)
  the same query gives **zero**: all matches are about the Robinhood Gold credit card.
  That is exactly the boundary: Stoic Budget has net worth, investments and asset allocation, so
  the request lands on us.
- Competitors have **not solved** it. In Monarch users still get by in
  three ways: recording metal as an ETF equivalent (SIVR/GLD), keeping the inventory in a
  spreadsheet and editing a manual asset by hand once a month, or keeping the "portfolio" on
  the APMEX dealer's site and connecting APMEX through an aggregator. In Firefly III the request
  "add precious metals as currencies" was closed with 0 votes, in Actual Budget there are no such
  requests; among self-hosted apps only Ghostfolio has a commodity class.
  For us this is an empty niche in the "multi-currency net worth + self-hosting" segment.
- The audience in our locales is large, not marginal. Germany (our
  key locale with a ready EÜR module): **38% of adults own physical
  investment gold** (≈26 million people), 55% own gold in some form
  (Reisebank/Steinbeis 2026 study, n=2000); according to WGC, gold is
  the third most widespread investment product among Germans after savings accounts (61%)
  and shares (46%). USA: ~10,8% own gold, ~11,6% silver (2020 survey);
  meanwhile a fresh 2026 survey (n=2000, ages 35–64) gives **38,6% who bought
  gold or silver in the last 12 months**. Turkey (our locale): record
  demand for bars and coins — $4 billion in a single quarter.
- The timing is good: gold trades around **$4 141/oz** (checked 2026-10-04 via
  api.goldprice.dev; in EUR ≈ 3 681, in TRY ≈ 203 468). In such a market "how much do I have
  in metal and what share is that" is a live question, not a hobby.
- The cost to us is low: the "quantity × price" model already exists
  (`investment_holdings`), aggregation by asset class in net worth already exists
  (`valueByAssetClass`), and metal quotes fit into the already existing
  `exchange_rates` table — XAU/XAG/XPT/XPD have ISO 4217 codes, so they
  automatically get the manual per-workspace rate, the daily history
  and conversion into the display currency.

**What not to do:** a numismatic catalogue (country, ruler, mint,
grade, a photo of every coin), our own shop/dealer prices, rare earth metals.
The "stacker" community already covers this with a dozen free apps — in r/Silverbugs
they write outright: "a new stack app gets posted here almost every day, and almost all
are free". We have nothing to compete with there and no reason to.

## 2. Evidence base

### 2.1 Demand in apps of our class (r/MonarchMoney)

Separate threads with the same request (id → gist):

| id | votes | what they ask for |
|----|--------|-----------|
| `1w99jhr` | 7 | "I buy a couple of ounces of gold a year; can I enter the weight and have it calculated by itself" |
| `1oz1d8o` | 12 | "is there a better way than a manual asset that I edit by hand" |
| `1ppieet` | 6 | "I want a precious metals section within investments and net worth" |
| `1hr9gi6` | 5 | "I want an 'account' for gold/silver: enter the ounces, take the price from the market" |
| `1gfm2y0` | 0 | "can you add gold/silver by the ounce so it goes into net worth" |
| `1qpyh99` | 1 | "it sits in valuables, but the value does not change — tie it to spot" |
| `1sh89wu` | 1 | "worked around it with an investment ticker, but I want a valuable tied to spot" |
| `1p6ktj0` | 1 | "is there automatic tracking of gold and silver? ETFs do not get picked up" |
| `1flohce` | 3 | **"tracking metals not in USD; APMEX only does USD, found nothing else"** |

The last item is a direct hit on our strength: Stoic Budget is multi-currency
by design, we have 35 locales and day-by-day conversion.

For contrast: `r/ynab` + "precious metals" → 2 posts, neither about metals;
`r/ynab` + "gold" → all matches are about the Robinhood Gold credit card.

### 2.2 How people track it now (r/Silverbugs, thread `1v7owoh`, 52 comments)

This is material for designing the fields. Recurring columns in their spreadsheets:

- purchase date, seller/dealer, number of pieces, type (government coin, round, bar, scrap);
- weight and fineness → **net metal weight** (ASW/AGW), not the weight of the item;
- amount paid including shipping and tax → **effective spot per ounce**;
- **premium over spot** — separately from the metal ("track melt vs premium per item");
- **melt value now** and the average price per fine ounce (DCA);
- **how much a dealer will actually give** = melt minus % ("almost nobody keeps a
  'what will I be paid for this' column, and it is the smartest one in the thread");
- **ROI per position and sorting by it to decide "what to sell"**;
- sales: a partial sale lowers the average price, a gift is entered as 0.

A quote that explains why this is our feature and not a stacker app's feature:
the user wants to "easily see what I have and tie it to spot, to know
what percentage of my portfolio is precious metals versus stocks and real estate".
Dedicated apps cannot give this in principle: they do not have the rest of the wealth.

The second takeaway from the same community is **privacy**: a thread polling "how do you
track your net worth" (`1tsuz4s`) ended with the author being downvoted and
reported, and the top comments: "in an age of leaks these apps only do harm",
"Excel and a notebook are the way", "if the product is free, you are the product". For Stoic Budget this
is not a problem but an argument: we are self-hosted, the data stays with the user.

### 2.3 State of the competitors

- **Monarch Money** — no. Only a manual asset with a manual value and automatic price
  updates for "recognised securities"; physical metal goes into valuables by hand.
- **Copilot / Lunch Money** — investments are secondary, no metals.
- **Firefly III** — no; issue #11348 "Add precious metals as currencies" closed, 0 👍.
- **Actual Budget** — no (a search for gold/precious metal only turns up themes and currencies).
- **Ghostfolio** — has a commodity class (and bugs around it in 2026: #6826, #7801),
  so for a portfolio tracker this is already table stakes.
- **Dedicated apps** (GoldFolio, MyOunces, StackWorth, Stackore,
  BullionTally, Gold Tracker, MetalMetric, HoldGold) — do inventory and spot,
  but know nothing about banks, budgets or the rest of the wealth.

Our differentiation, which nobody has all at once: **metal as an asset class within
total wealth + multi-currency + self-hosting + the German tax holding period.**

### 2.4 A tax hook for DE/ES (we already have an income-tax module)

- Germany: investment gold is exempt from VAT (§ 25c UStG); the profit from
  selling physical gold and silver is **completely tax-free after one year of holding**
  (§ 23 Abs. 1 Nr. 2 EStG), when selling earlier — the personal rate with a limit of 1 000 €
  (§ 23 Abs. 3 S. 5 EStG). Silver on purchase carries 19% VAT.
- Practical conclusion: the lot's purchase date in Stoic Budget gives what no
  metals tracker gives: a "tax-free from 14.03.2027" badge and a line in the draft tax return.

## 3. Technical reconnaissance (what turned up in the code and at the providers)

### 3.1 What already exists and gets reused

- `backend/src/entities/investment-holding.entity.ts` — a `quantity × price` holding
  with `asset_class`, `price_source` (manual|auto), `priced_at`; the account value =
  the sum of holdings and is written as a balance snapshot, so net worth and the balance do not
  diverge. Classes: stock, etf, fund, bond, cash, real_estate, other (crypto is
  deliberately separate, in `crypto_wallets`).
- `net-worth.service.ts::buildAssetClasses` — allocation by class is taken from
  `investmentsService.valueByAssetClass()`; a new class will appear in the breakdown
  automatically.
- `exchange_rates` (base, target, rate, rate_date, source, varchar(10) codes) +
  `workspace_exchange_rates` (manual per-workspace rate) — a metal quote
  lands here as an ordinary `XAU→USD` pair with no new infrastructure, together with
  daily history and manual entry.
- Investment contributions are already recorded as one-sided transfers (phase 2) —
  buying metal must not look like an expense, the mechanics for that exist.
- `assertPublicEgressUrl` — a mandatory guard for any external call.

### 3.2 Price sources (checked live on 2026-10-04)

| Source | Key | Metals | Currencies | Check |
|---|---|---|---|---|
| **`cdn.jsdelivr.net/npm/@fawazahmed0/currency-api`** | **not needed** | **XAU/XAG/XPT/XPD** | 340 codes, including EUR/TRY/PLN/KZT | checked: `xau` 4137.54, `xag` 60.37, `xpt` 1700.48, `xpd` 1172.49 USD/oz on 2026-10-04; has a metal base (`/currencies/xau.json` → usd/eur/try) and history by date (`@2026-09-01`) |
| `api.goldprice.dev/v1/prices?symbol=XAU-USD-SPOT` | not needed | **gold only** on free | 31, returns EUR/TRY | 200 OK, `price 4141.52`, `is_stale` in the response |
| `metals.dev` | needed (free, no card) | XAU/XAG/XPT/XPD + LBMA/LME | has conversion | free = **100 requests/month** → with one call a day ≈31/month, enough |
| `metalpriceapi` | needed (free) | 4 metals + 150 currencies | yes | not checked live |
| LBMA `prices.lbma.org.uk/json/*.json` | not needed | official fixing | USD/GBP/EUR | **closed by Cloudflare**, cannot be read from our network |
| `open.er-api.com` (our FX fallback) | not needed | — | XAU missing | checked: of the X codes only XAF/XCD/XCG/XDR/XOF/XPF |

**Conclusion on providers: no key from the user is needed.** The order:

1. **Default — the keyless `@fawazahmed0/currency-api` via jsDelivr.** Returns all four
   metals, 340 currencies, history by date and even the "metal as base" form
   (`/currencies/xau.json` → `usd`, `eur`, `try`) — that is, exactly the pairs for our
   `exchange_rates`. The difference from goldprice.dev is 0,1% (4137,54 versus 4141,52 USD/oz;
   TRY 203 297 versus 203 468), which is enough for valuing wealth.
   Caveats to keep in mind: this is a **community dataset on a CDN**, not the
   official LBMA fixing, it has a single maintainer, it may disappear, and for
   a tax valuation "at the rate on the date" it is not authoritative enough. Hence
   a provider interface rather than a hardcode. `cdn.jsdelivr.net` needs an allowlist entry in the egress guard.
2. **Fallback — manual price** (`workspace_exchange_rates`): works without internet and
   without any keys at all, and is already implemented.
3. **Optionally, via an instance env key — `metals.dev`** (updates every 60 s,
   LBMA/LME prices) for those who need an authoritative quote. The free tier of 100 requests/month
   is enough for any instance, because a metal quote is **shared data, not
   user data**: one call a day for all four metals ≈31 requests/month
   regardless of the number of workspaces.

### 3.3 A side finding: Stooq has dropped out, automatic stock prices are currently dead

`StockPriceService` calls `https://stooq.com/q/l/?s=...&f=sd2t2ohlcv&h&e=csv`.
Checked from the host and **from the `finflow-backend` container via node fetch — HTTP 404**
for any ticker, including `aapl.us`; on `/q/d/l/` Stooq now serves a
JS proof-of-work challenge. The code swallows this silently (`logger.warn`, the holding
keeps the old price), so in the UI it looks like "prices just do not update".
This is **not part of the metals task**, but the plan below introduces exactly the abstraction
(price provider + manual fallback + a visible stale-price indicator) that stocks need
too. Whether to fix Stooq (another endpoint/provider) is decided separately — I am reporting it,
not fixing it.

## 4. Implementation plan

Principle: phase M1 closes the 9 threads from §2.1 and invents nothing beyond them.
M2 is what stackers asked for and nobody has. M3 is optional, if wanted.

### M1. "Ounces in — share of wealth out" (core)

1. **Asset class.** Add `InvestmentAssetClass.METAL = 'metal'`.
   Migration: `ALTER TYPE investment_asset_class_enum ADD VALUE IF NOT EXISTS 'metal'`
   (as in `1786930000000-MoveCryptoToWallets.ts`). → *check:* `npm --prefix backend run migration:run:dev`, then insert a holding with the metal class.
2. **Lot model.** Extend `investment_holdings` with nullable fields (rather than a new
   table, so that account valuation, balance snapshots, net worth, ATH and allocation
   come for free):
   `metal` (enum XAU/XAG/XPT/XPD), `unit_weight` numeric, `weight_unit`
   (g | ozt | kg), `purity` numeric(6,5) (0.9167 etc.), `acquired_on` date,
   `cost_total` numeric + `cost_currency`, `counterparty` varchar (dealer).
   `quantity` = the number of items in the lot; **net weight** is computed in the service
   (`quantity × unit_weight × purity`, converted to ozt) and not stored, so that there is
   no second source of truth. → *check:* a unit test with 10 Krugerrands
   (1 ozt, 0.9167) = 9.167 ozt of fine gold; for 1 kg of 999 silver = 32.1495 ozt.
3. **Prices.** `MetalPriceService` with a provider interface and implementations:
   `jsdelivr` (keyless, default, all 4 metals), `manual` (fallback, already exists),
   optionally `metals.dev` via an instance env key. **The end user is not asked for a
   key in any of the variants.** Quotes are written to `exchange_rates` as
   `XAU→<currency>` pairs with a `source`, a daily cron, `assertPublicEgressUrl` on every call,
   idempotency by (base, target, rate_date). The user's manual rate already
   overrides the provider one through `workspace_exchange_rates`. → *check:* e2e
   with a substituted fetch (DI override, as in SimpleFIN from phase 3): after the sync
   there is exactly one row per metal and date in `exchange_rates`, a repeat run does not
   breed duplicates.
4. **Ban metal as a transaction currency.** XAU/XAG/XPT/XPD must not appear in
   the currency selectors of workspaces/accounts/transactions — only in quotes.
   → *check:* a test that the currency list contains no metal X codes.
5. **UI.** A "Precious metals" section on `/net-worth` next to `InvestmentsCard`:
   a table of lots (metal, description, pieces, net weight ozt/g, paid, melt now,
   P&L), totals per metal and a grand total in the workspace currency, a "price as of
   <date>" badge when the quote is stale. The add-lot dialog uses our
   `ui/select` + `CustomDatePicker` (no `type=date`). All strings go through
   intlayer (36 locales), after editing the dictionary — a manual `intlayer build`.
   → *check:* a render test of the section via `renderWithQuery`, then a live run
   on a stand (logged-in UI, light and dark theme).
6. **Allocation and risk.** A label and colour for the `metal` class in the net worth breakdown,
   a mapping to `RiskLevel`. → *check:* in the `/net-worth` response the `metal` share
   matches the sum of the lots recalculated by hand.

Estimate: ~2–3 days. The migration requires the `db-approved` label.

#### M1 — done 2026-10-04 (not committed)

A departure from the plan, for the better: **a separate `MetalPriceService` was not needed.**
`exchange-rates.service.ts` already has a public fallback `getRateFromPublicApi` —
that is exactly `@fawazahmed0/currency-api` via `cdn.jsdelivr.net` (+ the mirror
`currency-api.pages.dev`), and metal codes pass through it without a single change:
checked live from the container, `XAU→EUR 3676.73`, `XAG→USD 60.36`,
`XPT→KZT 763346.75`, `XPD→EUR 1041.46` on 2026-10-04, the rows landed in
`exchange_rates` with `source='currency-api'`. So a lot's price is taken via
`getRateQuote(metal, priceCurrency)`, and the workspace's manual rate overrides the
provider for free. Step M1.3 came down to calling an existing service.

A second, smaller departure: net weight is not stored (as planned), but
`quantity` remained the number of **items**, and the branch "which units the price
applies to" lives in a single pure function `pricedUnits()` — both stock holdings
and metal lots call it, so they cannot diverge.

What is in the tree:

- `backend/src/migrations/1786950000000-AddPreciousMetals.ts` — `metal` in the asset
  class enum, types `investment_metal_enum` / `metal_weight_unit_enum`,
  eight nullable lot columns and a partial index. **Needs the `db-approved` label.**
- `backend/src/entities/investment-holding.entity.ts` — lot fields;
  `balance-account.entity.ts` — the `metals` account kind.
- `backend/src/modules/investments/metal-weight.util.ts` — troy ounce,
  g/kg/ozt conversion, net weight, `pricedUnits()`.
- `metals.service.ts` + `metals.controller.ts` + `dto/upsert-metal-lot.dto.ts` —
  `GET /metals`, `POST /metals/lots`, `PATCH /metals/lots/:id`,
  `DELETE /metals/lots/:id`, `POST /metals/refresh-prices`; the "Precious metals" account
  is created on the first lot (like the crypto account), the snapshot is written via
  `InvestmentsService.writeSnapshot`.
- Frontend: `components/MetalsCard.tsx` + `hooks/useMetals.ts`, a card below
  investments on `/net-worth`, 17 new keys × 36 locales in `page.content.ts`,
  `classMetal` in `ASSET_CLASS_KEYS`.

What it was verified with (all green):

- unit: `metal-weight.spec.ts` (6) — 10 Krugerrands = 9.167 ozt, a kilo of 999 =
  32.1186 ozt, strings from the driver, a lot without weight is worth 0;
  `metals.service.spec.ts` (8) — price by fetch, a manual price is left alone,
  per-metal totals take the oldest quote, without a rate the value is 0.
- e2e `metals.e2e-spec.ts` (7, live DB + HTTP): a lot is valued by net weight,
  `byAssetClass` in `/reports/net-worth` contains `metal`, fineness 999 is rejected
  with a 400, revaluation on a changed rate, a manual price survives a refresh,
  another workspace gets 404, deletion removes the value from the estimate.
  The XAU→USD rate is entered manually in the test — no network needed.
- Frontend: `MetalsCard.test.tsx` (4) + the neighbouring page tests (21 in total).
- M1.4 regression: a test that XAU/XAG/XPT/XPD do not get into the currency list
  (ICU does not return them anyway, but now this is locked down).
- Live on a stand, logged in: a lot added through the form, the price was fetched
  by itself (€3,676.73/ozt, "price from 2026-10-04"), net weight 9.167 ozt,
  value €33,704.59, result +€3,704.59; a Metals slice appeared in the allocation.
  Dark and light themes and a width of 390px were checked (no horizontal overflow of the
  page, the table scrolls inside itself). The test account was deleted after the
  run, orphaned e2e workspaces were cleaned up.

A trap of the run (not an app bug): while the welcome tour dialog is open,
MUI sets `aria-hidden="true"` on `div.lumio-shell`, and `getByRole` sees nothing
on the page at all — neither "Add lot" nor the long-standing "Add account". This is standard
modal behaviour. After clicking "Skip for now" both buttons are found by role, and
the card's aria snapshot is clean: every field has its own name, and so do the metal,
unit and date selectors. So close the tour first, then search by role.

### M2. Decisions, not just figures (what stackers asked for)

1. **Premium over spot**: at the time of purchase (`cost_total` against melt on
   `acquired_on`) and now; the average price per fine ounce (DCA) per metal.
2. **"What a dealer will give"**: a configurable discount to spot per metal (default
   0) → potential sale price, an ROI column and sorting by it.
3. **Sales**: selling a lot in full or in part, realised P&L, reducing the
   average price; a gift as a sale for 0. A purchase/sale is linked to a
   transaction as a one-sided transfer (the mechanics of investment contributions),
   so that buying metal does not count as a monthly expense.
4. **Holding period and tax**: a "tax-free from <date>" badge for DE
   (§ 23 EStG, one year of holding), a note about 19% VAT on silver at purchase,
   passing the realised result into the draft income-tax return
   (DE EÜR / ES). For other locales — only the date, without tax claims.
5. **Importing a stacker's spreadsheet**: CSV through the existing smart import
   (`entity-imports`) with mapping into lots and undo.

Estimate: ~3–4 days. Item 4 touches income-tax — agree on the wording,
we make no legal claims in the UI, only the period and a reference to the provision.

#### M2 — done 2026-10-05 (not committed)

Everything is done except one item that turned out to be wrong in substance — see below.

- **Premium over spot** is calculated at the rate of the **purchase day**, not today's:
  `getRateQuote(metal, currency, acquiredOn)` goes into the same rate chain
  as spot, with per-request memoisation. Checked on live data: on 14.03.2026 gold
  cost €4383,33/ozt, 9.167 ozt = €40 181,98 of melt, €41 000 paid →
  premium **+€818,02 (2,04%)**. No purchase date or no rate for it — the premium is `null`,
  no guessing.
- **DCA**: `costPerOunce` per lot and an average per metal (Σcost / Σ fine ozt).
- **"What a dealer will give"**: the discount to spot for each metal is stored in
  `workspace_service_settings` under the `metals` key (no migration needed — the key
  column is varchar), `PATCH /metals/settings`. From this come `dealerValue` and **ROI
  measured against the dealer price**, plus sorting "ROI: best/worst first".
- **Sales**: a new table `metal_sales` (migration `1786960000000`,
  **needs the `db-approved` label**), `POST /metals/lots/:id/sell`. Sold pieces
  take a **proportional share of the cost**, so the remainder's price per ounce does
  not change; the last piece sold deletes the lot, while the sale stays
  (`lot_id` → NULL). Proceeds of 0 mean a gift. Checked live: a lot for €41 000,
  after selling 4 out of 10, turned into "paid €24 600" + a sale with a basis of
  €16 400, the sum matches to the cent.
- **§23 EStG holding period**: `taxFreeFrom` = purchase date + a year, **only if
  the workspace pays taxes in Germany** (`workspace.taxJurisdiction.code === 'DE'`);
  next to it — a note about 19% VAT on silver. No tax advice, only the date
  and the provision.
- **Importing a stacker's spreadsheet**: a `metals` target in the import wizard (aliases for
  metal/units/fineness in several languages). A fineness of `999` is treated as
  parts per thousand and becomes `0.999` — a literal reading would inflate the lot
  a thousandfold. The account is created **before** the import transaction, prices are fetched
  **after** the commit: the metals service writes through its own repositories and must not
  join someone else's transaction. Undoing the import deletes the lots (`kind: 'metal_lot'`).

**What I deliberately did not do: the realised result is not passed into the
draft tax return.** Our income-tax module computes EÜR (business profit) and
ES, while a private sale of metal under § 23 EStG goes into **Anlage SO**, which the
module does not have. Stuffing it into EÜR would mean producing a knowingly wrong return.
The right way is separate Anlage SO support; it is not a matter of a couple of lines, and
it has to be decided separately.

Verified (all green): 18 unit tests for the metals service, 4 unit for the import target,
13 e2e (partial and full sale, discount, the ban on selling more than there is,
a purchase as a one-sided transfer to the metals account, workspace isolation),
10 card tests. Live on a stand with the German jurisdiction: §23 badges on both
lots, the note about VAT on silver, premium +2,04%, changing the discount 5% → 12%
changes "dealer will give" €19 305,08 → €17 882,60 and the ROI, selling 4 coins created
a "Sales" section with a result of −€2 900. Mobile width 390px — no overflow.

The live run also found one defect, fixed right away: when entering a quantity
larger than the lot holds, the dialog computed weight and result from a share > 1 (the button was
disabled, but the numbers lied). Now the allowed range is shown
instead; there is a test for this.

**Environment trap:** `npx intlayer build` in dev mode goes into watch and crashes
out of memory (exit 134) **after** it has already written the dictionaries. This does not break CI —
there `NODE_ENV=production`, and the build exits with code 0. For a manual rebuild:
`NODE_ENV=production npx intlayer build`.

### M3. Optional (do only on request)

- Lot photo and storage location ("safe", "bank deposit box"), insured value —
  reuse the existing uploads/receipts storage.
- Linking a purchase receipt to a lot (we already have matching of receipts and bank rows).
- A net worth series in ounces, not only in money ("how much am I worth in gold") —
  a cheap but noticeable trick, asked for in the community.

#### M3 — done 2026-10-05 (not committed)

All three items, plus two holes found by the live run.

- **Lot photo, storage location, insured sum.** Migration `1786970000000`
  (**needs the `db-approved` label**) adds `photo_file`, `storage_location`,
  `insured_value`, `insured_currency`, `receipt_id`. Upload is
  `POST /metals/lots/:id/photo` (multer, JPEG/PNG/WebP only, 4 MB, the name is
  a fresh uuid), the file lives in `uploads/metal-photos` and is served statically the same
  way as goal covers: the picture is public, the link to it is not.
  SVG is rejected: it would execute as our own first-party script.
- **Purchase receipt.** `GET /metals/receipt-options` returns the workspace's receipts,
  `PATCH /metals/lots/:id { receiptId }` links one — and accepts **only**
  a receipt from the same workspace, otherwise 404. In the card the receipt is shown as
  "vendor · date · amount".
- **Net worth in ounces.** `GET /reports/net-worth?denominate=XAU` adds a
  `denominated` block: the same curve, but each point divided by the spot of **its own day**, not
  today's. A day without a quote simply drops out; if there are no quotes at all,
  there is no block, and the UI says so instead of silently showing money.
  In the page header — an "EUR | In ounces of gold" switch.
- All of this lives in the lot dialog (click on the name): photo, where it is stored, how much
  it is insured for, which receipt. The add form stayed short.

**What the live run found (and the tests did not catch):**

1. `import path from 'node:path'` compiles (tsconfig has
   `allowSyntheticDefaultImports` on, but **no** `esModuleInterop`), while at runtime
   `path` turns out to be `undefined` — the dev backend crashed on the very first photo upload.
   Jest did not catch this: it has a different transpiler, and the photo e2e passed green.
   The fix is the project convention: `import * as path from 'node:path'`.
2. Deleting a lot (and selling it "down to zero") left the photo file orphaned in
   `uploads/metal-photos`. Now the file goes together with the lot; there is a test for this,
   including a check that a **partial** sale leaves the photo alone.

Verified: 23 unit tests for the metals service, 3 for net worth denomination, 4 for import,
18 e2e (including photo upload, SVG refusal, someone else's receipt, ounces), 18 card tests.
Live: the photo uploaded and appeared as a thumbnail in the row, "Bank vault 12" and
the insured sum were saved, the receipt "Degussa · 2026-03-14 · €41 000" was linked,
the switch showed **9.17 ozt** instead of €33 868,56 — exactly the lot's net weight,
because all of this workspace's wealth is that gold. The photo file disappeared from disk after
the lot was deleted.

### Anlage SO prerequisites — done 2026-10-05 (not committed)

Symon's decisions: crypto is included, attribution is **per person**, no Zeilen numbers
for now. The form itself is not written yet; this is what it cannot be written honestly without.

**1. Purchase date and owner on a sale.** Migration `1786980000000`
(**needs the `db-approved` label**): `investment_holdings.owner_user_id`,
`metal_sales.acquired_on`, `metal_sales.owner_user_id`. The purchase date is
**copied** onto the sale, not read by reference: a lot sold in full is
deleted, and the § 23 holding period has to outlive it.

The backfill follows two rules: the date is taken from the lot while it is alive; the owner
is set **only where the workspace has exactly one member** — attributing one person's sale
to another is worse than leaving the question unanswered. Checked on a live
database: in a single-member workspace the fields were filled, in a workspace with two members
`UPDATE 0` and the owner stayed empty. The guard is pinned by a test on the migration SQL.

The owner of a new lot is whoever created it; it can be changed only to a member
of this workspace (otherwise 404). If an owner is assigned later, past sales of this lot
**that did not yet have an owner** get it too — otherwise they
would be stuck unattributed forever, with nothing to fix them with.

**2. Crypto: an incomplete cost basis is now visible row by row.** Previously a sale with no
purchase behind it simply **did not get into** the report (`disposals`), and the
`incomplete` flag hung on the asset as a whole — so the row most dangerous for a
tax return was invisible. Now `Disposal` carries `uncoveredAmount`,
`uncoveredProceeds` and `costIncomplete`, and a sale that no purchase
covers **is listed too** (with `acquiredOn: null`, `heldDays: null` and
zero gain — counting it with a zero cost would be an invention).
The old test that pinned the previous behaviour was rewritten for the new one.

Added `disposalsByOwner()` and `GET /crypto/gains/by-owner`: the same FIFO, but
**for each person separately**. This follows directly from the "a person's year" decision:
merging two members' sales into one FIFO queue means putting someone else's
cost into somebody's tax return. The portfolio page keeps calculating per
workspace — these are different questions, and they have different answers.

In the UI: a row with an uncovered basis is marked "Purchase unknown", with an
explanation below the table, empty dates are shown as "—" (before this, `Invalid Date`
would have been rendered), and the `uncoveredAmount` / `uncoveredProceeds` columns were added to the CSV.

**3. Currency by event date.** This was a real bug in M2: a lot's cost and
a sale's proceeds were converted at **today's** rate. Now what was
paid is at the purchase day's rate, what was received is at the sale day's rate, and the current
value of the metal is at today's. For DE this is still the
`transaction_date` rule from `fx-rules.ts`, that is, our assumption and not the country's norm —
and it is marked as such in the module.

Verified: 27 unit tests for the metals service (including date-based conversion and owner
carry-over), 168 for crypto, 4 for the migration SQL, 20 e2e, 48 frontend. Live:
the backfill on real rows and its refusal to guess in a workspace with two
members; the owner picker in the lot dialog showed both members and saved.

What deliberately remains open: a sale's owner cannot be changed directly
(only through the lot, while it is alive) — when the § 23 report itself appears, it will need
a way to attribute "ownerless" rows by hand.

### What is deliberately out of scope

Numismatic catalogue and grading; our own dealer prices and a marketplace;
rare earth metals (covered by the stock/etf classes); metals as a transaction currency;
"digital gold" and vaulted services (a separate integration story).

## 5. Open questions for Symon

1. Default unit: grams (DE/TR/KZ are used to grams) or troy ounces
   (the English-speaking market and all quotes)? Proposal: store ozt, display
   by locale, offer both on input.
2. Resolved by the research: there is a keyless source for all 4 metals, no key is needed from the
   user. An instance decision remains: whether to keep an optional `METALS_API_KEY`
   (metals.dev) in env for those who need the official fixing, or not to introduce it
   at all until the first request.
3. Fix Stooq as part of this task or a separate one (automatic stock prices are dead right now)?
4. M2.4 (tax holding period) — do it right away or wait for a separate decision on income-tax?

## Sources

- r/MonarchMoney (via the Arctic Shift archive): threads `1w99jhr`, `1oz1d8o`, `1ppieet`,
  `1hr9gi6`, `1gfm2y0`, `1qpyh99`, `1sh89wu`, `1p6ktj0`, `1flohce`.
- r/Silverbugs: `1v7owoh` (52 comments, spreadsheet fields), `1tsuz4s` (privacy),
  plus ~20 "how do you track your stack" threads from recent months.
- Reisebank/Steinbeis Goldinvestments 2026 (n=2000): 38% of adult Germans own
  physical investment gold, 55% gold in any form.
- WGC retail insights: 43% of German retail investors have ever bought gold,
  28% own it now; gold is the 3rd most popular product after savings accounts (61%)
  and shares (46%). WGC Gold Demand Trends Q1 2026: Turkey, a record $4 billion in bars and coins.
- US surveys: 10,8% own gold / 11,6% silver (2020); 12% / 14,7% (2019);
  38,6% of Americans aged 35–64 bought gold or silver in the last 12 months (2026, n=2000).
- GitHub: `firefly-iii/firefly-iii#11348` (closed, 0 👍), `ghostfolio/ghostfolio#6826`,
  `#7801` (commodity class bugs), a search of `actualbudget/actual` — no requests.
- Price providers: `@fawazahmed0/currency-api` via cdn.jsdelivr.net (checked, keyless,
  4 metals + history), api.goldprice.dev (checked), metals.dev/pricing (free 100 req/month),
  metalpriceapi, LBMA (closed by Cloudflare).
- Germany, taxes: § 25c UStG (VAT on investment gold), § 23 Abs. 1 Nr. 2 and
  Abs. 3 S. 5 EStG (one year of holding, limit of 1 000 €), 19% VAT on silver.
