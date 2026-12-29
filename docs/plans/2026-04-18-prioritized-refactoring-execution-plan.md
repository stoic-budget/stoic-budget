# Stoic Budget Codebase Excellence — Prioritised Refactoring Plan

## Context

Based on an analysis of `docs/plans/2026-04-17-codebase-excellence-refactor-plan.md` and a live audit of the codebase on 2026-04-18.

**Problem:** The Stoic Budget codebase works but has accumulated complexity — monolithic services (up to 3116 LOC), 29 constructor dependencies, 49 exhaustive-deps suppressions, dead code from unfinished refactorings, no architecture metrics in CI.

**Goal:** Turn the codebase into a modular, testable architecture that resists degradation, without rewriting from scratch.

---

## Current state (measured 2026-04-18)

### Backend — Hot spots

| File | LOC | `createQueryBuilder` | Constructor deps |
|------|-----|---------------------|-----------------|
| `reports.service.ts` | **3,116** | 16 | — |
| `custom-tables.service.ts` | **2,290** | 16 | — |
| `statements.service.ts` | **1,466** | — | — |
| `storage.service.ts` | **1,408** | — | **29** |
| `import-session.service.ts` | **1,024** | — | 17 |
| `gmail.controller.ts` | **871** | — | 20 |
| `dashboard.service.ts` | **797** | 16 | — |

**None of these files has been split yet.**

### Frontend — Hot spots

| File | LOC |
|------|-----|
| `custom-tables/[id]/page.tsx` | **890** |
| `storage/[id]/page.tsx` | **830** |
| `BalanceSheet.tsx` | **566** |
| `StatementsListView.tsx` | **345** |
| `useStatementsListData.ts` | **259** |
| `lib/api.ts` | **267** |

### Unfinished refactorings (dead code)

- `useBalanceSheet.ts` (287 LOC) — **not imported anywhere**
- `useRowMutations.ts` (75 LOC) — **not imported anywhere** (only references itself)

### Quality infrastructure

- 49 `react-hooks/exhaustive-deps` suppressions
- TanStack Query is **not installed** (only `@tanstack/react-table`)
- Knip is configured, but with **80+ exclusions**, and does not run in CI
- No architecture metrics script
- No import boundary rules
- Frontend tests: **~0**, backend tests: **25 spec files**

---

## Priority goals

1. **Stop the degradation** — metrics + guardrails in CI
2. **Remove dead code** — clear up the confusion left by unfinished refactorings
3. **Split the backend monoliths** — starting with the biggest (reports, dashboard)
4. **Build a frontend data layer** — TanStack Query + transport separation
5. **Split the remaining backend services** — storage, statements, custom-tables
6. **Decompose frontend pages** — custom-tables, storage, BalanceSheet

---

## Phase 1: Guardrails and dead code cleanup

**Goal:** Set a baseline, forbid regression, clear up the confusion.

### PR 1.1: Architecture metrics script

**Create:**
- `scripts/arch-metrics.mjs`

The script measures and prints a table:
- Files > 250 / 500 / 700 / 1000 LOC (backend / frontend)
- Constructor dependency counts > 8
- `createQueryBuilder` call sites per file
- Number of `eslint-disable` suppressions (exhaustive-deps, max-lines, complexity)
- Direct `apiClient`/`api.` calls in page files

**Modify:**
- `.github/workflows/ci.yml` — add a job that runs the script and posts the result as a PR comment

**Verification:** Run the script locally and compare the numbers with the baseline from this document.

### PR 1.2: Knip in CI

**Modify:**
- `.github/workflows/ci.yml` — add `npx knip` to the lint job
- `knip.json` — review the 80+ exclusions, remove the obsolete ones

**Verification:** `npx knip` passes locally and in CI.

### PR 1.3: Dead code removal

**Delete:**
- `frontend/app/(main)/reports/components/useBalanceSheet.ts` (287 LOC, 0 imports)
- `frontend/app/(main)/custom-tables/[id]/hooks/useRowMutations.ts` (75 LOC, 0 imports)

**Modify:**
- `knip.json` — remove the exclusions for the deleted files

**Verification:** `npm run build` (frontend), `npx knip` — no errors.

### PR 1.4: ESLint import boundary rules (warn-level)

**Modify:**
- `frontend/eslint.config.mjs` — add `no-restricted-imports` rules:
  - `page.tsx` files cannot import `apiClient` directly from `lib/api`
  - `components/` files cannot import from `lib/api`
  - Level: `warn` (does not block the build, documents violations)

**Verification:** ESLint shows warnings for ~21 page files with violations.

---

## Phase 2: Backend — Splitting Reports and Dashboard

**Goal:** Break the biggest file (3,116 LOC) and dashboard (797 LOC) into focused modules.

