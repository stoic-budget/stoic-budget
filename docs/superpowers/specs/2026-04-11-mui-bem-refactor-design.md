# MUI + BEM Frontend Refactor — Design Spec

**Date:** 2026-04-11
**Status:** Approved
**Scope:** `frontend/` — full replacement of the UI stack with MUI + BEM CSS

---

## 1. Goals and non-goals

### Goals

- Remove these dependencies from the project: `@heroui/*`, `@radix-ui/*`, `@mantine/*`, `tailwindcss`, `tailwind-merge`, `tw-animate-css` (if present), `@iconify/react`, `@mui/icons-material`, `react-select` (if used).
- All UI components are built exclusively on `@mui/material` + `@mui/x-date-pickers`.
- All custom styles live in separate `.css` files following the BEM methodology with the `lumio-` prefix.
- All `border-radius` values on rectangular elements = `0`. Elements that are round by nature (Avatar, Switch, CircularProgress, dot indicators) stay round.
- A single set of design tokens via CSS variables + an extended MUI theme.
- Icons: `lucide-react` as the only library.

### Non-goals

- Changes to business logic, API clients, hooks, contexts, routing.
- Rewriting charts (ECharts stays as is).
- Replacing DnD (`@dnd-kit` stays).
- Changes to i18n content.
- Design improvements beyond what the library swap requires — only a 1:1 port with flattened corners.

---

## 2. Baseline audit

Before starting (stage 0), a snapshot of the current state is recorded:

```bash
cd frontend
grep -rn "@heroui" app --include="*.ts" --include="*.tsx" -l | wc -l     # ~278
grep -rn "@radix-ui" app --include="*.ts" --include="*.tsx" -l | wc -l   # ~12
grep -rn "@mantine" app --include="*.ts" --include="*.tsx" -l | wc -l    # ~8
```

Current UI dependencies in `package.json` (to remove):
- `@heroui/button`, `@heroui/calendar`, `@heroui/chip`, `@heroui/date-picker`, `@heroui/modal`, `@heroui/react`, `@heroui/system`, `@heroui/theme`, `@heroui/tooltip`
- `@radix-ui/react-dropdown-menu`
- `@mantine/core`, `@mantine/hooks`
- `@iconify/react`
- `@mui/icons-material`
- `tailwindcss`, `tailwind-merge`, `tw-animate-css` (if present)
- `react-select` (if used)
- `next-themes` (evaluate after the theme migration — may stay for the dark mode toggle)

Staying:
- `@mui/material`, `@emotion/react`, `@emotion/styled`
- `lucide-react` (the only icon library)
- `framer-motion` (compatible with MUI)
- `@dnd-kit/*`, `@tanstack/react-table`, `@tanstack/react-virtual`
- `echarts`, `echarts-for-react`
- `date-fns` (peer dependency of `@mui/x-date-pickers`)

Being added:
- `@mui/x-date-pickers`

---

## 3. CSS and theme architecture

### File structure

```
frontend/app/
├── theme.ts                    # createAppTheme — extend the overrides
├── styles/
│   ├── tokens.css              # CSS variables: colors, spacing, typography, z-index
│   ├── base.css                # reset, typography base, u-* utilities
│   └── blocks/
│       ├── lumio-card.css
│       ├── lumio-drawer.css
│       ├── lumio-filter-bar.css
│       ├── lumio-page-header.css
│       ├── lumio-empty-state.css
│       └── ...                 # one file per BEM block
├── globals.css                 # @import tokens.css + base.css + block files
└── providers.tsx               # remove HeroUIProvider + MantineProvider
```

### BEM rules

- **Block:** `lumio-<block>` (`lumio-card`, `lumio-statement-row`).
- **Element:** `lumio-<block>__<element>` (`lumio-card__header`).
- **Modifier:** `lumio-<block>--<modifier>` or `lumio-<block>__<element>--<modifier>`.
- The `lumio-` prefix is mandatory — it protects against collisions with MUI classNames (`Mui-*`).
- Selector nesting inside a block is at most 2 levels.
- No global tag selectors inside a block: `.lumio-card h2` → `.lumio-card__title`.
- Utilities outside BEM blocks have the `u-` prefix (`u-visually-hidden`, `u-text-center`) and live in `base.css`.

### Division of responsibility: MUI vs BEM

