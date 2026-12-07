# UX audit: Stoic Budget (responsive web / PWA on a phone)

2026-12-03 – 2026-12-04 · Chromium driven by Playwright, 390×844 and 360×740, light and dark, touch emulation; one desktop pass at 1366×768 · branch `fix/ux-mobile-audit` from origin/main `0f5ebb8ce` · docker dev stand with `seed:public-demo` data plus one freshly registered user.

There is no native build, so the native keyboard, haptics, safe areas and screen readers were not exercised.

## Product model

- Self-hosted personal and small-business finance app: statements and receipts in, categorised money out.
- Core: dashboard, statements (upload, review), manual expense and receipt scan, reports. Secondary: budgets, goals, subscriptions, accounts, net worth, invoices, payees. Tertiary: settings, workspaces, admin, plugins.
- Most frequent actions: add an expense or upload a document (the + button), review imported rows, look at the month.

## Flow coverage

The inventory below covers the flows reached from the phone UI. It was built from the 74 route files and the quick actions, not from every store mutation, so it is **not** an exhaustive mutation-level inventory.

| Flow | Entry | States walked | Result | Evidence |
|---|---|---|---|---|
| Sign in | /login | typical | Complete | session saved |
| Register → disclaimer → 5-step onboarding → dashboard | /register | fresh, empty submit, home profile | Complete | native validation bubble, empty dashboard |
| First-visit page guides | any page, new user | fresh | Complete | Done closes each |
| Empty states (statements, reports, budgets, subscriptions, goals, net worth, invoices, categories, tables, crypto, accounts, review) | tab / menu | fresh | Fixed (U15) | screenshots at 390 |
| Manual expense, online | + → Expense | required fields, back keeps amount, long amount | Fixed (F7, U6–U8) | one POST, one DB row |
| Manual expense, offline → sync | + → Expense | offline, back online | Fixed (F2) | IndexedDB queue 1 → 0, one DB row each |
| Receipt scan drawer | + → Scan | empty submit | Complete (upload of a real photo not walked) | "Choose at least one file" |
| Bank SMS paste | + → Bank SMS | opened only | Complete to the dialog | |
| Manifest shortcuts (manual, scan) | PWA shortcut URL | warm | Complete | both open the drawer |
| Statements list, search, filters | Statements tab | typical | Complete | |
| Review: expand a document, confirm all | /review | typical, rows without category | Fixed (U14) | "Confirmed 3 rows" + reason for the rest |
| Budget create | /budgets + | typical | Complete | DB row |
| Budget delete | trash icon | cancel, confirm | Fixed (F8) | DELETE only after confirm |
| Subscription create, edit | /subscriptions + | typical | Complete | POST 201, PUT 200 |
| Subscription delete | trash icon, All and Detected tabs | cancel, confirm | Fixed (F8) | dialog names the row, DELETE 200 only after confirm |
| Account create | /accounts + | typical | Complete | DB row |
| Goal add money, delete | /goals/[id] | typical | Complete | confirm dialog present |
| Missing goal / account | deep link | missing target | Fixed (U13) | breadcrumbs lead back |
| New tag | /tags | opened | Fixed (U3) | |
| Crypto page | /crypto | typical, empty | Fixed (F1) | |
| Menu drawer, navigate, Back | tab bar | typical | Complete; Back behaviour is a product decision | |
| Telegram settings, plugins, integrations | settings / URL | typical | Complete (redirects are intended) | |

Route sweep (automated: overflow, clipping, unnamed buttons, console and HTTP errors, screenshot): 58 routes at 390 light and 360 dark. Not swept: invite, OAuth consent, public shared links, forgot / reset password, verify e-mail, and a few admin sub-pages.

Not walked: cold start of the offline page, push notification tap, real camera and gallery, statement file upload on the phone, invoice create and send, custom table editing, workspace switching and invites, bank sync, crypto wallet connect.

## Issues fixed

F1, F2 and F7 are delivered separately, in pull request #1279 (branch `fix/crypto-offline-expense`); everything else in the table is on this branch. The test totals under Result were recorded with both sets together.

