# Bank integration: what people complain about in 2026 and whether it can be done for free

Date: 2026-10-02. Status: research, nothing implemented.
Supplements `2026-10-01-user-expectations-2026-research-plan.md` (pain 3.1 and phase 3.1) — there the topic was closed with a single paragraph, here it is worked through down to prices, licences and code requirements.

## 1. Main conclusion

**Free — yes, but only in one form: each self-hosted user has their own personal app at the provider, with their own keys, for their own accounts.** All free tiers in 2026 are built the same way, and that is no coincidence: free = your own accounts + one user + the app may not be published. Self-hosted Stoic Budget fits this frame perfectly; Stoic Budget as a multi-tenant cloud SaaS fits no free tier at all, there it is always a contract and KYB.

Three genuinely free options (0 €/$ both for us and for the user):

| Provider | Region | What is free | Limitation |
|---|---|---|---|
| Enable Banking "restricted production" | EU/EEA (**no UK**) | no contract, own accounts | only accounts the account owner has linked themselves in their control panel; one app = one person |
| Akahu "Personal App" (Tier 0) | NZ | your own data for free | 1 user, only your own Akahu account |
| Teller free developer tier | US | 100 **live** connections | US banks; the rate limit threshold is not documented |

Almost free — the user pays, not us:

| Provider | Region | Price to the user |
|---|---|---|
| SimpleFIN Bridge | US/Canada | $1.50/month or **$15/year**, up to 25 institutions and 25 apps |
| LunchFlow | 30+ countries (GoCardless, Finicity, MX, Akahu, SnapTrade under the hood) | $2.92/month or **$34.99/year** for 2 connections, +$10 for each additional one |

What is gone and will not come back: **GoCardless Bank Account Data (formerly Nordigen) is closed to new accounts** — the very free EU tier the whole indie segment rested on. Existing accounts work, new ones are not issued. Plaid is free only as "Limited Production": 200 API calls per product with live data — not usable for a product, and Plaid does not publish prices at all.

**Our home regions are covered by nobody.** Israel: access to bank data requires a financial information service provider licence, the regulator is the ISA; obligations for payment companies come into force on 2026-06-06, with a three-year exemption under discussion. Kazakhstan: an Open API exists (NBK/NPCK, 2023–2025 concept, product APIs "by 2026"), but there is no self-serve access for third-party developers — it is bank-to-bank infrastructure. For KZ/IL file import is what remains, and this should be stated outright rather than leaving people to hope.

## 2. What people complain about in 2026 (a fresh slice)

Collected from r/MonarchMoney, r/ynab, r/copilotmoney, r/selfhosted, r/eupersonalfinance, r/UKPersonalFinance, r/budget for 2026-06-01 … 2026-10-01 (1365 posts, 169 about syncing) + open `actualbudget/actual` issues. This slice supplements the previous one, it does not repeat it.

### 2.1 Dropped connections and reauthorisation — still the No. 1 reason to leave
"These broken connections are killing me!!!" (48↑/40 comments). Top comment: dropped connections as such are tolerable, what is unbearable is something else — "The duplication when certain accounts are reconnected … is where it goes from an annoyance to 'now my data is effed up'". Second by votes: "mine will say the connection is fine yet hasn't synced in 4 days". A separate mechanism: the Capital One/Discover merger caused permanent disconnects in YNAB — bank consolidation breaks connectors, and the app is not responsible for that, but it is the one answering to the user.

### 2.2 Duplicates on reconnection and on switching providers
This is not theory: after a UI provider switch in Monarch a user got "well over 100+ duplicate transactions, including some that are parsed differently (i.e. came through as a day later, but are clearly still the same transaction)". The Monarch team's answer is honest and important for us: "Each data provider can send the same data in different ways, which tbh, is a bit maddening… if the data providers send data in different ways or with different dates, it'll be a merge of old data with new data which could look different". The date shift between providers is separately confirmed: MX and Finicity on the same card give dates that differ by a day.

The practical consequence: **dedup by provider id is insufficient in principle.** A fuzzy match is needed (date ±N days, amount, description similarity), otherwise switching providers or reconnecting = corrupted data.

