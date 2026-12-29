# Auto-categorization without AI and at no cost: audit, market comparison, plan

Date: 2026-10-05. Status: research + plan, no code changed.
Trigger: auto-categorization in Stoic Budget is effectively switched off because it produced wrong matches.
Question: can decent category detection be done without AI and without spending money.

## 1. Conclusion

**Yes, it can — but "decent" has to be defined honestly.**

A deterministic engine can confidently cover a *subset* of rows and
**refuse** the rest. The right goal is not "100 % of rows with a category" but:

- **precision ≥ 98 %** among automatically assigned categories,
- **recall 40–75 %** depending on the data source (see §7: with MCC from the bank — the top of the range, from PDF/CSV without codes — the bottom),
- everything else → "Uncategorized" + the Review queue, which we already have.

The main argument for "without AI": **the leader in categorization satisfaction (YNAB) has no AI
at all** — it is history by payee plus a "2 out of 3" rule. And those who bolted on AI (Monarch, Copilot)
collect exactly the complaints that made us switch our own categorization off (§5).

The second argument: **we are currently throwing away free deterministic signals** — MCC/SIC,
ISO 20022 `BkTxCd`, the category from QIF and from CSV exports (§7). This is not "making AI cheaper",
it is "stop losing what the bank has already sent".

What a deterministic engine will never do is in §10. It is also shown there that AI does not solve those cases either.

## 2. What is in the code now

The chain exists and is documented: `manual → rule → keyword → learned → history → ai → default`
(`transactions.category_source`, `category_reason`, phase 0.3 of 2026-10-01).
The entry point is `ClassificationService.classifyTransaction`, the auto part is `autoClassifyCategory`
(`backend/src/modules/classification/services/classification.service.ts:275`).

What of this actually works without AI:

| Step | Where | What it does | State |
|---|---|---|---|
| rule | `:511` `getClassificationRules` | user rules + **12 hard-coded Kaspi/RU templates** | templates are harmful outside KZ (§3.3) |
| keyword | `:695` `matchWorkspaceCategories` | matches the **category name** against the descriptor text | a generator of false positives (§3.1) |
| keyword | `:301` hard-coded regex | 22 patterns in Russian (`зарплат` salary, `аренд` rent, `налог` tax…) | works only for RU/KZ B2B |
| learned | `:1111` `matchByLearnedPatterns` | Jaccard on raw text, threshold 0.7, **`take: 100`** | almost never fires (§3.2) |
| history | `:402` `findCategoryByHistory` | **exact equality** of `counterparty_name` | almost never fires (§3.2) |
| ai | `classifyTransactionsBatch` | external LLM | requires a key; self-hosted usually has none |

What is switched off deliberately and correctly:

- **A receipt scan no longer guesses the category.** In `receipt-statement.service.ts` the fallback
  "take the first enabled expense category" was removed: it filed unrelated scans under a random
  category, and Review showed it as if a human had chosen the category. (The change is in the tree, not committed.)
- **Nothing is counted until a human has confirmed it** (`is_verified`, `counted-transactions.util.ts`).
  This is the right safeguard, but it also hides the problem: wrong categories are not visible in reports,
  while the Review queue grows.

What is missing altogether:

- descriptor normalization (`SQ *BLUE BOTTLE 8821` → `blue bottle`) — only the LLM does it, in `ai-category-classifier.helper.ts`, filling `vendor_normalized`;
- use of MCC / SIC / `BkTxCd` / the category from QIF and CSV (§7);
- a brand directory (there is a plan: `docs/plans/2026-10-03-brand-detection-and-logos.md`, not implemented);
- a merchant-level override ("always X for this payee" / "never guess");
- bulk reclassification and "apply the rule to the past";
- **any measurement**: no golden set, no precision/recall metric. The feature was switched off on gut feeling,
  because there was nothing to measure with.

Duplication: receipts have their own independent keyword dictionary
(`receipts/services/receipt-category.service.ts:17` and `:80`), ru/en/kk, not connected to the chain above.

## 3. Defects reproduced on our own code

