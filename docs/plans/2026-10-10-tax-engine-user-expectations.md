# Tax engine vs user expectations — research and plan (2026-10-10)

Question: how well does the tax part of Stoic Budget (the VAT engine `modules/tax`, the return draft `modules/income-tax`,
the adjacent crypto/metals/invoices) match what people who use other finance apps expect,
and what should be improved.

## 0. The verdict in two paragraphs

**The core is done better than at most competitors on the two things competitors get criticised for hardest:**
(1) traceability — every line of the draft expands into a list of transactions, there is a completeness score, only
user-confirmed mappings, a disclaimer; (2) currency conversion at the rate of the transaction date + tax
FX rules (NBP for PL, Banca d'Italia for IT) — exactly what Ghostfolio and Firefly III are criticised for. On top of that,
self-hosted with no subscription hits the 2nd and 5th strongest reasons for leaving (pricing traps and loss of access to one's own data).

**But what people ask for most often is either missing here or hidden inside the business profile:** a "pack for
the tax office" (transactions + all receipts/documents for the year in one archive), a "deductible" mark + a tax year report,
"set aside X % for taxes". Nobody on social media asks an app to *calculate the tax* — they ask it to prepare
verifiable figures and documents for themselves or their accountant. In addition, the code has 4 correctness defects
that undermine the main advantage (trust in the figures) — fix those first (§5).

## 1. Method and how far to trust it

| Source | What came out | Limitations |
|---|---|---|
| Code | Inventory of `modules/tax`, `modules/income-tax`, crypto/metals/invoices/receipts, navigation; key defects re-checked by hand | — |
| Reddit | Arctic Shift returned Cloudflare 522 all day (their GitHub #77/#78). Workaround via Wayback CDX: ~44 r/MonarchMoney threads, ~44 r/ynab, 17 r/selfhosted (bodies + comments); r/QuickBooks, r/Bookkeeping — titles only, for counting | **No data** on r/Finanzen, r/germany, r/Selbststaendig, Spanish, Polish, r/tax, r/CryptoTax, r/actualbudget, r/FireflyIII, r/personalfinance. Upvotes are as of the snapshot date (a lower bound) |
| HN | 7 threads in full + ~40 searches | Almost nothing on EU tax apps |
| GitHub | 13 issues: actualbudget/actual, firefly-iii, ghostfolio, ezbookkeeping, sure | — |
| Reviews | Trustpilot/ratings for 23 products (Accountable, Kontist, sevDesk, Lexware Office, Norman, Finom, Holded, Quipu, Declarando, TaxDown, inFakt, ifirma, wFirma, Taxfix, WISO, ELSTER, QB Solopreneur, Keeper, Found, Hurdlr, Koinly, Blockpit, CoinTracking), test.de, forums | The "6 of 16" counts are from the last 15–25 negative reviews, by hand. Quotes come through WebFetch retellings — re-check before quoting publicly. Capterra/G2/App Store/Monarch help — 403/429 |

The agents' raw reports (with all the links) were in the session scratchpad: `tax-research-reddit.md`,
`tax-research-reviews.md`, scripts in `tax/` (`fetch.py` can be rerun as is once Arctic Shift comes back).

## 2. What people expect and complain about (by strength of evidence)

1. **Receipts/documents attached to transactions, and exporting them for the tax office.** The strongest signal.
   actual#530 (206 👍, top of all tax issues): “tax receipts, invoices… download .zip of all attachments related
   to tax tagged transactions for period”; duplicates #3628, #8575 (“tax-support package”). Monarch 1gtjiga — “seems odd
   that we can't export these files”. YNAB 18xkte2 — no receipt photos = “essential feature”. Monarch has already shipped receipt
   scanning (Dec. 2025) — scanning itself is no longer a differentiator, the differentiator is the chain receipt ↔ mark ↔ export.
2. **Wrong tax figures kill trust; "where does this number come from" traceability is needed.** Koinly 6/16 negative
   (“$25K profit vs actual ~$6K”), TaxDown 6/13 (letters from AEAT), sevDesk ~9/20 (VAT in the wrong place, “no correction
   mechanism”, DATEV errors), WISO calculated a refund of €391, €52 arrived; Stiftung Warentest 2026 failed two
   programs for calculation errors (accuracy = 45 % of the score).
3. **A "deductible" mark + a report/export for the tax year.** Monarch 1isqqu5 — people cobble together groups like
   “Health (Tax Deductible)”, “Charity (Tax Exempt)”; actual#1898 Flags (15 👍); firefly#10963 — the maintainer:
   “do this in excel”. A tax year that does not start in January: actual#2743 (India, 11 👍), #3222 (UK 6 April, AU 1 July).
   CSV export #3272 and PDF #2047 — 20 👍 each.
4. **Pricing traps and forced migrations are the main reason for leaving after errors.** Taxfix ~14/20, Blockpit
   ~9/20 (+136 % in a year), sevDesk “Abofalle”, inFakt “400 % podwyżki”, QB Self-Employed → Solopreneur
   (26 threads, rules and quarterly estimates did not carry over).
5. **Losing access to one's own tax records.** Quipu blocks you when you request cancellation, Declarando does not hand over
   invoice PDFs, ELSTER deletes an account with an expired certificate, Accointing was shut down (Jan. 2024), at Kontist
   the bookkeeping went away with the closed account.
6. **"Set aside a % for taxes" and quarterly prepayments.** YNAB 1jbe13f (32 comments: “30 %… just in case”, “I do
   40 %”, “saved $8700… only owed $4267”), Monarch 1ae4q7k (“quarterly budgeting would be a lifesaver”),
   firefly#1992 — the maintainer: “tricky fit”. A flagship of Kontist and Found, but with few reviews; Kontist is criticised for
   an inaccurate reserve — **any number labelled "tax" is read as the app's commitment**.
7. **The hand-over to the accountant often breaks.** sevDesk: DATEV export with “immense Fehler”, a user sued and
   won; Steuerprüfer access broken for 3+ months. Accountable: entries go missing in DATEV. Lexware silently
   removed SKR03 (Aug. 2026). A working DATEV is explicitly praised.
8. **Filing straight into ELSTER / AEAT / e-PIT is the strongest praise in DE.** “Kein Steuerberater mehr benötigt”
   (Accountable), direct UStVA at Lexware is praised; Taxfix is marked down for lacking VAT.
9. **Trust and liability: "the app prepares, the human decides".** HN 50004396 (Oct. 2026): “A CPA's
   mistake costs you less than your own LLM's mistake”; people use an LLM to *double-check* their accountant, not
   to file. Accountable's guarantee (€500 / up to €10k) is a selling point; in PL the negativity is the argument over "who
   pays the fine" (inFakt, 28,500 zł).
10. **Multi-currency: the rate of the transaction date + manually locking a rate.** ghostfolio#2449 (10 👍, “next to useless…
    keep the rate locked”), firefly#12455 (converts at now()). Monarch: an overstated return because of PayPal
    conversion + duplicates.
11. **Investments/crypto: the hardest part, distrust of the tools.** Koinly treats German sales after
    a year of holding as taxable; Blockpit — staking gross, duplicates after migration; Ghostfolio has kept a tax
    backlog since Sept. 2026 (#7946, #7897: FIFO/average, lots, withholding, annual report).
12. **Weak signals:** mileage (QB “never worked properly”), home office (“can't be automated”),
    splitting sales tax by line item (ynab 1i0r69w: “No. Sales tax is part of the purchase cost”, 50↑ — only
    a business that can reclaim VAT needs it).

**What people are comfortable doing in an app:** tagging and totalling deductions, setting aside a percentage, storing receipts, sending
the accountant a CSV for the year. **What they leave to the accountant:** the return/EÜR itself, business structure, OSS/multiple countries,
payroll. The baseline for private individuals: in PL e-PIT processed 14.8 million returns for 2025 (5.9 million
auto-accepted), in ES AEAT provides a free pre-filled draft → a personal return is valuable only where
pre-filling does not reach: business, foreign income, crypto, investments.

## 3. Map: expectation → what we have

| # | Expectation | What we have | Status |
|---|---|---|---|
| 1 | Receipts on transactions + yearly archive | Receipts/documents exist, attaching exists; **no "pack" export** (neither ZIP nor by mark/period) | ❌ main gap |
| 2 | Traceability of figures | Draft line → list of transactions (`DraftStep.tsx:141-157, 250-264`), completeness score, only confirmed mappings | ✅ a strength |
| 2 | Fixing mistakes | Changing category/amount **does not recalculate VAT** (the only `resolve` is on create/split, `transactions.service.ts:685`) | ⚠️ defect |
| 3 | "Deductible" mark + annual report | No flag; the return is `businessOnly` only (`navigation-config.ts:131-137`), a Home profile effectively has no tax part | ❌ |
| 3 | Tax year not starting in January | Calendar year only | ❌ (not critical for our countries except GB) |
| 3 | CSV export | VAT return and EÜR — PDF/XLSX only | ⚠️ |
| 4–5 | No traps, your data forever | Self-hosted, backups, no subscription | ✅ needs to be *shown* in the UI/README |
| 6 | Tax reserve / prepayments | None; set-aside exists only for subscriptions and goals; forecast sees tax only as past spending | ❌ |
| 6 | Deadlines and reminders | `filingPeriod` is seeded for 31 countries, **used nowhere**; `filing-info` — 2025 only | ⚠️ |
| 7 | Export for a Steuerberater (DATEV/SKR03), accountant role | None; roles are owner/admin/member/viewer | ❌ |
| 8 | Filing to ELSTER/AEAT/e-PIT | None (only the text "file via …") | ❌ deliberate |
| 9 | "I prepare, I don't file", disclaimer | Versioned disclaimer, finalize = snapshot | ✅ |
| 9 | Locked data does not change | `taxLocked` blocks editing, **but not deletion** (`transactions.service.ts:903`; the lock is checked only at `:225` and `:550`) | ⚠️ defect |
| 10 | Rate of the transaction date, manual rate | Rate of its own day + manual workspace rate + tax FX rules | ✅ better than the market |
| 11 | Crypto/metals in taxes | FIFO per owner, `taxFreeFrom` for DE metals — **do not reach the return** (no Anlage SO); the frontend calls `/crypto/gains`, not `/by-owner` | ⚠️ |
| — | Reverse charge / OSS | The logic exists but is **unreachable**: nobody writes `counterpartyCountry`/`VatId`, `isReverseCharge` is hard-coded `false` (`jurisdiction-adoption.service.ts:108`), the DTO has no field. No OSS | ⚠️ dead code |
| — | Kleinunternehmer / not a VAT payer | No switch: choosing a country (including in Home onboarding) turns on the standard rate for all categorised expenses | ⚠️ defect |
| — | EÜR accounts for VAT | No Vorsteuer / USt-Zahllast lines, amounts are taken gross, the engine's `taxAmount` is not used | ⚠️ wrong EÜR for regelbesteuerte DE |
| 12 | Mileage, home office | Home office (DE) exists; no mileage | ✅ / not needed |

## 4. Where we really are ahead of the market (keep and show it)

- **Traceability**: line → transactions, completeness score with reasons. A direct answer to topic #2 —
  what sevDesk (“no correction mechanism”), Koinly and WISO lack.
- **FX by date + tax FX rules + `getRateOrNull`** (we do not silently substitute 1). Ghostfolio/Firefly
  lose here.
- **Only confirmed mappings, disclaimer, finalize without filing** — the right position on liability
  (topic #9), and legally more careful than "AI will file for you".
- **Self-hosted + backups** against topics #4–5. Right now this is not said anywhere in the tax section.
- **The niche among self-hosted apps is empty**: Firefly III refuses tax features, Actual does not do them, Ghostfolio
  has only just started and only for investments.

## 5. Plan

### T0 — correctness (defects, no new features)

1. **The lock of a filed return blocks deletion**: `remove()` + bulk deletes/trash/deleting a whole
   statement/merge, if they touch `taxLocked` transactions → 409 explaining "reopen return first".
   Check: e2e “filed → delete → 409”.
2. **VAT recalculation on a change of category/amount/date/currency** on unlocked transactions (the same
   `TaxAssignmentService.resolve`). A rate set explicitly by the user (`taxSource = manual`) is not touched.
   Check: unit + e2e "changed category → different rate".
3. **VAT payer status** on the workspace: `registered | small_business (Kleinunternehmer/exempt) |
   not_applicable`. A Home profile defaults to `not_applicable` → the engine does not charge input VAT on household
   expenses. DE `small_business` already exists as a checkbox in the income-tax profile — reuse it instead of creating a second one.
   Needs a migration (db-approved).
4. **Reverse charge — decide**: either make it reachable (counterparty country/VAT ID on the payee — we already have
   a payees entity — + `isReverseCharge` in the rate DTO), or hide the code and the wording in invoices. The hanging
   half-logic is a risk of a wrong return. Recommendation: through payees, it costs little.
5. **EÜR + VAT for regelbesteuerte DE**: add the lines “vereinnahmte USt” / “gezahlte Vorsteuer” /
   “USt-Zahllast an FA” from the engine's `taxAmount` (Zeilen numbers — only after verification, as before).
6. **Gating**: Home hides the return only in navigation; the "Tax return" tab in reports and the tax
   settings are visible to everyone. Make it consistent (either everything visible by the VAT status from item 3, or everything behind the profile).

### T1 — the most frequent request, cheap

7. **"Tax pack" for a period** (answer to actual#530, 206 👍): ZIP = CSV of transactions (with category,
   return line, VAT rate/amount, exchange rate) + PDF summary + all attached receipts/documents,
   named `YYYY-MM-DD_counterparty_amount`. Filters: period, "marked only", "return lines only".
   Available **for the Home profile too**. CSV export of the VAT return and EÜR goes here as well.
8. **A "tax relevant" mark** on a category (inherited by the transaction, overridable on the transaction) +
   an annual report of marked items for the Home profile (medical, donations, Handwerkerleistungen etc. —
   no line numbers, just amounts and documents). This gives a private user tax value without
   pretending to be a return.
9. **Show "the data is yours"** in the tax section: one line + a link to backup/export.

### T2 — reserve and deadlines

10. **Tax reserve**: VAT — the exact number from the engine (collected minus paid for the current period — here
    we have an advantage, it is not an estimate); income tax — a % of incoming business income, the percentage set
    by the user (a hint from the draft's estimate where there is one). Subtracted in safe-to-spend/forecast.
    The label is "set aside by your rule", not "you owe" (topic #6: Kontist answers for its own figures).
11. **Deadlines**: put the seeded `filingPeriod` to use (month/quarter presets, a reminder N days ahead through
    the existing notifications, idempotent); extend `filing-info` to 2026 (needs verification, as in
    previous passes — 2–3 countries per run).
12. **DE 2025 tariff** for the EÜR estimate (currently 2026 only → no estimate for 2025). Only with verified
    parameters.

### T3 — large, need decisions

13. **Export for a Steuerberater**: DATEV format (Buchungsstapel CSV) with SKR03/SKR04 + a read-only
    "accountant" role with export rights. This is where competitors lose trust → do it only with golden tests on
    the format, otherwise don't.
14. **Anlage SO** from disposals (crypto per owner + metals) — the prerequisites are already done (see memory
    precious-metals). **Note**: according to the agent's data, a BMF draft (early Sept. 2026) — crypto bought from
    01.01.2027 is taxed at 25 % with no one-year period; a cabinet decision was expected on 14.10.2026, it is not law.
    Do not hard-code a holding period for crypto in a rule that ignores the purchase date. Re-check before starting.
15. **Filing the UStVA through ELSTER (ERiC)** — the strongest praise in DE, but ERiC certification, liability and
    version support. Recommendation: not now; T0–T2 and the accountant pack first.

### What not to do (the signal is weak or against us)

- "AI will calculate/file your tax" — people want verifiable figures, and they criticise AI-only support and AI categorisation without a
  manual override.
- Personal PL/ES returns for employees — the government pre-fill is free and better.
- Splitting VAT by receipt line item for private individuals, a mileage log — weak demand.

## 6. Open questions for Symon

1. VAT payer status (T0.3): "not applicable" by default for Home — do you agree? It changes the behaviour of
   existing Home workspaces with a chosen country (input VAT is currently computed for them).
2. Reverse charge: finish it through payees or remove it until there is demand?
3. The tax part for the Home profile: do we build "mark + pack + annual report" (T1.7–8), or does Home stay
   with no taxes at all?
4. DATEV/SKR (T3.13) — are there real freelancer users in DE who would make this worth doing?
5. Repeat the Reddit pass over r/Finanzen, r/Selbststaendig, Spanish and Polish subs and r/CryptoTax once
   Arctic Shift is back — for the EU we currently have only reviews, no forum voice.

## 7. Done 2026-10-10 (T0 + T1 + reserve), not committed

Symon's decisions: Home → "not a VAT payer"; reverse charge finished through counterparties; scope T0 + T1 + reserve.

**Found along the way (worse than in §3):** `TaxReturnsService.computeTotals` and `TaxThresholdService` filtered on
`taxAmount: Not(null)` — TypeORM turns that into `tax_amount != NULL`, which matches no row at all.
The VAT return was always empty, filing locked nothing, the registration threshold was always 0, and the daily
cron found not a single workspace (`taxJurisdictionId: Not(null)`). Mock-based unit tests did not see it;
now it is `Not(IsNull())`, the unit tests check the shape of the where, the e2e checks a live database. Also the return converted
through `getRate` (silently 1 when there is no rate) → `getRateOrNull`, rows without a rate go into `missingRates`, filing with them
is rejected (`TAX_RETURN_MISSING_RATES`).

T0:
- Migration `1787100000000-AddVatStatusAndTaxRelevance` (**needs the db-approved label**): `workspaces.vat_status`
  (Home → not_registered, DE Kleinunternehmer from the profile → small_business, the rest registered; non-payers
  get VAT cleared on unlocked rows), `categories.tax_relevant`, `transactions.tax_relevant` (NULL = same as the
  category), `payees.country_code` / `vat_id`.
- `TaxAssignmentService.resolve`: non-payer → nothing is charged (not even a manual rate); country/VAT ID
  are taken from the transaction, otherwise from the counterparty (by payeeId or by descriptor key). `reassess(scope)` —
  recalculation of unlocked rows, writes only the ones that changed.
- `TransactionTaxSubscriber` (beforeUpdate on save()): a change of category/amount/date/type/counterparty →
  recalculation. Paths through `update()` call `reassess` themselves: changing a row's counterparty, a scan category from a receipt,
  converting a custom table into a statement (before, such rows got no VAT at all).
- Lock of a filed return: deleting a row, trash/deleting a statement, replace reprocessing, repeated
  table conversion, unsplit → 409 `TAX_LOCKED`; merge reprocessing leaves locked rows alone.
- Reverse charge: `isReverseCharge` in the rate DTO; when an EU country is chosen, a twin `<CODE>_RC` appears next to the standard rate
  (for EU B2B invoices). Trap: `manager.save(plainObject)` writes `id`
  back into the object — copy the object before reusing it, otherwise the twin overwrote the standard rate.
- `PUT /tax/settings/vat-status`, `POST /tax/settings/reassess`; profile → home sets not_registered.
- EÜR: for a VAT payer the lines are net, VAT goes into `vat_received` / the new `input_vat_paid`,
  `vat_paid_to_office`, `vat_refunded` (line numbers NULL — not verified). `RulePack.vatLines`.
  For PL/ES VAT simply does not land in income/expense.
- CSV export of the VAT return and of the income tax return draft.

T1 + reserve:
- `GET /tax/year-report?year=` and `GET /tax/pack?from&to&scope=relevant|all` (module `tax-pack`): ZIP =
  transactions.csv + summary.csv + README + documents/ (attachments, receipt files, scans) + statements/
  (PDF statements covering many rows). Other users' private rows are not included.
- Reserve: `GET/PUT /tax/settings/reserve`, `GET /tax/settings/reserve/amount` = VAT for the year (net) +
  % of earnings − the year's tax payments (a category, "Taxes" by default). Subtracted from safe-to-spend
  (`ForecastResponse.taxReserve`).
- UI: a "VAT status" section in workspace settings (status, recalculation, reserve); a "Tax year" tab in
  reports for all profiles (reserve, choosing relevant categories, excluding a row, downloading the pack); the
  VAT return tab for payers only; CSV buttons; "Country / VAT ID" fields on counterparties; "Set aside for
  tax" in the forecast.

Tests: backend unit (tax 169, affected modules 900+), e2e `tax-engine-expectations` (16) + neighbouring suites
(tax-jurisdiction, payees, income-tax, transactions, statements, workspaces, forecast, receipts — green on
a clean database `finflow_e2e_tax`), frontend vitest for the new components.

Found by a live run: a payment to the Finanzamt (category "Taxes") got 19 % "input VAT". Now the tax
payment category (reserve setting, "Taxes" by default, with subcategories) is not taxed; changing that
category recalculates the rows. Live run (a throwaway account on dev, Playwright): VAT status, reserve
€1,741 = 741 VAT + 1,500 (30 % of 5,000 net) − 500 paid, ZIP with a receipt named
`documents/2026-03-10_Acme Sp. z o.o._119_EUR.png`, CSV of the VAT return, reverse charge through the counterparty's
VAT ID (tax 0, notional 22.61), "Set aside for tax" in the forecast, Home → the VAT tab is gone, 390px
with no horizontal scroll.

Not done: OSS/IOSS, EÜR line numbers for the new lines, the registration threshold still goes through `getRate`
(silently 1 without a rate), DATEV/accountant role/ELSTER (T3), filing deadlines and reminders (T2).

### Block 1 after review (2026-10-10, not committed)

- The lock of a filed return now also holds the category and whether a row "counts": changing the counterparty does not change the category
  of a locked row, category sync from a receipt skips such rows, attaching a receipt to a bank
  row and re-confirming a scan are refused (409), automatic duplicate marking skips them,
  manual duplicate merge is refused, deleting a category with locked rows is a 409 (`ON DELETE SET NULL`
  would otherwise wipe it). Along the way the merge now takes the master by the first id, as the API promises (before — database order).
- Registration threshold: `getRateOrNull` + `missingRateCurrencies`; turnover is counted over all categorised
  income (net if VAT was charged, otherwise the full amount) without salary/loans/transfers/tax refunds.
  **The regression this fixed:** after VAT status was introduced, non-payers are charged no VAT, and the old count
  (only rows with `taxNetAmount`) gave them a permanent 0 — exactly the people the threshold exists for. Threshold and alerts
  are now only for a non-payer business (`null` for a payer and for Home); the indicator moved to the
  "Tax year" tab (`TaxThresholdCard`), the notification link leads there.
- Migration `1787110000000-AddReverseChargeTwinRates` (**db-approved**): RC twins of the standard rates for
  already existing EU workspaces (only adds rows; down removes the unused ones).
- Counters without number agreement: strings of the form "Label: {{count}}" (counterparties, VAT status, reserve, errors
  TAX_LOCKED / TAX_RETURN_MISSING_RATES), 35 locales.
- Verified: unit 829, e2e 120 (incl. `tax-engine-expectations` 20/20, a mutation check of the counterparty
  guard), a live run of the threshold.

### Deadlines and reminders (2026-10-10, not committed)

Research: 3 agents over country groups + a tariff check; raw JSON with sources and "unsure" notes —
`docs/plans/tax-deadlines-2026-10-10/`. Rule: only what is confirmed by an official source goes into the code.

- `modules/tax/vat-deadlines.ts`: periodic VAT return deadlines for 26 countries (`VAT_DEADLINE_RULES`,
  each with its source). Model: N months after the period + day / last day / last business day /
  +N days, per-month exceptions (ES Q4, IT July/Q2, PT June, SE June/November, DK June, RO November),
  weekend shifting only where it is law. **Not included:** FR (the CA3 day is individual; CA12 is abolished from
  2027), IE (2/4/6-month periods), LU ("before the 15th" is unclear), SI (the 20th for intra-EU, otherwise the last
  business day). Where the shift is not confirmed (BE, NL, CY) there is no shift: the reminder comes earlier, not later.
  **HR from 2026 is the last day of the following month (NN 151/2025), not the 20th.**
- Filing frequency and extension (DE Dauerfristverlängerung) — a workspace setting (`/tax/settings/vat-filing`,
  no migration, `workspace_service_settings`); the VAT tab shows the nearest deadlines and month presets.
- Module `tax-reminders`: `GET /tax/deadlines`, cron at 07:00 — VAT 7 and 1 days ahead and on the day after a
  miss; income tax return 30/7/1 days ahead (business profile only). Each reminder once
  (keys in `workspace_service_settings.tax_reminders`). Notifications `tax.deadline.upcoming|overdue`, texts
  in 35 languages, links: VAT → VAT tab, income → /tax-declaration.
- Income tax return for 2026 (`filing-info.ts`): 24 countries, built from the 2025 entries (portal, forms
  by type); the retention period shifts by a year only where it is given in years. Not included: ES/FR/BE (the 2027
  calendar is not published), LU (two official sources disagree), GB (the tax year is not the calendar year).
- § 32a EStG 2025 tariff (BGBl. 2024 I Nr. 449, checked against BMF UPTAB25) → tax estimate for EÜR 2025.
- Limitations: public holidays are not considered (weekends only); "filed" = filed/finalised in
  Stoic Budget — a return filed outside the app will not stop the reminders until the period drops out of the window.

### DATEV and the "accountant" role (2026-10-10, not committed)

Research: the EXTF Buchungsstapel format (developer.datev.de, the official sample, the DATEV checking program,
the 2026 tax key table) and SKR 03/04 accounts from the DATEV PDFs “Gültig für 2026” — `docs/plans/datev-2026-10-10/`.

- Module `datev`: `GET/PUT /tax/datev/settings` (chart of accounts, Beraternummer, Mandantennummer, bank account,
  category → account; `workspace_service_settings.datev`, no migration), `GET /tax/datev/mapping?year=` (suggestions
  from 64 verified accounts), `GET /tax/datev/preview|export?from&to`. File: Windows-1252, CRLF, header
  EXTF 700/21/Buchungsstapel/13 (31 fields), 125 columns as in the DATEV sample, not festgeschrieben (0).
- Posting: Konto = bank (1200/1800), Gegenkonto = the category's account, S for money in / H for money out.
  2026 tax keys: 401/402 Vorsteuer, 101/102 USt, 506/507 reverse charge (EU services); on
  automatic accounts (AV/AM: 8400, 3400…) there is no key, and a rate mismatch goes into "issues".
  Not a VAT payer → no keys. Only confirmed mappings are exported; foreign currency and
  rows without a category/account are in the preview report. One file stays within a calendar year.
- Role `accountant`: reads everything + `REPORT_EXPORT`, changes nothing (authz table, tests). The tax
  pack now requires `REPORT_EXPORT` (a viewer sees but cannot take the files away).
- UI: a "DATEV export" card on the "Tax year" tab (DE/AT business only), the role in members, 35 languages.
- Not verified/not done: running the official DATEV checking program (WinForms, does not run on Linux) —
  the file is checked in tests against its XML field description and the portal's regexes; foreign currency (the Kurs/Basis-
  Umsatz fields), Beleglink, separate bank accounts per wallet, a financial year not starting in January.

Found by a live run, not fixed: interest categories ("Interest income", "Interest") get the default VAT
rate (19 %), although interest is VAT-exempt — for a payer this overstates VAT/deduction in the
return. Cured by a tax rule on these categories (0 %/exempt) when a jurisdiction is chosen.

### Finishing touches (2026-10-11, not committed)

- VAT is not charged by default on system categories outside VAT: interest (Interest income / Interest),
  salary and payments to employees (Payroll / Benefits and compensation), insurance (except in the UAE, where general
  insurance is taxable). A user's category rule still takes precedence. Migration
  `1787120000000-ClearVatOnExemptSystemCategories` (**db-approved**) removes such VAT from unlocked rows,
  if it came by default (not a rule and not a manual rate).
- DATEV: foreign-currency rows are converted to euros at the rate of their day (with no rate they go into the "not
  included" report), the original amount goes into Buchungstext; the Kurs/Basis-Umsatz fields are not used (their semantics are
  not confirmed). A DATEV bank account per statement account number (IBAN), otherwise the main one.
- Deadlines: "Filed outside Stoic Budget" (`PUT /tax/deadlines/filed-elsewhere`) — stops reminders and the banner, locks
  nothing.
- EÜR 2025: confirmed against the BMF form and entered lines 18/141, 57/185, 58/186, 60/183, 62 (164/174),
  63 (165/175) — no empty numbers left except the "not part of the form" line.

Deliberately not done: holidays in deadline shifting (needs verified calendars), Beleglink (works only
inside DATEV DMS), a non-January financial year in DATEV (DATEV does not document the year of the date), FR/IE/LU/SI deadlines,
the ES/FR/BE/LU 2027 calendar, running the official DATEV checking program (Windows only).

### Reference data updates itself (2026-10-11, not committed)

The question "will the country data have to be updated every year". Three things were done.

**1. Income tax return deadlines are rules, not dates** (`income-tax/filing-info.ts`, `STATUTORY_RULES`):
- 24 countries are computed from the statutory rule from tax year 2026: "31 July of the following year", "the last day of February a year later" and the like.
- The published 2025 dates stay as they were. If there is an entry with dates for a year, it takes precedence over the rule.
- Shifting from weekends and holidays is applied only where research confirmed it specifically for the income tax return: DE, CZ, HR, IT, SE, LT. The opening of filing is shifted in EE and GR. Other countries get the date from the law: at worst a day or two earlier, but never later.
- A test checks the rules against 24 dates worked out by hand for 2026, and all of them match. A higher_rate_income deadline was added for LV.
- An old bug is fixed: when carrying over to 2026, `following()` dragged the 2025 dates along for employees (IT 730, DK, FI). Now such cases get `deadlines: []`, and the interface says "deadline not verified".
- `FilingInfo` got the fields `basis` (`published` or `statute`) and `checkedAt`. The card shows where the dates come from and when they were checked.
- ES, FR, BE, LU and GB remain without a rule: their calendar is set each year by a separate order.

**2. External reference data** (`modules/reference-data/`, table `reference_data`, migration `1787130000000`):
- **Holidays — OpenHolidays.** This is open data, not a government source. Only nationwide holidays are taken. 23 countries are covered; CY, DK, FI, GR, GB, AE and KZ are not, for them only weekends are skipped. A missing year is fetched on the first request, a weekly cron re-reads the current year and the next two. After a failure the request is retried no sooner than an hour later. Holidays are used in VAT deadlines (forward shift and lastBusinessDay) and in income tax return deadlines.
- **EU VAT rates — TEDB.** This is the European Commission's SOAP service, it needs a SOAPAction header, and Greece is called EL there. The query covers the period from "two years ago" to "a year ahead", so announced changes are visible in advance. Regional rates are dropped: category REGION and standard rates with the comment "VAT - <territory>", for example the Canary Islands.
  - `OfficialVatRatesService` compares the workspace's rates with the official ones and finds three kinds of discrepancy: `standard_changed`, `reduced_missing`, `reduced_unlisted`.
  - "Apply" for a standard rate creates a new version from the date of the change (`TaxRatesService.startNewVersion`), including the RC twin, and recalculates unfiled rows from that date. For a missed reduced rate "Apply" adds it. A discrepancy can be hidden and brought back.
  - A weekly cron checks the rates and sends a `tax.rates.official_changed` notification once (texts in 35 languages).
  - **A real finding on the first reconciliation:** Austria has had a 4.9% rate on food since 01.07.2026, and we did not have it. The other differences across all 27 countries turned out to be regional or narrow: GR 4%, IE 4.8% is not in TEDB, MT 12% is marked there as parking.
- **VIES.** A number is checked when a country or VAT ID is saved on a counterparty, and on the "Check again" button. The status is stored in `payees.vat_id_status` (`valid`, `invalid` or null), along with the name from the register and the time of the check.
  - Reverse charge is not applied if VIES answered "invalid". If the register did not answer (Germany is often unavailable), the number is accepted as is.
  - Every day at 06:00 a cron asks again about numbers that got no answer. If the status changes, the rows are recalculated.
- The network is swapped out through the `REFERENCE_FETCH` provider. In e2e there is no network by default: `referenceFetch.handler` in `e2e-app.ts`. The `REFERENCE_DATA_OFFLINE=true` flag turns off external requests on the instance entirely.

**3. Data freshness:** `basis` and `checkedAt` exist in `FilingInfo` and `TaxDeadline`. Under the VAT deadline banners there is a note saying by which version of the law, and as of what date, the deadlines were computed.

Not done (item 4 of the plan): a yearly re-check by a scheduled agent that opens a PR. Needs a decision on where to run it.

**Austria 4.9% (2026-10-11, not committed):**
- The rate `AT_REDUCED_4_9` (from 01.07.2026) was added to the built-in rate list.
- Migration `1787140000000-AddAustrianFoodRate` adds it to the reference table and to existing Austrian workspaces that do not have it yet. It is the same code the "Apply" button uses, so there will be no duplicates. `db-approved` is required: there are now five such migrations.