**Why second:** Reports is the biggest file; its splitting pattern will become the template for all the later ones.

### PR 2.1: Characterization tests for Reports

**Create:**
- `backend/@tests/unit/modules/reports/reports.service.spec.ts`

Cover the key public methods with snapshot/contract tests:
- `generateDailyReport`, `generateMonthlyReport`, `generateCustomReport`
- `getCustomTablesSummary`, `getCustomTablesReport`
- `exportReport`

**Verification:** At least 8 test cases pass on unchanged code.

### PR 2.2: Extract query objects from Reports

**Create:**
- `backend/src/modules/reports/queries/custom-tables-summary.query.ts`
- `backend/src/modules/reports/queries/custom-tables-report.query.ts`
- `backend/src/modules/reports/queries/transaction-report.query.ts`
- `backend/src/modules/reports/queries/statements-summary.query.ts`

**Modify:**
- `backend/src/modules/reports/reports.service.ts` — replace inline queries with calls to query objects
- `backend/src/modules/reports/reports.module.ts` — register the new providers

**Verification:** Characterization tests pass. Each query file < 400 LOC.

### PR 2.3: Extract export services from Reports

**Create:**
- `backend/src/modules/reports/export/report-export.service.ts` — orchestration of Excel/CSV/PDF export
- `backend/src/modules/reports/export/report-file-writer.service.ts` — temp files, streaming, cleanup
- `backend/src/modules/reports/export/workspace-export.service.ts` — workspace-level export

**Modify:**
- `backend/src/modules/reports/reports.service.ts` — delegate to the export services
- `backend/src/modules/reports/reports.module.ts`

**Verification:** Tests pass. `reports.service.ts` < 1500 LOC.

### PR 2.4: Extract template services from Reports

**Create:**
- `backend/src/modules/reports/templates/pnl-template.service.ts`
- `backend/src/modules/reports/templates/cash-flow-template.service.ts`
- `backend/src/modules/reports/templates/expense-by-category-template.service.ts`

**Modify:**
- `backend/src/modules/reports/reports.service.ts` — delegate template calls
- `backend/src/modules/reports/reports.module.ts`

**Verification:** `reports.service.ts` < 700 LOC.

### PR 2.5: Extract the history service, finalise the Reports facade

**Create:**
- `backend/src/modules/reports/history/report-history.service.ts`

**Modify:**
- `backend/src/modules/reports/reports.service.ts` → rename to `reports.facade.ts` (~400–500 LOC)
- `backend/src/modules/reports/reports.module.ts`

**Verification:** Facade < 500 LOC. All tests pass.

### PR 2.6: Splitting Dashboard

**Create:**
- `backend/src/modules/dashboard/queries/dashboard-snapshot.query.ts`
- `backend/src/modules/dashboard/queries/dashboard-cashflow.query.ts`
- `backend/src/modules/dashboard/queries/dashboard-categories.query.ts`
- `backend/src/modules/dashboard/queries/dashboard-merchants.query.ts`

**Modify:**
- `backend/src/modules/dashboard/dashboard.service.ts` — becomes a facade (~200 LOC)
- `backend/src/modules/dashboard/dashboard.module.ts`

**Verification:** `dashboard.service.ts` < 300 LOC. All 16 `createQueryBuilder` calls moved into query files.

---

## Phase 3: Frontend Data Layer

**Goal:** Install TanStack Query, split `api.ts`, establish a data hook pattern.

**Why third:** This is the foundation; without it, decomposing frontend components only moves fetch logic around without improving correctness.

### PR 3.1: Install TanStack Query

**Modify:**
- `frontend/package.json` — add `@tanstack/react-query`, `@tanstack/react-query-devtools`
- `frontend/app/providers.tsx` — wrap in `QueryClientProvider`

**Create:**
- `frontend/app/lib/query-client.ts` — QueryClient factory with defaults (stale, cache, retry)

**Verification:** The app starts. Devtools are visible in dev mode. Behaviour is unchanged.

### PR 3.2: Split api.ts into transport + feature clients

**Create:**
- `frontend/app/lib/http/client.ts` — axios instance, base URL
- `frontend/app/lib/http/auth-interceptors.ts` — token refresh, 401/403
- `frontend/app/lib/http/workspace-header.ts` — workspace ID injection
- `frontend/app/features/gmail/api/gmail-receipts.client.ts` — move `gmailReceiptsApi` out
- `frontend/app/features/receipts/api/receipts.client.ts` — move `receiptsApi` out

**Modify:**
- `frontend/app/lib/api.ts` — keep a `client` re-export for backwards compatibility (< 50 LOC)
- All files importing `gmailReceiptsApi` / `receiptsApi` — update the imports

**Verification:** `npm run build` passes. `api.ts` < 50 LOC.

