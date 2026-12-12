# Tax engine with jurisdictions (option C)

Branch: `feat/tax-engine` (worktree `/home/symonb/Projects/lumio-tax-engine`, from main @ 7fbd2021)

## Goal

A workspace picks a tax jurisdiction → the system itself applies the rate to every
transaction, calculates the tax amount, produces the return for a period and watches the
registration threshold.

## What is already in the code (not rebuilding it)

| Exists | File |
|---|---|
| `tax_rates` — per-workspace, `rate`, `isDefault`, `isEnabled` | `backend/src/entities/tax-rate.entity.ts` |
| CRUD + permissions (`CATEGORY_*`) | `backend/src/modules/tax-rates/tax-rates.controller.ts` |
| `Transaction.taxRateId` (FK) + `Transaction.taxDetected` | `backend/src/entities/transaction.entity.ts:98-135` |
| Rate resolution for a manual expense (explicit → `isDefault`) | `backend/src/modules/statements/statements.service.ts:361-384` |
| Seeding on workspace creation | `backend/src/modules/workspaces/workspaces.service.ts:101,792` |
| `Receipt.taxAmount` from the parser | `backend/src/modules/receipts/services/receipt-processor.service.ts:95` |
| Historical exchange rate `getRate(from,to,date)` | `backend/src/modules/exchange-rates/exchange-rates.service.ts:31` |
| Rate picker UI | `frontend/app/(main)/statements/components/CreateExpenseDrawer.tsx:1066` |

**What is missing:** jurisdictions, rate history, rules, tax amount calculation (the rate
is stored and applied nowhere), returns, the threshold.

## Three decisions that determine everything else

### 1. Gross vs net

A bank statement gives **gross** (tax inside the amount). So does a receipt. Manual entry
can be either. Hence the rate has an `is_inclusive` flag:

```
inclusive:  tax = gross × rate / (100 + rate);  net = gross − tax
exclusive:  tax = net × rate / 100;             gross = net + tax
```

### 2. The rounding invariant

`net + tax === gross` must hold **after** rounding. The only way:
round one value and derive the other by subtraction. Never round both independently
— at 12% and an amount of 100.00 this gives a one-cent discrepancy that accumulates across the return.

The project has **no** decimal library and no money utility (`backend/src/common/utils` has
nothing for this), amounts are `decimal(15,2)` in the DB and `number` in JS. Float is
unacceptable for taxes. Phase 3 introduces `backend/src/common/utils/money.util.ts` on integer minor
units (cents as `number`, safe up to 2^53). No new dependency is needed.

### 3. Tax is stored, not computed on the fly

In option A I proposed computing it. For a compliance engine it is the opposite: the tax
amount is fixed at the moment of posting. A retroactive rate change **must not**
rewrite an already filed return. So `transactions.tax_amount` is a stored
column, and `tax_rate_id` points to a **specific version** of the rate.

---

## Data model

### Reference tables (global, not workspace-scoped)

An exception to the isolation rule in `.claude/rules/security.md` — this is reference data, read
by everyone, written only by migration. State this exception explicitly in the rule.

**`tax_jurisdictions`**

| Column | Type | Meaning |
|---|---|---|
| `id` | uuid PK | |
| `code` | varchar(2) UNIQUE | ISO-3166 alpha-2 (`KZ`, `DE`) |
| `name` | varchar(120) | |
| `tax_name` | varchar(40) | “НДС” (Russian for VAT), "USt", "VAT" — for the UI |
| `currency` | varchar(3) | return currency |
| `scheme` | enum | `vat` \| `gst` \| `sales_tax` \| `none` |
| `is_eu` | bool | needed for reverse charge |
| `registration_threshold` | decimal(15,2) null | |
| `threshold_period` | enum null | `calendar_year` \| `rolling_12m` |
| `filing_period` | enum | `monthly` \| `quarterly` \| `annual` |

**`tax_jurisdiction_rates`** — reference rates with history

