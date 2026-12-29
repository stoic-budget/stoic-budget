# Smart table import and formula transfer

> User quotes here were translated back from Russian notes, so they are not the authors' exact words.

Date: 2026-09-30. Status as of 2026-10-01: all five phases are implemented and verified live (not committed).

Deviations from the plan along the way:
- Phase 2: the formula grammar was not copied to the client; the editor calls `POST /custom-tables/:id/formula-preview` for preview and errors, so there is one source of truth.
- Phase 3: recalculation after a write is synchronous up to 5,000 rows, beyond that the BullMQ queue `custom-table-recalc`; if Redis is unavailable — synchronous. Backfill of old tables — `npm --prefix backend run recalc-tables:dev`.
- Phase 4: a running balance with a special formula in the first row (`=D4`, then `=F4+D5`) is transferred as `PREV([Balance]) + [Amount]`.
- Phase 5: the module is called `backend/src/modules/entity-imports/` (the `modules/import/` folder is already taken by statement import sessions), routes `POST /entity-imports/suggest`, `POST /entity-imports` (`{ target, mapping: { role: columnIndex }, rows: string[][], fileName?, dryRun?, options: { currency?, categorize? } }`), `DELETE /entity-imports/:batchId`. Rows arrive raw (`string[][]`), the server does the number/date/enum parsing, so the client and the AI suggestion share the same contract. There are no `createMissingCategories/createMissingClients/onDuplicate` options: categories and clients are always created (that is what people expect from "distribute across the app"), duplicates are always skipped, and known subscriptions and budgets are updated while keeping the previous values for undo. Transactions go into a single statement (as in table conversion), not through `createManualExpense`. Categories created by the import stay on undo — they may already have come in useful. The shared `ImportWizard` lives in `frontend/app/components/import-wizard/`; statements have no separate button — a transactions file is distributed from the table import dialog (a "Looks like …" banner).

Based on the code as of the time of writing
(custom tables after "Fill from Stoic Budget", see `frontend/app/(main)/custom-tables/sources.ts`
and `backend/src/modules/custom-tables/sources/`).

## 1. What people want

Formulated from Reddit/HN threads and turned into acceptance criteria.

| # | How people put it | Source | "Done" criterion |
|---|---|---|---|
| P1 | "Can I import an Excel spreadsheet and keep the formulas in the cells?" | r/Notion qzp3fb | A formula column in xlsx becomes a formula column here, not a column of numbers. |
| P2 | "In Excel a formula is on a cell, in the app it's on a column; you can't calculate across rows" | r/Notion 15to7a4, qxfh75 | There is a column total, "percent of total", a running total and a reference to the previous row. |
| P3 | "A total row, SUM, need it like in Excel" | r/excel 1d3e5xo, r/Notion qxfh75 | The "Total" row from the file is recognized and turned into footer totals, not a data row. |
| P4 | "I pasted, and it matched categories named slightly differently by itself" (praise) | r/justbudget wt5ben, r/PFtools Unscatter | Headers, types, currencies, percentages and select values are detected automatically; categories are matched loosely. |
| P5 | "I'm moving from a spreadsheet and want to bring over history and categories, not just transactions" | r/ynab 11vncvo, r/MonarchMoney 198v1rv | A file can be distributed across entities: transactions, subscriptions, bills to pay, invoices, budgets; missing categories and clients are created. |
| P6 | "One crooked cell breaks the whole import" (observed in the code; people call it "tedious") | r/personalfinance 12kxadd | The import is never blocked entirely: problem cells are flagged, the rest goes in. |

## 2. What exists now and what gets in the way

