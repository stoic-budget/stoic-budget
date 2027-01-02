# Plan: four crypto features after a comparison with Ghostfolio

## Context

The owner asked what Ghostfolio offers people who hold crypto that would be useful here, and how to do it
better. Four features were picked: a price for any coin, a coin card, staking income, and a concentration
advice card. The code was checked against `origin/main` at `49d9930e8`. Ghostfolio's code is AGPL and is not
copied; only ideas are taken.

**Outcome:** a person uploads a Binance file and sees every coin with a price; clicking a coin shows where it
was bought, where it is held and what it has earned.

### What reading the code showed

1. Only 22 coins have a price (`PRICEABLE_ASSETS` in `crypto.constants.ts`).
2. The import does not store a row it has no price for. The balance of such a coin lives until the next file
   and then disappears (`crypto-import.service.ts`, the comment "an earlier file's are not known").
3. That applies to BTC too: Binance and Kraken rows older than 365 days are dropped. The wallet sync stores
   them with `amount = null` (#692); the import does not.
4. The import asks for a price per date and never calls `primeHistoricalPrices`. Free CoinGecko answers about
   5 calls a minute, so on a large file part of the rows is probably lost.
5. Coin prices live in `exchange_rates` under the ticker. If the list is simply opened up, a coin called GEL
   would get the lari's rate (the same for RON and MNT). A separate table is needed.
6. `binanceKind` counts everything with the word "earn" as a reward, including moving coins into Simple Earn
   and back. The Kraken reader ignores the `subtype` column.
7. Advice already has `pattern.risky_allocation` (more than 20% in medium and high risk). The new card must not
   duplicate it.

Points 2–4 and 6 were found by reading code and were not reproduced live. Each starts with a failing test.

**Result in PR 1:** findings 2, 3 and 4 reproduced on `main` with failing tests
(`backend/@tests/integration/crypto-import-no-lost-rows.spec.ts`, first commit of the PR). Finding 5 does not
reproduce on `main`: a GEL coin is refused by the 22-coin list before any table is read. It is a hazard that
opening the list would create, and the GEL test stays as a guard.

## Decisions taken for the owner

- **Concentration threshold: a constant 50%, not a setting.** A user threshold was proposed earlier, but
  `financial.analyzer.ts` records the decision to keep thresholds as constants and change them all together.
  The card can be dismissed and comes back after a week, like the others.
- **Rewards do not flow into budget income by themselves.** The existing "Count in income and spending" switch
  stays.
- **Tokens in wallets are still matched by contract address only.** A coin choice applies to exchange files
  and manual holdings; the spam protection is not weakened.

Decided during PR 1. The owner confirmed the third one (`tickerDiffers`) on 2026-12-23. The first two were the
coordinating agent's decisions, listed to the owner before the owner merged PR 1:

- **A unique top-250 match is saved to `workspace_coins`**, so rows booked at one coin never silently become
  another coin or lose their price when the top 250 changes. It is saved only on writes (an import, a retry, a
  portfolio snapshot, saving a manual holding through its snapshot), never inside a GET; a coin held before
  this change may be priced from the top 250 on read until the next such write saves it.
- **`PUT /crypto/coins/:ticker` may replace a saved coin while nothing in the workspace uses the ticker**: no
  stored rows, no rows waiting for a rate, no rows waiting for the price of a known coin, no manual holding and
  no exchange balance beyond the rows still waiting for a coin to be picked. Otherwise it answers
  409 `CRYPTO_COIN_IN_USE`. The 22 built-in tickers are never replaceable (409 `CRYPTO_COIN_BUILT_IN`). This is
  how a wrong coin is put right: delete the exchange account, pick the right coin, import again.
- **A renamed coin can be picked for an exchange's old ticker, only when confirmed.** Found on the stand:
  CoinGecko renamed Toncoin to "Gram (prev. Toncoin)", id `the-open-network`, symbol GRAM, while exchange
  files still say TON; the only CoinGecko coin with symbol TON is Tokamak Network (rank 908). The PUT keeps
  checking that the chosen coin carries the ticker and answers 400 `CRYPTO_COIN_TICKER_MISMATCH` with the
  coin's real `name` and `symbol` in `params`. Only a literal `"tickerDiffers": true` in the body skips that
  check, and nothing else: the id must still exist on CoinGecko, built-in tickers stay fixed, and the 409
  for a ticker in use still applies. The audit record keeps the ticker, the coin id, the coin's CoinGecko
  symbol and that the symbols differed. Search and the automatic pick stay symbol-exact.

## PR 1. Prices and an import that loses no rows (backend)

**Storage**, migrations in `backend/src/migrations`:
- `crypto_prices`: `coingecko_id`, `price_date`, `usd numeric(38,18)`, keyed by the first two. Copy the
  `exchange_rates` rows with `source = 'coingecko'` for the 22 coins; do not delete the old ones.
- `workspace_coins`: `workspace_id` (FK, cascade), `ticker`, `coingecko_id`, `name`; unique on
  `(workspace_id, ticker)`.
- `crypto_wallets.awaiting_coin jsonb`: file rows waiting for a coin or a price.

**Resolving the coin**, a new `crypto-coins.service.ts`:
- Order: the 22 built-in coins, then `workspace_coins`, then the CoinGecko top 250 (`/coins/markets`, one
  request, cached in Redis for a day).
- Automatic only when the top 250 has exactly one match. Checked on 2026-12-23: BNB, XRP, ADA, DOGE, LTC, AVAX
  and DOT are found at once; one ticker matched twice (USDF).
- Otherwise ask. TON is not in the top 250 and the search returns Tokamak Network: the single search answer
  must never be taken silently.

**Prices**, `crypto-price.service.ts`: read and write `crypto_prices`; the methods take a "ticker → id" map
instead of reading `COINGECKO_IDS` directly. Update the callers in the import, `crypto-transfer-price.ts`,
`crypto-holdings.service.ts`, `crypto.service.ts` and `demo-crypto.ts`.

**Import**, `crypto-import.service.ts`:
- Resolve the coins and call `primeHistoricalPrices` before the loop.
- A known coin on a day older than 365 days: store it with `amount = null`, as the sync does (`neverPriced`).
- An unknown coin or a temporary CoinGecko refusal: put the row in `awaiting_coin` under the same lock as
  `writeAwaiting`. Count it in the balance, retry it in `retryAwaiting`.
- Add `unknownCoins` to `ExchangeImportResult`.

**API:** `GET /crypto/coins/search?ticker=`, `PUT /crypto/coins/:ticker`. The PUT checks the ticker of the
chosen id, writes an audit event, books the waiting rows and refreshes the portfolio snapshot. Permissions:
`WALLET_VIEW` and `WALLET_EDIT`.

## PR 2. Choosing a coin (interface)

- The "no price" notice on `crypto/page.tsx` gets a "Choose coin" button for each coin.
- The dialog: icon, name, market-cap rank, current price; the last item is "Not in the list".
- "Not in the list" opens a search by name, so a renamed coin can be found (Toncoin is GRAM on CoinGecko,
  while exchange files say TON). Picking a coin whose symbol differs asks first, built from the 400's
  `params`: "On CoinGecko this coin is GRAM, not TON. Use it anyway?"; yes sends `tickerDiffers: true`.
- After an import, the result line names the coins to choose. The same after entering a manual holding.
- `TokenIcon` and `GET /crypto/icon/:asset` take a coin id, or a disputed ticker would show another coin's logo.
- Also #1714: a price below one cent is shown with significant digits. New coins will make that common.

Added by the coordinating agent for PR 2 (items 1–3 come from the automated review on #1838):

1. After an import, the result also names the coins the app recognised by itself from the top 250 in that
   import, not only the ones to choose: a wrong automatic match is otherwise silent, and once rows are booked
   the only way back is to delete the exchange account and import again. A field next to `unknownCoins` in
   `ExchangeImportResult`.
2. TON is never matched automatically, even if one TON coin enters the top 250: always ask. A small constant
   list of renamed tickers holds TON; another ticker is added only once its rename is verified on CoinGecko.
3. When CoinGecko refuses the top 250 and nothing is cached, `topCoins()` asks again on every call, page reads
   included. The refusal is remembered for a few minutes.
4. The page summary's income and expense ignore rows waiting for a coin or its price (left for here by PR 1):
   show that the figure is incomplete and name the coin, instead of a number that looks complete.
5. Single-letter tickers (S, U, A) are refused by the `Ticker` contract (2–20 characters), so "Choose coin"
   would fail for them: reproduce it, then allow them where the picker needs it, checking the other routes
   that share the contract.

Decided by the coordinating agent during PR 2, from the owner's decision of 2026-12-23 that waiting rows
are booked without asking once their ticker has a single match:

- A ticker that was pending at import (CoinGecko refused the top 250) is matched and booked by the hourly
  retry without being named anywhere. Accepted as a known limit: a new column to name it later is not worth
  a migration for a rare outage. The import that hits the refusal does not look complete: its result names
  those tickers ("No prices for BNB yet: the app fills them in by itself", `pendingCoins`).

## PR 3. The coin card

- The card shows the coin's full name from CoinGecko next to its ticker, so a coin the app matched by itself
  (also one the hourly retry matched after an outage, which no import result names) can be checked.

- A click or Enter on a `HoldingsTable` row opens a `DrawerShell`, like the stock one in `HoldingTradesDrawer`.
- Top to bottom: value and gain; a one-year price chart; "Where it is held" (wallet, amount); the coin's
  transactions.
- Chart: `LazyNetWorthArea`. Buys and sells through the existing `markers` (give it a colour), the average
  price through `floor`. Trades older than a year appear only in the list.
- Backend: `GET /crypto/holdings/:asset` in a new `crypto-coin-detail.service.ts`. Use `getHoldings`,
  `lotEventsFromRows`, `primeHistoricalPrices` and `loadDayConverter`. A day without a rate is `null`, not zero.
- Transactions: an optional `asset` on `GET /crypto/transactions`; a click opens the existing
  `CryptoTransactionDrawer`.
- The price history loads only when the card opens.

Decided by the coordinating agent for PR 3 (2026-12-24):

- **A coin with no known price opens from the "no price" notice, not from a new table row.** On `main`
  `HoldingsTable` lists only priced coins; an unpriced one appears only in `UnpricedNotice`. Each ticker
  name there becomes a real button that opens the card (Tab, Enter, an accessible name that says it opens
  the coin), separate from the "Choose coin" button beside it, which still opens the picker. Rows would
  state the same fact twice and offer "Choose coin" in two places. The card of an unpriced coin shows its
  balance, places and transactions, and in place of value, gain and chart one sentence: "No price yet", or
  that the coin has to be chosen (with one "Choose coin" button), the same distinction the page summary
  makes. The full name shows only when the coin is known; otherwise the ticker alone, never a guess.

Found while building PR 3:

- The chart converts a year of daily USD prices with `loadDayRangeConverter` (one rate curve per
  currency) instead of `loadDayConverter` (one lookup per day, about 365 in a row). Both take the latest
  rate on or before a day; a day before the first rate is `null` either way.
- The 22 built-in coins carry CoinGecko's name in a constant: four of them (WBTC, WETH, MKR, MATIC) are
  outside the top 250 the other names come from. Other coins take the name saved in `workspace_coins`,
  then the cached top 250; no extra CoinGecko call.
- A coin received with a known price is a lot at that price in the cost basis, so its row and card show
  an average price. "No purchases" in the card means no lot with a cost: a manual holding without a cost,
  or rows without a price.
- Coins bought or received are filled dots, sold or spent are rings (a lot event does not say which), and the legend and tooltip name them: shape and words, not
  colour alone. Gas and moves between own places are not marked.
- Rates are read from the store (and today's from the network), as everywhere in the app: a server that
  stored no USD rate for last year's days draws those days as gaps. The card then shows the page's
  existing rate notice (`MissingRatesBanner`: "Not counted: no exchange rate for USD", with "Set a rate
  for <first day>"), and the chart says nothing about CoinGecko, which did answer.

## PR 4. Staking income

1. **Reading the files first.** Moving coins into Earn and back is a `move`; only interest and rewards are a
   reward. For Kraken read `subtype`. Take the exact operation names from real samples: today they are known
   from memory only. Check on a sample whether a coin held in Earn disappears from the balance.
2. **Old rows.** `crypto_leg` is part of the unique index, so re-importing with a new kind would create a
   duplicate. On import, find the row by hash, coin and direction and correct its kind.
3. **The flag.** A column `transactions.crypto_reward boolean default false`. The migration sets it on `csv:%`
   rows with `crypto_leg = 'value'`, income, unpaired, except moves into Earn, recognised by `payment_purpose`.
4. **Display.** On the coin card a line "Earned over the year: 0.12 ETH · €310", at the price of the day it was
   received. If a reward has no price or rate, the coins show and the line says the money is incomplete. No
   rewards, no line. No yield percentage: it needs a balance history.
5. **The profit note.** The card's "some of these coins have no purchase on record" is false when a purchase is
   recorded without a known price for its day: it says they have no known purchase price (the Reviewer on #1980).

Decided by the coordinating agent for PR 4:

- The year in "Earned over the year" is the last 365 days, the period of the card's chart.
- Point 5 is part of this PR.
- "Earned" is what arrived: a commission the exchange charged on the reward's own row, in the same coin, comes
  off both the coins and the money, at the price of the same day. Bookkeeping does not change: the reward stays
  income, the commission spending, and both rows stay in the card's list.
- The import result counts the rows it corrected ("Corrected: 12 earlier rows"), as a re-import can change past
  income and spending. Nothing is said when the count is zero.
- Airdrops and a bare Binance "Distribution" are not rewards: an airdrop is not earned by holding the coin, and
  the bare word does not say what it paid for. A "Launchpool Airdrop" is a Launchpool reward and counts. They
  stay income as booked. Known limit: a real reward that
  Binance exports as a bare "Distribution" is missing from "Earned over the year".

Found while building PR 4:

- Kraken says what an Earn or staking row did in `subtype` (support article "How to interpret Ledger history
  fields"). Its codes for bonded staking (`DOT28.S`, `ETH2.S`, from the public Assets list) are read as the coin.
- A Binance export of the Spot account states one side of a Simple Earn subscription or redemption, so a coin
  held in Earn left the balance. These rows, read as moves, count in no balance by themselves; a redemption
  counts only for what it returns beyond the coin's subscriptions and Simple Earn rewards seen. A file may
  state both sides of a move, so only the Spot side is walked. An export that starts after the subscription
  keeps the coins.
- Staking and Savings purchases and redemptions stay trades (#1932).

Rewards on chain are not detected; this is the earlier decision in
`docs/plans/2026-10-04-crypto-feature-audit-and-plan.md`.

## PR 5. Concentration advice

- A new key `pattern.coin_concentration` in `wealth.analyzer.ts`, a pure function in `wealth-signals.ts`.
- Fires when one coin is 50% or more of all assets (`assetsTotal`). Stablecoins do not count. If any price or
  rate is unknown, it stays silent.
- Text: "BTC is 62% of everything you own". No call to sell.
- In `chooseAdviceCards` drop `risky_allocation` only when it states the same fact: when the medium and high risk
  share without the crypto line is not above the risky card's own threshold (20%). If other assets alone are over
  it, both cards show, and `retireStale` leaves that open risky card alone. While a closed coin card is snoozed, a
  risky card that only the coins make fire stays away too, also when the share dips under 50% or a coin loses its
  price; when the snooze ends, the normal rules apply.
- Wire up: `InsightType`, texts in every language of `insight-translations.ts`, a link to `/crypto` in
  `insight-href.ts`.

## Not doing

Fear and greed index, a watch list, trends, FIRE, DeFi, NFTs, exchange API keys, a CoinGecko key. Replacing a
coin once rows are booked at it is not done either: delete the exchange account and import again. Net worth
history is not recalculated backwards, so on the day a price appears the chart jumps.

## Order and rules

- PR 1 → 2 → 3 → 4; PR 5 is independent. PR 1 is the most important and the riskiest (migrations and money).
- This plan goes into `docs/plans/2026-12-23-crypto-ghostfolio.md` in PR 1. Each PR starts after the previous
  one is merged; only the owner merges and sets the `accepted` and `db-approved` labels.
- Contracts are edited in `packages/contracts/src`, then `npm run contracts:sync`. New texts in all 35
  languages. Files stay under 300 lines.
- PRs 2, 3 and 4: a GIF and a draft post, per the owner's standing rule.

## Checks

**Tests** (invented data):
- PR 1: a Binance file with BNB is stored with a price; two files in a row keep the balance of an unknown coin;
  BTC older than a year is stored with `amount = null`; a repeated import writes 0 rows; a GEL coin does not
  take the lari rate; a 429 refusal loses no row; a coin choice in one workspace is not visible in another.
- PR 3: a day without a rate gives `null`; a coin without purchases opens without an average price.
- PR 4: moving into Earn and back gives no income; re-importing an old file creates no duplicates; a Kraken
  subtype; a corrected row keeps what the person set; the backfill; a reward without a price; isolation.
- PR 5: 49% is silent, 50% fires, USDC is silent; the two cards never appear at once when crypto is the only risky
  asset, and both appear when another asset alone is over the risky threshold.

**Commands:** the `check` skill in the worktree, `npm run contracts:check`, `npm run i18n:check-locales`. Run the
migrations up and down on a copy holding data.

**Live** on a demo stand: import a file with BNB, XRP and TON → BNB and XRP get a price at once, TON asks for a
choice → choose → net worth grows by its value → open the BNB card. The step that must fail: a `PUT` with the
id of a coin that carries another ticker is refused.