### PR 3.3: TanStack Query pilot — Statements List

**Create:**
- `frontend/app/features/statements/api/statements.client.ts`
- `frontend/app/features/statements/hooks/useStatementsQuery.ts`
- `frontend/app/features/statements/hooks/useStatementsMutations.ts`

**Modify:**
- `frontend/app/(main)/statements/components/hooks/useStatementsListData.ts` — replace manual fetch/poll with `useStatementsQuery`
- `frontend/app/(main)/statements/components/StatementsListView.tsx` — remove the loading/polling boilerplate

**Verification:** The statements list loads. Polling via `refetchInterval`. At least 2 `exhaustive-deps` suppressions removed.

### PR 3.4: TanStack Query pilot — BalanceSheet

**Create:**
- `frontend/app/features/reports/api/reports.client.ts`
- `frontend/app/features/reports/hooks/useBalanceSheetQuery.ts`

**Modify:**
- `frontend/app/(main)/reports/components/BalanceSheet.tsx` — move all `apiClient` calls and `useEffect` data loading into a query hook. Component = rendering + interaction wiring.

**Verification:** BalanceSheet loads and renders. Export works. Component < 350 LOC.

---

## Phase 4: Backend — Splitting Storage and Statements

**Goal:** Break up the next largest backend services and their oversized controllers.

### PR 4.1: Characterization tests for Storage

**Create:**
- `backend/@tests/unit/modules/storage/storage.service.spec.ts`

Cover: `getStorageFiles`, `getFileDetails`, share/permission flows, folder/tag CRUD, trash operations.

### PR 4.2: Extract Storage sub-services

**Create:**
- `backend/src/modules/storage/services/storage-tag.service.ts`
- `backend/src/modules/storage/services/storage-folder.service.ts`
- `backend/src/modules/storage/services/storage-sharing.service.ts`
- `backend/src/modules/storage/services/storage-trash.service.ts`
- `backend/src/modules/storage/services/file-availability.service.ts`

**Modify:**
- `backend/src/modules/storage/storage.service.ts` → facade (~300 LOC)
- `backend/src/modules/storage/storage.module.ts`

**Verification:** `storage.service.ts` < 400 LOC. No constructor with > 8 deps. Tests pass.

### PR 4.3: Split Statements Service

**Create:**
- `backend/src/modules/statements/services/statement-read.service.ts`
- `backend/src/modules/statements/services/statement-write.service.ts`
- `backend/src/modules/statements/services/manual-expense.service.ts`
- `backend/src/modules/statements/services/statement-file.service.ts`

**Modify:**
- `backend/src/modules/statements/statements.service.ts` → facade (~400 LOC)
- `backend/src/modules/statements/statements.module.ts`

**Verification:** `statements.service.ts` < 500 LOC. Existing tests pass.

---

## Dependencies between phases

```
Phase 1 (Guardrails) ─── must come first
  │
  ├──► Phase 2 (Reports/Dashboard Backend) ─── can start right after Phase 1
  │
  ├──► Phase 3 (Frontend Data Layer) ─── can run in parallel with Phase 2
  │        └── PR 3.4 (BalanceSheet) is best done after PR 2.5 (Reports facade)
  │
  └──► Phase 4 (Storage/Statements) ─── after Phase 2 (uses the same pattern)
```

Phases 2 and 3 can be carried out in parallel by two developers.

---

## Effort estimate

| Phase | PRs | Effort |
|------|-----|--------|
| 1: Guardrails | 4 | 2–3 days |
| 2: Reports/Dashboard | 6 | 8–10 days |
| 3: Frontend Data Layer | 4 | 5–7 days |
| 4: Storage/Statements | 3 | 5–7 days |
| **Total** | **17** | **20–27 days** |

---

## Common verification after each phase

1. `npm run build` passes for backend and frontend
2. `npm run test` passes for backend
3. `npm run lint:check` passes for both
4. `scripts/arch-metrics.mjs` shows improved metrics (after Phase 1)
5. `npx knip` — no new dead code
6. Swagger — all endpoints in place
7. Smoke test: login → statements → storage → reports → dashboard

---

## Later phases (not detailed, to be done after Phases 1–4)

- **Phase 5:** Split `custom-tables.service.ts` (2,290 LOC) — meta, rows, columns, styles, import, permissions
- **Phase 6:** Decompose frontend pages — `custom-tables/[id]/page.tsx` (890 LOC), `storage/[id]/page.tsx` (830 LOC)
- **Phase 7:** Gmail controller → facade + application services
- **Phase 8:** Auth/Workspace bootstrap cleanup (`useAuth`, `WorkspaceContext`)
- **Phase 9:** Import pipeline refactor (`import-session.service.ts`, parsing services)
- **Phase 10:** Dead code cleanup, boundary hardening, ADR templates
