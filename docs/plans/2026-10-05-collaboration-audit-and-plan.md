# Teamwork in Stoic Budget: what we have, what competitors have, what people say

> User quotes here were translated back from Russian notes, so they are not the authors' exact words.

Date: 2026-10-05. Author: a Claude session commissioned by Symon.

The short conclusion: **it has to change.** Our team layer is built like a "small business" one
(roles, invites, audit, file permissions, notes with mentions) — and in that part we are
stronger than all the self-hosted apps. But we have no dimension of "who in the household spent this / whose it is /
what I don't want to show my partner" at all, and it is exactly around it that all
the live complaints revolve, and exactly it that Monarch made its main differentiator. Plus three
real defects were found in the permission model itself — they are closed (§5, C0). The plan is in §6.

## 1. How the data was collected

- Code: `backend/src/modules/workspaces`, `backend/src/common/guards`,
  `backend/src/entities/workspace-*.entity.ts`, `frontend/app/(main)/workspaces`.
- Permission behaviour was checked with a one-off probe test on `PermissionsGuard`
  (run in `finflow-backend`, the file was deleted) — the output is in §5.
- The Arctic Shift Reddit archive: r/MonarchMoney (600 posts, 2025-04…2026-10), r/ynab,
  r/personalfinance; comments via `/api/comments/search`. The recipe is
  `[[reddit-research-recipe]]`. The archive did not return r/actualbudget and r/FireflyIII (422/empty),
  so for the self-hosted apps the basis is GitHub issues.