- **MUI (`sx`, `styled`, theme overrides)** — component logic: `disabled/hover/focus` states, theming through the palette, size variants, typography through `Typography`.
- **BEM/CSS** — page block layout, composition of several MUI components, custom blocks that MUI does not have.
- Rule: a single MUI component with styles → `sx`. Composition + layout → a new BEM block.

### Theme extension (`app/theme.ts`)

```ts
shape: { borderRadius: 0 },
components: {
  MuiButton:        { styleOverrides: { root: { borderRadius: 0, textTransform: 'none' } } },
  MuiCard:          { styleOverrides: { root: { borderRadius: 0 } } },
  MuiPaper:         { styleOverrides: { rounded: { borderRadius: 0 } } },
  MuiDialog:        { styleOverrides: { paper: { borderRadius: 0 } } },
  MuiTextField:     { defaultProps: { variant: 'outlined' } },
  MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 0 } } },
  MuiChip:          { styleOverrides: { root: { borderRadius: 0 } } },
  MuiAlert:         { styleOverrides: { root: { borderRadius: 0 } } },
  MuiMenu:          { styleOverrides: { paper: { borderRadius: 0 } } },
  MuiPopover:       { styleOverrides: { paper: { borderRadius: 0 } } },
  MuiTooltip:       { styleOverrides: { tooltip: { borderRadius: 0 } } },
  // Avatar, Switch, CircularProgress — do NOT touch (they stay round)
}
```

---

## 4. Component mapping

| HeroUI / shadcn / Radix / Mantine | → MUI |
|---|---|
| `@heroui/button`, `components/ui/button` | `@mui/material/Button` |
| `@heroui/modal`, `components/ui/modal-shell` | `@mui/material/Dialog` |
| `@heroui/chip`, `components/ui/badge` | `@mui/material/Chip` |
| `@heroui/tooltip` | `@mui/material/Tooltip` |
| `@heroui/date-picker`, `@heroui/calendar` | `@mui/x-date-pickers` |
| `components/ui/input` | `@mui/material/TextField` |
| `components/ui/select`, `react-select` | `@mui/material/Select` + `Autocomplete` for search |
| `components/ui/checkbox` | `@mui/material/Checkbox` |
| `components/ui/dropdown-menu`, `@radix-ui/react-dropdown-menu` | `@mui/material/Menu` |
| `components/ui/card` | `@mui/material/Card` (`variant="outlined"`) |
| `components/ui/separator` | `@mui/material/Divider` |
| `components/ui/spinner` | `@mui/material/CircularProgress` |
| `components/ui/alert` | `@mui/material/Alert` |
| `components/ui/pagination` | `@mui/material/Pagination` |
| `@heroui/react` (Accordion, Tabs, Switch, Table, Popover, Autocomplete, etc.) | the corresponding `@mui/material` components |
| `@mantine/core` | the corresponding `@mui/material` components |
| `@iconify/react`, `@mui/icons-material` | `lucide-react` |
| HeroUI props: `isIconOnly` | MUI `IconButton` |
| HeroUI props: `startContent` / `endContent` | MUI `startIcon` / `endIcon` |
| HeroUI props: `variant="flat"` | MUI `variant="text"` or `"outlined"` depending on context |

### Date picker

- `@mui/x-date-pickers` is added.
- `LocalizationProvider` with `AdapterDateFns` wraps the application (in `providers.tsx` at stage 0).
- `date-fns` is already in `package.json` — no separate install needed.
- `CustomDatePicker` in `app/components/CustomDatePicker.tsx` is rewritten at stage 2.

---

## 5. Migration order by stage

Each stage = a separate PR. It merges into `main` on its own. Between stages HeroUI and MUI coexist — both providers are already wired up in `providers.tsx`.

### Stage 0. Infrastructure preparation (1 PR)
- Add `@mui/x-date-pickers` to `package.json`.
- Create `app/styles/tokens.css`, `app/styles/base.css`, `app/styles/blocks/.gitkeep`.
- Extend the `app/theme.ts` overrides for all MUI components with `borderRadius: 0`.
- Wrap the application in `LocalizationProvider` with `AdapterDateFns`.
- Record the baseline audit (grep) in `docs/superpowers/specs/2026-04-11-mui-bem-refactor-audit.txt`.
- Delete nothing, migrate nothing.
- **Verification:** `npm run build`, `npm run type-check`, `npm run lint:check` — green.