`id`, `jurisdiction_id` FK, `code` varchar(40) (`KZ_STANDARD`), `name`, `rate` decimal(5,2),
`kind` enum (`standard`\|`reduced`\|`zero`\|`exempt`), `valid_from` date, `valid_to` date null.

Sample rows: `KZ_STANDARD` 12% from `1900-01-01` to `2025-12-31`, and 16% from `2026-01-01`.
This is exactly why history is needed — otherwise the 2025 return would be recalculated at the 2026 rate.

### Workspace-scoped

**`workspaces`** — one column: `tax_jurisdiction_id` uuid null FK.

Not `varchar(2)` — an FK gives integrity and removes the join on a string.

**`tax_rates`** (existing, extending):

| Add | Why |
|---|---|
| `jurisdiction_id` uuid null FK | where the rate came from |
| `code` varchar(40) null | **stable identifier across versions** |
| `kind` enum default `standard` | |
| `valid_from` date default `1900-01-01` | |
| `valid_to` date null | |
| `is_inclusive` bool default `true` | gross/net |
| `is_reverse_charge` bool default `false` | |

Uniqueness: `UNIQUE (workspace_id, code, valid_from) WHERE code IS NOT NULL` —
a partial index, so that manual rates without `code` do not break.

`is_default` stays, but is resolved **as of a date**: `is_default = true AND valid_from <= :date
AND (valid_to IS NULL OR valid_to >= :date)`. The existing "reset the other
is_default" check in `tax-rates.service.ts:38` has to account for overlapping periods rather than just
zeroing everything.

**`tax_rules`** — category → rate

`id`, `workspace_id`, `category_id` uuid null FK, `tax_rate_code` varchar(40),
`priority` int default 0, `direction` enum (`expense`\|`income`\|`both`),
`counterparty_type` enum (`b2b`\|`b2c`\|`any`), `counterparty_country` varchar(2) null,
`is_enabled` bool.

Resolution: take all enabled rules of the workspace, filter by match, take
`ORDER BY priority DESC, category_id NULLS LAST` — the first one. A rule without `category_id` =
fallback for everything.

**`transactions`** — add:

`tax_amount` decimal(15,2) null, `tax_net_amount` decimal(15,2) null,
`tax_source` enum (`manual`\|`rule`\|`default`\|`parsed`) null,
`tax_rule_id` uuid null FK (provenance — why this rate was chosen),
`tax_reverse_charge` bool default false,
`tax_locked` bool default false (the transaction is part of a filed return).

**`tax_returns`** — the return

`id`, `workspace_id`, `jurisdiction_id`, `period_start` date, `period_end` date,
`status` enum (`draft`\|`filed`\|`locked`), `output_tax`/`input_tax`/`net_payable` decimal(15,2),
`currency` varchar(3), `filed_at` timestamptz null, `snapshot` jsonb null,
`created_at`/`updated_at`.

`UNIQUE (workspace_id, jurisdiction_id, period_start, period_end)`.

`snapshot` — a line-by-line export as of the moment of filing. Without it "the return of 3 March"
would show different figures six months later, and that is an audit failure.

---

## Module structure

Rename the existing `modules/tax-rates/` to `modules/tax/` — consolidating ownership.
The import edits are mechanical: `statements.service.ts`, `statements/services/receipt-statement.service.ts`,
`transactions.service.ts`, `workspaces.module.ts`, `app.module.ts`.

```
backend/src/modules/tax/
  tax.module.ts
  jurisdictions.controller.ts        GET /tax/jurisdictions, GET /tax/jurisdictions/:code/rates
  jurisdictions.service.ts           read-only, in-memory cache (reference data does not change at runtime)
  tax-rates.controller.ts            existing, no API changes
  tax-rates.service.ts               + resolveForDate(), + adoptFromJurisdiction()
  tax-rules.controller.ts            rules CRUD
  tax-rules.service.ts               extends WorkspaceCrudBaseService
  tax-calculation.service.ts         THE CORE — pure functions, no DB
  tax-assignment.service.ts          applies rules to a transaction, writes the tax_* columns
  tax-returns.controller.ts          GET/POST /tax/returns, POST /tax/returns/:id/file
  tax-returns.service.ts             aggregation + snapshot + lock
  tax-threshold.service.ts           threshold monitoring → notifications
  jurisdictions.seed.ts              data for the migration
```