### 2.3 Pending → booked changes the id
The most insidious class. In Actual with Enable Banking: at some banks `entry_reference` (our `document_number`) is one value while the transaction is pending and a different one after it is booked, so one purchase arrives twice with different "stable" keys. Enable Banking answers directly: "We don't influence or manipulate the data, so it comes from the bank". Plus: pending transactions are imported even with the setting turned off (the bank does not send a status), arrive marked as cleared, with the payee "Pending transaction" and a wrong date.

### 2.4 Silent errors — a separate pain, not a subtype of dropped connections
- SimpleFIN kept an account in the "We are upgrading this connection" state for **six weeks**, and all that time Actual showed a green sync dot: "I wasn't aware of this because Actual does not surface an error".
- Enable Banking: a booked transaction was silently skipped on import, the logs show only `POST 200`, the balance was off by exactly 5.00 EUR. The issue author: "no error in the UI… that is part of the problem".
- A pagination bug: a page was added to the result **before** the check for a repeated `continuation_key` → every transaction was created twice on the very first import into an empty account.

Conclusion: "the sync succeeded" and "the data is complete" are different statements, and the UI must distinguish between them.

### 2.5 Request limits and consent lifetime
- "I get an error if I try to sync more than four times for a certain bank, and then the only option Actual gives me is to unlink and relink" — a provider limit turns into a demand for a full relink.
- Consent lifetime: the PSD2 RTS ceiling is 180 days (extended from 90), but banks default to 90. GoCardless has "consent reconfirmation" with `max_access_valid_for_days_reconfirmation` up to 730 days, but the client has to request exactly that field. The cost of the mistake in numbers from an issue: "Across three banks and two budgets in my household that is about 24 re-authentications a year, and a lapse is silent until the nightly sync starts failing".
- FIDA (EU open finance regulation), which was supposed to simplify this, has been stuck since the start of 2026: trilogues are suspended, a realistic date is 2027.

### 2.6 An aggregator is a political risk, not only a technical one
Copilot launched an MCP beta and **lost access to Plaid-connection data inside it**. The Copilot team's answer: "I can't share details, but this isn't a change we wanted to make". Users: "Almost all my accounts are via plaid, i was really excited for this but now it's basically pointless". In parallel in r/MonarchMoney: "the data aggregators prevented monarch from creating the mcp".
Background: on 2026-05-15 OpenAI released personal finance in ChatGPT (preview, Pro, US) — account connection specifically through Plaid, 12 000+ institutions, a spending/subscriptions/portfolio dashboard. Some Monarch users moved there. Their main complaint about ChatGPT Finance is exactly our advantage: "there's no way to correct it in any sort of permanent log, unlike with Monarch" — that is, a corrected category is not remembered anywhere.

### 2.7 Free tiers spring surprises during onboarding
Real pitfalls hit by self-hosted Enable Banking users in September 2026:
- UK banks are **not supported** in the free tier — people find out after setup, the country selector is simply empty. "I thought they did support UK based on their website".
- Accounts have to be **linked in the provider's control panel first**, otherwise the app "thinks" it is configured and sees nothing. Several people lost days on this.
- A couple with a shared budget cannot run on one app: "Enable Banking's personal/restricted mode only allows an application to access accounts that belong to the Control Panel user who linked them" — each has their own national ID (MitID), so N apps are needed for one workspace.
- An outbound firewall on the server produces exactly the same picture as a wrong configuration.
- Coverage quality is uneven: credit cards are not returned as an account (Banca Sella, Italy), the amount sign is flipped (Zagrebačka banka, Croatia), the payee for card payments = the account owner themselves when `creditor` is empty (CBC/KBC, Belgium), Trade Republic returns amounts without a payee.

### 2.8 File import is no longer "for laggards"
In September 2026 YNAB shipped built-in CSV mapping, payee clean-up and categorisation on file import — and got 78↑ with thanks for exactly that. The main request in the comments: "I would love if the import would use the transaction date, rather than the posting date". This is squarely our turf, and it confirms that betting on import is not a compromise.

## 3. Three models and which to choose

**A. Bring-your-own personal app (free for everyone).** The user registers with the provider themselves, creates a personal app and pastes the keys into Stoic Budget. Enable Banking (EU), Akahu (NZ), Teller (US). The cost to us is 0, legally clean: the regulated party is the provider, the user takes their own data. The price is onboarding, and it is heavy: judging by section 2.7, this is exactly where people are lost.