### Stage 1. UI primitives (`app/components/ui/*`) (1 PR)
- Rewrite all ~21 files in `components/ui/`: `button`, `input`, `select`, `checkbox`, `card`, `modal-shell`, `drawer-shell`, `dropdown-menu`, `pagination`, `badge`, `alert`, `spinner`, `separator`, `label`, `filter-chip-button`, `detail-action-button`, `CurrencyDisplayToggle`, `CurrencyFilterDropdown`.
- Each component becomes a thin wrapper over MUI and keeps its current props interface (so as not to break 278 consumers).
- Update the `modal-shell.test.tsx`, `pagination.test.tsx` tests.
- **Verification:** tests are green, `build` succeeds.

### Stage 2. Shared components (`app/components/*`) (1 PR)
- All files in `app/components/` except `ui/`: `Navigation`, `AppChrome`, `Breadcrumbs`, `ConfirmModal`, `CustomDatePicker`, `PDFPreviewModal`, `NotificationDropdown`, `GoogleAuthButton`, `LogoAvatar`, etc.
- Subdirectories: `dashboard/`, `side-panel/`.
- `CustomDatePicker` moves to `@mui/x-date-pickers` and is run through all 3 locales (en/ru/kk).
- Update the shared component tests.

### Stage 3. Auth + admin (1 PR)
- `app/(auth)/*` — login, register, reset password.
- `app/admin/*` — admin dashboard.
- A check of migration quality on a simple slice.

### Stage 4. Statements (1-2 PRs)
- `app/(main)/statements/*` — list, upload, edit, `ParsingWarningsPanel`, `StatementsListItem`, `UnapprovedCashView`, `DateFilterDropdown`.
- If needed, split into (4a) list + filters, (4b) detail screens.

### Stage 5. Transactions + categories + classification (1 PR)
- `app/(main)/transactions/*`, `app/categories/*`, everything related to categorization.

### Stage 6. Custom tables (1 PR)
- `app/(main)/custom-tables/*` — TanStack Table + editable cells.

### Stage 7. Reports + charts (1 PR)
- `app/reports/*` — ECharts is left alone; only the wrapper panels and filters change.

### Stage 8. Workspaces + settings + integrations (1 PR)
- `app/(main)/workspaces/*`, `app/settings/*`, `app/integrations/*`.

### Stage 9. Storage + data-entry (1 PR)
- `app/storage/*`, `app/data-entry/*`.

### Stage 10. Cleanup and dependency removal (1 PR, final)
- `grep -r "@heroui\|@radix-ui\|@mantine\|tailwind\|@iconify\|@mui/icons-material" frontend/app` → 0 matches.
- Remove from `package.json`: `@heroui/*`, `@radix-ui/*`, `@mantine/*`, `tailwindcss`, `tailwind-merge`, `@iconify/react`, `@mui/icons-material`, `tw-animate-css` (if present), `react-select` (if it was there), optionally `next-themes`.
- Delete `app/hero.ts`, `app/mantine-theme.ts`, `tailwind.config.*`, `postcss.config.*` (if only for Tailwind).
- Remove `HeroUIProvider` and `MantineProvider` from `providers.tsx`.
- Clean the Tailwind directives out of `globals.css`.
- Delete `storybook-static/` from the repo (build artifact).
- Update `providers.test.tsx`.
- **Verification:** `build`, `type-check`, `lint:check`, `test` — all green. Compare the production bundle size with the baseline (expected: smaller).

---

## 6. Migration process for a single file (checklist)

Applied to every `.tsx` file in stages 1-9:

1. Read the whole file, understand which components it uses.
2. Replace imports according to the mapping table (section 4).
3. Replace `@iconify/react`, `@mui/icons-material` icons → `lucide-react`.
4. Replace Tailwind classes in `className=`:
   - Utilities (`flex`, `gap-4`, `p-4`, `mt-2`, `w-full`, `text-sm`, `text-gray-500`) → `sx={{ ... }}` (if local) or a BEM class (if composition).
   - `rounded-*` on rectangular elements — removed.
   - `rounded-full` on avatars/switches — stays as `borderRadius: '50%'` in `sx` or in BEM.