`tax-calculation.service.ts` does not touch the DB at all — input/output are plain objects. This is what
gets 100% unit test coverage, everything else is integration.

Do **not** put the return into `reports.service.ts` — it is already 1500+ lines with a different
responsibility (ad hoc reports over transactions). The return is a separate domain with
its own lifecycle (draft → filed → locked).

---

## Phases

Each phase is a separate commit, with green `typecheck` + `test` at the end.

### Phase 0 — module consolidation

- `git mv backend/src/modules/tax-rates backend/src/modules/tax`, rename
  `TaxRatesModule` → `TaxModule`, fix imports.
- **Verify:** `npm --prefix backend run typecheck` and `test:e2e` green, no difference in behaviour.

### Phase 1 — jurisdiction reference data

- Entities `TaxJurisdiction`, `TaxJurisdictionRate`.
- Migration `AddTaxJurisdictions` + seed. The starting set is only the countries where there are
  users: `KZ`, `DE`, `PL`, `US`, `GB`, `AE`. Extend on request, do not make up 190 countries.
- `jurisdictions.service.ts` + a read-only controller.
- **Verify:** `GET /tax/jurisdictions` returns 6 countries; `GET /tax/jurisdictions/KZ/rates?date=2026-06-01`
  returns 16%, and with `date=2025-06-01` — 12%.

### Phase 2 — binding to a workspace + adopting rates

- Migration: `workspaces.tax_jurisdiction_id`, extension of `tax_rates`.
- Backfill: set `valid_from = '1900-01-01'`, `is_inclusive = true`,
  `code = NULL` on existing `tax_rates` (they stay manual). Nothing breaks.
- ~~`PATCH /workspaces/:id` accepts `taxJurisdictionId`~~ → **done differently:** a separate
  `PUT /tax/settings/jurisdiction` in the tax module (permission `WORKSPACE_SETTINGS_MANAGE`).
  Reason: changing the jurisdiction has a large side effect (adopting and closing rates), and
  the general workspace audit diff does not record it. Plus `GET /tax/settings` and
  `GET /tax/settings/rates?date=`.
- `adoptFromJurisdiction(workspaceId, jurisdictionId)`: copies the reference rates into the
  workspace's `tax_rates` with all versions. Idempotent by `(workspace_id, code, valid_from)`.
- `createDefaultTaxRates` gets an optional `jurisdictionId`; when present, it seeds from
  the reference data instead of "Tax exempt (0%)".
- **Changing the jurisdiction of a live workspace:** do not delete old rates, close them with `valid_to =
  yesterday`, open new ones from today. Past transactions keep their rates.
- **Verify:** test — a workspace with KZ gets 4 rate rows; switching to DE orphaned
  no transaction (`SELECT count(*) FROM transactions t LEFT JOIN tax_rates r ON ... WHERE r.id IS NULL` = 0).

### Phase 3 — calculation core

- `backend/src/common/utils/money.util.ts`: `toMinor`, `fromMinor`, `roundHalfUp`.
- `tax-calculation.service.ts`:
  ```ts
  computeTax(input: { grossMinor?: number; netMinor?: number; rate: number;
                      isInclusive: boolean; reverseCharge: boolean }): TaxBreakdown
  ```
  Returns `{ netMinor, taxMinor, grossMinor, notionalTaxMinor }`. The invariant
  `net + tax === gross` — by subtraction, not by rounding twice.
  `reverseCharge` → `taxMinor = 0`, but `notionalTaxMinor` is filled in (needed in the return
  on both sides).