The functions `tokenizeForCategoryMatch`/`categoryWordsMatch` (`:952`) and `calculateTextSimilarity` (`:1278`)
were copied verbatim into a separate script and run against the real list of system categories from the dev DB
(`Advertising, …, Rent, Sales, Services, Taxes, Travel, Vehicle expenses`) and against typical descriptors.

### 3.1 The "keyword" step lies confidently

```
HIT   ENTERPRISE RENT-A-CAR 4471  -> Advertising, Insurance, Maintenance and repairs,
                                     Materials, Meals and entertainment, Payroll,
                                     Rent, Sales, Taxes, Travel        (10 categories!)
HIT   DELTA INTERNET DELTA.COM    -> Interest, Interest income
HIT   TRANSFERWISE SERVICES LTD   -> Services
HIT   SALESFORCE.COM INC          -> Sales
HIT   TRAVELODGE LONDON           -> Travel
HIT   RENTOKIL INITIAL PLC        -> Rent
HIT   MATERIALSCIENCE GMBH        -> Materials
HIT   PAYPAL *TAXESFREE           -> Taxes
```

Two causes, both in `categoryWordsMatch`:

1. `categoryWord.includes(searchWord)` — **a one-letter token matches almost any category**.
   `RENT-A-CAR` is tokenized into `rent a car`; the token `a` is contained in `advertising`, `payroll`, `taxes`… The length of the search token is never checked (only the length of the category word is, `>= 3`).
2. Comparison by a 4-character prefix: `travel`↔`travelodge`, `rent`↔`rentokil`, `sales`↔`salesforce`,
   `materials`↔`materialscience`.

The first matching category in fetch order wins — so the result is also non-deterministic
with respect to the order of categories in the DB.

This is exactly the class of errors people complain about in Monarch ("Delta Internet Delta.com" → Internet, §5).

### 3.2 The "learned" and "history" steps almost never fire

Jaccard on raw text with a 0.7 threshold:

```
0.67  silent | sq *blue bottle coffee 8821 …   VS   sq *blue bottle coffee 9113 …
0.67  silent | rewe sagt danke 6334 //berlin   VS   rewe sagt danke 1182 //berlin
0.50  silent | amzn mktp de*2r45t9sk3          VS   amzn mktp de*7k12p0qd8
0.50  silent | оплата услуг по договору 17 …   VS   оплата услуг по договору 42 …
```

The same shop is **not recognized** the second time, because the terminal/order number changes one token out of three.
Meanwhile two different transactions with the same boilerplate header ("оплата услуг по договору…", meaning "payment for services under agreement…") with a longer
header will easily pass the threshold and give **someone else's** category.

`findCategoryByHistory` compares `counterparty_name` **for exact equality** — for card
descriptors this is almost never true.

Bottom line: the learning layer is silent where it should fire and fires where it should not. Add
descriptor normalization — and both problems disappear *without* changing the algorithm.

### 3.3 Hard-coded Kaspi templates create Russian categories in any workspace

`getClassificationRules` (`:511`) calls `ensureCategory` for each of the 12 templates with a literal
Russian string: `'Платежи Kaspi Red'` (Kaspi Red payments), `'Зарплаты сотрудникам'` (employee salaries), `'Аренда'` (rent), `'Комиссии Kaspi'` (Kaspi fees)…
`ensureCategory` creates a missing category (`source = 'parsing'`). That is, the very first import into
a German or Spanish workspace seeds it with Russian categories, even if no rule fires.
Plus 12 `ensureCategory` queries on every classification call.

## 4. What users of similar apps complain about

Data: the Arctic Shift archive (reddit.com is not reachable from this environment, see `reddit-research-recipe`),
HN Algolia, GitHub. Checked 700 posts of r/MonarchMoney and 600 posts of r/ynab from 2025–2026.

**T1. AI merchant renaming breaks rules.** `Merchant Renaming — Is this ever getting fixed?`
(44↑/28 comments, 2026-08). Quotes: “rules became USELESS with their garbage AI renaming merchants”;
“I had transactions being changed from "Fidelity" to "Wells Fargo"”; an ACEP registration → renamed to
"Enterprise" (the user almost disputed the transaction with the bank). The working workaround found by the community:
**build rules only on the raw Original Statement field**, because the normalized name is unstable.

