# Invoicing in Stoic Budget versus user pains (Reddit + HN) — audit and plan

> User quotes here were translated back from Russian notes, so they are not the authors' exact words.

Date: 2026-10-02. Status: research + code audit; **phase A and all of phase B are implemented** (see §11).

> Update 2026-10-02: phases A and B are done and covered by tests, and separately the KZT default was removed across the whole application. Phases C–E (partial payments, catalogue and estimates, e-invoicing) have not been started.

## 1. Summary

Our invoicing is done **right on the inside**: there are no numbering gaps (the counter is taken in the same transaction as sending), sending is atomic (number + PDF + receivable + Dr AR / Cr Revenue posting — all or nothing), a draft does not touch the books, only a draft can be deleted, void reverses the posting, everything is audited with `isUndoable`. This is better than most competitors people complain about: broken numbering and “backdated editing” are exactly what draws the loudest complaints in r/xero.

But **on the outside, from the user's side, there is almost no invoicing**. The `Send` button sends nothing to the client: it assigns a number and generates a PDF that the user has to download and attach to an email by hand ([invoices.service.ts:186](../../backend/src/modules/invoices/invoices.service.ts#L186), `MailerService` is not wired into the invoices module at all). The PDF itself has **no seller details** — no name, no address, no IIN/BIN/VAT number, no bank details, no logo ([invoice-document.ts:28-90](../../backend/src/modules/invoices/invoice-document.ts#L28)). Such a document is not an invoice in any jurisdiction: the client has nowhere to pay and nothing to claim. There are no reminders for overdue invoices: the scheduler explicitly skips receivables ([payables.scheduler.ts:29](../../backend/src/modules/payables/payables.scheduler.ts#L29)). There are no partial payments, no credit notes, no estimates, no online payment.

And these are exactly the things that make people on Reddit switch products. By frequency of mentions in 353 posts with the word *invoice* in the title, taxes and e-invoicing come first (143, but the theme is the noisiest in false positives) and chasing debts (76). By strength of reaction — invoice delivery and document quality: that is where posts collect dozens of upvotes (“templates look awful” — 123, “Quickbooks emails my clients without my consent” — 52). Allocating uneven money is mentioned less often (32), but it is the most labour-intensive manual work of all.

Three blockers that must be closed before everything else:

