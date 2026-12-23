# Crypto in Stoic Budget: what users complain about, what we have, what to do

Date: 2026-10-04. Author: a Claude session commissioned by Symon.
The short conclusion: **“everything is fine” — it is not.** The storefront (holdings, wallets, price) is
done carefully, but on-chain entries land in the shared ledger in a way that corrupts the numbers of the
whole application, and the portfolio part (value over time, P&L, net worth) is missing.
The plan is below, at the end.

## 1. How the complaints were collected

- Reddit archive Arctic Shift (r/MonarchMoney, a sample of posts containing the word `crypto`, 2025-01…2026-10)
  — recipe from `[[reddit-research-recipe]]`.
- GitHub issues of self-hosted competitors: firefly-iii
  [#2982](https://github.com/firefly-iii/firefly-iii/issues/2982),
  [#2315](https://github.com/firefly-iii/firefly-iii/issues/2315),
  [#5995](https://github.com/firefly-iii/firefly-iii/issues/5995),
  [#4689](https://github.com/firefly-iii/firefly-iii/issues/4689),
  [#8280](https://github.com/firefly-iii/firefly-iii/issues/8280).
- Tracker support documentation (what they themselves consider the top problems):
  [CoinTracker troubleshooting](https://support.cointracker.com/hc/en-us/articles/4413071375505-Troubleshoot-portfolio-tracking-issues),
  [CoinTracking spam-center](https://cointracking.freshdesk.com/en/support/solutions/articles/29000038763-How-to-Remove-and-Prevent-the-Re-Import-of-Spam-Tokens),
  [Koinly missing transactions](https://countonsheep.com/blog/koinly-missing-transactions-fix).
- 2026 reviews and requirements: [Coin Bureau](https://coinbureau.com/analysis/best-crypto-portfolio-trackers),
  [CoinLedger](https://coinledger.io/tools/best-crypto-portfolio-tracker),
  [CoinStats](https://coinstats.app/blog/best-crypto-portfolio-trackers/).
- Complaints about “a transfer counted as an expense” in budgeting apps:
  [Quicken community](https://community.quicken.com/discussion/7902059/paycheck-budgeting-transfers-are-double-counted).

Limitation: reddit.com is not directly accessible, and I did not collect live App Store reviews.
The themes below recur consistently across the listed sources, but this is not a quantitative
study.

## 2. Complaint themes (by decreasing frequency)

1. **“The balance doesn't add up”.** Tokens outside the list, spam tokens with someone else's ticker, missed
   transactions, partial history from the API. This is theme No. 1 for both CoinTracker and Koinly.
2. **“Transfers between my own wallets are counted as income/expense”** — and more broadly, any
   operation that is neither spending nor earning (a swap, buying a coin from the bank,
   a transfer to an exchange) breaks the budget and the income report.
3. **No cost basis / unrealised P&L.** In every 2026 review this is the first item under
   “must have”: average purchase price, unrealised gain, realised gain,
   FIFO. Without it a tracker is just a price tag.
4. **No portfolio value over time and no allocation.** People want a chart and “what am I
   overweight in”, not only today's total.
5. **Crypto is not included in net worth.** The most frequent request from self-hosters
   (firefly #2982/#2315/#5995: “I want to see the current value of my coins in the base currency
   as part of my net worth”).
6. **One “logical” store of funds — many addresses** (firefly #4689): a BTC wallet is an xpub and
   dozens of addresses; a tracker that handles only one address shows the wrong balance.
7. **Exchanges matter more than blockchains.** In r/MonarchMoney almost all crypto posts are about Coinbase,
   Robinhood, Gemini, Fidelity Crypto, not self-custody (“Which crypto broker syncs
   the best”, “Robinhood Connection no longer syncing crypto”, “Income Report — Crypto
   Staking NOT showing up”). A cold-storage wallet is also asked for — but as manual entry.
8. **Stale/silently failing syncs** — “it doesn't update, and the app says nothing about it”.
9. **A crypto tax report** (capital gains) as a consequence of item 3.
10. Minor things: showing 18 decimal places (firefly #8280), noise from airdrop dust.

## 3. What we have (verified in the code)

Backend `backend/src/modules/crypto`, page `frontend/app/(main)/crypto`.

- 8 networks: Ethereum, Base, Arbitrum, Optimism, Polygon (Blockscout), Tron (TronGrid),
  Bitcoin (mempool.space), Solana (public RPC). Connection by address + network selection,
  browser wallet tiles (EIP-6963, Phantom, Solflare, TronLink).
- **Balances are read from the chain**, not derived from imported entries
  (`crypto.service.ts:getHoldings` + the comment there) — this is right and covers
  half of theme No. 1: “in place” staking and rebases are not lost.
- **Anti-spam is done better than the market**: the ticker is resolved from the contract address
  (`TICKER_BY_CONTRACT`), the self-declared symbol is ignored, NFTs are excluded, dust is
  discarded. A fake USDT will not get into the balance.
- Transfers between wallets of **the same network inside a workspace** are not booked
  (`crypto-transfer.mapper.ts`, `ownAddresses`).
- Idempotent import (`ON CONFLICT DO NOTHING`), a cron every 6 hours, manual sync with
  throttling, `lastSyncError` is visible on the wallet card.
- Storefront: portfolio value, “+1.15 % since yesterday”, inflow/outflow for 30 days or for the month,
  a holdings table, a list of recent transactions, a card on the dashboard.

## 4. Gap map

| # | Theme | What we have | Verdict |
|---|------|-------|---------|
| 1 | Wrong balance | balances from the chain, anti-spam by contract | **ok**, but the allow-list is only ~22 tickers and anything outside it disappears silently |
| 2 | Transfers/swaps as income-expense | same-network own→own are filtered out; **swap, purchase from the bank, deposit to an exchange — are not** | **hole** |
| 3 | Cost basis / P&L | none at all | **hole** |
| 4 | Value over time, allocation | only “since yesterday”, no charts | **hole** |
| 5 | Crypto in net worth | `net-worth.service.ts` knows only balance accounts and `investment_holdings`; wallets are not a source | **hole** |
| 6 | Many addresses per holding / xpub | one address = one wallet, xpub not supported | **hole (BTC especially)** |
| 7 | Exchanges | no API, no CSV presets, no manual holding | **hole** |
| 8 | Silently stale sync | the error and time are visible on the card | **ok** |
| 9 | Crypto tax | none | deferred |
| 10 | Decimals | 6 places at most | **ok** |

Separately — three things that are not in the complaints but that we inflicted on ourselves:

- **Gas as a separate row.** Every outgoing transaction produces a second expense entry
  for the fee. For an active wallet this doubles the number of rows and clutters expenses.
- **Review is flooded.** All entries arrive as `isVerified: false`, and the review inbox takes
  exactly those (`review-inbox.service.ts:110`). Syncing a wallet with a hundred transfers means a hundred
  cards in the queue that the user has to click through, otherwise crypto inflow/outflow
  stays at zero.
- **Two parallel representations of crypto.** `InvestmentAssetClass.CRYPTO` in holdings
  (counts towards net worth) and wallets (do not). Anyone who creates both gets double counting.

## 5. Plan

The acceptance criterion for every step is a test, not “I looked at it”.

### P0. The numbers must not lie (this first)

1. **A swap = one operation, not income+expense.**
   Within one `txHash` and one wallet, combine the incoming and outgoing transfer into
   an exchange: an outflow of one asset, an inflow of another, not included in the income/expense feed.
   → verification: unit on `mapChainTransfers` (a Uniswap-like tx) + e2e that
   `GET /crypto/summary` after such a sync gives income 0.
2. **Gas is an attribute of an entry, not an entry.**
   A `feeAmount`/`cryptoFeeAmount` field on the transaction; a separate row remains only for
   reverted transactions. → verification: unit on the mapper (one row instead of two) +
   a migration that folds the already imported gas rows.
3. **Pairing with fiat.** Extend the existing transfer pairing (`transferPairId`,
   phase 0) to the bank↔wallet boundary: amount ±tolerance, date window, exchange as counterparty.
   → verification: integration test “bought ETH with a card” → zero in income/expense.
4. **Review must not drown.** Group the sync rows into one card “wallet X,
   N operations” with bulk confirmation; discuss auto-confirming on-chain rows
   (the chain is the source of truth, there is nothing to correct in them except the category).
   → verification: e2e that the queue after syncing 100 transfers contains 1 item.

### P1. What people expect from any tracker

5. **Crypto in net worth.** Wallet holdings are a separate source in
   `buildAssetClasses` with class `crypto`; manual `investment_holdings` of the same ticker
   should be flagged as a potential duplicate, not added up.
   → verification: unit on `net-worth.service` that a €5,588 wallet is visible in net worth and
   is not double-counted with a manual holding.
6. **Portfolio value history + allocation.** A daily snapshot (balances × day's price) in the
   `crypto_portfolio_snapshots` table; on the page — a 30/90/365-day line and a ring of
   asset shares. We do not backfill the past: we start from the moment of enabling, and say so in the UI.
   → verification: integration — after three days of cron, three points, workspace currency.
7. **Make invisible tokens visible.** A “N more tokens without a price” row under the holdings
   table + the ability to mark a contract as “count it, its ticker is such-and-such”.
   → verification: unit on `getHoldings` that the counter is non-zero with a token outside the allow-list.
8. **Cost basis and unrealised P&L** (after items 1–3, otherwise there is nothing to compute from):
   average purchase price and FIFO lots from inflows; in the holdings table — columns
   “average price”, “unrealised gain”; on the card — realised for the period.
   → verification: unit on the lot engine (buy-buy-sell FIFO), e2e on the columns.

### P2. Coverage

9. **Exchanges — cheaply:** CSV presets for Coinbase/Binance/Kraken (the preset infrastructure already
   exists since phase 3) + a manual holding “coin, quantity, purchase price” for cold
   storage. Read-only exchange API keys are a separate decision, not now.
10. **Bitcoin by xpub/zpub** (address derivation + gap limit) or several addresses per one
    logical wallet — otherwise the BTC balance is wrong for most people.
11. **Crypto tax** (capital gains from the lots of item 8) — after the lots prove to be correct.

**Page layout (2026-10-04, two passes of live checking).** The “brick” tiles
were replaced with a single hero block in net-worth style: the total and the day's change on the left,
three figures (gain with cost basis, inflow, outflow) on the right — when there is no history yet
and no chart is drawn, the figures move to the far edge, and the block does not stand as an empty strip;
with a chart, the chart takes the freed width. Holdings are full width, below them
two columns: allocation with “own entries” versus the list of wallets (three columns
gave ragged heights). Equal card paddings (24), the CSV hint moved
into the button tooltip, on a phone the figures form a 2× grid.

Sizes in the hero were raised one step: the total is h2 (28 px), the three figures next to it h4 (21 px),
labels body2 — at caption/subtitle1 they simply went unread. Wallets are collected into one
card: the heading inside, rows separated by hairlines, Sync and Disconnect are icons
with tooltips (two labels on every wallet were the loudest spot in the column).

Coin icons are real and not maintained by hand in any way: `GET /crypto/icon/:asset`
pulls the logo from the same CoinGecko we use for prices (by id from `COINGECKO_IDS`,
and for an unknown ticker — via `/search` with an exact symbol match), caches it
in Redis for 30 days and serves it from our own domain — so the CSP stays `img-src 'self'`,
and the reader's IP does not go to a third party. We download only from `assets.coingecko.com` and
`coin-images.coingecko.com`, raster only (an SVG from a foreign domain can carry a script),
no more than 128 KB; a 404 for an unknown ticker drops the `<img>` into a monogram. A new coin
in the price list arrives with its own logo by itself; there are no files in the repository.

The allocation bars were redrawn by hand: in this theme the MUI LinearProgress track reads
as a filled bar, and a 0.3 % share looked like the whole portfolio. Now the track is
neutral, a share under one percent is shown as “<1 %” and drawn as a minimal
tick — an asset that exists must not look absent. Verified live
on two temporary accounts (both deleted).

**Found by the same check and fixed:** the import calculated cost at the day's market
price and ignored the amounts from the file — now it takes what is written in the export
(Coinbase: Total with fee and spread), and the day's price remains the fallback for
Kraken and Binance, where the fiat leg is on a separate row.

**Not ours:** the “6 Issues” counter in the dev overlay is 3 failed upgrades of the
notifications web socket and 3 accompanying 401s; it reproduces on any page
(checked on /dashboard) and has nothing to do with crypto.

### Left open

Read-only exchange API keys (instead of CSV) are a separate decision, “not now” in the plan from the start.
The holding period in the gains report is not turned into a tax rate: jurisdiction rules
(the one-year exemption in Germany, short/long term in the US) are deliberately not built in.

### What we deliberately do not do

DeFi positions, LP, NFT valuation, protocol staking rebases, multichain bridges as
a separate entity. That is a separate product; better to say so honestly in the UI than to show it
wrong.

## 6. Implementation progress (2026-10-04)

Symon's decisions: Stoic Budget is **also a portfolio tracker**; auto-confirmation of on-chain rows
is acceptable; the crypto class moves **entirely** to the wallet side.

**P0 — done.** A swap inside one txHash is detected and linked as a pair
(`transferPairId`, kind `transfer`) — neither income nor expense; the fee is separated from
the transfer amount (`crypto_leg`, `crypto_fee_amount/asset/fiat`) and for a swap remains
a separate counted row; a card purchase is paired with the inflow to the wallet (tolerance of
2 % for the exchange spread — only when one leg is on the chain); on-chain rows are written
as confirmed, the Review queue no longer drowns, and inflow/outflow is no longer zero
until clicked through. Migration `1786920000000` adds the columns, extends the unique
index by `crypto_leg` and confirms the already imported rows.

**P1 — done.** Wallets are on the balance sheet as a separate account
(`BalanceAccountKind.CRYPTO`), a snapshot is written after every sync — hence both net worth
and value history (`GET /crypto/history`, chart on the page). Assets that cannot be priced
no longer disappear silently: `summary.unpriced` + a banner under the table. FIFO cost basis
(`crypto-lots.ts`): average price, unrealised and realised gain in the holdings
table and in the tile; a sale without a recorded purchase does not invent a gain
but marks the basis as incomplete. Migration `1786930000000` moves crypto holdings from
`investment_holdings` into a manual wallet, recalculates the snapshots of the affected accounts and
removes `crypto` from the asset class enum.

**Manual holdings** (part of P2.9) were done along the way: a wallet of kind `manual`,
`POST /crypto/holdings` / `DELETE /crypto/holdings/:asset`, a card on the page,
the purchase price participates in cost basis.

**P2 — done.** Import of exchange exports: a pure parser `crypto-exchange-csv.ts`
(Coinbase with a preamble and conversions from the note, Binance by the sign of `Change`,
Kraken with its tickers and the fee in a separate column), an unknown file is
rejected rather than guessed; the account becomes a wallet of kind `exchange`,
trades and transfers between one's own places are booked as one-sided transfers
(`crypto_leg='move'` outside the lot calculation), exchange interest is income, its fees are
an expense; re-importing the same file writes nothing (the idempotency key is
in the same column as the transaction hash). Bitcoin by xpub/ypub/zpub: derivation
on `@scure/bip32` (checked against a BIP-84 test vector), traversal of the receive
and change branches with gap limit 20, balance and history are summed over all used
addresses, internal moves between one's own addresses are not booked; the
`address` column is widened to 120 characters (which also fixes a long-standing tightness: 42 characters
held neither Solana nor long bech32). Capital gains report:
`GET /crypto/gains?year=`, each sale against the purchases it consumed, the holding
period is shown as is — jurisdiction rules are not made up — plus a CSV export.

Verification: 3879 unit tests green, an integration test on a real database
(`backend/@tests/integration/crypto-swap-sync.spec.ts`, 24 cases: swap, fees,
card pairing, balance sheet, cost basis, Coinbase import, xpub traversal, gains
report, idempotency), e2e investments green.
Not checked live in the logged-in UI: the browser extension was not connected.

## 7. Questions for Symon

- Positioning: is Stoic Budget “finance with crypto on the side” or “also a portfolio tracker”?
  The answer determines whether to do P1.8 (cost basis) at all.
- Auto-confirming on-chain rows in Review — is it acceptable, or does it break the rule “a sync
  always waits for confirmation”?
- Manual holdings: keep them in the existing `investment_holdings` (then crypto lives
  in two places) or move the crypto class entirely to the wallet side?