**T2. AI categorization that cannot be turned off.** `Automatic categorization keeps getting worse`
(118↑/53). “This AI slop that can't be turned off… I already set up rules myself so why are you bypassing
that for your shitty inaccurate AI”; “one investment transaction categorized as "rent"”; “Home Depot
charge was assigned to Apple (cuz I used my watch)”; “Delta Internet Delta.com” → Internet.
A side effect: “constant budget overage notifications because the transactions are categorized wrong”.

**T3. One one-off exception spoils a payee's category forever.** YNAB's official post
`[Update] We're adjusting how auto-categorization works` (372↑/66, 2026-08): previously a payee's category
= the last one used, so a single gift card purchase at a grocery store moved the whole
payee to "Gifts". The new rule: **the default category changes only if 2 of the last 3
transactions agree**. Top comment (196↑): “I very, very much prefer this”.

**T4. There is no "don't guess" knob.** `Is it possible to disable auto-categorization?` (r/CopilotMoney):
you cannot; the user resorts to hacks via smart filters. The user there also states the ceiling
of any automation: “I categorize based on intention, not on simple things like name. A coffee shop might
be a personal drink, a drink with friends, a networking chat… There's no way I would expect Copilot to
tell which is which”.

**T5. Transfers between own accounts are counted as spending.** `App keeps categorizing random charges as
internal transfers instead of regular transactions`. We have already closed this with transfer pairing (phase 0.1).

**T6. Rules are not applied to the past / are not re-run.** `Create a rule without updating past
transactions?`, and in Monarch: changing the merchant by hand does **not** re-run the rules.

**T7. Fatigue from manual sorting.** HN: “I usually quit after a few months because keeping everything
categorized and up to date feels like work, not help”. HN also states the product requirement:
“Intelligent categorization from "STBCKS3134" to "Starbucks [Dining]"” — that is, **descriptor
normalization is the task itself**, not a side detail.

## 5. How it works for those where it isn't on fire