- Reader `[id]/utils/tabularFileReader.ts`: first sheet only, `raw:false`, formulas arrive as formatted strings, `.f` is not read.
- Type inference `[id]/utils/pasteUtils.ts`: only date/amount/currency/paid; new columns only `date|number|boolean|text`, without `config`. `parseNumberCell` rejects `%`, `$`, letters.
- `ImportPreviewDialog` blocks the button on any error; `handlePasteAdd` silently returns on `hasErrors`. The backend `batchCreateRows` validates the batch as a whole, one error brings down everything; there is no `@ArrayMaxSize`.
- The "Total" row is not recognized anywhere in the frontend import. The statement parsers have stop words (`pdf-table.helper.ts`, `bereke-old.parser.ts`), but that is the backend and a `break`, not a skip.
- Formula engine `helpers/formula-evaluator.ts`: `+ - * /`, parentheses, `[key]`; no unary minus, functions or comparisons; values are not stored (`applyFormulaColumns` computes on read), so you cannot filter/sort/aggregate by a formula; a formula cannot reference a formula; rows are visible only one at a time.
- Totals exist only as a footer (`viewSettings.columns[key].aggregate`, `GET :id/aggregates`), not as data.
- AI: `BaseAiHelper.generateJsonContent` exists, but `AiColumnFiller` is created without workspace settings (`new AiColumnFiller()` in the service), i.e. it ignores the workspace keys. There is no AI mapping suggestion at all.
- Entity creation: payables/subscriptions/budgets/invoices have no bulk endpoints; categories and clients have no `findByName`; transactions are created by hand only via `POST /statements/manual-expense`; budgets have (category, periodType, goal) uniqueness at the DB level.
- There is no shared frontend/backend package: number parsing is duplicated (`pasteParser.parseNumberCell` and `common/utils/number-normalizer.util.ts`).

## 3. Target picture

File → **parsing** (all sheets, formulas, formats) → **understanding** (header, total rows, types, candidate entities) → **preview** (types, formulas, problem cells, target choice) → **load** (into a table with formulas and totals, or into app entities with a per-row report) → **link** (a table created from entities is bound to them via `sourceBinding` and refreshes).

Formulas live in three places, as in Excel: in a row (`[amount] * [rate]`), over a column (`SUM([amount])`, `SUMIF(...)`) and along row order (`PREV([balance])`, `RUNNING_SUM([amount])`). Formula values are stored, so you can filter by them and compute totals.

## 4. Phases

The order is chosen so that each phase gives the user a visible result and does not break the previous ones. Size: S — up to a day, M — 2–3 days, L — a week.

### Phase 1 — Smart file parsing (P3, P4, P6) · L

**1.1 A reader with metadata.** `tabularFileReader.ts`:
- `xlsx.read(buffer, { type: 'array', cellDates: true, cellFormula: true, cellNF: true })`; traversal via `decode_range`/`encode_cell` instead of `sheet_to_json`.
- New result `TabularWorkbook { sheets: TabularSheet[] }`, `TabularSheet { name, rows: TabularCell[][] }`, `TabularCell { text: string; raw: unknown; kind: 'n'|'s'|'d'|'b'|'e'|'empty'; formula?: string; numFmt?: string }`. The old `string[][]` remains as `toTextMatrix(sheet)` for paste.
- Sheet selection: if there is more than one sheet, the first dialog step is a list of sheets with row counts; by default the sheet with the largest number of "tabular" rows.
- CSV/TSV: as now, but with encoding detection (`TextDecoder` utf-8 → fallback to windows-1251 when U+FFFD is abundant).

**1.2 Header.** `detectHeaderRow` scans the first 40 rows (like `BaseTabularParser.findHeaderRow`), picks the row with the most text cells that is followed mostly by numbers/dates; title rows above it are dropped. Test: a file with the title "Report for September" in A1 and the header in row 3.

**1.3 Row classification.** New `utils/importRows.ts`: `classifyRows(sheet, headerIndex) → RowKind[]` with the values `data | total | blank | note`:
- `total` if the first non-empty text cell ∈ the stop words (`итого, всего, total, subtotal, grand total, sum, balance, остаток, оборот, celkem, summe, totaal`) and the remaining cells are numeric or empty; **or** the row contains aggregate formulas (`SUM/AVERAGE/COUNT` over a range covering the data block above).
- Everything after the first `total` row without a date/amounts → `note`.
- In the preview, a chip "Total row found and excluded" with the action "Make it table totals" (see 1.5).

**1.4 Type inference.** `utils/importTypes.ts`: `inferColumnType(cells, header) → { type, config, confidence }`:
- `date`: ≥60 % of cells parse (ISO, D.M.Y, M/D/Y, Excel serials `[15000, 80000]`, `kind:'d'`).
- `currency`: ≥60 % numeric and (a currency symbol/code in the cells, or a `numFmt` with a symbol, or a header from the amount aliases); `config.currency` — the majority code, `precision` — from the maximum number of decimal places (0–6).
- `number` with `format:'percent'`: ≥60 % of cells with `%` or `numFmt` contains `%`; the value is stored as the percent number (12 for "12%"), as in the existing column format.
- `number`: everything else numeric.
- `boolean`: ru/en lists of да/нет (yes/no)/✓/✗ (extend `PAID_POSITIVE/NEGATIVE`).
- `select`: ≥10 rows, ≤12 distinct values, each ≤40 characters, share of distinct values ≤0.5; `config.options` with colors cycled from the palette.
- otherwise `text`.
- Number parsing: move the semantics of `normalizeNumberAdvanced` (NBSP, `(100)`→−100, `100-`, "the last separator is the decimal one") into `pasteParser.parseNumberCell`, strip currency symbols and `%` and capture them. One set of fixtures is run in both vitest and jest (a copy of the file `tabular-number-fixtures.json` in both projects; we do not create a shared package, see §7).