**B. Bring-your-own paid account (the user pays).** SimpleFIN $15/year (NA, already the standard for Actual/Sure), LunchFlow $34.99/year (30+ countries, GoCardless/Finicity/MX/Akahu/SnapTrade under the hood, has a REST API and MCP). Onboarding is several times simpler — a single token. For us also 0.

**C. We pay and set up our own account.** Enable Banking/Plaid/Salt Edge under contract, prices are sales-gated, Enable Banking has even replaced its price list with "Get a Quote" since April 2026, minimum monthly invoice. Pointless for a self-hosted product, and for the cloud it is a separate business with KYB and minimums.

**Recommendation: A + B, provider chosen per account, strictly as an option.** This is exactly what Monarch did ("Now live: Get the best connection for your bank, without starting over" — 181↑, and a separate thread "Blown away by how easy it was to switch providers" — 107↑). The positioning from phase 3.1 ("Stoic Budget does not run its own bank integration; you connect your own provider account") remains correct and, more importantly, turns out to be not an excuse but the only configuration in which this is free.

Implementation order by value-to-onboarding ratio: **SimpleFIN → LunchFlow → Enable Banking → Teller**. SimpleFIN is already written. LunchFlow gives 30+ countries for a single token and is closest to our users outside the US. Enable Banking is free but has the most expensive onboarding. Teller covers the US for free, if its ToS allows non-prototype use (check before starting work: the website says "free for independent developers and teams prototyping ideas").

The algorithm for switching providers without duplicates — take it from Monarch, their own engineer described it: for each account find the last transaction and tell the new connection to sync from the next day; the new provider will still send the full history, but everything older than that date is discarded on the way in. **Per account, not per connection.**

## 4. What this means for our code

`feat/phase3-mobile-bank` already has `backend/src/modules/bank-sync/` (the `BankSyncProvider` interface, `SimpleFinProvider`, OFX assembly and a run through `statementsService.create`, `BANK_SYNC_FETCH` as a DI token, credentials in `encryptedSecrets`). The architecture is right: sync goes into the regular import pipeline, so rules, stages and audit are reused. Verified gaps relative to section 2:

1. **Dedup by id only.** `bank-sync.service.ts:357-365` filters by `transactions.document_number`. Fuzzy dedup (date ±3 days, amount ±2 %, text similarity ≥0.75) exists in `IntelligentDeduplicationService` and is wired into the import-session path, not into `statements.create`, which is what sync goes through. This is exactly the 2.2/2.3 mechanism: switching providers or pending→booked will produce duplicates. Fix before a second provider appears.
2. **Pending.** Right now pending rows are filtered out on the way in. That is safe, but then we cannot promise "visible immediately" — and a test is needed for a bank that sends no status at all (case 2.3).
3. **Silent errors.** `BankSyncAuthError` → `NEEDS_REAUTH` exists, but there is no "the provider answered 200, the data is incomplete" state (the SimpleFIN "upgrading connection" case and the silently skipped booked transaction). Needed: reconciliation of the provider's balance against the imported total and a visible "data may be incomplete" rather than a green dot.
4. **Rate limit.** There is no handling of the provider's limit; per 2.5 this must not lead to a relink — backoff and a clear "try later" are needed.
5. **Consent lifetime.** Expiry is not tracked; EU providers need an expiry date on the account, an advance warning and a request for longer consent where the provider supports it.
6. **One workspace — several provider apps.** Per 2.7 this is a hard requirement for couples, not a luxury: the config must allow N sets of keys per workspace, not one.
7. **Pagination.** Check the order of "push the page" versus "check for a repeated cursor" — this is where Actual got every transaction doubled.

## 5. Open questions

1. Cloud: if Stoic Budget gets a hosted variant, there are no free tiers there at all. Do we stay self-hosted-only for bank sync and say so in the UI?
2. Teller: does their ToS allow production use of the free dev tier by a non-prototype? Without that "US for free" turns into "US for $0.30 per connection per month".
3. LunchFlow: does the individual plan ($34.99/year) give a personal API key, or is the REST API only in the developer plan? Their docs do not say, ask at hello@lunchflow.app / Discord.
4. KZ/IL: do we officially confirm "files only" in the README and docs, so as not to create false expectations?