| Product | Categorization engine | AI | Complaints |
|---|---|---|---|
| **YNAB** | history by payee + the "2 out of 3" rule; `Manage Payees` has three modes: auto / always my category / do not categorize | no | T3 officially closed, the post got 372↑ of approval |
| **Copilot** | (1) the category from the aggregator, mapped to their list; (2) learning from user corrections, applied **only at high confidence** and marked with an asterisk in the chip; (3) rules by name | "Intelligence", not an LLM | T4: no off switch |
| **Monarch** | AI renaming + AI categorization | yes | T1, T2 — the angriest threads on the subreddit |
| **Actual Budget** | rules only | no | PR "Add Transaction Categorization with an ML Model" (#7657) and issue "integrate with a categorization API" (#4449) — both closed, not merged |
| **Digits** (a specialized ML team) | own model | yes | their own stated ceiling is **93,5 %** accuracy |

Conclusions that follow for us:

1. Not a single engine acknowledged to work well is built on an LLM. YNAB runs on payee history alone.
2. The most valuable free signal is **the category/code from the data source** (Copilot makes it the first step).
3. The normalized merchant name **must not** be made the basis for rules. Rules go by the raw string.
4. Automation must be able to stay silent and show **why** it decided that way. 93,5 % at a specialized ML team
   means: 1 error per 15 rows even for the best — so what is needed is not a "smarter guesser" but a refusal to guess
   at low confidence.

## 6. Gap map: us against the market

| What | Market | Stoic Budget now | Gap |
|---|---|---|---|
| raw descriptor is immutable and available to rules | YNAB, Monarch (Original Statement) | `counterparty_name`/`payment_purpose` are raw, but `vendor_normalized` is written by the LLM | formally ok, but no guarantee of "rules on raw only" |
| descriptor normalization → payee key | everyone | **none** (LLM only) | **the main gap**, it is why learned and history are silent |
| category/code from the source (MCC, BkTxCd, QIF `L`, CSV Category) | Copilot, Monarch, Actual (QIF) | **thrown away during parsing** | **the second main gap** |
| brand directory | everyone, via paid APIs | none (there is a plan on NSI) | can be closed for free |
| history by payee | YNAB (2 out of 3) | Jaccard on raw text, `take: 100` | fires rarely and at random |
| protection against a one-off exception | YNAB "2 out of 3" | present, as `ESTABLISHED_OCCURRENCES = 2` | ok |
| payee mode "always X / don't guess" | YNAB | none | needed |
| provenance "why this category" | Copilot (asterisk) | `category_source` + `category_reason`, shown in Review and in the card | **ok, better than the market** |
| AI off switches | demanded (T2, T4) | present at workspace level | **ok** |
| apply a rule to the past / bulk reclassification | demanded (T6) | `POST /classification/bulk` exists, no UI and no "apply to past" | partial |
| measurability (golden set, precision) | — | **none** | needed, otherwise there is nothing to accept the work with |

## 7. Free deterministic signals we are currently throwing away

Checked against the parser code (`backend/src/modules/parsing/parsers/statement-formats.util.ts`):

| Format | What the file contains | What we take | What we lose |
|---|---|---|---|
| **OFX** (`parseOfx`, `:62`) | `NAME`, `MEMO`, `TRNTYPE`, **`SIC`** | name, memo, FITID | **`SIC`** (the merchant's industry code), `TRNTYPE` (`FEE`, `INT`, `DIV`, `XFER`, `ATM`…) |
| **QIF** (`parseQif`, `:147`) | `P`, `M`, **`L` = category from the source app** | P, M, N | **All of `L`.** This is an export from another budgeting app — the category there has already been set by a human |
| **camt.053** (`parseCamt053`, `:217`) | `RmtInf`, `Cdtr/Nm`, **`BkTxCd` (Domn/Fmly/SubFmly)**, `Purp/Cd`, for cards — `MCRD` + card details | name, purpose, reference | **`BkTxCd`** (ISO 20022: domain/family/subfamily — fee, interest, card, salary, tax), **`Purp/Cd`** (ISO ExternalPurpose: `SALA`, `TAXS`, `RENT`, `INSU`…) |
| **MT940** | `:61:` transaction type code (`NTRF`, `NCHG`, `NINT`, `NDIV`…), `:86:` structured subfields | date/amount/description | transaction type codes |
| **CSV presets** (`csv-presets.ts`) | N26, Monzo, Revolut have a Category/Type column | the mapping type contains no `category` at all | **the category from the bank export** |
| **SimpleFIN** (`simplefin.provider.ts`) | `description`, `payee`, `memo` | everything | nothing (there is no MCC there — honestly) |
| **Enable Banking** (on an unmerged branch) | `merchant_category_code` (ISO 18245), `bank_transaction_code` (ISO 20022) — both optional | — | **MCC and BkTxCd** |

The reference tables for decoding are public standards, not vendor data:
ISO 18245 (MCC, ~1000 rows), ISO 20022 ExternalPurposeCode and BankTransactionCode (ExternalCodeSets,
published by ISO 20022 as free Excel/JSON), SIC codes. All of these are static tables of tens of
kilobytes in the repository. Zero network calls, zero money.

Separately: `openenrichment` (CC0, ~550 merchants) provides ready-made `transaction_text_examples` — this is
free test material for the descriptor cleaner.

## 8. Architecture: layers, in order of decreasing precision

The principle: **each layer either answers confidently or stays silent**. The first to answer wins,
`category_source` records who exactly answered. No layer creates categories.

```
L0  the raw string is immutable; all rules and learning match against it
L1  manual          — a human set it by hand                       (exists)
L2  rule            — user rule on the raw string                  (exists, clean out templates)
L3  payee override  — "always X for this payee" / "don't guess"      (new)
L4  source code     — MCC / SIC / BkTxCd / Purp / QIF L / CSV Category (new, §7)
L5  payee history   — payee key + the "2 out of 3" rule            (rewrite L-learned/L-history)
L6  brand index     — NSI: brand → OSM tag → category              (plan of 2026-10-03)
L7  structural      — transfer/fee/subscription/receipt/invoice    (partly exists)
--  abstain         — Uncategorized + Review                       (exists)
```

The key new primitive is the **descriptor normalizer** (`descriptor-normalizer.ts`, a pure module):

```
in:    "SQ *BLUE BOTTLE COFFEE 8821  OAKLAND CA   AUTH 004512"
out:   { payeeKey: "blue bottle coffee",
         acquirer: "square",
         location: "oakland ca",
         stripped: ["8821", "auth 004512"] }
```

What it strips (all by tables, not by "eyeball" heuristics):
acquirer and payment intermediary prefixes (`SQ *`, `TST*`, `SP `, `PAYPAL *`, `IZ *`, `SumUp`, `Zettle`,
`PP*`, `WPY*`), "city/country" tails, terminal/order/agreement numbers, dates, card masks, authorization
codes, banks' `//` separators, repeated spaces, case, diacritics.
`payeeKey` is what L5 and L6 are built on; it is **never shown instead of the raw string** and
**never used in user rules** (the lesson of T1).

## 9. Implementation plan

Five phases. Each is self-contained and verifiable; after F0 you can stop and already have gained something.

### F0. Measurability and defusing (first, mandatory)

Without this you can neither accept the work nor prove that things got better.

1. **Golden set.** `backend/@tests/golden/categorization/*.jsonl`: ≥ 300 rows
   (`rawDescription`, `amount`, `currency`, `countryHint`, `expectedCategory | "unknown"`).
   Sources: anonymized rows from our own parser fixtures, `transaction_text_examples`
   from openenrichment (CC0), synthetic data following acquirer formats. A separate section — **the traps from §3**
   (`ENTERPRISE RENT-A-CAR`, `SALESFORCE`, `TRAVELODGE`, `RENTOKIL`, `DELTA INTERNET`) with
   expected `unknown`.
   → Check: `npm --prefix backend run test:golden`, modelled on `parsing.golden.spec.ts`,
   prints precision / recall / abstain. The baseline is recorded in a file.
2. **Fix `categoryWordsMatch`** (`:952`): require a search token length ≥ 4 and **full token
   equality**, remove `includes` and the prefix comparison. Or — preferably — **delete the
   `matchWorkspaceCategories` step entirely**: after F2 it is not needed, and its contribution to precision is negative.
   → Check: all 5 traps from item 1 give `unknown`; precision on the baseline does not drop.
3. **Remove the hard-coded Kaspi/RU templates** from `getClassificationRules` (`:511`) and the regex block (`:301`),
   moving them from code into data: `bank-profile`/the workspace locale (we already have `bank-profile.service.ts`).
   No template calls `ensureCategory` any more — a rule without an existing category simply does not load.
   → Check: e2e — an import into a workspace with English categories creates no category
   with `source = 'parsing'`; dev DB: `select count(*) from categories where source='parsing'` does not grow.
4. **Merge the receipt dictionary with the common chain**: `receipt-category.service.ts` stops having its own
   tables (`:17`, `:80`) and calls the same engine.
   → Check: the existing receipt unit tests are green, no duplicate dictionaries in the repository (`grep`).

Size: ~1,5 days. Low risk, no migrations.

### F1. Descriptor normalizer

1. `backend/src/modules/classification/descriptor/descriptor-normalizer.ts` — a pure module with no
   dependencies on Nest or the DB, prefix/suffix tables next to it in `descriptor-rules.ts`.
2. Columns `transactions.payee_key` (varchar, index) and `transactions.raw_description`
   (if the raw string is missing somewhere — check that all parsers keep it). **Needs the `db-approved` label.**
   Filled on import; existing data is not touched (as last time — no backfill,
   Symon's decision of 2026-10-04), but `payee_key` is computed on the fly for old rows at the moment history is read.
3. `vendor_normalized` remains a separate LLM field — we do not touch it and do not rely on it.
   → Check: a unit table "input → payeeKey" on ≥ 60 rows, including `transaction_text_examples`;
   the metric "the same shop twice gives the same key" on the golden set ≥ 95 %;
   a separate test that `payeeKey` does **not** end up in any user rule.

Size: ~2 days. One migration.

### F2. Signals from the source (L4)

1. Parsers stop throwing away: `parseOfx` → `SIC`, `TRNTYPE`; `parseQif` → `L`;
   `parseCamt053` → `BkTxCd` (Domn/Fmly/SubFmly), `Purp/Cd`, `MrchntCtgyCd` where the bank provides it;
   MT940 → the code from `:61:`. They are collected into `ParsedTransaction.sourceCodes` and then into
   `transactions.source_codes jsonb` (**`db-approved`**).
2. `csv-presets.ts`: add `'category'` to the union of mapping types; specify the Category column
   for N26 and Monzo, Type for Revolut.
3. Reference tables `backend/src/modules/classification/codes/`: `mcc.json` (ISO 18245),
   `iso20022-purpose.json`, `iso20022-btc.json`, `sic.json` — each maps to **our semantic
   category type**, not to a category name, and is then matched with the workspace categories by
   `category.type`/icon (the user's names can be anything and in any language).
4. A category from QIF/CSV = a category set by a **human in another app**: we set it as
   `category_source = 'source'` and, if the name matches no existing one, put it in Review
   as a suggestion "create category X" — but **do not create it silently**.
   → Check: the golden set is extended with 3 files (OFX with `SIC`, QIF with `L`, camt.053 with `BkTxCd`);
   an import e2e checks `category_source='source'` and that no category was created without confirmation.

Size: ~3 days. One migration. **The highest return per unit of work.**

### F3. History by payee (L5) and overrides (L3)

1. Throw out Jaccard (`:1278`) and `take: 100` (`:1131`). Instead of `category_learning` "as is" —
   an aggregate over `(workspace_id, payee_key, category_id)` with a counter and the date of the last transaction
   (materialized table `payee_category_stats`, **`db-approved`**).
2. The YNAB rule: a payee's default category changes only when **2 of the last 3** transactions
   of that payee agree; with < 3 transactions — the latest one. The existing
   `ESTABLISHED_OCCURRENCES = 2` fits here naturally.
3. `findCategoryByHistory` (`:402`) matches by `payee_key`, not by exact `counterparty_name`.
4. Table `payee_overrides`: mode `auto | always:<categoryId> | never` (YNAB's three modes), UI —
   in the transaction card and on a new "Merchants" screen.
   → Check: unit tests for the "2 out of 3" rule (including the YNAB case with a gift card at a grocery store);
   on the golden set, the recall of the history step rises from ~0 to ≥ 40 % at precision ≥ 99 %;
   e2e: `never` for a payee → the row arrives in Review without a category.

Size: ~3 days. One or two migrations.

### F4. Brand directory (L6) and finishing

1. Implement `docs/plans/2026-10-03-brand-detection-and-logos.md` (tables `brands`/`brand_names`,
   a script to build the index from NSI, matching on token boundaries, a country filter).
2. **New compared with that plan:** the brand's OSM tag (`shop=supermarket`, `amenity=fuel`,
   `amenity=pharmacy`, `amenity=cafe`…) is a **ready-made taxonomy**. A table `osm_tag → our category type`
   of ~120 rows covers merchant → category for all chain brands for free and offline.
3. "Apply to the past" for rules and overrides on top of the existing `POST /classification/bulk`
   (idempotent, with audit and rollback — the `modules/audit/rollback` infrastructure already exists),
   plus a preview "will affect N rows" (we already have `POST /categorization-rules/test`).
   → Check: precision ≥ 98 % among auto-applied on the golden set, zero matches from the list of
   NSI false positives (§3 of that plan); "apply to the past" run twice does not change the result.

Size: ~4 days (3 of them follow the already written plan). One migration.

### Order and acceptance criterion

F0 → F2 → F1 → F3 → F4 is also acceptable (F2 does not depend on the normalizer), but F0 is strictly first.
The feature is switched back on only when, on the golden set: **precision ≥ 98 %, abstain is honestly
shown in Review, and no test from the §3 trap list yields a category.**

## 10. What this will not solve (and AI does not solve either)

1. **Independent cafés, workshops, sole traders.** They are neither in NSI nor in the MCC breakdown (MCC will say
   "restaurant", but not which one). Covered only by the geo path for receipts (`captureLocation` + Nominatim
   `/reverse`), and only where there are coordinates.
2. **Category by intention.** "Coffee with a client" versus "coffee for myself" is one and the same line.
   This is fundamentally unsolvable without human input (the Copilot user's quote, T4). The product's right
   answer is fast sorting in Review and tags, not a smarter guesser.
3. **Marketplaces.** Amazon/Wildberries as a single line for a basket from five categories. Solved only
   by a receipt/order e-mail (we have IMAP and Gmail receipts) or by a manual split.
4. **Free-text payment purpose in B2B** in inflected languages. Rules will catch the frequent forms
   (“аренда” rent, “зарплата” salary, “налог” tax), the rest goes to Review. This is exactly what the hard-coded
   regexes do now — they should not be deleted but moved into data and enabled by locale/bank profile.
5. **The precision ceiling.** A specialized ML team (Digits) claims 93,5 %. A deterministic engine with
   the right to stay silent will give less coverage but higher precision — and precision is what determines trust:
   one error in a budget produces a false "overspent" alert (T2).

## 11. Traps

- **Do not build user rules on the normalized name.** This literally killed rules in
  Monarch (T1). Rules go only on the raw string; `payee_key` is the engine's internal key.
- **Do not create categories silently.** `ensureCategory` currently does that (§3.3). Any new layer
  must choose only from the existing categories of the workspace.
- **Do not compare category names with transaction text.** A category name is an arbitrary string
  from the user in any language; §3.1 shows what that turns into.
- **MCC is not universal.** SimpleFIN does not return it, in Enable Banking it is optional, in camt.053 it depends
  on the bank. So L4 is not a foundation but a layer: L5/L6 must work without it.
- **The order of categories in the query affected the result** — any new matcher must be deterministic
  (explicit priority, not "the first match from `findAll`").
- Migrations require the `db-approved` label (there are 4 of them in the plan).
- After F3, Jaccard/Levenshtein (`string-similarity.util.ts`) remain only in receipt matching —
  do not drag them back into categorization.

## 12. Sources

Reddit (Arctic Shift archive, checked 2026-10-05):
- [r/MonarchMoney — Automatic categorization keeps getting worse (118↑/53)](https://www.reddit.com/r/MonarchMoney/comments/1tch4tb/)
- [r/MonarchMoney — Merchant Renaming: Is this ever getting fixed? (44↑/28)](https://www.reddit.com/r/MonarchMoney/comments/1vi1ad3/)
- [r/MonarchMoney — categorization is significantly worse](https://www.reddit.com/r/MonarchMoney/comments/1wi7eir/)
- [r/MonarchMoney — How is the recurring merchants feature so bad? (86↑/24)](https://www.reddit.com/r/MonarchMoney/comments/1vtntd8/)
- [r/ynab — [Update] We're adjusting how auto-categorization works (372↑/66)](https://www.reddit.com/r/ynab/comments/1vrt3ac/)
- [r/ynab — Payee management: what upgrades do you want to see?](https://www.reddit.com/r/ynab/comments/1wj58h1/)
- [r/CopilotMoney — Is it possible to disable auto-categorization?](https://www.reddit.com/r/CopilotMoney/comments/1ic0qhb/)
- [r/CopilotMoney — App keeps categorizing random charges as internal transfers](https://www.reddit.com/r/CopilotMoney/comments/1httncb/)

Hacker News:
- [“Intelligent categorization from STBCKS3134 to Starbucks [Dining]”](https://news.ycombinator.com/item?id=6606855)
- [Digits: 93,5 % accuracy in transaction categorization](https://news.ycombinator.com/item?id=43337351)
- [beancount-import: a decision-tree classifier that learns as it goes](https://news.ycombinator.com/item?id=20120787)

GitHub:
- [actualbudget/actual#7657 — Add Transaction Categorization with an ML Model (closed)](https://github.com/actualbudget/actual/pull/7657)
- [actualbudget/actual#4449 — integrate with a categorization API (closed)](https://github.com/actualbudget/actual/issues/4449)

Standards and data:
- ISO 18245 (MCC) — [overview](https://en.wikipedia.org/wiki/Merchant_category_code); ISO 20022 External Code Sets (BankTransactionCode, ExternalPurposeCode)
- [Enable Banking API reference](https://enablebanking.com/docs/api/reference/) — `merchant_category_code`, `bank_transaction_code`
- [osmlab/name-suggestion-index](https://github.com/osmlab/name-suggestion-index) (BSD-3)

Internal:
- `docs/plans/2026-10-01-user-expectations-2026-research-plan.md` (§F0 Categorization trust)
- `docs/plans/2026-10-03-brand-detection-and-logos.md`