- Competitors' GitHub issues: actualbudget/actual
  [#4598](https://github.com/actualbudget/actual/issues/4598) (11👍),
  [#1091](https://github.com/actualbudget/actual/issues/1091) (26👍),
  [#524](https://github.com/actualbudget/actual/issues/524),
  [#3438](https://github.com/actualbudget/actual/issues/3438);
  firefly-iii [#372](https://github.com/firefly-iii/firefly-iii/issues/372),
  [#1783](https://github.com/firefly-iii/firefly-iii/issues/1783),
  [discussion #5005](https://github.com/orgs/firefly-iii/discussions/5005).
- Competitors' documentation:
  [Monarch Shared Views](https://help.monarch.com/hc/en-us/articles/42228648365076-Shared-Views-in-Monarch),
  [Firefly III: Make it multi-user](https://docs.firefly-iii.org/how-to/firefly-iii/features/multi-user/),
  [Firefly III: Administrations](https://docs.firefly-iii.org/explanation/financial-concepts/administrations/),
  [YNAB Together](https://support.ynab.com/en_us/ynab-together-B1nS78Cki),
  [YNAB Subscription Sharing](https://www.ynab.com/features/subscription-sharing).

Limitation: reddit.com is not reachable directly, App Store/Google Play reviews were not collected.
The vote counts below are from the archive as of the dump date.

## 2. What we have (verified in the code)

**Workspaces and members.** `workspaces` with an owner, members and invitations:
roles `owner / admin / member / viewer`
([workspace-member.entity.ts](backend/src/entities/workspace-member.entity.ts)),
invite by email with a token, expiry and status
([workspace-invitation.entity.ts](backend/src/entities/workspace-invitation.entity.ts)),
role change and member removal
([workspaces.controller.ts](backend/src/modules/workspaces/workspaces.controller.ts)).
One user can be in several workspaces; the home one (`user.workspaceId`)
is separate from the open one — see `[[workspace-isolation-2026-09]]`.

**Fine-grained permissions on top of the role.** `permissions` jsonb on the member:
`canEditStatements`, `canEditCustomTables`, `canEditCategories`, `canEditDataEntry`,
`canShareFiles`. Checked in `PermissionsGuard` and in `ensureCanEdit`
([ensure-can-edit.util.ts](backend/src/common/utils/ensure-can-edit.util.ts)),
the UI hands them out in [WorkspaceMembersView.tsx](frontend/app/\(main\)/workspaces/components/WorkspaceMembersView.tsx).

**Discussions.** `notes` on a statement or receipt with `mentioned_user_ids` and a
"resolved" flag ([note.entity.ts](backend/src/entities/note.entity.ts)), the notification
`note.mentioned`. Separately — comments on rows of custom tables
(`custom_table_row_comments`) and table sharing (`custom_table_shares`).

**Files.** `file_permissions`, `shared_links`, `file_versions`, the `canShareFiles` permission
— a full-fledged storage access layer that none of the competitors on the list has.

**Audit.** 48 event types, a workspace activity feed; access only for owner/admin
([workspace-activity-access.ts](frontend/app/lib/workspace-activity-access.ts)).

**Notifications.** `member.invited`, `member.joined`, `workspace_activity`,
personal settings with a `member_activity` toggle, quiet hours and a digest
([notification-preference.entity.ts](backend/src/entities/notification-preference.entity.ts)).

**Internals.** Scoped API keys, the AI/integration actor in the audit via AsyncLocalStorage,
each member has their own categorization rules (`categorization_rules.user_id`) and
their own saved storage filters (`storage_views.user_id`).

**What is missing.** A transaction has no person: in
[transaction.entity.ts](backend/src/entities/transaction.entity.ts) there are
`wallet_id`, `branch_id`, `category_id`, `transaction_tags`, `split_group_id`,
`reimbursement_of_id` — and not a single column about a member. So there is no: "mine /
partner's / shared" filter, splitting an expense between people, personal review
queue, privacy inside a workspace, notes on a transaction/budget/goal/invoice,
summary across several workspaces.

## 3. What competitors have

| | Monarch | YNAB | Copilot | Actual Budget | Firefly III | **Stoic Budget** |
|---|---|---|---|---|---|---|
| Several people on the same data | yes, unlimited, included in $99,99/year | YNAB Together, up to 6 people | **no** (two people = 2×$95/year) | yes, but via an OpenID server | **no**: an administration is tied to one user | yes, unlimited |
| Roles / permissions | roles exist, but everyone sees the data | you can choose which budgets to share | — | no permissions on parts of a budget | — (planned) | 4 roles + 5 fine-grained permissions |
| Owner of an account / transaction | Shared Views: `Shared` or a specific person | — | — | requested in [#4598](https://github.com/actualbudget/actual/issues/4598) | requested in [#1783](https://github.com/firefly-iii/firefly-iii/issues/1783) | **no** |
| Report filter by person | Accounts / Transactions / Reports / Cash Flow | — | — | — | — | **no** |
| Rules that assign an owner | yes, and a split with different owners | — | — | — | — | **no** |
| Per-person review queue | "Needs review by" | — | — | — | — | **no** |
| "Who changed what" for a member | — | Recent Moves (with avatar) | — | — | — | audit, but owner/admin only |
| Comments on a transaction | yes | — | — | — | — | only on a statement/receipt |
| Privacy within shared access | **no**: "full visibility into the data" | yes, by choosing budgets | — | — | — | **no** |

The main points from Monarch's documentation: an owner is set on an account, transactions inherit it
from the account, it can be overridden manually, in bulk or by a rule; the owner filter exists
in Accounts/Transactions/Reports/Cash Flow and is **absent** in Budgets, Recurring, Goals,
Investments. And it says outright: an invited member gets full visibility of all data.

The self-hosted apps, that is our direct competitors by positioning, are empty in this area:
Firefly openly writes that an administration cannot be shared and that it is a "big project",
Actual closed [#1091](https://github.com/actualbudget/actual/issues/1091) (26👍) and
[#4598](https://github.com/actualbudget/actual/issues/4598), multi-user there comes down
to "everyone has their own budget file".

## 4. What people write

Ownership and "who spent it":

- "Assigning Amazon retail sync to owner": a joint account at Chase, each has their own Amazon —
  they want the transaction to land on the owner of the Amazon account by itself.
  [r/MonarchMoney](https://www.reddit.com/r/MonarchMoney/comments/1vnm5hq/)
- "Account grouping work around?": a husband and wife each want their own group of accounts
  (their own "fun money" + their own cards), the app dumps everything into Cash and Credit.
  [r/MonarchMoney](https://www.reddit.com/r/MonarchMoney/comments/1vx9mxp/)
- Actual [#4598](https://github.com/actualbudget/actual/issues/4598) (11👍) asks for
  exactly this in words: “track each user's personal contributions and shared expenses
  separately”, plus automatic division of a shared expense by set percentages.

Personal review queue:

- "Needs review by [not me] — how to keep these out of my review queue?": they got married,
  merged accounts, each has their own cards, made rules "I review mine, she reviews hers",
  and the queue still shows the other one's items. The answer in the thread — “limitations of the current
  system - no known fix”, workaround “never use the needs review by anyone option”.
  [r/MonarchMoney](https://www.reddit.com/r/MonarchMoney/comments/1w7y3p3/)

Privacy within shared access:

- "hidden transactions": bought his wife a Christmas present, marked the transaction as hidden,
  a few hours later his wife sees it in the regular list. 10↑/12 comments.
  [r/MonarchMoney](https://www.reddit.com/r/MonarchMoney/comments/1widoxn/)

Personal views:

- "make filters permanent": "I share Monarch with my wife", I set the filter "only my
  accounts" — after a reload it resets to all.
  [r/MonarchMoney](https://www.reddit.com/r/MonarchMoney/comments/1vz4jps/)
- "Transaction Columns / Sankey setting not saved": turned off the owner column — after
  logging in again it came back. [r/MonarchMoney](https://www.reddit.com/r/MonarchMoney/comments/1vyiuen/)
- The favourite feature in [“What's your favorite Monarch feature?”](https://www.reddit.com/r/MonarchMoney/comments/1wuftab/)
  (103↑/66c) — "I added this widget to the top of my wife's dashboard, and she actually keeps an eye on
  spending". That is, a personal dashboard that can be set up for another person.

Reimbursements and "who owes whom how much":

- "Shared expenses with my ex and expense tracking": the whole thread is about how to invent
  half of an expense by hand via a split, a transfer and a `reimburse` tag.
  [r/MonarchMoney](https://www.reddit.com/r/MonarchMoney/comments/1wnamwa/)
- "Couples where only one person uses YNAB" (13↑/21c): people keep **two or three budgets**
  (personal, partner's, shared) and move "my half" across by hand with transfers, because
  there is no "shared/personal" dimension inside a single budget.
  [r/ynab](https://www.reddit.com/r/ynab/comments/1wu85jm/)
- “Pour one out for all of those trying to split and categorize your spouse's Target and
  Walmart purchases” (202↑) — already recorded in
  `docs/plans/2026-10-01-user-expectations-2026-research-plan.md`.

What people **do get enough of** from competitors (no need to catch up on it): the very fact of "one account,
each has their own login", notifications, and that it costs no extra money. The main
criticism of Copilot in reviews is precisely the absence of this: “two people means two separate
$95/year subscriptions”.

## 5. Three defects in our permission model (verified, C0 closed)

A probe test on `PermissionsGuard` (the user's global role is `user`, that is, without
edit rights — see `ROLE_PERMISSIONS` in
[permissions.enum.ts](backend/src/common/enums/permissions.enum.ts)):

```
VIEWER -> TRANSACTION_EDIT   allowed = true
VIEWER -> STATEMENT_DELETE   allowed = true
MEMBER(canEditCategories=true) -> CATEGORY_CREATE allowed = false
MEMBER -> budget.create / wallet.create / goal.create allowed = false
```

1. **A `viewer` can edit and delete data.** In
   [permissions.guard.ts](backend/src/common/guards/permissions.guard.ts) the
   `statementPermissions` branch (which includes `STATEMENT_EDIT/DELETE`,
   `TRANSACTION_EDIT/DELETE/BULK_UPDATE`) lets through everyone whose
   `permissions.canEditStatements !== false`. For a `viewer`, `permissions` is `null`,
   because the UI sends permissions only for the `member` role
   (`inviteRole === 'member' ? invitePermissions : undefined`). `ensureCanEdit` behaves
   the same way: `if (membership.permissions?.[key] === false)`. So the
   "view only" role restricts nothing except what is hidden in the UI.
2. **The `canEditCategories` toggle enables nothing.** `CATEGORY_CREATE/EDIT/DELETE`
   are in `workspaceManagedPermissions`, and that branch requires `admin`/`owner`. So a
   `member` with the "may edit categories" checkbox will still get a 403, and the same goes for
   `canEditDataEntry` for budgets/wallets/goals. The checkbox in the UI promises something that does not exist.

3. **Goals and report export were forbidden to everyone, including the owner.** A run of all
   59 permissions × 4 roles showed `goal.create/edit/delete` and `report.export` =
   nobody has them: these permissions did not fall into any branch of `hasWorkspacePermission`,
   and the global `user` role (which everyone gets at registration,
   [auth.service.ts:214](backend/src/modules/auth/auth.service.ts)) does not include them. There was not a single e2e test for
   creating a goal.

This is not a question of features, it is about trust: you cannot give an accountant a workspace "to look at".

## 6. Plan

The order is deliberate: first we fix permissions (otherwise everything else is built on sand),
then we introduce the "person" dimension, then personal views and privacy.

### C0. Fix the roles — DONE (2026-10-05, not committed)

**What came out.** The chain of `if` branches in `hasWorkspacePermission` was replaced with one explicit
table — [common/authz/workspace-permissions.ts](backend/src/common/authz/workspace-permissions.ts).
Five rules in order: the workspace never grants global permissions; all roles have
read; a `viewer` writes nothing regardless of the column; owner/admin get everything
else; a `member` writes only where the toggle is `true`. A new `Permission`
now falls into the owner/admin branch, that is fail-closed, and a completeness test forces
you to sort it into a bucket deliberately.

Strict toggle semantics were chosen (Symon's decision): a missing key = "no",
the same for all five. The migration
[1786990000000](backend/src/migrations/1786990000000-BackfillWorkspaceMemberPermissions.ts)
writes into existing `member` records exactly what they can do today —
`canEditStatements`, `canEditCustomTables`, `canEditDataEntry`, `canShareFiles` — and
deliberately does not grant `canEditCategories`, because they do not have it today. An explicit
`false` set by the owner is preserved (`defaults || permissions`).

Toggles are bound to permissions by their own names: `canEditStatements` →
statements and transactions, `canEditCategories` → categories. Budgets, wallets, goals,
payables, invoices, customers, branches, subscriptions and the ledger have no toggle and stay
with owner/admin — as before.

Along the way: `report.export` was given to owner/admin/member (a viewer does not export), and
`goal.*` returned to owner/admin — defect 3 from §5.

A new endpoint was needed: toggles could only be set in the invitation, there was nothing to change them
for an existing member. `PATCH /workspaces/:id/members/:userId/permissions`
replaces the whole set (a skipped key = not granted), writes an audit event with
`before/after`, is available to owner/admin, and responds 400 for non-`member` roles. The members UI
got an "Access permissions · N/5" button with a menu of five checkboxes.

**Where.** `common/authz/workspace-permissions.ts` (new), `common/guards/permissions.guard.ts`,
`common/utils/ensure-can-edit.util.ts`, `common/errors/app-error.ts`,
`modules/workspaces/{workspaces.controller,workspaces.service}.ts`,
`modules/workspaces/dto/update-member-permissions.dto.ts` (new),
`modules/storage/storage.service.ts` and
`modules/statements/services/receipt-statement.service.ts` (two checks bypassing
the utility: there a `viewer` who had uploaded a file passed with no check at all),
the migration, frontend `WorkspaceMembersView.tsx` + dictionary.

**How it was verified.**
- `@tests/unit/common/authz/workspace-permissions.spec.ts` — the whole matrix: no
  permission is in two buckets, the owner/admin list is pinned, a `viewer` gets no
  write at all with all five toggles on, a `member` gets exactly what is named.
- `@tests/unit/common/guards/permissions.guard.spec.ts` — the same cases through the guard.
- `@tests/e2e/workspaces.e2e-spec.ts` — the "member permissions" block: a member without the toggle
  → 403 on creating a category, with the toggle → 201, cannot change their own permissions,
  a viewer with toggles written directly into the DB → still 403, the owner creates a goal and
  exports a report.
- Mutation check: removing the `viewer` rule and deleting `CATEGORY_CREATE` from
  the table fail the corresponding e2e tests (with `--no-cache`: the ts-jest cache hid this the first time).
- The migration was run on a live row of the dev DB: NULL → four permissions without categories; a partial
  object with `canEditStatements:false` → false preserved, gaps filled.
- Live stand: toggle on → `POST /categories` 201, off → 403.
- Backend unit: 4122 of 4124 (the red `static-assets.util.spec.ts` is pre-existing,
  about mounting metal-photos). Frontend `WorkspaceMembersView.test.tsx` — 3 of 3.

### C1. Owner of a transaction and an account — DONE (2026-10-05, not committed)

**What.** A column `owner_member_id uuid NULL` on `transactions` and on `wallets`
(NULL = "shared", a reference = a specific member; FK to `workspace_members` with
`ON DELETE SET NULL`, otherwise removing a member takes the transactions with it). A transaction
inherits the wallet's owner on import. Bulk owner editing in the transaction list,
editing in the card, the filter `ownerMemberId=me|<id>|shared` in transactions, reports and
cash flow. A split in our app is separate `transactions` rows with a common `split_group_id`,
so an owner on each part appears automatically together with the column: this is exactly
"split the Target purchase in half".

We do not touch budgets, goals, subscriptions and investments: Monarch has no owner filter
there either, and it caused no complaints.

**Where.** `entities/transaction.entity.ts`, `entities/wallet.entity.ts`, a migration
(needs the `db-approved` label), `modules/transactions` (filter + bulk update + split),
`modules/reports`, `modules/dashboard`, frontend: transaction list, card, report
filters.

**How it was done.** Column `owner_member_id` on `transactions` and `wallets`, FK to
`workspace_members` with `ON DELETE SET NULL` (a member left — their rows become
shared rather than deleted), a partial index `(workspace_id, owner_member_id) WHERE
owner_member_id IS NOT NULL`: "shared" is NULL, and there is no point indexing it. Migration
[1787000000000](backend/src/migrations/1787000000000-AddTransactionOwnerMember.ts).

Inheritance from the wallet lives in one place — in classification
([classification.service.ts](backend/src/modules/classification/services/classification.service.ts)),
the same place where `walletId` is decided. So all import paths get it at once, including
bank sync, and none of them has its own copy of the rule. Inheritance
happens only on creation: moving a row to another wallet later does not rewrite the owner.
The parts of a split take the owner of the original row.

The filter is a shared helper
[transaction-owner.util.ts](backend/src/common/utils/transaction-owner.util.ts):
`owner=me|shared|<memberId>`, where `me` is resolved on the server from the new
`request.workspaceMemberId` (set by `WorkspaceContextGuard`, read by the
`@WorkspaceMemberId()` decorator), and `shared` is precisely `IS NULL`, a separate answer and not
"no filter". Wired into `GET /transactions`, top-categories, spend-over-time,
spend-flow and cash-flow-map.

Writing: `ownerMemberId` in `UpdateTransactionDto` (nullable: a missing key means "do not
touch", `null` means "return to the household"), in bulk update and in `CreateWalletDto`.
A foreign membership is rejected on write — otherwise the column would hold a reference to another
tenant. `memberId` was added to the `/workspaces/me` and `/workspaces/:id` responses: before, only
`userId` was exposed, while rows are owned by a membership.

UI: a "Whose spending" dropdown in the transactions toolbar, "Assign owner" in the bulk
actions panel and in the transaction card. For a one-person workspace none of the three is
rendered at all.

**Verification.**
- Unit: the parsing table for `owner` (`me` without a membership → the whole workspace, `shared` → not
  "everything"), parameter binding instead of interpolation, rejection of a foreign membership; inheriting
  the owner from the wallet and "shared wallet → shared row".
- E2e `transaction-owner.e2e-spec.ts` (10 cases): everything starts shared, assigning to each,
  returning to shared via `null`, 400 on a membership of another workspace, `me` for two different
  people returns different things, `shared` returns only the unmarked, a report with `owner=shared` gives
  100 instead of 300, bulk assignment.
- Mutation check: turning the `shared` branch into a no-op fails both the filter and the report;
  removing inheritance fails both unit tests (with `--no-cache`).
- Live stand: a wallet with an owner is created, with a foreign membership → 400; the filters
  `me/shared/<id>` and `top-categories?owner=shared` (300 → 100) match the UI; in the UI
  a row is selected → "Shared" → Apply → "Owner updated", and the row really did move
  to shared.
- Backend unit 4143 of 4145 (the red `static-assets.util.spec.ts` is pre-existing),
  e2e transactions/workspaces/reports-counted/cash-flow-map/spend-flow — 76 of 76.

**What was left out.** The owner filter is not surfaced in the header of the reports page —
the backend accepts it, but the reports UI has no separate control yet.

### C2. Rules for the owner and a personal review queue — DONE (2026-10-05, not committed)

**How it was done.** No migration was needed: rule conditions and actions are stored in jsonb,
so only fields in `ClassificationCondition`/`ClassificationResult` were added.

Owner as an **action**: `result.ownerMemberId` hands the row to a person or
returns it to the household via `null`. A rule beats inheritance from the wallet —
a wallet is a default, while the user wrote the rule themselves (the `ruleSetOwner` flag).

Owner as a **condition**: the `owner` field, where `shared` means "nobody's". A word, not
`null`, because `evaluateCondition` treats `null` as a missing value and does not
match anything. An important limitation, written into the interface itself: a fresh imported
row has no owner yet — it appears from the wallet only after the rules have run —
so a condition on the owner fires when an existing row is reclassified,
not on the first import pass.

Review queue: `reviewer=me|anyone` on `GET /review-inbox` and
`GET /review-inbox/counts`. `me` is **mine plus shared**, not strictly mine: shared is
the state every row is born in, and a "strictly mine" queue would hide
the household backlog from both. A `memberOrShared` kind was added to `OwnerFilter`
for this. Receipts and subscriptions belong to nobody, the filter does not affect them.

The filter was carried through to the **counters**, not only the list — this is exactly the Monarch
bug ("how do I stop the badge from hanging there when there is nothing for me in particular to review").
The red dot on the Review icon now asks with `reviewer=me`.

By default the Review page and the dot show `me`, but only when the workspace has
more than one person: `useHouseholdMembers` returns an empty list for a one-person
workspace, and then the question "whose" does not arise at all. The choice lives in the URL (`?reviewer=anyone`).

**Where.** `common/utils/transaction-owner.util.ts` (the `memberOrShared` kind,
`parseReviewerFilter`), `modules/classification/interfaces/classification-rule.interface.ts`,
`classification.service.ts`, `categorization-rules.controller.ts` (+ a check that
the owner is from this workspace), `modules/review-inbox/*`, frontend:
`components/review/useReviewer.ts` (new), `useReviewInboxTotal.ts`,
`(main)/review/hooks/useReviewInbox.ts`, `ReviewInboxView.tsx`,
`hooks/useWorkspaceMembers.ts` (split into `useHouseholdMembers` without `useAuth` and
a wrapper with `isSelf` — otherwise the Review badge would pull AuthProvider into every page).

**Verification.**
- Unit: `parseReviewerFilter` ("me" → mine-plus-shared, not strictly mine; without a membership
  → the whole workspace), the SQL of the `memberOrShared` kind; a rule hands the row to the named
  person over the wallet; the condition `owner = shared` matches a nobody's row and does not match
  someone else's.
- E2e `review-inbox-reviewer.e2e-spec.ts` (6 cases): the common backlog without a filter, my
  queue without others' rows but with shared ones, two people get different queues from the same data,
  counters match the list, **an empty queue when everything left is someone else's**,
  400 on an unknown reviewer.
- Mutations: counters ignoring reviewer fail two cases; removing `!ruleSetOwner` and
  deleting `case 'owner'` fail both rule unit tests.
- Frontend: `useDefaultReviewer` — "one person → anyone", "household → me", "while
  members are loading → anyone".
- Live stand: a rule with a foreign membership → 400; a rule gave Amazon to the partner on
  reclassification; out of two rows (shared + partner's) the owner's queue with `me` = 1,
  the partner's with `me` = 2, without a filter both get 2; in the UI Review defaults to "Mine" with one
  row, `?reviewer=anyone` — two; after approving my row the dot on the Review icon
  disappeared, although the partner's row is still waiting.
- Backend unit 4153 of 4155 (the red `static-assets.util.spec.ts` is pre-existing),
  e2e review-inbox/review-inbox-reviewer/transaction-owner/category-source — 31 of 31.
  Frontend for the affected areas — 118 of 118.

### C3. Personal views and privacy — DONE (2026-10-05, not committed)

**The original proposal was wrong.** "The row is not visible but counts in the totals"
leaks by subtraction: the partner sees "Groceries 320/400" while the visible rows add up to 250, and
the difference of 70 is exactly the price of the present. Privacy that can be computed by arithmetic is worse
than none, because people trust it. Symon's decision — option C.

**How it was done (option C).** A private row is **visible to everyone** — the date and amount are in place,
the merchant, purpose, document number, counterparty and comment are hidden. The category is not
masked on read but **actually moved** to the system `Private`
([private-category.ts](backend/src/modules/categories/private-category.ts), one per
workspace and type, like `Uncategorized`), while the original is stored in `private_category_id` and
restored when privacy is removed.

Why a move and not a mask: a mask would make every total depend on who
is looking, and two such totals differ by exactly the hidden amount. With a move
**no aggregation in the app depends on the viewer** — and there are 59 builders of them in 25
modules, and patching them all would be both expensive and unreliable. Only a few
text fields of the row depend on the viewer, and they give away no numbers.

Only the row's owner can set privacy, and only on their own row: a shared row is
a row there is nobody to hide from (`TRANSACTION_PRIVATE_NOT_OWNER`). This relies on
C1.

**Personal views.** I did not generalize `storage_views` — those are *named* storage
views, a different entity. The Monarch complaints ("the filter resets", "the column
comes back") are about "remember how I left the page", so a separate table
`view_preferences(user_id, workspace_id, scope, state jsonb)` with a unique key and
upsert. The server does not look inside `state`: the shape belongs to the page. Wired into
the transaction list (owner and currency filters); a restored owner is checked against
the member list, otherwise a departed partner would leave a filter giving an empty page.

**Where.** Migrations [1787010000000](backend/src/migrations/1787010000000-AddPrivateTransactions.ts)
and [1787020000000](backend/src/migrations/1787020000000-AddViewPreferences.ts) (need
db-approved), `common/utils/transaction-privacy.util.ts`, `modules/categories/private-category.ts`,
`modules/transactions`, `modules/review-inbox`, `modules/view-preferences` (new),
frontend: `useViewPreference`, `lib/private-category.ts`, transaction card, list.

**Verification.**
- Unit: redaction spares the owner and hides from others, keeps the amount and date,
  nulls the original category; "private and nobody's" reads as hidden.
- E2e `transaction-privacy.e2e-spec.ts` (10 cases), the main one — **the sum of visible rows
  equals the displayed total**, and both category pictures match for the owner and the partner
  (`Advertising 70, Private 70`), so there is nothing to subtract.
- E2e `view-preferences.e2e-spec.ts` (6 cases): upsert instead of growing rows, everyone has
  their own view, an unknown page → 400.
- Mutations: disabled redaction and an unmoved category each fail a test.
- Live stand: the owner sees "Jewellery shop", the partner — "—" with the same amount; the report
  for both is `[('Advertising', 70), ('Private', 70)]`, total 140 = the sum of the partner's
  visible rows. The filter survived a reload, the card has a "Hide from the others" checkbox with
  an explanation.
- Backend unit 4163 of 4165 (the red `static-assets.util.spec.ts` is pre-existing),
  e2e privacy/view-preferences/owner/reviewer/transactions — 48 of 48. Frontend for
  the affected areas — 123 of 123.

**What the UI showed and the tests did not.** The system `Private` was at first created with
`isEnabled: false`, to keep it out of pickers — and the row started being drawn as
"Private — select category", as if it needed fixing. Now the category is an ordinary
enabled one, and the client removes it from pickers (`lib/private-category.ts`).

### C4. Discussions where people argue about money — DONE (2026-10-05, not committed)

**How it was done.** `NoteEntityType` was extended with `transaction`, `budget`, `goal`,
`invoice`: a column and a foreign key per type, the `CHECK` rewritten to "exactly one of
six". There is still no polymorphic `(type, id)` pair — deleting a target takes the discussion
with it by cascade, with no manual cleanup.

The branching by type in the service was replaced with one `targets` table (type → column +
repository), so the next target type is one line, not one more branch in three
places (`requireTarget`, `targetColumns`, counters).

Mentions and `note.mentioned` were reused as is; the event's
`entityType` had to be widened from `'statement' | 'receipt'` to a string — the notification only builds
a link from it.

Frontend: the transaction card got a Notes tab with the same `NotesPanel` as on
a statement and a receipt. The backend already accepts budget, goal and invoice, the panel is not wired up there.

**Where.** Migration [1787030000000](backend/src/migrations/1787030000000-AddNoteTargets.ts)
(needs db-approved), `entities/note.entity.ts`, `modules/notes/notes.service.ts`,
`modules/notifications/events/notification-events.ts`, frontend: `hooks/useNotes.ts`,
`components/transactions/DetailsDrawer.tsx`.

**Verification.**
- E2e `note-targets.e2e-spec.ts` (8 cases): a note on a transaction and on a goal, targets do not
  mix, counters for a list, a target of another workspace → 404, an unknown type → 400,
  and two cases about deletion (below).
- Live stand: a note on a transaction mentioning the partner → they get a
  `note.mentioned` notification; in the UI the Notes tab shows it with the author and the buttons
  “Mark resolved” / “Delete”.
- Backend unit 4163 of 4165 (the red `static-assets.util.spec.ts` is pre-existing),
  e2e note-targets/privacy/view-preferences/reviewer/owner/workspaces — 70 of 70.

**What the test caught in the test itself.** At first it checked that deleting a goal takes the note
with it by cascade — it does not: goals are soft-deleted (`softRemove`), and that is right, because
a restored goal should come back with its discussion. The test was rewritten into two cases:
a soft-deleted goal keeps the note, a hard-deleted transaction takes it away.

### Owner filter in reports — DONE (2026-10-05)

A "Whose spending" control was added to the header of the Cash flow tab next to Export CSV; `owner`
goes to `/reports/cash-flow-map` (verified in the network log: `&owner=shared`). It is not
rendered for a one-person workspace. The other report endpoints have accepted the parameter
since C1, but do not have their own control yet.

### C5. A "who did what" feed for members — DONE (2026-10-05, not committed)

**How it was done.** A separate endpoint `GET /audit-events/activity` behind
`TRANSACTION_VIEW`, not behind `AUDIT_VIEW`. The full audit stays owner/admin and
keeps answering a member with 403.

The boundary is drawn **by entity type**, not by action: money and the plan are
the household's business, security and administration are the owner's business.
`HOUSEHOLD_ENTITY_TYPES` in [workspace-activity.ts](backend/src/modules/audit/workspace-activity.ts)
lists the former; anything new ends up outside by default until it is deliberately
added there.

The feed **returns neither `diff` nor `meta`**. This is exactly the junction with C3: a transaction's diff
contains the merchant and amount, and a private row is private from others. The description is safe by
construction — it names the changed *fields*, not their values, and takes the entity name from
`name`/`title`/`label`, which a transaction does not have.

Frontend: a "Who changed what" card on the Overview tab. For a one-person workspace
it is not rendered — every line would read as "you did this".

**Where.** `modules/audit/workspace-activity.ts` (new), `audit.service.ts`,
`audit.controller.ts`, frontend: `components/dashboard/WorkspaceActivityCard.tsx`,
`OverviewTab.tsx`. No migration needed — it reads the existing audit table.

**Verification.**
- Unit: admin types are not in the feed, money types are; `diff` and `meta` are dropped and
  the output has no merchant value; actor name fallbacks (name → e-mail → label → "—").
- E2e `workspace-activity.e2e-spec.ts` (7 cases): a member reads the feed, the full audit
  gives them 403, the invitation event (`workspace_member`) did not get into the feed but is in the full
  audit; another workspace is empty; `limit` works.
- Mutations: returning `diff` to the feed and adding `workspace_member` to the type list each fail
  a case.
- Live stand: the member sees both entries and a `403` on the full audit, there are no lines with "Jewellery
  shop" or "Anniversary" in the feed; in the UI the card shows three lines with name,
  description and time.

**Dead code removed.** `frontend/app/lib/workspace-activity-access.ts` with its test: nothing
referenced it, and its assertion "member → false" would have directly contradicted the
new feed if anyone had wired it up.

**A bug found by the live feed.** The feed said "Changed transaction: paymentPurpose,
**isPrivate**…" for an edit that did not touch privacy. The cause is in C3:
`updateDto.isPrivate = undefined` on a no-op **creates** the key, `Object.assign` copies
it onto the row, and the audit sees a change. Replaced with `delete`; covered by the unit test
`transaction-privacy-noop.spec.ts` (the mutation is caught). Along the way: the biome rule
`noDelete` suggests exactly the assignment that was the bug — suppressed with a
reason.

### Noisy description in the audit — FIXED (2026-10-05, not committed)

**My own hypothesis turned out to be wrong.** I wrote that "`after` is incomplete". A probe against
a stored audit row showed the opposite: the `diff` itself is correct — on a single-field
edit exactly `updatedAt` and `paymentPurpose` differ. The noise was born in building the
description.

**The real cause.** Ledger columns are declared
`@Column({ select: false, insert: false, update: false })` — they are deliberately not loaded and not
written. On a loaded row they are `undefined`, so when the snapshot is saved into jsonb
they simply vanish; in the copy returned from `save()` they come back as `null`.
`getChangedFieldKeys` compared through `JSON.stringify`, where `undefined` gives `undefined`
and `null` gives the string `"null"`, and counted that as a change. Hence "Changed transaction:
paymentPurpose, ledgerPostedAt, ledgerError and 1 more" on a rename.

The data is not corrupted by this: `update: false` means that TypeORM does not write
these columns.

**How it was fixed.** One helper `hasChanged` in
[audit-description.service.ts](backend/src/modules/audit/description/audit-description.service.ts):
a missing key and an explicit `null` are one and the same "nothing". This fixes the whole class of noise
for all entities at once, not three column names in an exclusion list.

**Verification.**
- Unit: a field the row did not load does not get into the description; a really cleared one
  (value → null) and a really filled one (null → value) still do;
  a missing key equals an explicit null.
- Mutation: going back to a bare `JSON.stringify` fails two cases.
- Live stand, the same transaction before and after:
  `Changed transaction: paymentPurpose, ledgerPostedAt, ledgerError and 1 more`
  → `Changed: paymentPurpose`. An edit of three fields reads as
  `paymentPurpose, transaction category, categorySource and 2 more` (all real),
  clearing a comment — `Changed: comments`.
- Backend unit 4177 of 4179 (the red `static-assets.util.spec.ts` is pre-existing),
  e2e activity/privacy/transactions — 33 of 33.

**What was left untouched.** The `before`/`after` snapshots still store the whole row
(~70 keys, including the nested category object) for every event. For a bulk edit of
500 transactions that is 500 pairs of such snapshots. I did not touch it: undoing a deletion restores
the row precisely from the full `before`, so trimming is a separate task with its own risk.

### What we deliberately do not do

- A summary across several workspaces at once. YNAB people really do keep 2–3 budgets,
  but for us workspaces are also tenant isolation and tax jurisdiction; a "common
  dashboard over all of them" breaks both the `workspaceId` discipline and `x-workspace-id`. The right
  answer to their pain is ownership inside one workspace (C1), not an aggregate over different ones.
- Automatic division of an expense by percentages (from Actual #4598). C1 first: set
  owners on the parts of a split by hand. Percentages are a separate feature, if someone asks.
- Debts between members ("who owes whom how much"). We already have `reimbursement_of_id`;
  after C1 it starts to read as "I paid, my partner paid me back". A separate
  Splitwise module is not needed.

## 7. For Symon to decide

1. ~~C0: `canEditCategories`/`canEditDataEntry`~~ — decided: turned into working permissions,
   a missing key means "no". Done.
2. ~~C3: a private transaction in household totals~~ — decided: option C, the row
   is visible with amount and date, merchant/purpose/category are hidden, the category is moved
   to `Private` for everyone. Done.
3. Order: C0–C5 are closed — the plan is fully carried out.
4. ~~Owner filter in the reports header~~ — done on the Cash flow tab.
   The other reports accept the parameter but have no control — add it if needed.
5. The notes panel is wired only to the transaction card. The backend accepts budget, goal and invoice
   — wire them up when we get to their screens.
5. C2 by default puts the Review queue in "Mine" for a household. This is what Monarch users
   ask for, but it means the partner's rows are not visible by default —
   the "Everyone" switch is next to it. If you want it the other way round, it is a one-line change in
   `useDefaultReviewer`.
6. The `owner` condition in rules does not fire on the first import pass (the owner is not yet
   known). If it needs to be otherwise, classification will have to be split into two passes.