- Migration: `tax_*` columns in `transactions`.
- **Verify:** unit test `tax-calculation.service.spec.ts` — a table of cases, including
  "100.00 @ 12% inclusive → net 89.29 + tax 10.71 = 100.00" and rate 0, and a negative
  amount (purchase refund), and reverse charge.

### Phase 4 — rules engine and auto-assignment

- `tax_rules` + CRUD.
- `tax-assignment.service.ts`:
  ```
  resolve(tx) → { rate, rule, source }
    1. tx.taxRateId set explicitly  → source='manual', exit
    2. matching tax_rule            → source='rule'
    3. is_default as of tx date     → source='default'
    4. nothing                      → tax_amount = null
  ```
  The resolution date is the **transaction date**, not today.
- **Exclusions (mandatory, otherwise the engine will corrupt data):** transfers between
  accounts, salary and loan repayments are not taxed. Filter by
  `transaction.transactionNature` / category type — the fields are already in the entity.
- Integration points — **all wired up**: manual expense (`statements.service.ts`),
  receipts (`receipt-statement.service.ts`), statement parsing
  (`statement-processing.service.ts`) and splitting (`transactions.service.ts`).
- **Splitting turned out not to be "just another posting".** Tax must not be copied into the parts —
  it would be multiplied by their number. Each part is recalculated from its own amount **after**
  the category override, since a part moved to another category may
  fall under a different rule. Parts inherit a manual rate, and derive an auto-assigned one
  anew. Splitting a row with `tax_locked = true` is forbidden: recalculation would change
  already filed figures.
- The total tax of the parts may differ from the pre-tax one by ~a cent per part. This is
  unavoidable: each part is a standalone row, and its `net + tax` has to add up
  to its own amount. Distributing the parent tax across the parts would mean
  breaking that equality row by row — a worse trade-off.
- Transactions with `tax_locked = true` are skipped.
- **Verify:** e2e — create a rule "category食品 → reduced", create an expense,
  check `tax_amount`; create a transfer between accounts — `tax_amount` stayed null.

### Phase 5 — reverse charge ✅

- Needs a counterparty with a country. `vendor_normalized` exists, the country does not. Add
  `transactions.counterparty_country` varchar(2) null and `counterparty_vat_id` varchar(32) null;
  fill them from the receipt/statement parser where available, otherwise by hand.
- The rule fires when: the workspace jurisdiction `is_eu`, the counterparty country `is_eu`,
  the countries differ, `counterparty_type = b2b` (a VAT ID is present).
- Result: rate 0, `tax_reverse_charge = true`, `notionalTax` goes into the return
  **both in output and in input** (they offset).
- **Verify:** unit — DE workspace, a PL supplier with a VAT ID, 1000 EUR @ 19% →
  `taxAmount = 0`, in the return `+190` output and `+190` input, `net_payable` unchanged.

> Risk: without a reliable source for the counterparty's country and VAT ID the phase is of little use.
> If there is nothing to fill the field with, postpone the phase; the engine does not suffer from that.

### Phase 6 — the return ✅

> Deviations from the plan: there are two statuses (`draft` | `filed`), not three — "filed" and "locked"
> would mean the same thing, filing is the lock. PDF/XLSX export is not done.
> Reverse-charge rows currently give zero on both sides: `netPayable` is correct because of that (the entries
> cancel each other out), but gross output/input are understated — reporting them correctly needs
> a stored notional amount, and that is phase 5.


- `tax_returns` + service.
- Aggregation over the period: `output_tax` = tax on income transactions, `input_tax` = on
  expense ones, `net_payable = output − input`.
- **Multi-currency:** transactions in a currency ≠ the jurisdiction currency are converted with
  `exchangeRatesService.getRate(txCurrency, jurisdictionCurrency, tx.date)` — at the rate
  **on the transaction date**, not today's. The API already exists.
- `POST /tax/returns/:id/file` → `status = filed`, writes a `snapshot` jsonb,
  sets `tax_locked = true` on all included transactions, in one DB transaction.