**1.5 Creating columns with a config.** `usePasteImport.createNewColumns` sends `{ title, type, config }`; for totals it calls `PATCH :id/view-settings/columns` with `aggregate` for the columns that had a formula in the total row (SUM→sum, AVERAGE→avg, MIN/MAX/COUNT correspondingly). In `ImportPreviewDialog` each column gets a type select with the inferred default and a mini config panel (currency / percent / select options).

**1.6 Non-blocking import.**
- Frontend: errors do not block the button; a counter "N cells were not recognized, they will be saved as text and highlighted". A cell with an error goes to the server as the original string.
- Backend: `BatchCreateCustomTableRowsDto` gets `lenient?: boolean` and `@ArrayMaxSize(1000)`. In lenient mode `validateRowsAgainstColumns` does not throw on a type mismatch but returns `issues: [{ rowNumber, columnKey }]`; the service writes the row as is and sets the cell style `{ background: <amber fill>, importIssue: true }` in `custom_table_cell_styles`. Response: `{ created, rows, issues }`.
- Frontend after insert: a toast "Added N rows, M cells need attention" with a "Show" button — a filter chip in the toolbar by `importIssue` (a client-side list from the response; after a page reload the highlighting remains via the styles).
- Chunks of 500 rows with progress; undo deletes all chunks and the created columns (currently columns are not rolled back).

**Phase 1 tests.** vitest: `importRows.test.ts` (total row by word and by formula, notes after the total), `importTypes.test.ts` (each type, the 60 % threshold, the select threshold), `pasteParser.test.ts` (number fixtures), `tabularFileReader.test.ts` (multiple sheets, `formula`/`numFmt` in cells). jest: `custom-tables-validation.service.spec.ts` (lenient + issues + styles). Manual check: an xlsx with a title, the header in the third row, a "%" column, amounts "1 234,50 ₸", a "Total" row and a "Reference" sheet.

### Phase 2 — Formula engine v2 (P1, groundwork for P2) · M

The file `helpers/formula-evaluator.ts` is rewritten as recursive descent (easier to extend than shunting-yard), still without `eval`.

**Grammar.** Literals: numbers with a fractional part, `5%` (=0.05), strings in double quotes, `TRUE/FALSE`. References: `[key]` and `[Title]` (on save the title is resolved to the key, the key is always stored; the editor shows titles). Operators in descending precedence: unary `-`, `^`, `* /`, `+ -`, `&` (concatenation), comparisons `= <> < <= > >=`. Functions (case-insensitive): `SUM, AVERAGE|AVG, MIN, MAX, COUNT, COUNTA, ROUND, ROUNDUP, ROUNDDOWN, ABS, IF, IFS, AND, OR, NOT, IFERROR, ISBLANK, CONCAT, LEN, LEFT, RIGHT, UPPER, LOWER, TRIM, YEAR, MONTH, DAY, TODAY, DAYS, EOMONTH`. Values: `number | string | boolean | date | null`.

**Semantics.** An empty cell is 0 in arithmetic, is not counted by `COUNT`, and is true for `ISBLANK`. A type error or division by zero → `null` (as now), but `evaluateFormula` returns `{ value, error?: code }`, so that the cell can show the reason in a tooltip. A column gets `config.resultType: 'number'|'text'|'boolean'|'date'`, inferred during validation from the operand types; `formatCell` renders more than just numbers.

**Formula on formula.** `validateFormulaConfig` stops excluding formula columns from `knownKeys`; a dependency graph is built, a cycle → `COLUMN_FORMULA_CYCLE`. `applyFormulaColumns` computes in topological order.

**Editor.** `ColumnDialog`: a formula field with autocomplete `[` → a list of columns by title, `(` → a function signature hint; client-side validation with the same parser (move the grammar into `frontend/app/(main)/custom-tables/[id]/utils/formula/` as a copy with shared fixtures, see §7) and a live example on the first row.

