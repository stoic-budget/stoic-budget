Below is the implementation plan for the Dashboard as the first screen. I am writing it so that you can hand out tasks to yourself or a developer right away.

0) Dashboard goal and rule

Goal: answer the user within 10 seconds:
	•	what is happening
	•	what requires action
	•	where a click takes us

Rule: every card and block leads to a specific screen with a filter.

⸻

1) Define the “sources of truth” (data)

You currently have entities such as:
	•	Statements (statements/PDF)
	•	Receipts (receipts from Gmail + pdf/attachments)
	•	Operations/Transactions (operation rows)
	•	Work queue statuses (Submit / Approve / Pay)
	•	Categories / Merchants / Counterparties
	•	Tables (export tables)
	•	Payments (if you make Pay a separate entity)

Need to settle: which KPIs are calculated from “transactions” and which from “documents”.

⸻

2) Dashboard composition: blocks and metrics

A) Top row: Summary cards (4–6 of them)

Minimum set:
	1.	Total expense (for the period)
	2.	Total income (for the period)
	3.	Net flow (income - expense)
	4.	Transactions count
	5.	Unapproved cash count
	6.	Pay: pending / overdue count (if Pay is enabled)

Period: 7d / 30d / 90d switch (as in Reports).

Clicks:
	•	Expense → Spend over time filtered by type=Expense + period
	•	Unapproved cash → Unapproved cash
	•	Pay pending → Pay (status=pending)
	•	Overdue → Pay (status=overdue)

⸻

B) Action required (the most important block)

A “what to do” list, 5 rows at most:
	•	N statements need review (there are parsing warnings / flagged rows)
	•	N receipts missing category
	•	N duplicates found (if duplicate logic exists)
	•	N unapproved cash items
	•	N pay items overdue / due soon

Each row = a link to a screen with a ready-made filter.

⸻

C) Cash flow chart

A simple chart by day/week:
	•	income line
	•	expense line
Optional: stacked bars by category, but later.

Click on a point/bar → list of that day's operations with a filter.

⸻

D) Top blocks (2 columns)
	1.	Top spenders (top 5) for the period
	2.	Top categories (top 5) for the period

Every item is clickable → Statements/Operations list filtered by merchant/category.

⸻

E) Recent activity (feed)

Last 10 events:
	•	uploaded statement
	•	parsed completed
	•	export table created
	•	category changed
	•	payment created/paid

This can be taken from the audit log, but in a “human” form.

⸻

3) Period and time zone logic
	•	One time zone everywhere: workspace timezone (or user).
	•	The period is based on transaction date, not upload date (except for the “uploads trend” block).

⸻

4) Backend: 1 aggregating endpoint

Build one endpoint that returns everything the Dashboard needs for the selected period.

Example:
GET /api/dashboard?workspaceId=...&range=30d

Response:
	•	summary: totals, counts
	•	actions: array {type, count, linkParams}
	•	timeseries: [{date, income, expense}]
	•	topMerchants: [{id, name, amount}]
	•	topCategories: [{id, name, amount}]
	•	recentActivity: [{type, title, ts, meta}]

Plus: caching for 30–60 seconds or by key (workspace + range).

⸻

5) SQL/calculations (what to compute)

Summary
	•	sum(expense), sum(income) over transactions
	•	count(transactions)
	•	count(unapproved_cash)
	•	count(payments pending/overdue)

Actions
	•	statements_with_warnings: count(statement where parsingWarnings>0 and status in reviewable)
	•	transactions_without_category: count(transactions where category_id is null)
	•	duplicates: count(duplicate groups) or count(items flagged duplicate)
	•	unapproved_cash: count
	•	pay_overdue: count(payments where dueDate < today and status != paid)
	•	pay_due_soon: count(payments where dueDate between today..today+7)

Timeseries

group by day (if 7/30) or week (if 90)
	•	income sum
	•	expense sum

Top

group by merchant_id / category_id order by sum desc limit 5

Activity

If there is an audit log: normalise events into a “feed”
If not: assemble it from the latest changes in statement/receipt/transaction/payment.

⸻

6) Frontend: components and UX

Layout
	•	Header: range switch + workspace selector (if needed)
	•	Grid:
	•	Row1: SummaryCards
	•	Row2: ActionRequired (left) + QuickActions (right)
	•	Row3: Chart (full)
	•	Row4: TopMerchants + TopCategories
	•	Row5: RecentActivity

Loading states
	•	skeleton for cards
	•	chart placeholder
	•	empty state (“Upload your first statement”)

Empty state (important)

If there is no data:
	•	a large “Upload statement” CTA
	•	small items “Connect Gmail”, “Connect Google Drive”
	•	show “how it works” in 3 steps

⸻

7) Navigation and filters (so that everything leads where it should)

Define a single query params format:
	•	type=expense|income
	•	range=30d
	•	categoryId=...
	•	merchantId=...
	•	status=...
	•	needsReview=true
	•	missingCategory=true

The Dashboard builds links from these parameters.

⸻

8) Roles (if you plan them)

The MVP can do without roles, but leave room for:
	•	owner: sees everything
	•	accountant: sees review/approve/pay
	•	member: submit only

⸻

9) Work plan by stage (an honest MVP)

Stage 1 (fast, 2–4 days)
	•	summary cards
	•	action required
	•	timeseries chart
	•	backend endpoint

Stage 2
	•	top merchants/categories
	•	recent activity
	•	proper empty states

Stage 3
	•	“Due soon / overdue” if Pay is ready
	•	smart insights (anomalies, spikes)

⸻

10) Test cases
	•	empty workspace
	•	statements only, without categories
	•	multi-currency (if present)
	•	timezone edge (day rollover)
	•	large number of operations (pagination does not break aggregates)
	•	dedup (if enabled)