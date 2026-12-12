# Draft row in custom-tables

Date: 2026-09-22

## Problem

The "+" button in the grid sent `POST /custom-tables/{id}/rows` with the body `{ data: {} }`.
On the backend, `createRow` checked required columns without the `partial` flag, so in
a table with any `isRequired` column an empty row could never be created: it threw
`COLUMN_REQUIRED_VALUE` and a 400. The toast showed a generic "Failed to add row", so the
reason could not be read from the UI.

## Solution

"+" no longer writes to the server. The row lives locally as a draft and goes to the
server in a single POST once all required columns are filled.

### Where the draft lives

There is no separate store. A draft is an ordinary row in the existing `rows` with
`id = 'temp-<n>'`. The `startsWith('temp-')` branches are already written throughout the code (cell
edit, edit from the drawer, row style, delete, bulk delete) and keep
such rows off the network — they start working on their own.

- `createRow` adds `{ id: temp, rowNumber: rows.length + 1, data: {}, styles: null }`
  and returns it. There is no toast on "+" — there is nothing to save yet.
- The temp id comes from a counter in `useRef`, not from `Date.now()`: two quick clicks would give
  the same id.

### When the POST is sent

`promoteDraftRow` is called from the temp branch of `updateCellFromGrid` and
`updateRowFromDrawer` right after the local patch.

- Condition: all `isRequired` columns are non-empty by the backend's rule
  (`isBlankCellValue`: null/undefined, an empty array, a whitespace-only string).
- No required columns in the table → written on the first non-empty value.
- `POST { data: <all accumulated values> }`, then the temp row is replaced
  in place: server `id` and `rowNumber`, the position in the list is preserved,
  `refreshStats` is triggered.
- Readiness is computed over all columns of the table, not over the visible ones.

### Errors

The POST failed (for example, a duplicate in a unique column) — the row stays a draft,
an error is shown, and the next cell edit tries again. No data is lost.
A ref set of the ids currently in flight protects against a double write during
quick edits.

### Visuals

- `buildRowNumberColumn`: for temp rows, a marker instead of the number + a tooltip.
- `renderDataCell`: temp row + `isRequired` + empty value → a soft border,
  mixed into the existing `cellStyle`.
- `MobileTableView`: the same marker instead of `#{rowNumber}`.
- `isRequired` is added as an optional field to the base `CustomTableColumn`
  (the grid is typed with it, not with `CustomTablePageColumn`).

## Found along the way: parsing the row-creation response

`extractPayload` in `rowActionHelpers.ts` unwrapped the envelope with the rule
`d.data ?? d.item ?? data`. The `POST /rows` endpoint has no envelope (there is no global
transform interceptor in the app) and returns the row entity itself, which
has its own `data` field with the cell values. The rule picked exactly that,
`getCreatedRowResponse` found no `id` and substituted `temp-${Date.now()}`.

Before drafts, this meant that an added row never got a server
id: all later edits of its cells went into the temp branch and were silently not saved
until the page was reloaded. For drafts this is a blocking bug — promotion
relies on the server id.

Fixed: the envelope is unwrapped only when the outer object is not a row
(it has neither `id` nor `rowNumber`). Plus `parseCreateRowResponse` now returns
`null` if the response has no server id — instead of passing off a row with a
temporary id as saved.

## Known limitations

- The draft is not persisted anywhere: reloading the page, changing the filter,
  the sorting or the tab loses it. That is what the marker says.
- If a required column is hidden in the current view, there is nowhere in the grid to fill it
  and the draft stays a draft. There is no special case for this.

## Rejected options

- **A relaxation on the backend** (allow creating an empty row if `data`
  is empty). Done temporarily and being rolled back: a row with an empty required
  column stayed in the database forever, and the hole also opened for other
  API clients.
- **An explicit save button on the draft row.** Predictable, but breaks
  spreadsheet logic: all other edits in the grid save themselves.
- **Writing when focus leaves the row.** Closer to Excel, but "focus leaving" in the grid
  is caught unreliably (dropdowns, datepickers, scrolling), and with an unfilled
  required column you still have to decide what to do.

## Affected code

- `frontend/app/(main)/custom-tables/[id]/hooks/useRowActions.ts` — the live path.
- `frontend/app/(main)/custom-tables/[id]/hooks/useRowMutations.ts` — a second branch that is not
  wired up yet, kept in the same behaviour.
- `frontend/app/(main)/custom-tables/[id]/utils/columnDefinitions.tsx`,
  `components/MobileTableView.tsx` — visuals.
- `frontend/app/(main)/custom-tables/[id]/utils/stylingUtils.ts` — `isRequired`.
- `backend/src/modules/custom-tables/custom-tables.service.ts` — rollback of the relaxation.