- PDF/XLSX export — reuse `reports/report-document.util.ts`.
- **Verify:** e2e — a period with transactions in KZT and USD, the return in KZT matches the
  manual calculation; after `file`, an attempt to change the rate of an included transaction → 409.

### Phase 7 — registration threshold ✅

- `tax-threshold.service.ts`: the total taxable turnover over `threshold_period`,
  compared with `registration_threshold`.
- Notifications at 80% and 100% through the existing `notifications` module. Idempotency —
  per `.claude/rules/idempotency.md`, so the same thing is not sent on every run.
- Hook — into the existing cron (`exchange-rates-sync.service.ts` as the model).
- **Verify:** unit — turnover at 79% of the threshold stays silent, 81% sends one notification, a repeat
  run does not send a second one.

### Phase 8 — frontend ✅

1. `frontend/app/settings/workspace/page.tsx` — a jurisdiction select + a preview of the rates
   that will be adopted. A warning when changing it on a live workspace.
2. A new page `frontend/app/settings/tax/` — a table of rates (with a validity period
   column) and rules.
3. `CreateExpenseDrawer.tsx:1066` — show the net/tax/gross breakdown next to the rate
   picker. Right now the rate is picked "blind".
4. The return — a new tab in `frontend/app/(main)/reports/`.
5. Localisation via intlayer (`*.content.ts` next to the page — as in
   `settings/workspace/page.content.ts`).
- **Verify:** `npm --prefix frontend run lint:fix` — **both Biome AND ESLint** (see CLAUDE.md),
  `type-check`, manual check via preview.

---

## Migration order

```
1786050000000-AddTaxJurisdictions          phase 1  (reference data + seed)
1786060000000-AddWorkspaceTaxJurisdiction  phase 2  (workspaces + tax_rates)
1786070000000-AddTransactionTaxColumns     phase 3
1786080000000-CreateTaxRules               phase 4
1786090000000-AddCounterpartyTaxFields     phase 5
1786100000000-CreateTaxReturns             phase 6
```

All via `npm run migration:generate`, apply only with `npm run migration:run` (lock).
Each is reversible: `down()` drops what was added, reference tables are truncated.

## Open questions

1. **Who maintains the rate reference data.** Rates are changed by law (KZ 12→16% from 2026). Editing
   by migration = a release for every change. The alternative is an admin endpoint. For now
   migrations; move it to the admin panel once there are > 10 countries.
2. **US sales tax does not fit this model.** There the rate depends on the buyer's state and county,
   not on the seller's jurisdiction, and it is not VAT (no input credit).
   I suggest adding `scheme = 'sales_tax'` in phase 1 but not building the engine for it —
   otherwise phase 4 doubles. Decide before phase 4.
3. **Retroactive rate changes.** If the user fixed a rate retroactively,
   recalculate unlocked transactions automatically or show "recalculate N
   transactions?" I lean towards the latter — a silent recalculation of money is scary.

## Estimate

Phases 0–4 (the engine works, tax is calculated) — the bulk of the work.
Phases 6–8 — about the same again.
Phases 5 and 7 are small, and both can be postponed without harm to the rest.

Minimum useful slice: **0 → 1 → 2 → 3 → 4 → 8 (partially)**. The return is meaningless
without it, while it already brings value without the return.


---

## Outcome for option C

Closed: phases 0–8. The engine is complete end to end, from choosing a country to filing a return with
transaction locking.

**Left out of scope:** a direct UI run in the browser never succeeded once —
`NEXT_PUBLIC_API_URL` is not inlined into the client bundle when the dev server is started through
the preview harness; instead the behaviour is covered by component tests.

**Needs attention before production:** the rates in `jurisdictions.seed.ts` and the disclaimer texts
must be checked by an accountant and a lawyer; `NEXT_PUBLIC_SUPPORT_EMAIL` is set in `.env.example`
(`peterbaikob12@proton.me`) — check the spelling of the address before rollout.