**Tests.** jest `formula-evaluator.spec.ts`: every function, precedence, unary minus, percentages, strings, comparisons, nested `IF`, arity errors, cycle; vitest — the same fixtures through the client parser.

### Phase 3 — Totals, percent of total, running totals (P2, P3) · L

**3.1 Storing formula values.** Migration: `custom_table_rows.computed jsonb NOT NULL DEFAULT '{}'`. Service `FormulaRecalcService` (a new file in `custom-tables/`): `recalcTable(tableId, { columns?: keys })` computes all formula columns for all rows in `rowNumber, id` order, writes `computed` in batches of 500 inside a transaction, and bumps the row cache. Triggers: `createRow`, `updateRow`, `batchCreateRows`, `removeRow`, `addColumn/updateColumn/deleteColumn` of a formula or dependent column, `refreshFromSource`, `syncFromDataEntry`, `convertToStatement`. Synchronous up to 5,000 rows, beyond that a BullMQ job with the `table.viewSettings.recalcPending` flag and a "Recalculating…" banner on the page. `applyFormulaColumns` on read is replaced by merging `computed` into `data` (a single point: `loadRowsWithComputed`). Filters, sorting, `aggregateRows`, `groupRows`, export and `convertToStatement` start seeing formula columns (`buildRowsQuery` — `COALESCE(r.data->key, r.computed->key)`).

**3.2 Column aggregates in formulas.** In the engine, a function with a single reference argument (`SUM([amount])`, `AVERAGE([amount])`, `MIN/MAX/COUNT`) and the conditional `SUMIF([amount], [category], "Food")`, `COUNTIF([category], "Food")`, `SUMIFS(...)` are treated as **column aggregates**. The parser collects the list of needed aggregates, `FormulaRecalcService` computes them in one SQL pass (an extension of `aggregateRows`: `sum/avg/min/max/count` + conditional ones via `FILTER (WHERE ...)`) and passes them into the evaluation context. So `[amount] / SUM([amount])` gives "percent of total", and `SUMIF` gives "how much went to the category" in every row.

**3.3 Row order.** Functions `ROW()`, `PREV([key])` (the value from the previous row by `rowNumber`, `null` for the first one), `RUNNING_SUM([key])`. They are computed only in `FormulaRecalcService` (it has the whole order). Validation forbids `PREV` referring to itself through a chain without a base (`[balance] = PREV([balance]) + [amount]` is allowed: for the first row `PREV` = 0/null → set via `config.seed`).

**3.4 Total rows and summary formulas.** Extending `viewSettings`:
- `totals: Record<columnKey, AggregateFn>` — the existing footer aggregates (no field rename needed, this is `columns[key].aggregate`; leave as is).
- `summaries: Array<{ id, title, expression }>` — formulas over aggregates (`SUM([income]) - SUM([expense])`, `SUM([expense]) / SUM([income])`), computed by the same engine in "table context", displayed below the footer as a "Summary" row. DTO `UpdateCustomTableSummariesDto`, endpoint `PATCH :id/view-settings/summaries`, limit 20. UI: a "+ summary" button in the footer, the same formula editor.
- xlsx export: footer totals and summaries are written as real Excel formulas (`SUM(B2:B101)`), so the file stays alive after export.

**Tests.** jest: `formula-recalc.service.spec.ts` (order, `PREV`, `RUNNING_SUM`, aggregates, `SUMIF`, recalculation after a row is deleted, the synchronous limit), `custom-tables-aggregate` (filtering by a formula column). e2e (the first one for custom tables, Testcontainers as in other modules): create a table, three formula columns, insert 1,200 rows, check `computed`, filter by a formula, export with formulas. UI: a table page with a `% of total` column and a summary.

### Phase 4 — Transferring formulas from Excel (P1) · L

**4.1 Translator.** `frontend/app/(main)/custom-tables/[id]/utils/formula/excelTranslator.ts` (no third-party libraries: our own parser of A1 formulas of the same class as the engine): input — the cell formula, the cell coordinate, the bounds of the data block (the `data` rows from 1.3), a map "column letter → source column index → key/title of the target column"; output — `{ expression, kind: 'row'|'summary'|'unsupported', reason? }`.