## 6. Sources

Primary: [Enable Banking FAQ](https://enablebanking.com/docs/faq/), [Actual Budget: Bank Sync](https://actualbudget.org/docs/advanced/bank-sync/), [SimpleFIN Bridge](https://beta-bridge.simplefin.org/), [Teller](https://teller.io/), [Teller API docs](https://teller.io/docs/api), [Plaid Pricing (US/CA)](https://plaid.com/pricing/), [LunchFlow](https://www.lunchflow.app/), [Akahu Personal Apps](https://developers.akahu.nz/docs/personal-apps), [Akahu App Accreditation](https://developers.akahu.nz/docs/app-accreditation), [NBK: Open API, Open Banking](https://nationalbank.kz/en/page/Digital-Financial-Infrastructure), [NPCK: Open banking system](https://npck.kz/en/open-banking-system/).

Issues (primary): [actual #8846 duplicates on continuation_key](https://github.com/actualbudget/actual/issues/8846), [#9063 silently skipped booked transaction](https://github.com/actualbudget/actual/issues/9063), [#7333 SimpleFIN "upgrading connection"](https://github.com/actualbudget/actual/issues/7333), [#9006 730-day consent instead of 90](https://github.com/actualbudget/actual/issues/9006), [#9005 candidate order in fuzzy matching](https://github.com/actualbudget/actual/issues/9005), [#7799 Enable Banking feedback (167 comments)](https://github.com/actualbudget/actual/issues/7799), [sure #2530 on UK in the free tier](https://github.com/we-promise/sure/discussions/2530).

Reddit (via the Arctic Shift archive, links to the originals): [These broken connections are killing me](https://www.reddit.com/r/MonarchMoney/comments/1wp1y1e/), [Now live: get the best connection for your bank](https://www.reddit.com/r/MonarchMoney/comments/1wsfbv1/), [Blown away by how easy it was to switch providers](https://www.reddit.com/r/MonarchMoney/comments/1wospde/), [Upgraded to Pro for the MCP… ChatGPT launched its own finance product](https://www.reddit.com/r/MonarchMoney/comments/1wb1sgy/), [Just focus on the Connectors](https://www.reddit.com/r/MonarchMoney/comments/1wk3jwk/), [Copilot MCP beta dropping Plaid-connected accounts](https://www.reddit.com/r/copilotmoney/comments/1ueh4lv/), [YNAB: Improvements to File Import](https://www.reddit.com/r/ynab/comments/1wh3mqr/), [Capital One / Discover merger → constant reauthorization](https://www.reddit.com/r/ynab/comments/1wlp3e5/).

Market and regulation: [TechCrunch: OpenAI launches ChatGPT for personal finance](https://techcrunch.com/2026/05/15/openai-launches-chatgpt-for-personal-finance-will-let-you-connect-bank-accounts/), [Projective Group: AIS authentication period extended to 180 days](https://www.projectivegroup.com/psd2-alert-authentication-period-for-account-information-services-extended-to-180-days/), [Plaid: 180 days of connectivity in Europe](https://plaid.com/blog/eu-reauth-update/), [Times of Israel: Israel's open banking reform](https://www.timesofisrael.com/spotlight/israels-open-banking-reform-kicks-off-in-june/), [Herzog: directive for payment companies (effective 2026-06-06)](https://herzoglaw.co.il/en/news-and-insights/draft-directive-for-payment-companies-regarding-the-implementation-of-an-open-banking-standard-published-for-public-comments/), [Konsentus: FIDA readiness](https://www.konsentus.com/fida-readiness-series-how-fida-transforms-data-access/).

Secondary (a cluster of overview articles; no figures taken from them without primary confirmation): [Free & Indie Open Banking APIs 2026](https://www.openbankingtracker.com/guides/free-open-banking-apis), [GoCardless Bank Account Data alternatives](https://dev.to/johnfrandsen/gocardless-bank-account-data-alternatives-what-to-use-when-signups-are-disabled-326d), [Salt Edge on Open Banking Tracker](https://www.openbankingtracker.com/salt-edge).