5. Choosing between `sx` and BEM: a standalone component → `sx`, composition → a new BEM block `lumio-<name>` in `app/styles/blocks/lumio-<name>.css`, included in `globals.css`.
6. Remove the `clsx + tailwind-merge` combo. Keeping `clsx` for a conditional BEM modifier is acceptable.
7. Correctly map HeroUI-specific props (`isIconOnly`, `variant="flat"`, `startContent`/`endContent`) to their MUI equivalents.
8. Update the file's tests (HeroUI → MUI selectors: `role="dialog"`, `role="button"`, `data-testid`).
9. Run `type-check` + the file's tests locally.
10. A small commit `refactor(frontend): migrate <file> to MUI`.

### Forbidden patterns

- Mixing MUI and HeroUI imports in one file. A file is either fully on MUI or not yet migrated.
- Importing from `components/ui/*` in stages ≥2 before stage 1 is complete.
- Leaving Tailwind classes "for later". A file is migrated in full in one pass.
- Creating new shadcn-style files in `components/ui/*`. New primitives are either direct MUI usage or a new BEM block.

### Verification at the end of each stage

```bash
cd frontend
npm run type-check
npm run lint:check
npm test -- <changed paths>
npm run build
grep -rn "@heroui\|@radix-ui\|@mantine\|tailwind\|rounded-[^0]" app/<etap-path> | wc -l  # 0
```

---

## 7. Tests and Storybook

- **Tests** are updated in the same PR as the component. HeroUI selectors (`data-slot`, `data-*`) are replaced with MUI ones (`role="dialog"`, `role="button"`, `data-testid`). Merging a stage with red tests is forbidden.
- **Storybook** — stories are updated alongside the components in the same PRs. `storybook-static/` is deleted in stage 10 (a build artifact, it should not be kept in the repo).

---

## 8. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Intermediate state between stages: visual defects, old HeroUI next to new MUI | High | Low | Accepted as normal. Both UI kits work, the logic does not break. We merge into `main` only after `build` + `test`. |
| Test regressions due to different selectors | High | Medium | Tests are updated in the same PR as the component. Merging with red tests is forbidden. |
| UI regressions not covered by tests (layout, spacing) | Medium | Medium | After each stage, a manual smoke check of the key screens. Storybook stories are updated in the same PR. |
| Bundle bloat from MUI sitting next to HeroUI | Low | Low | MUI is already in deps. Temporary bundle growth is normal, in the end it shrinks. Record the baseline in stage 0, compare in stage 10. |
| Conflicts with parallel work on the same files | High | High | Stages merge quickly (1-3 days). Between stages, `rebase on main`. Authors of large feature branches are notified before a stage that touches their files begins. |
| `@mui/x-date-pickers` requires `LocalizationProvider` + `date-fns` adapter | Medium | Low | `date-fns` is already in deps. In stage 0 we wrap the application in `LocalizationProvider`. |
| `CustomDatePicker` — i18n risk for 3 locales | Medium | Medium | Migrated in stage 2 as a separate commit and run through en/ru/kk. |
| Loss of HeroUI's framer-motion animations | Low | Low | MUI has its own transitions (`Grow`, `Fade`, `Slide`). We do not reproduce them exactly and accept it as a visual difference. |
| Incomplete file list in the audit (barrel re-exports) | Medium | Medium | A full audit in stage 0: `grep -rn "@heroui\|@radix-ui\|@mantine\|@iconify\|@mui/icons-material\|tailwind\|rounded-\|cn(" frontend/app > audit.txt`, saved as the baseline. Cross-check after each stage. |
| `storybook-static/` in git | Low | Low | Deleted in stage 10, added to `.gitignore`. |
| Global CSS collisions between `lumio-*` and MUI `Mui-*` | Very low | Low | The `lumio-` prefix guarantees no conflicts. |

---

## 9. Success criteria

1. `grep -rn "@heroui\|@radix-ui\|@mantine\|@iconify/react\|@mui/icons-material\|tailwind\|rounded-[^0]" frontend/app` → 0 matches.
2. `package.json` contains none of the removed dependencies.
3. Of the UI providers, `providers.tsx` contains only `ThemeProvider` (MUI) + `LocalizationProvider`.
4. All existing tests (`npm test`) are green.
5. `npm run type-check` — 0 errors.
6. `npm run lint:check` — 0 errors.
7. Visually: rectangular elements have `border-radius: 0`, round ones (Avatar, Switch, CircularProgress, dot indicators) stay round.
8. Production bundle size ≤ the baseline recorded in stage 0.