Rules:
- A reference to the same row → `[Title]`.
- A reference to one row above (relative) → `PREV([Title])`; two or more → unsupported.
- A single-column range covering the data block (`B2:B100`, `B:B`, `B$2:B$100`) inside `SUM/AVERAGE/MIN/MAX/COUNT/SUMIF/COUNTIF` → column aggregate.
- An absolute reference to a cell of the total row (`B$101`, where 101 is `total`) → `SUM([Title])` (based on the formula in that cell, if it is an aggregate).
- Functions from the phase 2 allowlist; `VLOOKUP/INDEX/MATCH/XLOOKUP` → unsupported with the advice "make the column a select or relation"; references to other sheets and named ranges → unsupported.
- A formula on a cell of the total row → a suggestion in `summaries` (3.4).

**4.2 A column becomes a formula column** if ≥80 % of its `data` cells contain formulas of one "shape" (the formula in relative R1C1 notation matches). Cells without a formula in such a column are overwritten by the computation; the preview warns "3 values were entered by hand and will be recalculated". If there are several shapes or no support, the values are imported and the column gets `config.importedFormula: { excel: '=VLOOKUP(...)', reason }`, with an icon and tooltip in the header (the user can enter a formula themselves later).

**4.3 Preview.** A chip on the column: type, "ƒ formula" with the translated expression and the original in a tooltip, "⚠ not transferred". In the dialog summary: "Formulas transferred: 4 of 5".

**Tests.** vitest `excelTranslator.test.ts`: same row, `PREV`, range aggregate, absolute reference to a total, percentages (`B2/B$20`), `IF/ROUND`, `VLOOKUP` → unsupported, another sheet → unsupported, column shape 80/20. Fixture files: "family budget" (income, expense, running balance, % of income, Total row), "subscriptions" (cost per year = month × 12).

### Phase 5 — Distributing across entities (P4, P5) · L

**5.1 Module `backend/src/modules/imports/`.**
- `import-suggest.service.ts`, `POST /imports/suggest` `{ headers: string[], samples: string[][] (≤5×30), sheetName? }` → `{ target: 'table'|'transactions'|'payables'|'subscriptions'|'invoices'|'budgets', confidence: 0..1, columns: [{ index, role: string|null, type, config? }], reasons: string[] }`. First deterministically: header aliases per target (an extension of `PASTE_FIELD_ALIASES` and `BaseTabularParser.mapColumns` into a shared dictionary `imports/target-aliases.ts`) + type profile (for example "date + amount + counterparty, no periodicity" → transactions; "periodicity/next charge present" → subscriptions; "due date + status + supplier" → payables; "limit + category + period" → budgets; "number + client + line items/total" → invoices). If confidence is < 0.7 and AI is available — refinement via `generateJsonContent` (new `AiImportMapperHelper extends BaseAiHelper`, config via `getAiSettingsForWorkspaceId`, samples through `redactSensitive`, the answer is the same JSON contract, accepted only if `role` is from the allowlist). `AiColumnFiller` is fixed along the way: `configureAiClient(await getAiSettingsForWorkspaceId(workspaceId))`.
- `entity-import.service.ts`, `POST /imports/entities` `{ target, rows: Array<Record<role, value>>, options: { createMissingCategories: boolean, createMissingClients: boolean, onDuplicate: 'skip'|'update' } }` → `{ batchId, created, updated, skipped, failed: [{ index, code, message }] }`. One adapter per target in `imports/targets/*.target.ts` (`fields` with required flags, `normalize(row)`, `findExisting(row)`, `create(row)`, `update(existing,row)`), a transaction per batch of 200, row errors do not abort the batch.
- Deduplication: transactions — the manual-expense key (`date:merchant:amount:currency`) via `StatementsService.createManualExpense` (in batch: one statement file per import, not one per row — add `createManualExpenses(rows)`); payables — `(vendor, amount, dueDate)`; subscriptions — `(vendorName, frequency)` uniqueness is already in the DB → `update`/`skip`; budgets — `(categoryId, periodType, goalId)` → `update limit`/`skip`; invoices — `invoiceNumber`, the client by normalized name (`ClientsService.findOrCreateByName`), line items: if the file has a single amount — a single line item "Import".
- Categories: `CategoriesService.findByNameLoose(workspaceId, name, type)` — extract the tokenized comparison from `ClassificationService` into a shared helper; no match → create (if the option is set) or leave empty and run `ClassificationService` for transactions.
- Undo: table `import_batches (id, workspace_id, user_id, target, created_ids jsonb, updated_snapshot jsonb, created_at)`; `DELETE /imports/entities/:batchId` rolls back what was created and restores what was updated; in the UI a toast with "Undo" for 10 minutes.