1. **PDF without seller details** — the invoice is legally unusable. Fixed in days, costs the least, and without it the rest is pointless.
2. **`Send` sends nothing** — and yet we have a structural advantage: SMTP is already per-workspace ([mailer.service.ts:11](../../backend/src/modules/mailer/mailer.service.ts#L11)), so the email would go out from the user's own domain. This is a feature people have been asking Xero for since 2013 and still have not got.
3. **The status filter in the invoice list does not work**, and a paid invoice can be voided through the API — the `paid`/`overdue` status is computed in memory and never written to the DB (see §6, bug 1).

Plus one strategic risk: with `currency: 'KZT'` by default the main market is Kazakhstan, where from 2026 issuing an ESF (electronic VAT invoice) through IS ESF is mandatory for VAT payers, and the rule “no ESF needed if the deal is under 1000 MCI” has been **removed**. In the EU, B2B mandates are already rolling in (Belgium — from 01.01.2026, Poland KSeF — 02/04.2026, France — 09.2026, Germany — 2027/2028). In these countries a PDF stops being an invoice. This is not a task for this quarter, but positioning “invoicing for SMB” without an e-invoicing plan has an expiry date (§8).

## 2. Method and sources

Reddit is not directly accessible (WebFetch and the built-in browser block reddit.com, pullpush forbids agent access). The data is from the Arctic Shift archive, followed by manual sampling and reading. Hacker News — via the Algolia API. Mandate dates — web search, links in §8.

| Source | Posts | Of which about invoicing | Window |
|---|---|---|---|
| r/xero | 1000 | 309 (116 with the word *invoice* in the title) | 2025-08 – 2026-10 |
| r/QuickBooks | 1200 | 144 (82) | 2026-05 – 2026-10 |
| r/freelance | 1200 | 57 (43) | 2026-09 – 2026-10 |
| r/smallbusiness | 1400 | 56 (18) | 2026-09 – 2026-10 |
| r/Bookkeeping | 800 | 52 (31) | 2026-07 – 2026-10 |
| r/Accounting | 1000 | 52 (6) | 2026-09 – 2026-10 |
| r/stripe | 800 | 87 (16) | 2026-07 – 2026-10 |
| r/sweatystartup | 800 | 48 (6) | 2026-04 – 2026-10 |
| r/FreshBooks | 124 | 34 (10) | 2021-05 – 2026-07 |
| r/InvoiceNinja | 37 | 29 (15) | 2021-01 – 2022-10 |
| r/smallbusinessuk, r/consulting, r/Entrepreneur, r/selfhosted | 3300 | 60 (12) | 2026 |
| **Total** | **11,661** | **928 (353)** | |
| Hacker News | 3 threads read in full | 113 / 94 / 67 pts | 2024–2026 |

Limitations to keep in mind:

- **Score and comment count in the archive are almost always 0–1**: Arctic Shift captures a post at creation. So only old posts can be ranked by popularity (r/xero, r/QuickBooks, r/FreshBooks), and recent ones (r/freelance, r/smallbusiness) only by content.
- **r/freelance and r/consulting are almost useless as to post body**: 1184 of 1200 r/freelance posts and 716 of 800 r/consulting posts are in the archive as `[removed]`/empty. Only the titles remain — fine for counting themes, not for quotes.
- **r/wave_accounting is empty in the archive** (0 posts); Wave is covered only by mentions from other subs.
- **The theme frequencies below are rough**: counted by keywords in the title and body of the 353 posts with the word *invoice* in the title. There is overlap (one post falls into several themes), I discarded false positives on the words `bill`/`fee`/`tax` by hand while reading, but the figures should be read as an order of magnitude, not as a metric.
- r/QuickBooks and r/xero are over-represented: they are the loudest communities, and complaints there skew towards “the vendor broke what used to work” (UI changes, prices, forced features) rather than “a feature is missing”.

## 3. What we have implemented now (per the code)

| Capability | Where | State |
|---|---|---|
| Draft → sent → paid/overdue → void | [invoices.service.ts](../../backend/src/modules/invoices/invoices.service.ts) | exists |
| Gapless numbering, per-workspace prefix | [invoice-counter.entity.ts](../../backend/src/entities/invoice-counter.entity.ts), `nextInvoiceNumber` (:453) | exists |
| Line items with tax rate and income category | [invoice-line-item.entity.ts](../../backend/src/entities/invoice-line-item.entity.ts) | exists |
| PDF (pdfmake) | [invoice-document.ts](../../backend/src/modules/invoices/invoice-document.ts) | exists, but without seller details |
| Receivable (`Payable` direction=receivable) on send | `send` (:244) | exists |
| Dr AR / Cr Revenue / Cr VAT posting, reversal on void | [ledger-posting.service.ts:258](../../backend/src/modules/ledger/ledger-posting.service.ts#L258) | exists |
| Marking as paid (linking a transaction or a cash payment) | [payables.service.ts:157](../../backend/src/modules/payables/payables.service.ts#L157) | exists, only “for the full amount” |
| Clients (name, email, address, tax id, currency) | [client.entity.ts](../../backend/src/entities/client.entity.ts) | exists, narrow |
| Recurring invoices | [invoices.scheduler.ts](../../backend/src/modules/invoices/invoices.scheduler.ts) | exists, but only creates drafts |
| Bulk import of invoices from a file | [entity-imports/targets/invoices.target.ts](../../backend/src/modules/entity-imports/targets/invoices.target.ts) | exists |
| Invoices as a source for custom tables | [custom-tables/sources/invoices.source.ts](../../backend/src/modules/custom-tables/sources/invoices.source.ts) | exists |
| Audit of all operations, undo for create/update/delete | `@Audit` in [invoices.controller.ts](../../backend/src/modules/invoices/invoices.controller.ts) | exists |
| INVOICE_*/CLIENT_* permissions | `@WorkspaceAuth` in the same place | exists |
| **Sending to the client (email/messenger)** | — | **none** |
| **Seller details / brand / logo** | — | **none** |
| **Overdue reminders** | — | **none** |
| **Partial payments, deposits, allocation** | — | **none** |
| **Credit notes** | — | **none** |
| **Estimates/quotes → invoice** | — | **none** |
| **Online payment / payment link / client portal** | — | **none** |
| **Services/products catalogue** | — | **none** |
| **Time tracking, billable expenses** | — | **none** |
| **AR ageing report** | — | **none** |
| **Payment terms (net 30), late fee** | — | **none** |
| **E-invoicing (ESF / Peppol / XRechnung)** | — | **none** |

## 4. User pains and our status

Below are the themes in order of frequency. Status: ✅ closed, ⚠️ partial, ❌ not closed, 🔴 done worse than competitors.

### 4.1. Invoice delivery: the email did not arrive / went to spam / came from someone else's domain ❌🔴

The most bitter theme, because it hits money directly.

- “My invoices land straight in ‘deleted’, in one case in spam. I checked the email with a scoring service — 6/10… I wrote to Xero support several times, no reply, they have no phone” — [r/xero 1whdg3x](https://reddit.com/comments/1whdg3x).
- “Asked for since 2013 and finally being done: sending invoices from your own domain… An invoice from a `post.xero.com` address the client does not recognise reads as phishing, and some clients are reluctant to pay it by card. Anyone can put your logo into their Xero account and send an invoice that looks like yours” — [r/xero 1ukqkwm](https://reddit.com/comments/1ukqkwm) (14 pts).
- “Seven phishing emails in a week, all from `messaging-service@post.xero.com`, all passed authentication” — [r/xero 1skfle8](https://reddit.com/comments/1skfle8) (19 pts).
- “The well-known problem: emails to live/outlook/hotmail do not arrive… I pay for the service, the invoices don't arrive, and I don't get paid” — [r/QuickBooks 1vrcida](https://reddit.com/comments/1vrcida).
- “It hasn't worked for 7 days, 8 hours on the phone with support, the answer is ‘a known technical issue’” (invoices not going out at all) — [r/FreshBooks 1bv6t6h](https://reddit.com/comments/1bv6t6h).
- “The problem is not the payment but getting the client to open the notification at all. Inboxes are overflowing, invoices get lost or go to spam. I've seen tools that send the invoice to WhatsApp” — [r/xero 1qkxdvh](https://reddit.com/comments/1qkxdvh).
- “I send a PDF by email, like everyone. It drops into an inbox with 400 other emails, I don't know whether it was opened, and three weeks later I write ‘just bumping this’ as if I'd done something wrong. A friend switched to a link instead of an attachment — he sees when it was opened, and it sends reminders by itself. Says he gets paid a week faster on average” — [r/smallbusiness 1wu3z5m](https://reddit.com/comments/1wu3z5m).

**Ours**: there is no sending at all, the user downloads the PDF and writes the email themselves. This is worse than any competitor.
**Our trump card**: `MailerService` already takes SMTP from the workspace settings ([mailer.service.ts:11](../../backend/src/modules/mailer/mailer.service.ts#L11)) — so the email goes out **from the user's domain, with its reputation, its SPF/DKIM**, and we don't have to spend years “asking the vendor” for it. Plus the system already has outgoing Telegram ([telegram.service.ts:351](../../backend/src/modules/telegram/telegram.service.ts#L351)) — a delivery channel that competitors lack and that people explicitly ask for.
**What to do**: send by email with the PDF attached + a link to a hosted invoice page; a second channel — Telegram; a delivery log (sent/SMTP error/opened) right on the invoice card.

### 4.2. Chasing debts: reminders, late fees, communication history ❌ (76 mentions)

- “I spend 2–3 hours every week on emails and messages ‘hi, just checking on the invoice’. Half the clients pay within a couple of days, the rest I chase for weeks. My ‘system’ is a spreadsheet and a calendar reminder, so I forget half and get the money even later” — [r/sweatystartup 1tuyibw](https://reddit.com/comments/1tuyibw) (5 pts, the top of the theme in the sub).
- “I have 20 clients. 10 pay by direct debit, the rest have to be chased by email. Can reminders be set up for just those ten?” — [r/xero](https://reddit.com/r/xero) (Payment Reminders for Certain Customers).
- “The invoice is overdue. Someone from accounting writes. The client doesn't reply, a couple of days later they write again. Meanwhile the salesperson hears ‘we'll pay on Friday’. Friday passes. Then the client replies to the old email asking for a copy, and nobody notices they have already talked to sales. A week later a partial payment arrives with a useless reference” — [r/Accounting 1wpwlqs](https://reddit.com/comments/1wpwlqs).
- A separate market feeds on this gap: “$79/month for overdue invoice reminders for QBO (I'm not Intuit)” — [r/QuickBooks 1w60pbg](https://reddit.com/comments/1w60pbg); in r/xero there were at least 4 posts in a year “I built a tool that chases overdue invoices in Xero”.

**The flip side that must not be missed**: auto-reminders that the vendor switched on by itself are the second angriest theme overall. “Is anyone else furious that QuickBooks sends our clients unauthorised ‘complete your payment’ emails after the client has viewed the invoice? It looks extremely unprofessional… it can't be turned off” — [r/QuickBooks 1wsjzsz](https://reddit.com/comments/1wsjzsz) (39 pts); “By default QB sends my client reminders and overdue notices without my knowledge or consent. Who is actually running my business?” — [r/QuickBooks 1w43cr5](https://reddit.com/comments/1w43cr5) (52 pts).

**Ours**: not a single reminder. The scheduler deliberately skips receivables ([payables.scheduler.ts:29-30](../../backend/src/modules/payables/payables.scheduler.ts#L29): “'payable.overdue' is the wrong thing to tell someone about money owed to them”). There are no `invoice.*` notification types in [notification.entity.ts](../../backend/src/entities/notification.entity.ts).
**What to do**: a reminder sequence with a schedule relative to the due date (−3 / 0 / +7 / +14), **off by default**, enabled per client or per invoice; the draft email is shown to the user before sending; on the invoice card — a feed of “what was sent and when, what was promised”. A late fee is a line on the invoice, not an automatic charge.

### 4.3. Uneven money: partial payments, deposits, one payment across several invoices ❌ (32 + 36 about matching)

- “A client underpaid an invoice. Most likely I'll have to go to court for the rest. How do I record this payment against the invoice without editing the invoice and without writing off the balance as a loss?” — [r/xero 1voihuv](https://reddit.com/comments/1voihuv).
- “A client sends a single transfer of $18,450 and a separate PDF — a remittance saying it covers 4 invoices minus an unapplied credit and a $25 wire fee. Bank rules in QBO break because the amount matches no open invoice. Someone opens the PDF by hand, finds each invoice and types in partial amounts” — [r/smallbusiness 1wtgysm](https://reddit.com/comments/1wtgysm).
- “A client receives about 50 payments a month against one invoice… is there a way to match many payments to one invoice, not one at a time?” — [r/QuickBooks 1v84i4c](https://reddit.com/comments/1v84i4c).
- “Large clients pay >$100,000 a week, invoices are split into amounts from $70 to $1500, sometimes more than 200 payments on one ACH. In QB desktop you have to mark invoices paid one at a time” — [r/QuickBooks 1v5qrnn](https://reddit.com/comments/1v5qrnn).
- “A project runs for weeks: we take a deposit, then 1/3, 2/3 and a final payment. I want to send one invoice and have it remind by itself and deduct from the total” — [r/QuickBooks 1vun26u](https://reddit.com/comments/1vun26u).
- “Credit notes across several invoices have to be applied one at a time… and the remittance doesn't make clear what happened” — [r/xero 1sk0fi4](https://reddit.com/comments/1sk0fi4).
- “Why can't I just match income/payments to invoices?” — [r/FreshBooks 1ic23w0](https://reddit.com/comments/1ic23w0).

**Ours**: 🔴 the model is fundamentally single-shot. A `Payable` has one `amount` and one `linkedTransactionId`; `markAsPaid` sets the status `PAID` for the whole thing ([payables.service.ts:197](../../backend/src/modules/payables/payables.service.ts#L197)), and picking a candidate payment requires an **exact amount match** — the comment on `findPaymentCandidates` says as much (“same currency, amount and direction”). So none of the three real cases — underpayment, one payment across several invoices, processor fee — can be matched here at all.
**What to do**: a table of payments per invoice (`invoice_payments`: amount, date, transaction, type — payment/credit/write-off), `amountPaid`/`amountDue` on the invoice, a `partially_paid` status; allocation of one transaction across several invoices; a separate line for the processor fee.

### 4.4. Taxes on the invoice: rates, inclusive/exclusive, reverse charge ⚠️🔴 (143 mentions, the noisiest theme)

- “I work in TX, services at the client's home, tax is calculated by each client's jurisdiction (some have 3–4)… two clients are missing one jurisdiction on the invoice, a third has the right jurisdictions on the invoice but ended up in someone else's in the report. QB said it won't help because my plan has no tech support” — [r/QuickBooks 1v4skyc](https://reddit.com/comments/1v4skyc).
- “The way tax is displayed on invoices changed, I can't get it back” — r/xero; “how to change the invoice title from *tax invoice* to *invoice*” — r/xero.
- “Most free invoice generators handle Indian GST (CGST/SGST/IGST), VAT and US sales tax incorrectly” — r/freelance (title, body removed).

**Ours**: there is a rate per line, but the invoice **duplicates the tax maths** instead of the shared `computeTax` and **ignores both rate flags**: `isInclusive` and `isReverseCharge` ([invoices.service.ts:395-440](../../backend/src/modules/invoices/invoices.service.ts#L395) versus [tax-calculation.ts:64](../../backend/src/modules/tax/tax-calculation.ts#L64)). Meanwhile all rates adopted from a jurisdiction are created with `isInclusive: true` ([jurisdiction-adoption.service.ts:107](../../backend/src/modules/tax/jurisdiction-adoption.service.ts#L107)). There is no “prices include tax” switch on the invoice, although it is standard in Xero/QBO. The system can detect reverse charge (EU, different countries, a VAT number is present — [tax-assignment.service.ts:91](../../backend/src/modules/tax/tax-assignment.service.ts#L91)), but `Client` has no “country” field, and `InvoicesService` does not call `TaxAssignmentService` at all — while `TaxModule` is imported into the module and unused ([invoices.module.ts:20](../../backend/src/modules/invoices/invoices.module.ts#L20)). The result: an EU freelancer invoicing another EU country gets VAT charged instead of 0% + a “reverse charge” note. The PDF has neither a breakdown by rate nor the mandatory wording.
**What to do**: call `computeTax`; an inclusive/exclusive switch on the invoice; `country` on the client and reverse charge through the existing engine; a breakdown by rate and the mandatory notes in the PDF.

### 4.5. Template, brand, details in the document ❌ (32 mentions)

- “We were on QuickBooks Desktop for years and moved to QBO… the templates look awful. Our invoices and packing slips went from professional to amateur. Getting decent documents for a client should not be this hard” — [r/QuickBooks 1wq1zj2](https://reddit.com/comments/1wq1zj2) (123 pts).
- “I started sending out 300 invoices and sent them in the ‘modern’ style, which **does not have our bank details**, never mind the memo” — [r/QuickBooks 1v809af](https://reddit.com/comments/1v809af).
- “I would pay extra just to get the classic invoice view back… they took a refined, efficient entry screen and turned it into a bloated modern corporate interface” — [r/xero 1trvnli](https://reddit.com/comments/1trvnli) (26 pts); “the new invoice screen loads much slower” — [r/xero 1tuljgp](https://reddit.com/comments/1tuljgp) (22 pts).
- “Can't add a logo: it says the file name is too long or invalid” — [r/QuickBooks 1vx8lbi](https://reddit.com/comments/1vx8lbi).
- “Invoice templates in QBO reset after every update” — r/QuickBooks.
- A freelance thread on HN about “dead simple invoicing” ([HN 40220699](https://news.ycombinator.com/item?id=40220699), 113 pts): nice templates and reports are what people are willing to pay for; “the main value is the link to accounting”.
- Self-host: “How do I remove InvoiceNinja branding from self-hosted?” — [r/InvoiceNinja onnqce](https://reddit.com/comments/onnqce).

**Ours**: 🔴 the PDF has no “From” block at all. No company name, address, IIN/BIN/VAT, bank details, logo, contract/PO number, payment terms. The title and labels are hard-coded in English, in a product with 21 locales. `Workspace` has not a single field for company details ([workspace.entity.ts](../../backend/src/entities/workspace.entity.ts)). There is no PDF preview before sending: `getPdf` serves the file only after `send` ([invoices.service.ts:141](../../backend/src/modules/invoices/invoices.service.ts#L141)).
**What to do**: a seller details entity (legal name, address, tax ids, bank, logo, signature, contacts) + document localisation by the client's locale + draft preview. This is the cheapest and most visible work in the whole list.

### 4.6. Numbering, edits, void and credit notes ✅ / ❌ (28 mentions)

- “OH MY GOD. Stop overwriting invoice numbers… We use an external platform with its own number format. This is one of my main problems with this garbage software” — [r/xero 1wc3mac](https://reddit.com/comments/1wc3mac) (16 pts), plus a separate post “Stop overwriting invoices numbers mid typing”.
- “Accidentally imported hundreds of wrong invoices into Xero, and for some unknown reason they can only be voided, one at a time”.
- “Be careful copying invoices: the date used to be set to today, and now the original one stays. I didn't notice right away — and got receivables older than 90 days” — [r/QuickBooks 1wuyw83](https://reddit.com/comments/1wuyw83).

**Ours**: numbering is done right — the number is assigned only at the moment of sending, the counter increment is in the same transaction, an abandoned draft leaves no gap. This is exactly what people complain about. ✅
**What is missing**: number series and templates (only a prefix, no yearly reset and no date tokens), bulk operations, the ability to set your own number on import.
**Closed in phase C** (step 13): credit notes with their own numbering, a reversing posting and application to one or several invoices — a paid invoice can now be corrected without pretending it does not exist.

### 4.7. Recurring invoices ⚠️ (14 mentions)

- “Xero users: has a recurring invoice ever silently failed to go out?” — [r/Bookkeeping 1wv7sn4](https://reddit.com/comments/1wv7sn4).
- “Is there a hack to get annual price indexation to work automatically in invoices?” — [r/QuickBooks 1tyidqa](https://reddit.com/comments/1tyidqa); “built a tool that bulk-updates prices in Xero recurring invoices”.
- “Moving from FreshBooks to QBO: 25 recurring invoices a month. Need ACH/card, recurring invoices, recurring charges from a saved card, reminders on the due date” — [r/QuickBooks 1uzv9nl](https://reddit.com/comments/1uzv9nl).

**Ours**: the template is cloned into a **draft** and that's it — nobody sends it and nobody finds out about it (there is no notification). So “recurring invoices” require a manual visit every month. Plus an end-of-month bug (§6, bug 2) and a hard-coded time of 08:00 server time without the workspace time zone. No price indexation.
**What to do**: a “create draft” / “create and send” mode on the template; a notification about a generated invoice; a correct month shift of the date; optional indexation.

### 4.8. Online payment, link, client portal ❌, but with caution (18 mentions)

People want the client to be able to pay in one click, and they measure it in days until the money arrives (§4.1). But the second half of the theme is rage at how vendors implement it:

- “QuickBooks charges a $25 flat fee for a client's ACH transfer” — [r/QuickBooks 1upul6f](https://reddit.com/comments/1upul6f) (36 pts).
- “STOP TOUCHING OUR INVOICES… staff accidentally click the new ‘Save And Charge’ button and initiate an ACH debit that nobody intended to make. This has to be removed, I can't turn it off in settings” — [r/QuickBooks 1up43s0](https://reddit.com/comments/1up43s0) (65 pts).
- “Is there really no way to turn off charging the saved payment method by default?” — [r/QuickBooks 1txehm8](https://reddit.com/comments/1txehm8).
- “QBO keeps turning the Affirm ad back on in our invoices” — [r/QuickBooks 1tredcu](https://reddit.com/comments/1tredcu).
- “ACH fees appear on client invoices without warning” — r/QuickBooks.

**Ours**: there are no payment providers anywhere in the code (neither Stripe nor PayPal). There is no public link to an invoice, although the project already has a public sharing pattern — [custom-table-shares.controller.ts:150](../../backend/src/modules/custom-tables/custom-table-shares.controller.ts#L150) with `@Public()`.
**What to do now**: a hosted invoice page by token (view, download the PDF, see the details and status, a “viewed” mark) — **without a payment provider**. This closes “a link instead of an attachment” and “I don't know whether it was opened” without dragging us into acquiring. A provider is a separate decision (§10), and if we do it, strictly as “pay by link”, with no cards on file, no automatic charges and no fees mixed into the invoice amount.

### 4.9. Estimate → invoice, time, billable expenses ❌ (19 mentions)

- “I want to convert an invoice into a retainer… the retainer burn-down report was very useful” — [r/FreshBooks 1f2m2qd](https://reddit.com/comments/1f2m2qd).
- “I spent months categorising expenses to a client and only now realised I should have ticked billable in order to invoice them. And there is no way to just open the client's page and find those expenses” — [r/QuickBooks 1vlok4a](https://reddit.com/comments/1vlok4a).
- “How do I handle proposals, recurring invoices and payments in a more connected way?” — r/Bookkeeping.
- An HN thread about Bonsai: the value is not in any single feature but in the fact that calendar → project → time tracking → invoice → taxes live in one place ([HN 40220699](https://news.ycombinator.com/item?id=40220699)).
- “Tired of bloated invoicing services at $40/month, built an estimate generator with mobile signature” — r/freelance.

**Ours**: none of this. Yet we **already have** receipts with line items, categories, transactions and custom tables — so “turning a client's expenses into invoice lines” is cheaper for us than for anyone.

### 4.10. Vendor price, tiers, vendor lock-in ✅ (structurally our strong side, 33 mentions)

- “QBO: up from $58.63 (04/2023) to $90.61 (08/2026) — +54.55% in three years” — [r/smallbusiness 1wng6ma](https://reddit.com/comments/1wng6ma) (19 pts).
- “Where are people going… between AI being shoved down your throat, lags, bugs, constant UI changes and price hikes” — [r/QuickBooks 1upx7n5](https://reddit.com/comments/1upx7n5) (82 pts).
- “FreshBooks jumped to $410/year — I moved to something more affordable” — [r/FreshBooks 1n18b2s](https://reddit.com/comments/1n18b2s).
- “I wouldn't send anything to this company after their privacy policy… I'll self-host Invoice Ninja” — HN.
- An accountant on r/QuickBooks collecting complaints: “prices rise, features move to higher tiers, bank feeds break” — [r/QuickBooks 1umo4o7](https://reddit.com/comments/1umo4o7).

**Ours**: self-hosted, no per-invoice price, no tiers, your own SMTP, your own data. We should not just “have” this but **say** it — in the README and on the landing page, in the same words people complain in.

### 4.11. Bank matching and processor fees ⚠️ (36 mentions)

- “Payments reconcile, deposits reconcile, and QBO says I'm off by many thousands” — [r/QuickBooks 1w67ck0](https://reddit.com/comments/1w67ck0).
- “How do you match bank payments to invoices when the amounts don't match?” — r/Bookkeeping.
- “A gross deposit of $2020: two payments of $1000 and two Jobber fees of $10. Plus a failed ACH for $1000…” — [r/Bookkeeping 1wc1dz3](https://reddit.com/comments/1wc1dz3).
- “Coding fees on invoices” — r/xero.

**Ours**: our dedup and account matching are strong (phase 0/1), but for receivables matching requires an exact amount (§4.3) and cannot subtract a fee. The work here is a continuation of the same mechanics already built for payables.

### 4.12. Import/migration ✅⚠️ (36 mentions)

- “Loads of third-party apps for importing invoices… I just need to import several invoices at once, because sales come from another system” — [r/QuickBooks 1vtm5sx](https://reddit.com/comments/1vtm5sx).
- “Migrating from Wave to QBO: several years of data — clients, invoices, services” — r/QuickBooks.

**Ours**: `entity-imports` with the `invoices` target already exists — a rare and valuable thing. Missing: keeping the **original** invoice number on import (here a number is assigned only by the counter) and batch export of invoices.

## 5. Gap map

| # | Pain | Frequency | Our status | Priority |
|---|---|---|---|---|
| 1 | The document has no seller details or brand | 32 | 🔴 none at all | P0 |
| 2 | The invoice is not delivered to the client | 18 + all of §4.1 | 🔴 none at all | P0 |
| 3 | `paid`/`overdue` status does not work in filters, a paid invoice can be voided via the API | — (our bug) | 🔴 bug | P0 |
| 4 | Overdue reminders (off by default) | 76 | ❌ | P1 |
| 5 | Partial payments, deposits, allocation of one payment | 32 | 🔴 the model does not allow it | P1 |
| 6 | Hosted invoice page + “viewed” mark | 18 | ❌ | P1 |
| 7 | Payment terms, late fee, PO number | — | ❌ | P1 |
| 8 | Credit notes | 28 (together with edits) | ❌ | P1 |
| 9 | inclusive/exclusive and reverse charge on the invoice | 143 (noisy) | ⚠️ ignored | P1 |
| 10 | AR ageing / “who owes how much and for how many days” | 76 | ❌ | P1 |
| 11 | Recurring: auto-send, notification, end of month | 14 | ⚠️ draft only + bug | P2 |
| 12 | Service catalogue, units of measure, discounts, negative lines | 19 | ❌ | P2 |
| 13 | Estimate/quote → invoice, deposit, retainer | 19 | ❌ | P2 |
| 14 | Billable expenses and receipts → invoice lines | 19 | ❌ (the data already exists) | P2 |
| 15 | Delivery via Telegram | 18 | ❌ (infrastructure exists) | P2 |
| 16 | Online payment by link | 22 | ❌ | P3, Symon's decision |
| 17 | E-invoicing: ESF (KZ), Peppol/XRechnung (EU) | 143 | ❌ | P3, but with a deadline |
| 18 | Time tracking | 19 | ❌ | do not do now |

## 6. Bugs and inconsistencies found during the audit

1. **The invoice status is never saved — the status filter does not work.** `withEffectiveStatus` ([invoices.service.ts:470-488](../../backend/src/modules/invoices/invoices.service.ts#L470)) sets `PAID`/`OVERDUE` only in the memory of the returned object. The DB keeps `sent`. Consequences: (a) the list filter builds `WHERE invoice.status = 'paid'` ([:105](../../backend/src/modules/invoices/invoices.service.ts#L105)) and always returns nothing — in the UI this is the “Paid/Overdue” selector in [InvoicesListView.tsx](<../../frontend/app/(main)/invoices/components/InvoicesListView.tsx>); (b) `void` checks `invoice.status === PAID` on a freshly loaded row ([:278](../../backend/src/modules/invoices/invoices.service.ts#L278)) — the check never fires, so **a fully paid invoice can be voided through the API**, reversing the revenue posting with the money already received; (c) the custom tables source offers `paid`/`overdue` filters that can never match ([invoices.source.ts:21](../../backend/src/modules/custom-tables/sources/invoices.source.ts#L21)). The unit test “refuses to void a paid invoice” passes only because the mock returns `status: PAID`. Fix: write the status to the DB when the receivable's status changes (or compute it in SQL with a join to `payables` and filter on the computed value).

2. **A recurring invoice loses a month at the end of the month.** `advanceIssueDate` does `setUTCMonth(+1)` ([invoice-recurrence.util.ts:12](../../backend/src/modules/invoices/invoice-recurrence.util.ts#L12)). Verified: `2026-01-31` → `2026-03-03`, `2026-03-31` → `2026-05-01`, quarterly `2026-01-31` → `2026-05-01`. The invoice for February is not issued at all, and the date drifts to the start of the following month for good. This is the same error people complain about in r/QuickBooks regarding “a copied invoice with someone else's date” — and it directly produces overdue receivables.

3. **The tax maths is duplicated and ignores the rate flags.** `recalculateTotals` and `postingLinesOf` ([:395](../../backend/src/modules/invoices/invoices.service.ts#L395), [:423](../../backend/src/modules/invoices/invoices.service.ts#L423)) compute `net * rate/100`, bypassing `computeTax`, which handles inclusive and reverse charge ([tax-calculation.ts:64](../../backend/src/modules/tax/tax-calculation.ts#L64)). All jurisdiction rates are created with `isInclusive: true`. For reverse charge (EU B2B) the invoice will charge VAT that should not be there, and the PDF will lack the mandatory note.

4. **N+1 in the invoice list.** `findAll` calls `withEffectiveStatus` on every row ([:121](../../backend/src/modules/invoices/invoices.service.ts#L121)) — a separate `SELECT` in `payables` for every invoice. Fixed by the same join as bug 1.

5. **`TaxModule` is imported into `InvoicesModule` and unused** ([invoices.module.ts:20](../../backend/src/modules/invoices/invoices.module.ts#L20)) — no provider from it is injected. Either remove it or (better) start using `TaxAssignmentService` per bug 3.

6. **A recurring invoice template can be sent, and it stays a template.** `isRecurring` is not reset on a sent invoice, the scheduler keeps cloning it. The behaviour may be intentional, but it is not described anywhere and the UI does not show which invoice is the template.

7. **The PDF cannot be viewed before sending.** `getPdf` requires `fileData`, which appears only in `send` ([:141](../../backend/src/modules/invoices/invoices.service.ts#L141)). Assigning the number is irreversible, and the document cannot be seen beforehand.

8. **`MailerService.SendMailParams` does not support attachments** ([mailer.service.ts:7](../../backend/src/modules/mailer/mailer.service.ts#L7)) — it will have to be extended to send the PDF.

9. **Small things in the model**: a line item has no unit of measure or discount, `quantity` cannot be negative (`@Min(0.01)`) — so no discount line and no refund; `Client` has no country (needed for reverse charge and e-invoicing), phone, contact person, payment terms or reminder settings.

Separately: `fileData` is stored as `bytea` in the `invoices` table itself, not through the `storage` module. At SMB volumes this is tolerable, but worth knowing — the database backup grows with every invoice.

## 7. Where we are already stronger than competitors

These things need not be finished but **protected and voiced**:

1. **Gapless numbering.** The number is taken by incrementing the counter inside the send transaction — an abandoned draft creates no hole, and an external system cannot overwrite the number.
2. **Atomic sending.** Number, PDF, receivable and posting are in one transaction. At competitors the typical complaint is “the invoice is paid but there's no money in the bank / the status got out of sync”.
3. **The invoice is in the accounting right away.** Dr AR / Cr Revenue / Cr VAT and reversal on void — freelance invoicing tools don't have this, and on HN it is called the main missing value.
4. **Own SMTP per workspace.** What people have been asking Xero for since 2013.
5. **Self-hosted, no per-invoice price and no tiers.** A direct answer to +55% in three years at QBO and $410/year at FreshBooks.
6. **Audit with undo on every operation** — what is missing in stories like “a vendor update silently changed 13 years of my deposits”.
7. **Bulk import of invoices from a file** — rare even among the big players.

## 8. Expiry date: e-invoicing mandates

This is not a feature but a condition for operating in a market. Facts (confirmed by search on 2026-10-02):

- **Kazakhstan** (our default `KZT`): ESF through IS ESF is mandatory for VAT payers; from 2026 the rule that allowed not issuing an ESF for deals under 1000 MCI (4,325,000 ₸ in 2026) is **removed**, plus there is a new form and new rules. A VAT-paying user cannot legally replace an ESF with our PDF.
- **Belgium** — B2B via Peppol from 01.01.2026.
- **Poland** — KSeF: large companies from 01.02.2026, the rest from 01.04.2026.
- **France** — from 01.09.2026 large and mid-sized, from 09.2027 the rest (through a PDP, not Peppol).
- **Germany** — receiving e-invoices mandatory since 2025; issuing from 01.01.2027 with turnover >€800k for 2026, from 01.01.2028 — everyone (XRechnung/ZUGFeRD).
- **Italy** (SdI), **Romania** (e-Factura) — already mandatory; **Spain** — Verifactu, phased over 2026–2027.

What this means for the plan: **the format matters more than the network**. XRechnung/ZUGFeRD/Factur-X is XML (including embedded in a PDF), it can be generated and sent by ordinary email, without paying for Peppol access — this is discussed directly in [HN 42777669](https://news.ycombinator.com/item?id=42777669) (“nothing stops you from producing UBL and sending it by email”). For us the cheap and right first step is to **generate structured XML next to the PDF** (UBL/Factur-X) and offer it for download, and leave connecting to a network (Peppol access point, IS ESF API) as an integration with keys in `WorkspaceServiceSettings` (which already has `encrypted_secrets`). A self-hoster plugs in their own access — exactly the model we chose for bank sync.

## 9. Plan

Verification criteria are given for every step (CLAUDE.md §4). Estimates are rough, in one person's working days.

### Phase A. “An invoice you can send” — 5–7 days, P0

Without this the rest is pointless: right now the product cannot be used to issue an invoice.

1. **Seller details.** A per-workspace invoicing settings entity: legal name, address, tax ids (IIN/BIN/VAT), bank details (IBAN/BIC/account), contacts, logo, signature, default terms text. Migration + a screen in settings.
   → verification: e2e — create an invoice without details → `send` returns a clear error listing the unfilled fields; with details the PDF contains all the fields (assert on the PDF text).
2. **Redo the PDF**: a “From” block with details and logo, a “Bill to” block, payment terms and method, tax breakdown by rate, notes (reverse charge / exempt), a place for PO and remarks, localisation by the client's locale.
   → verification: golden test on the document (two locales, two rates, reverse charge) + manual review of the PDF.
3. **Draft preview.** `GET /invoices/:id/preview` generates the PDF on the fly, without assigning a number (DRAFT watermark).
   → verification: unit — the number and `fileData` are unchanged after preview.
4. **Fix bug 1** (status in the DB + join instead of N+1) and **bug 2** (end of month).
   → verification: unit on `advanceIssueDate` for 31.01/29.02/31.03 and quarterly; e2e — mark the receivable paid → `GET /invoices?status=paid` returns the invoice, `PUT /invoices/:id/void` returns 409.
5. **Fix bug 3**: `computeTax` instead of own maths + a “prices include tax” switch on the invoice.
   → verification: unit — an inclusive 12% rate, price 112 → subtotal 100, tax 12, total 112; exclusive 100 → 100/12/112.

### Phase B. “Delivery and chasing debts” — 8–12 days, P1

6. **Sending by email**: PDF attachment + email text (a template in the client's locale) + a delivery log (`invoice_deliveries`: channel, address, time, result, SMTP error). Extend `MailerService` with attachments. The `Send` button becomes “Send” with a dialog: to whom, subject, text, attach PDF.
   → verification: e2e with SMTP interception (nodemailer stub) — the email contains the attachment and the link; with SMTP not configured the invoice is still sent, but the log says “not delivered” and this is visible in the UI.
7. **Hosted invoice page** by token (the `custom-table-shares` pattern): details, line items, amount, status, a PDF download button, a `viewedAt` mark on first opening.
   → verification: e2e — opening by token without authorisation, `viewedAt` is set once; another workspace's token gives 404.
8. **Reminders**, off by default: a schedule relative to the due date at workspace level, override per client and per invoice; notification types `invoice.sent/viewed/overdue/reminder_sent`; the email text is editable; the UI clearly shows what will be sent and when.
   → verification: unit on the scheduler (invoice 7 days overdue, reminders on → one email, a second run → none); e2e — off by default, not a single email.
9. **Payment terms and late fee**: `paymentTerms` on the client (net N), automatic `dueDate`, a late fee line as an ordinary line item added by a button.
   → verification: unit — selecting a client with net 30 sets `dueDate = issueDate + 30`.
10. **AR ageing**: a report and an “owed to us” widget with buckets 0–30 / 31–60 / 61–90 / 90+, by client, with a drill-down into the list.
    → verification: e2e on a fixture of 4 invoices with different dates.

### Phase C. “Uneven money” — 8–12 days, P1

11. ✅ **Partial payments**: an `invoice_payments` table, `amountPaid`/`amountDue` on the invoice, a `partially_paid` status, several payments per invoice, one payment across several invoices, a processor fee line.
    → verification: e2e — invoice 1000, payments 400 and 550 + fee 50 → status `paid`, `amountDue = 0`; the ledger postings balance (AR closed to zero).
12. ✅ **Loosen matching for receivables**: pick candidates not by exact amount but by range and with the amount split across several invoices (reuse the `findPaymentCandidates` mechanics).
    → verification: unit — a transaction of 18,450 suggests an allocation across 4 invoices.
13. ✅ **Credit notes**: a separate entity with its own numbering, a reference to the invoice, a reversing posting and application to one or several invoices; void stops being the only way to correct.
    → verification: e2e — a credit note for part of a paid invoice → `amountDue` increased, the ledger balances, the credit note PDF contains a reference to the original invoice.

### Phase D. “Less manual input” — 10–14 days, P2

14. A services/products catalogue (name, price, unit, rate, income category) + autofill into line items.
15. Discounts (per line and per invoice), units of measure, negative lines.
16. Estimate/quote: a separate status, a “Quote” PDF, conversion into an invoice, partial invoicing (deposit / 1-2-3 payments).
17. Billable expenses: mark a transaction/receipt as relatable to a client and carry the line items over into an invoice.
18. Recurring: a “create and send” mode, a notification, the workspace time zone, optional indexation.
19. Delivery via Telegram as a second channel.
    → verification of each: e2e on the happy path + unit on the calculations; for 16 and 17 — that the source entity is marked “invoiced” and is not invoiced twice.

### Phase E. “E-invoicing” — by decision, P3

20. Generation of structured XML next to the PDF: UBL 2.1 / Factur-X (XML inside the PDF) — download and attachment to the email.
21. `country` on the client, reverse charge via `TaxAssignmentService`, mandatory notes.
22. Delivery integrations with keys in `WorkspaceServiceSettings`: IS ESF (KZ) and a Peppol access point (EU) — each optional, egress under the same rules as bank sync.
    → verification: XML validation against the schema in a test; for integrations — a DI-substitutable fetch, as in SimpleFIN.

What **not** to do now: time tracking (a separate product, Harvest/Toggl cover it, integration is cheaper), card-on-file acquiring (the main source of rage in r/QuickBooks), our own Peppol access point ($2k/year + audit, see the HN thread).

## 10. Open questions for Symon

1. **Online payment.** Do we do it at all? My option: only a “payment link” through a provider configured by the self-hoster themselves (keys in `WorkspaceServiceSettings`), with no cards on file and no automatic charges. Is a provider needed at all, or are bank details in the PDF + a hosted page enough?
2. **Partial payments: where the model lives.** A new `invoice_payments` table with the receivable as a summary, or extend `Payable` with payments (which then immediately gives partial payments for payables too)? The second is more honest, but touches the already working payables code.
3. **E-invoicing: priority.** KZ ESF (our default market, already mandatory) or EU XML (more potential users, deadlines 2026–2028)? Or only XML generation, with delivery being the user's concern?
4. **Seller details: where they live.** Fields on `Workspace`, a separate `invoice_settings` entity, or part of the future “business profile” from phase 1 (Home/Business)? The migration depends on this.
5. **Numbering.** Are series and a yearly reset needed (`INV-2026-0001`), and is a separate series needed for credit notes? In KZ and the EU this is usually mandatory.
6. **Bug 1 (voiding a paid invoice)** — should I fix it right away in a separate small PR or as part of phase A?

## 11. What was done on 2026-10-02 (phase A + KZT consolidation)

### Consolidation KZT → workspace currency

There is no KZT default in the code any more. `workspace.currency` became mandatory; existing NULLs are backfilled from `DEFAULT_CURRENCY` (USD by default) by migration `1786710000000-RequireWorkspaceCurrency`, which at the same time drops the DB default `'KZT'` from 12 columns (`balance_snapshots`, `budgets`, `clients`, `data_entries`, `goal_items`, `goals`, `invoices`, `payables`, `statements`, `subscriptions`, `transactions`, `wallets`). The migration was checked on a scratch database in both directions: NULL → the value from env, `'  eur '` → `'EUR'`, the column becomes NOT NULL.

- `common/utils/currency.util.ts` — `appDefaultCurrency()` and `currencyCodeOrDefault()`, the only place with a currency literal at all (`USD` as the last resort).
- `modules/workspaces/workspace-currency.service.ts` (+ its own small module) — a single “workspace currency” resolver for the write paths: wallets, budgets, goals, data-entry, payables, receipts, statements, invoices, clients, custom tables, gmail.
- Four copies of a private `normalizeCurrency` now delegate to the shared util (dashboard, balance, reports, payables), plus net-worth and goal-money.
- Parsing: KZT remains only where it is knowledge about Kazakhstan (the ₸ symbol, the words “тенге/тг” (tenge), profiles of Kazakh banks, Kaspi/Bereke, the KZ jurisdiction). The generic parsers (csv/excel/docx/generic-pdf/base-tabular) and the chains in `statement-processing` fall back to `appDefaultCurrency()`.
- Frontend: `app/lib/currency.ts` (`FALLBACK_CURRENCY` from `NEXT_PUBLIC_DEFAULT_CURRENCY`, `currencyOr`, shared `DEFAULT_RECENT_CURRENCIES`), ~50 files moved to it; the chat agent prompt no longer says “the default currency is tenge” but substitutes the workspace currency.
- Side finding: `extractCurrency` did not recognise a code glued to a number (`90,000.00KZT`) — `\b[A-Z]{3}\b` breaks on the digit to the left. The test “extracts KZT amount from a total line with KZT suffix” passed only thanks to the fallback to KZT. Fixed with a lookaround.

### Phase A

1. **Seller details.** A `workspace_business_profiles` entity (legal name, address, IIN/BIN, VAT, contacts, bank, payment instructions, signature, logo) + a `business-profile` module with `GET/PUT /business-profile`, logo upload (reuses the avatar checks: MIME allowlist, byte verification, random file name) and a public route serving the logo. A “Business details” section on the workspace overview tab, a dictionary for 21 locales.
2. **The PDF was rewritten.** A “From” block with details and logo, “Bill to”, dates and number, a line item table with rate, tax breakdown **by rate**, a reverse charge note, a “Payment details” block, a signature footer, a DRAFT watermark. Localisation by `client.locale` (36 locales: 13 labels were taken from the already rendered dictionary of the invoices screen, the rest were written for 21 locales, with a fallback to English for each key separately).
3. **Sending requires the details.** `send` refuses with `INVOICE_PROFILE_INCOMPLETE` and a list of unfilled fields **before** taking a number — no gap in the numbering is spent on a document without a seller.
4. **Draft preview.** `GET /invoices/:id/preview` renders the PDF on the fly, saves nothing and assigns no number; a button on the invoice card.
5. **Bug 1 (status).** The effective status is computed in SQL (a `CASE` over `invoices.status` + the receivable's status) in one query: the `?status=paid|overdue` filter now works, the N+1 is gone, and `void` reads the receivable and refuses on a paid invoice. The fake unit test (a mock with `status: PAID`) was rewritten to the real situation.
6. **Bug 2 (end of month).** `advanceIssueDate` clamps the day to the month length and keeps the series' anchor day: `2026-01-31` → `2026-02-28` → `2026-03-31`.
7. **Bug 3 (tax).** Invoices compute tax through the shared `computeTax`, respect `isReverseCharge` and the new “prices include tax” switch (`invoices.prices_include_tax`, off by default, so the amounts of existing invoices do not change). The frontend computes the same way.
8. **Small things:** the dead `TaxModule` import was removed; `client.locale` was added (document language, selected on the client card).

### Phase B, step 6: sending by email

The `Send` button is no longer the only thing that happens to an invoice: issuing (number + posting + receivable) and delivery are separated, and delivery can be repeated — “please resend it” is the most ordinary client request.

- `POST /invoices/:id/deliveries` — an email to the client with the PDF attached, the subject and text are composed in the client's language from the same labels the document prints (`emailSubject`/`emailIntro` added for 21 locales); the address, subject and text can be overridden for a single send. `GET /invoices/:id/deliveries` — the log.
- `MailerService` got `attachments` and **`workspaceId`**: previously SMTP was chosen by the user's home workspace, not by the one the invoice belongs to — for mail about another workspace that is a different server.
- An `invoice_deliveries` table (migration `1786750000000`): one row per attempt, including failed ones. Three states: `sent`, `failed` (with the SMTP error text) and `skipped` — when SMTP is not configured the email does not go out and this is visible, not masked as “sent”.
- A draft is not sent by email (`INVOICE_NOT_SENT_YET`), nor is a client without an address (`INVOICE_NO_RECIPIENT`), and in both cases nothing is logged and nothing goes out.
- UI: a “Send by email” button on an issued invoice, a drawer with address/subject/text (the address is shown before sending — the main complaint about QuickBooks is that it wrote to clients by itself), below the invoice a list of sends with status and error.

Verified: 5 unit cases on composing the email (including the client's language and the fallback) + 7 integration ones on real Postgres (the attachment really is a PDF — the magic bytes are checked; `workspaceId` reaches the mailer; an SMTP rejection is written as `failed` with the text; unconfigured SMTP as `skipped`; repeated sends accumulate; a draft and a client without an address are rejected). Backend: 3641 tests pass, 1 pre-existing one fails. The migration was run on a scratch database.

What step 6 does not have: reminders (step 8 is a separate task, off by default), delivery to Telegram, and a “client opened it” mark — that will appear together with the hosted invoice page (step 7).

### Phase B, step 7: invoice page by link

- `invoices.share_token` (24 random bytes, minted at the moment of sending — a draft has no token), `viewed_at` and `view_count`. A unique partial index on the token.
- `GET /public/invoices/:token` and `/pdf` — a separate controller without JWT and without workspace context, as for public table sharing: `@Public()`, throttling 30/min, `X-Robots-Tag: noindex`, `Cache-Control: no-store`.
- A **hand-assembled view** is served, not the entity: the response has no workspaceId, no invoice id and no client id (a test checks this). Status — `sent`/`paid`/`overdue`, as everywhere, from the receivable. A voided invoice closes the link (404 for both the page and the PDF).
- The page labels come **from the server**, already in the client's language (`renderInvoiceLabels(client.locale)`), so the page has no dictionary of its own and cannot name the same thing differently from the PDF.
- `viewed_at` is written once (`COALESCE`), the counter grows; the update is raw SQL so that the client reading does not touch the invoice's `updated_at`.
- Frontend: `app/shared/invoices/[token]/page.tsx` — outside authorisation, next to the existing `app/shared/tables/[token]`. The link goes into the email as a separate line (`APP_URL`/`FRONTEND_URL`; without them the email carries only the PDF).
- The invoice card shows whether the client opened the link or not.

### Phase B, step 8: reminders

- `invoice_reminder_settings` (workspace, `enabled` **false by default**, `offsets` jsonb, default `[-3, 0, 7, 14]`) + `clients.reminders_enabled` (true, but the workspace switch is off anyway) + `invoice_deliveries.reminder_offset` with a unique partial index `(invoice_id, reminder_offset)`.
- The scheduler at 9:00 walks the workspaces with reminders enabled, takes the issued unpaid invoices of clients who may be chased, computes `today − due date` and sends an email if this number is in the schedule. **A second run on the same day sends nothing** — guaranteed by the index, not by a flag.
- The email text differs before and after the due date (“due on {due}” versus “was due on {due} and is still unpaid”), the subject is “Reminder: invoice …”. Three keys for 21 locales.
- The settings live on the same endpoint as the numbering prefix: `GET/PUT /invoices/settings` now returns `{ prefix, reminders: { enabled, offsets } }`. The prefix got a UI for the first time.
- Frontend: an “Invoices: numbering and reminders” section on the workspace overview tab (a switch + a comma-separated list of days, with a hint about minus/plus), and a “Remind this client” checkbox on the client card — exactly the request from r/xero: “I have 20 clients, ten need chasing”.

Verified: 33 integration cases on real Postgres (7 of them about the link and 7 about reminders — off by default, schedule normalisation, sending exactly on its day, idempotency of a repeat run, skipping paid ones, skipping a “quiet” client, continuing after one email fails) + 32 unit cases in the module. Backend: 3662 tests pass, 1 pre-existing one fails. Both migrations were run on a clean database: the columns, both unique indexes and the schedule default are in place.

What is missing: in-app notifications to the workspace about overdue invoices (the payables scheduler still skips receivables — a separate task with its own translations in the notification dictionary) and sending reminders to Telegram.

### Phase B, steps 9–10: payment terms, late fee, AR ageing

The settings table from step 8 grew into `invoice_settings` (the same, not yet applied migration `1786770000000`, renamed together with the entity): reminders, the default payment term and the late fee percentage live as one row per workspace, and reads always go through `InvoiceSettingsService`, so that the defaults (“reminders off”, net 14) are one fact in one place. The settings service itself is separated from the reminder scheduler.

**Step 9. Payment terms and late fee.**
- `clients.payment_terms_days` (NULL = same as the workspace) and `invoice_settings.payment_terms_days` (default 14).
- `dueDate` in the DTO became optional: without it the due date is computed as issue date + the client's term, otherwise + the workspace's term. “Net 30” is a property of the relationship with a client, not something retyped on every invoice. An explicitly given due date still takes precedence.
- A late fee is **a line on the invoice added by a button**, not an automatic charge: `GET /invoices/clients/:id/late-fee` computes it from what is actually overdue for this client (by currency), the button in the editor adds the line item “Late payment fee (N%)”. If nothing is overdue or no percentage is set, it says so honestly and adds nothing.
- A “payment term, days” field appeared on the client card, and when a client is selected on a new invoice the term is filled in automatically.

**Step 10. AR ageing.**
- `GET /invoices/ageing` — a single SQL query with `FILTER (WHERE …)` by bucket: “not yet due”, 1–30, 31–60, 61–90, 90+, plus the sum, the number of invoices and the age of the oldest debt. Only issued invoices with a number whose receivable is not paid and not archived are taken; drafts and voided ones are excluded.
- Grouping is by client **and currency**: adding EUR to KZT gives a number that means nothing, and converting here would hide at which rate. The report shows both: rows by client and totals for each currency separately.
- Frontend: an “Owed to us” block above the invoice list.

Verified: 42 integration cases on real Postgres. For step 9 — the term from workspace settings, the precedence of the client's term, an explicit due date in the request, the net 14 default, the late fee base computed only from what is overdue (not from “not yet due”). For step 10 — the layout across all five buckets with invoice counts and the age of the oldest debt, different currencies are not added up, paid and voided invoices drop out of the report, a draft does not count as a debt. Backend: `tsc` clean, biome clean, 3675 tests pass, 1 pre-existing one fails. The migration was run on a clean database.

A trap I fell into twice in the tests: the client fixture in the integration spec is shared, so `afterEach` must reset both `reminders_enabled` and `payment_terms_days` — otherwise the next test inherits the previous one's setting and fails on correct code.

**Verified:** backend `tsc` clean; 3629 unit+integration tests passed, 1 failed — the pre-existing `user-workspace-reads.spec.ts`, unrelated (it was 3603/1 before the changes). New coverage: `@tests/integration/invoices-lifecycle.spec.ts` (11 cases on real Postgres: statuses, filter, voiding a paid one, gapless numbering, inclusive/exclusive/reverse-charge tax), `@tests/unit/modules/invoices/invoice-document.spec.ts` (9 cases — text from the generated PDF via pdf-parse), `invoice-recurrence.util.spec.ts` (6 cases). Migrations were run on scratch databases. Biome is clean on the affected files.

**Not verified:** nothing was checked live in the logged-in UI; frontend `tsc` and some vitest tests are red on HEAD even before the edits (intlayer `{}` types in unions, outdated Tailwind asserts in `WorkspaceOverviewView.test.tsx` after the move to MUI) — I added no new errors of my own, checked by grep over my files. The migrations **were not run** on the dev database: `RequireWorkspaceCurrency` will rewrite the currency of 69 workspaces with NULL to the value from `DEFAULT_CURRENCY`, so the variable should be set first. The four new migrations require the `db-approved` label.

### Phase C, steps 11–12: partial payments and tolerant matching

**Step 11. Partial payments.** Money does not arrive in the amounts the invoice was issued for, and before this step the application handled exactly one scenario: one transaction for exactly the invoice amount.

- `payable_payments` (migration `1786780000000`): amount, `fee_amount`, date, reference to a transaction, comment. A unique partial index `(payable_id, transaction_id)` — one transaction can close four invoices, but does not close one invoice twice, so a repeated request simply does not create a second row. Everything already marked paid is carried over by the migration as a single payment for the full amount, so the meaning of old data does not change.
- `payables.paid_amount` and the `partially_paid` status are **derived from the payment log**, nobody sets them by hand: `applyPaymentTotals` recalculates the sum, status and `paid_at` after any change. An archived invoice stays archived — it was withdrawn, not paid.
- API: `GET/POST /payables/:id/payments`, `DELETE /payables/:id/payments/:paymentId` (deleting a payment reopens the invoice — and specifically as `overdue` if the due date has passed) and `POST /payables/allocate` — one transaction across several invoices.
- The processor fee is accounted for separately: the invoice is closed for the full payment amount, although less arrived in the account. The client pays nothing extra.
- The invoice status (`invoices`) inherits `partially_paid` from the receivable through the same SQL expression as `paid`/`overdue`; `amountPaid`/`amountDue` appeared in the read model.
- Frontend: the “mark as paid” dialog became a payments dialog — the log of what has already been paid with a delete button, an amount field (defaults to the remainder) and a fee field, a hint “less than the remainder — the invoice stays partially paid”. Full payment still goes through `mark-paid` (that is where the protection against a second payment and the workspace notification live), everything else through `payments`. In the list, “€400.00 paid” is visible under the amount, and “partially paid” appeared in the filter and the statuses.

**Step 12. Tolerant matching.** The “same amount” rule and the upper bound were removed from `findPaymentCandidates`: any transaction in the same currency that still has unallocated money counts as a candidate. Sorting — exact match, then counterparty match, then closeness of amount and date. Excluded are transactions already allocated to this invoice, used up entirely, and taken by another invoice's old single link.

On top of that — `GET /payables/allocation-suggestion/:transactionId`: an allocation is suggested for a transaction. First an **exact subset** of open invoices is sought (brute force up to 2^12 — the pool is limited), otherwise the money is put onto the oldest invoices until it runs out, the last one remaining partially paid. Nothing is written — the suggestion is confirmed with an ordinary `allocate`.

Verified: 14 integration cases on real Postgres (`@tests/integration/payable-partial-payments.spec.ts`): partial payment, two instalments, refusal of overpayment, fee, one transaction across three invoices, idempotency of re-application, payment deletion, a cash instalment for part of the amount, a partially used transaction is offered again and stops once exhausted, allocation of 18,450 across exactly four invoices, “pay the oldest”, refusal when there are no open invoices. Plus 5 cases in `MarkPaidDialog.test.tsx` and 11 in `PayablesView.test.tsx`.

A trap: `afterEach` deleted transactions only by `statement_id`, while a cash payment is created **without a statement** — it survived the cleanup and spoiled the candidate sorting in the next test. Cleanup must be by workspace.

### Phase C, step 13: credit notes

Until now the only way to correct an issued invoice was `void` — that is, to declare that the document the client already holds does not exist. A paid invoice does not even have that. A credit note (migration `1786790000000`) is a separate document with its own numbering:

- `credit_notes` + `credit_note_line_items` + `credit_note_applications`. Numbering is its own (`credit_note_prefix`/`next_credit_note_no` in the same `invoice_counters` row, taken with the same “increment inside the transaction” technique), so the invoice and note sequences run side by side and do not mix.
- **There is no draft.** A note is issued against existing invoices for the amounts those invoices can bear, so a single call `POST /credit-notes` assigns a number, copies the lines, books the posting, reduces the receivable and renders the PDF — or does nothing (one transaction).
- The lines are copies of the credited invoices' lines, scaled proportionally for a partial credit. So each tax rate comes back at the same rate it went out, instead of the whole credit landing as one line without VAT. The amount an invoice is credited by is taken from the computed lines, not from the request: with rounding of scaled prices these numbers differ by cents, and the lines are what must be trusted.
- The posting mirrors the invoice posting: `postCreditNote` debits revenue (by line category) and VAT, credits receivables. A workspace without the ledger enabled gets a note without a posting, as when sending an invoice.
- The receivable is reduced by the applied amount, after which its status is recalculated by the usual rule: a partially paid invoice credited down to the amount already received becomes `paid` — and nothing more is owed. `amountDue` in the invoice read model is now `total − paid − credited`, and `amountCredited` appeared.
- One note can cover several invoices of one client in one currency (`applications: [{invoiceId, amount?}]`, without `amount` — everything that can still be credited); mixing clients and currencies is rejected.
- `DELETE /credit-notes/:id` — not deletion but voiding: the money returns to the invoices, the posting is reversed, the note remains with its number and status `void`. An issued document does not disappear.
- PDF: the same layout as the invoice (the shared `linesTable`/`totalsBlock`/styles were extracted from `invoice-document.ts`), but with the title “Credit note”, a “Credit for invoice INV-…” reference instead of the due date and a reason block; without payment details — the money goes the other way. Three new labels for 21 locales.
- Frontend: a “Credit note” button on the card of an issued invoice (including a paid one), a dialog with the amount (defaults to everything that can be credited) and the reason, a list of notes on the card with PDF download and voiding. The invoice shows “Paid” and “Amount due”.

Along the way, extracted into `invoice-pricing.ts`: `priceLines`, `documentLines`, `taxRatesByLineItems` and `totalsOf` — the tax arithmetic of an invoice and a note must be one and the same, not two copies. The invoice's behaviour did not change from this: 9 cases on PDF text and 42 on the lifecycle pass as before.

Found and fixed along the way:
- `applyPaymentTotals` built `paid_at` from the date of the last payment — an invoice credited to zero **without a single payment** got `Invalid Date` and crashed on insert. Now the closing day is today if there were no payments.
- `save(create(...))` returns an entity in which the `select: false` column is already set to `null`, so a repeated `save` of the same entity wiped the just-written PDF bytes. The file is written last, via `update`, after the note is saved.

Verified: 11 integration cases on real Postgres with the ledger enabled (`@tests/integration/credit-notes.spec.ts`): a full credit zeroes both the receivable and the AR posting; a partial credit of a partially paid invoice (half the tax comes back with half the amount); a credit closing the remainder moves the invoice to `paid`; one note for three invoices with correct application amounts and line captions; refusal of “more than can be credited” (including after the first note); refusal for a draft and for mixing clients; independent numbering; voiding returns the debt and reverses the posting (a repeat — 409); the PDF contains the note number, the invoice reference, the reason and the amount; the composition of the posting by chart-of-accounts accounts (AR credit, revenue and VAT debit); a workspace without a ledger. The migration was run up, down and up again on a scratch database. Backend: `tsc` clean, 3718 tests pass; two failures are not mine (`user-workspace-reads` about `auth`/`users` and the 36 locales check in the Stoic texts, both from a parallel session).

**Not verified:** I did not look at the credit note and the payments dialog live in the logged-in UI. Nine migrations (`1786710000000`–`1786790000000`) are waiting for the `db-approved` label and were not run on the dev database.