| # | Problem | Fix | P |
|---|---|---|---|
| F1 | /crypto crashed on every load (`isRefusal(null)`, introduced in 4c2855771, on main) | null-safe check, test | P0 |
| F2 | Manual expense entered offline was lost with "Failed to create", although the offline page promises a queue | live path now queues it (`manual-expense-submit.ts`), tests | P0 |
| F3 | Hydration mismatch below 768px (native vs MUI select) on transactions, invoices, tables, audit | `useBreakpoint` on `useSyncExternalStore`, test | P1 |
| F7 | Online manual expense posted to three endpoints (two 404), uploading files three times | one request | P1 |
| F8 | One tap on the trash icon deleted a budget or a subscription | confirmation dialog (`useConfirmDelete`), test | P1 |
| U1 | Amounts cut off in half-width dashboard tiles | label over value in narrow tiles (container query) | P1 |
| U2 | Tab bar links had no accessible name | `aria-label`, `aria-current` | P1 |
| U3 | Unchecked checkboxes nearly invisible | outline style app-wide, disabled dimmed | P1 |
| U14 | "Transactions: N" pushed off the screen on Review at 360px, so rows could not be opened | the line wraps | P1 |
| U4 | Budgets title squeezed by header actions | actions wrap under the title | P2 |
| U5 | "No background selected" covered by the Change button | button moved to the corner on touch | P2 |
| U6 | Date field: a box with an underline inside | one border | P2 |
| U7 | "Tax exempt (0%) (0%)" | rate not repeated, test | P2 |
| U9 | Icon-only edit / delete buttons unnamed (budget and subscription cards) | labels | P2 |
| U10 | 24px year arrows and banner close, 28px text tabs | hit area enlarged on touch, look unchanged | P2 |
| U12 | "Set aside10 EUR/month" | one text run in the button | P2 |
| U13 | Missing item pages: breadcrumbs ended in an empty "/" | separator only with a current page | P2 |
| U15 | Empty message of a wide table cut off on phones | sticks to the visible width | P2 |
| U8 | Amount off centre, in a different font; no tap target beside it | centred, app font, whole row focuses (`ExpenseAmountRow`) | P3 |
| U11 | Audit list's first load differed between server and client | dim only on refetch | P3 |
| M1 | Quick actions and menu drawer ignored reduced motion | fade / no slide | P2 |

## Remaining

| P | Issue |
|---|---|
| P2 | /reports hydration mismatch whenever the server's date differs from the browser's: the "This month" preset calls `new Date()` on both sides (React then re-renders the tree) |
| P2 | Crypto and statements empty states have no button of their own; the next step is only under the + |
| P2 | `<div>` inside `<p>` on /statements/[id]/edit |
| P2 | Subscription amounts are rounded to whole units: 4.99 shows as "5 EUR" |
| P3 | "1 rows still need a category" (no plural) |
| P3 | Account drawer has small Cancel / Save while budget and subscription drawers use full-width ones |
| P3 | 10px captions; supported-banks and settings/profile without a title; 26px icon buttons; "Review" in the banner 63×21 |
| P3 | Desktop table rows of subscriptions keep unnamed edit / delete icons (file over the size limit, not touched) |

Payee header overlap on phones is already covered by PR #1243.

## Motion

Only reduced motion and the quick-actions menu were checked in code and computed styles. Motion at normal speed was not judged by eye: headless screenshots cannot do that.

## Needs a product decision

1. Back with a drawer open goes to the previous page instead of only closing the drawer. Recommendation: Back closes the drawer.
2. "Upload" and "Scan" under the + open the same screen. Recommendation: one item, or make Upload open the file picker.
3. Visible labels under the tab bar icons. Recommendation: add them.
4. The 404 page shows the maintainer's contact e-mail, also on self-hosted instances. Recommendation: make it configurable.
5. Rounding of subscription amounts (see Remaining).

## Not changed on purpose

- First-visit full-screen page guides: deliberate onboarding.
- Row "Delete" elsewhere that already asks first (goals, tags).

## Result

Review of #1280 found what the sweep missed (a clipped Runway line at 360px, overlapping hit areas of wrapped tabs, among others); those are fixed on this branch.

- Found and fixed: 2 P0, 7 P1, 10 P2, 2 P3 (table above). Remaining: table above. Product decisions: 5.
- Flows in the matrix: 22 rows. 13 complete (one of them only up to the dialog, one with the Back behaviour left as a decision), 9 fixed (counting rows whose path needed a fix). Flows listed under "Not walked" were not tried at all, so none is claimed as "not testable here".
- Re-tested on the stand after the fixes: dashboard, budgets (create, delete), subscriptions, add expense (online, offline earlier, long amount, tax), review at 360px, missing account and goal, empty tables, reduced-motion quick actions, drawer navigation and Back, desktop 1366 for dashboard / budgets / notifications / expense drawer. Final sweep of 58 routes at 390 light: no sideways scroll, clipping or unnamed buttons detected; console errors on /reports and /statements/[id]/edit only (both under Remaining).
- Type-check: passes. Frontend tests: 614 of 614 files pass (`--fsModuleCache=false`; with the cache on, a stale glob fails two locale-pack tests). Biome (errors level): clean on changed files. File-size and component-request guards: pass.
- Baseline: not recorded separately before the changes; the final run is fully green. `ReportSchedules.test.tsx` failed once in an earlier full run and passed on the rerun, so it may be flaky.
- Final quality bar (checklist §9): the type scale is not met (10–11px captions remain; the 13–14px labels follow the project's own design rules), and motion was not judged by eye.
- Not verified: a native device, real keyboard and safe areas, screen reader, motion judged by eye, push, camera, the cold offline start through /offline.