**5.2 Link to tables.** After an import into entities the dialog offers "Open as table": it creates a table via `POST /custom-tables/from-source` with a filter on the created records (for transactions — the `statementIds` of the import statement; for the rest — `ids` in the adapter filters, a new field `SourceFilters.ids`). This way a file distributed across the app remains available as a refreshable table.

**5.3 UI.** After the file is read and before the preview — a card "This looks like Subscriptions (92 %)" with a target choice; for entities the preview maps columns to the target's fields (required ones are marked) and shows "will be created / updated / skipped" from a dry run (`POST /imports/entities?dryRun=1`). The entry point is not only in custom tables: an "Import from file" button on the subscriptions, payables, budgets, invoices pages and in statements (one shared `ImportWizard` in `frontend/app/components/import/`).

**Tests.** jest: `import-suggest.service.spec.ts` (deterministic profiles, AI unavailable → heuristics, rejection of unknown roles), a spec per adapter (required fields, dedup, partial failure), `entity-import.service.spec.ts` (transaction, report, undo). e2e: import a subscriptions CSV with a duplicate and an unknown category → 1 created, 1 updated, category created, undo restores the state.

## 5. Contract and data changes

| What | Where | Phase |
|---|---|---|
| `BatchCreateCustomTableRowsDto.lenient`, `@ArrayMaxSize(1000)`, response `issues` | `dto/batch-create-custom-table-rows.dto.ts`, `batchCreateRows` | 1 |
| Cell style `importIssue` | `custom_table_cell_styles` (exists) | 1 |
| `config.resultType`, formula-on-formula, codes `COLUMN_FORMULA_CYCLE`, `COLUMN_FORMULA_ARITY` | `formula-evaluator.ts`, `validateFormulaConfig`, `app-error.ts` | 2 |
| `custom_table_rows.computed jsonb` + migration; `viewSettings.recalcPending` | `custom-table-row.entity.ts`, `FormulaRecalcService` | 3 |
| `viewSettings.summaries`, `PATCH :id/view-settings/summaries` | `update-custom-table-view-settings.dto.ts` | 3 |
| `config.importedFormula` | column | 4 |
| `imports` module, `import_batches` table, `SourceFilters.ids` | new | 5 |

All migrations go through `npm run migration:*`, columns are added with `IF NOT EXISTS`, rollback in `down`.

## 6. Order of work and verification

1. Phase 1 → vitest/jest green, a manual run of three fixture files through the dialog, screenshots of the preview with type chips and the total row.
2. Phase 2 → all old formulas in the dev DB pass validation by the new parser (script `scripts/check-formulas.ts` over all `type=formula` columns), the editor with autocomplete.
3. Phase 3 → migration, `recalcTable` for existing tables once at startup (or a script), comparison of `computed` with the previous on-read calculation, then removal of `applyFormulaColumns`.
4. Phase 4 → xlsx fixtures with formulas; a check that export → import of our own file gives the same table (round-trip).
5. Phase 5 → import of subscriptions/budgets/payables with dev data, undo, "Open as table" + Refresh.

Each phase ends with `lint:fix` in both projects, `typecheck`, `intlayer build` (new dictionary keys for 21 locales; phases 1, 4, 5 have about 40, 15 and 60 of them).

## 7. Decisions and assumptions

- **No shared package.** The number parser and the formula grammar are needed both on the client (instant preview, validation in the editor) and on the server (the truth). Instead of a first monorepo package — two implementations with one set of JSON fixtures run in both test runners. If divergence starts to bite, extracting a package is done as a separate task.
- **Store formula values.** It is the only way to provide filters/sorting/totals over formulas and `PREV`/`RUNNING_SUM`; the price is recalculation on write, capped at 5,000 rows synchronously.
- **No row references by number.** An Excel-style `B7` from an arbitrary row is not transferred (except "previous row" and "total cell"): the table is sorted and filtered, so row numbers carry no meaning. This is a deliberate divergence from Excel and is explained in the preview.
- **`VLOOKUP` and cross-sheet references** — out of scope; select/relation are suggested instead. The formulas are saved in `config.importedFormula`, so that nothing is lost.
- **Entities are created only through services** (not through repositories directly), so that audit, ledger and classification kick in.
- **AI only refines**, it is never the sole source of the mapping; without a configured model everything works on heuristics.
- Transactions from a file go in as "manual expense" in one import statement per file (currently `createManualExpense` creates a statement per row — this is extended, not replaced).

## 8. Out of scope

Two-way sync with the file; named ranges; pivot tables; macros; array formulas; references between app tables in formulas (there is `relation`, but not in expressions).
