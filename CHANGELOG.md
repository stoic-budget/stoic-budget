# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.1.0](https://github.com/stoic-budget/stoic-budget/compare/v3.0.0...v3.1.0) (2026-12-25)


### Features

* **crypto:** choose which coin an exchange ticker means ([50e3452](https://github.com/stoic-budget/stoic-budget/commit/50e3452d386478fe6038eb34cba0b1313c5a556d))
* **crypto:** choose which coin an exchange ticker means ([044d1d7](https://github.com/stoic-budget/stoic-budget/commit/044d1d7d854d8f0b6ff452c7ece7799931f95978))
* **crypto:** price any coin and import exchange files without losing rows ([818138a](https://github.com/stoic-budget/stoic-budget/commit/818138a430d9bc5542e2d5bad8ba11ee1b44a60f))
* **dashboard:** KPI tile figures grow with the tile ([f4b321c](https://github.com/stoic-budget/stoic-budget/commit/f4b321c295745e4d8c03831bcc23dbe4e82451bd))
* **dashboard:** KPI tile figures grow with the tile ([4535dbf](https://github.com/stoic-budget/stoic-budget/commit/4535dbf96bec7296afb71468e7f7756937e67efe))
* **insights:** say when one coin is half of everything owned ([c6bdebd](https://github.com/stoic-budget/stoic-budget/commit/c6bdebd070407ede226f134eb1b5642bfc252436))
* **insights:** say when one coin is half of everything owned ([e6d9574](https://github.com/stoic-budget/stoic-budget/commit/e6d9574b098312e7b0a3eabbfefc7d1cd34cd53d))


### Bug Fixes

* **account:** tell a person alone in their workspace to delete it, not to transfer it ([edba231](https://github.com/stoic-budget/stoic-budget/commit/edba2315f513d346bf16087606096c6bbe154cf0))
* **amounts:** read a decimal comma in budget, goal, split and owed amounts ([640b4e2](https://github.com/stoic-budget/stoic-budget/commit/640b4e2da887cca4a5f8c27bb5e7933e0873a1b8))
* **balance:** move both legs of a card payment to the day the money left ([3b431fe](https://github.com/stoic-budget/stoic-budget/commit/3b431fe9a51cecbe762cf6ca129d2d342a7449b7))
* **budgets:** count the period a carry budget was created in, whatever the hour ([98059d1](https://github.com/stoic-budget/stoic-budget/commit/98059d115b1db2ac7efaac5829b0b753294be6fe))
* **budgets:** count the period a carry budget was created in, whatever the hour ([781d5d7](https://github.com/stoic-budget/stoic-budget/commit/781d5d7161230c512e619e99295d6923481e828f)), refs [#1871](https://github.com/stoic-budget/stoic-budget/issues/1871)
* **categories:** count each use once in "N uses" ([800b21f](https://github.com/stoic-budget/stoic-budget/commit/800b21fa706131a4e89650739ddfb54074c6e706))
* **crypto:** offer every waiting coin, say what waits for CoinGecko ([8a11df0](https://github.com/stoic-budget/stoic-budget/commit/8a11df02005e9c06859cf89ae0a520b9c781ec54))
* **crypto:** skeleton while candidates load, keep the table's money format ([615dbae](https://github.com/stoic-budget/stoic-budget/commit/615dbae241c8704ea784e738994c0fb26a169a9d))
* **dashboard:** a CJK or Hangul headline keeps to one line ([9051bc3](https://github.com/stoic-budget/stoic-budget/commit/9051bc34dc3dd46390b1ccf2fa41d8431a9f0b04))
* **entity-imports:** read a Firefly loan payment or payout as a transfer ([aa092b8](https://github.com/stoic-budget/stoic-budget/commit/aa092b819721eff6f8d705d6fbd1c3748df5418a))
* **errors:** say "too many attempts" instead of the throttler's class name ([eae756d](https://github.com/stoic-budget/stoic-budget/commit/eae756de960f5be3036432224618e6252162c4b4))
* **forecast:** keep a month-end salary on the month's last day after a short month ([4eea2be](https://github.com/stoic-budget/stoic-budget/commit/4eea2bef22f1d8d16f51bbea82c26b07a937e772))
* **forecast:** keep a month-end salary on the month's last day after a short month ([f6b4741](https://github.com/stoic-budget/stoic-budget/commit/f6b47417f6b38cd0b0899bf24b7e2d4cafd36ee7)), refs [#1872](https://github.com/stoic-budget/stoic-budget/issues/1872)
* **forecast:** keep forecast.engine.ts from growing ([b2923af](https://github.com/stoic-budget/stoic-budget/commit/b2923af18ae287e5a4da9eb0dc6aba8663b6ff83))
* **forecast:** let a later month-end payday win over an older, earlier day ([868b3c9](https://github.com/stoic-budget/stoic-budget/commit/868b3c9ba7943bc935fe3b8731b7d0971e6b6543))
* **goals:** keep a deposit that withdrawals already took money out of ([01bd519](https://github.com/stoic-budget/stoic-budget/commit/01bd5197a77fdc2fa1e718882affcc6ca493418c))
* **goals:** save a goal item with no estimate as 0 again ([139f202](https://github.com/stoic-budget/stoic-budget/commit/139f202814702ca66f5371df908d7821c3e42520))
* **import:** count one changed character as one edit in the duplicate check ([3e46797](https://github.com/stoic-budget/stoic-budget/commit/3e46797818a4a4b2b347ddbf4271b0292b993195))
* **insights:** drop the risky card only when the coins alone make it fire ([d4207d8](https://github.com/stoic-budget/stoic-budget/commit/d4207d89ee0c9ae81172925785bc1b69bba243db))
* **insights:** measure one coin against what is owned, and know more stablecoins ([789eaac](https://github.com/stoic-budget/stoic-budget/commit/789eaac3ad1d9e59665a3999a6a70ced906deb13))
* **insights:** show 58% as 58, and drop review probe files ([6609d5f](https://github.com/stoic-budget/stoic-budget/commit/6609d5f6a0822dce7b43199b9752c84b9e4c212f))
* **insights:** Turkish title without a number suffix, and keep the unrated-spending guard test ([6f70715](https://github.com/stoic-budget/stoic-budget/commit/6f70715f125fe9bed7992ec28a7a18dd11a2eef2))
* **investments:** price a holding per current share from a close dated before a split ([e5666ba](https://github.com/stoic-budget/stoic-budget/commit/e5666baec5284dd9adc99b8e794ce3640e566ac1))
* **investments:** read the close column of Stooq, Yahoo and French price exports ([de9e9af](https://github.com/stoic-budget/stoic-budget/commit/de9e9af6d74fa58f28be80e0dfd4b99edfd3fd0e))
* **owed:** a debt follows its expense when the expense is lowered ([09ff236](https://github.com/stoic-budget/stoic-budget/commit/09ff2364e63f5a3b5231daa716693b51824cdc41))
* **owed:** hold a split expense's debt to all its parts, not the first ([3425ff7](https://github.com/stoic-budget/stoic-budget/commit/3425ff73a10feaeedbdc72cbd6c3b3e199e7604f)), refs [#1810](https://github.com/stoic-budget/stoic-budget/issues/1810)
* **owed:** hold what is owed to what the expense costs now ([44eca42](https://github.com/stoic-budget/stoic-budget/commit/44eca4228eeade663a4b6c94eeeb5d6aefabda41)), refs [#1810](https://github.com/stoic-budget/stoic-budget/issues/1810)
* **owed:** read the expense cost in its currency's cents ([689096c](https://github.com/stoic-budget/stoic-budget/commit/689096ce4ae4dd0be73b90765dc30eaae3cc33de)), refs [#1810](https://github.com/stoic-budget/stoic-budget/issues/1810)
* **parsing:** book the fee a Revolut CSV prints in its Fee column ([1402758](https://github.com/stoic-budget/stoic-budget/commit/1402758f630b55cd490ac7dc6eb1380e368f7e5f))
* **parsing:** keep a running balance's own Cr mark when it equals the row amount ([c9033cf](https://github.com/stoic-budget/stoic-budget/commit/c9033cff8559fba2e403de1f60fb5f76bffbc769))
* **parsing:** mark camt entries the bank has not booked (PDNG, INFO) as pending ([7b5f765](https://github.com/stoic-budget/stoic-budget/commit/7b5f765d98d5b77c4055a041cedbcaf92be57a8b))
* **parsing:** read a dash in place of the cents as none, not a minus ([22e2841](https://github.com/stoic-budget/stoic-budget/commit/22e28418d78c63ea5b06d00c891bc51c20f6650a))
* **parsing:** read an MT940 payment purpose on into subfields ?60 to ?63 ([6ea2192](https://github.com/stoic-budget/stoic-budget/commit/6ea2192523e7ad6b53599409f8dbf9bb46b14b29))
* **parsing:** read German "1. März 2026" and Spanish "1 de mayo de 2026" ([9229221](https://github.com/stoic-budget/stoic-budget/commit/922922157ba696222fc62097821adddfa2f62aa9))
* **parsing:** read which way money went in a Kazakh-language bank SMS ([349b72b](https://github.com/stoic-budget/stoic-budget/commit/349b72b9f767430c22c690ebccf0aed6385269f0))
* **payables:** a new due date earns a new due-soon reminder ([a692adc](https://github.com/stoic-budget/stoic-budget/commit/a692adcc10f7a1bde76300ccf26bdba65bdae831))
* **payables:** a new due date earns a new due-soon reminder ([a0ca5f7](https://github.com/stoic-budget/stoic-budget/commit/a0ca5f7025aaf7e267dd80d658e098c0bf05c886)), refs [#1870](https://github.com/stoic-budget/stoic-budget/issues/1870)
* **payables:** remind a partly paid bill before its due day ([c60b716](https://github.com/stoic-budget/stoic-budget/commit/c60b716e4c2420e8dc64d4465afef06573492a41))
* **payees:** the payee card and the monthly report count a repayment under its expense ([e0f0416](https://github.com/stoic-budget/stoic-budget/commit/e0f04162f6b3615c2f710639707aad987173cfbc)), refs [#1813](https://github.com/stoic-budget/stoic-budget/issues/1813)
* **receipts:** guess no currency from letters inside a word ([7602803](https://github.com/stoic-budget/stoic-budget/commit/76028037d5e257c1bfa9b325365d63c066c98ee1))
* **receipts:** read ¥1,200 and ₩12,000 as thousands, and 1,234,567 at all ([6eb03d6](https://github.com/stoic-budget/stoic-budget/commit/6eb03d636bd017355c0d3e376b6fe13a966a30a5))
* **receipts:** read receipt dates written 21-Jun-2026 or 21/Jun/2026 ([be68d37](https://github.com/stoic-budget/stoic-budget/commit/be68d37c76faa699d819f1aed5f05cc16e6ea8a4))
* **reports:** a linked repayment counts under the shop, not as a negative spender ([52acac9](https://github.com/stoic-budget/stoic-budget/commit/52acac9cb2655a25a2a0516e54a08c0ca5b4a3a8))
* **reports:** a repayment nets under its expense's payee, not as a negative spender ([cf83e10](https://github.com/stoic-budget/stoic-budget/commit/cf83e10ceefeeeeb21c5f0d322a2a0de7c93f1a0)), refs [#1813](https://github.com/stoic-budget/stoic-budget/issues/1813)
* **reports:** hold February against all of February in a leap year ([32e7f3c](https://github.com/stoic-budget/stoic-budget/commit/32e7f3ce54cb1d26e5622672df550c51c1780410))
* **reports:** open formula-like custom report cells as text; test quoting on the raw file ([b33d521](https://github.com/stoic-budget/stoic-budget/commit/b33d521146d86f4110cc5196c92f6c815da0b312))
* **reports:** quote custom report CSV cells that hold a comma or a quote ([7754407](https://github.com/stoic-budget/stoic-budget/commit/77544075bac2b63ee56f7c89fc77fb671991c624))
* **reports:** quote custom report CSV cells that hold a comma or a quote ([7e14804](https://github.com/stoic-budget/stoic-budget/commit/7e1480479d3be10be6b1b49ce2e710bc9c3426b0))
* **rules:** a rule ranked above refiles what a lower rule filed ([4afd3e9](https://github.com/stoic-budget/stoic-budget/commit/4afd3e940bab388a124b3179b01fd15b6423a83b))
* **rules:** read the rules below as a chain, with their tags, and count the draft's category ([d6e431b](https://github.com/stoic-budget/stoic-budget/commit/d6e431b74e81f83f8f7d2a1189d6f4967dcca07b))
* **rules:** refile only what a lower rule filed; nothing on a rule's own rows ([9f812ad](https://github.com/stoic-budget/stoic-budget/commit/9f812adfa71d9ffebdb9854840df6d553f5fb8e7)), refs [#1814](https://github.com/stoic-budget/stoic-budget/issues/1814)
* **statements:** reach "Choose files" in the Scan tab with the keyboard ([9d624e8](https://github.com/stoic-budget/stoic-budget/commit/9d624e80a58eba9bb5d21574f9340c37433d7b74))
* **statements:** refuse an unclear amount in the row dialog whatever the currency ([7743de3](https://github.com/stoic-budget/stoic-budget/commit/7743de3888004c9395b0739fb99416c3caae4ff2))
* **subscriptions:** count this month's and reserved charges on the billing day ([5628f70](https://github.com/stoic-budget/stoic-budget/commit/5628f701df3c48a963340b23be9417fe66aca7de))
* **subscriptions:** put projected charges back on the billing day after a short month ([040940d](https://github.com/stoic-budget/stoic-budget/commit/040940db9a31b06320a8a14ea7fda8049005da8c))
* **tags:** change the newest set of tags, never the one last drawn ([d605df5](https://github.com/stoic-budget/stoic-budget/commit/d605df59ceb770b974b924e1252222e694030da4))
* **tags:** keep a newly created tag when another is ticked before it is saved ([6049577](https://github.com/stoic-budget/stoic-budget/commit/604957772740bc2082184498be0ced92161cb963))
* **tags:** keep a tag whose save ended while a new tag was being created ([a4277f5](https://github.com/stoic-budget/stoic-budget/commit/a4277f5b9f6131e57b81679ed3255e89804ca03e))
* **tags:** tick a tag at once in the filter and on a document ([cd3b888](https://github.com/stoic-budget/stoic-budget/commit/cd3b88846d72e4fc1e644a3e2f282e542d709aa6))
* **tax:** a reassessment never writes over a VAT rate picked by hand meanwhile ([9d30419](https://github.com/stoic-budget/stoic-budget/commit/9d30419ed6cb2fe523a93223c7ad65016d1b9978))
* **tax:** keep a VAT rate picked by hand while tax is being reassessed ([21c6970](https://github.com/stoic-budget/stoic-budget/commit/21c6970ea2ca31f66675d831b33f4f677362a713))
* **telegram:** read "1,200.50", "1.234,56" and "12,345,678" in a quick expense ([066fe46](https://github.com/stoic-budget/stoic-budget/commit/066fe468e469ace79d18162e94d12fbf8445688c))
* **transactions:** deleting an expense puts its repayments back under their own category ([01c47e8](https://github.com/stoic-budget/stoic-budget/commit/01c47e8fec6943133f4b36bb52c0c72d6c3c32bf))
* **transactions:** keep tags on every part of a split, and on unsplit ([0951d44](https://github.com/stoic-budget/stoic-budget/commit/0951d44ea3e9b21c9d9fab6e828078ad0df93cca))
* **transactions:** open the workspace month today falls in when no month is named ([d6c5bdc](https://github.com/stoic-budget/stoic-budget/commit/d6c5bdc8c708352908b4cc008ddd18ac30c49411))
* **transactions:** start the month list at the workspace month today falls in ([199a72e](https://github.com/stoic-budget/stoic-budget/commit/199a72e0dd11af52fc1e46cd904f0ca08b14b0aa))
* **transactions:** the month list on All transactions stays put on a click ([18c2645](https://github.com/stoic-budget/stoic-budget/commit/18c2645692deccaa888b23eaebb97ff36f7b90ef))
* **workspaces:** a deleted account leaves its workspaces; an ownership handover is all or nothing ([2ac03b2](https://github.com/stoic-budget/stoic-budget/commit/2ac03b2dc0569a1e88d1ae37fd02724befaba975))
* **workspaces:** keep a half-handed-over owner's row; test the handover is whole ([ca9d83a](https://github.com/stoic-budget/stoic-budget/commit/ca9d83a7a0fa6451735b09ec0e0da822a109c1b3))

## [Unreleased]

### Added

- **A goal marked done can name the purchase that finished it.** After "Mark done", an optional question offers recent expenses close to the target, "Add expense" (the manual form, filled in and linked to the goal) and "Skip". A done goal with linked expenses shows "Bought for <amount> · <date>" instead of its progress, and a done goal that follows an account can have one too. `POST /statements/manual-expense` takes an optional `goalId`.

### Fixed

- **A goal's page no longer names another member's private transaction.** Its amount and day still count and show; the payee does not.

### Changed

- **Trash is in the menu**, the last item of the Transactions group in the sidebar and in the phone menu, instead of Settings → Advanced. The delete dialog on Statements now says that deleted documents can be restored from there.
- **The Type filter on Statements no longer offers Expense, Expense Report, Chat, Trip and Task**, which no document ever had. A saved filter with one of them shows every type.
- **A row or receipt with no currency code is in the workspace currency everywhere.** Duplicating a row, the transactions table and the row drawer, a receipt's form, and rounding an edited row used the app's default currency (USD), or two decimals, in a workspace of another currency.
- **Typed amounts are read one way in every form.** Account balances and limits, loans, the paycheck buffer, ledger lines, trade fees and dividends, paid, insured and sale figures of metal lots, new expenses, amount filters and the ROI calculator share one reading: "1 234,50", "1,234.50" and "1.234,50" are the same number. A lone "1,000" or "1.000" in a two-decimal currency is no longer read as 1 or sent as typed; the field refuses it, except where it has always meant a thousand (opening and bank balances, amount filters, ROI). In a three-decimal currency "5.250" is five and a quarter, no longer 5250 in account balances, and "1,500" (a lone comma and three digits after a non-zero whole part) is refused in every money field there, since it could be either; "1.500" and "0,125" are still read. A price per unit (trades, own closes) written "1,500" is refused in every currency. A refused amount is marked on its field, and an account whose stored figure is finer than its currency can be saved again without that figure being rewritten.
- **One definition of income and spending on the figures outside the reports.** The forecast's averages and paydays, the paycheck plan, the salary that starts a pay period, the cash-flow map, generated report documents, the statements summary, the All transactions category pie, the dashboard's day tooltips and recent rows, net worth's savings income and investment dividends now read a row as the reports do: a refund lowers spending instead of counting as income, and a row with no debit or credit side counts its amount.
- **API shapes around a missing exchange rate.** `missing` entries (and the rates coverage, tax return and German VAT return rows) may carry `to`: the currency the figure needs the rate into, absent when that is the workspace currency. A tax return's `notInFiledReturn[].taxAmount` is `null` for an invoice payment still waiting for a rate. The tag summary's category, payee and year amounts, and the statements summary's days, categories and counterparties, are `null` where an unrated row counts (they were emptied before); `direction` is the side the months show. `GET /statements` answers `totalDebit` and `totalCredit` as `null` for a statement in several currencies, and statement coverage answers `counted` and `pending` as `null` for it. The custom-table summary names `currencies` and answers its totals per currency (`null` where they cannot be summed).
- **A rate that is asked for is the one that helps.** "Set a rate" and the exchange-rates page offer the pair and day a figure lacks, including a pair that does not lead into the workspace currency.
- **Invoice VAT on payment rows** is written when a rate is entered, hourly for a provider's rate and before a return is filed, no longer by reading a return. Changing a hand-entered rate redoes unfiled rows; a filed row is never touched.
- **Custom-table money totals** name unrated currencies in `missingRates` (formerly `missing`); `missing` is now the list with the day each rate is needed from.
- **A statement in several currencies shows no total** on its page, in writes and in storage; the documents list sorts it last and amount filters skip it.
- **A late invoice payment whose rate has arrived** is listed on a filed return as `changed_late` with its tax (unless already confirmed late); the filed figures do not change.
- **The server runs in UTC whatever the machine's zone is.** Outside Docker, on a machine west of UTC, some dates were stored a day early. If you run the server outside Docker with another `TZ`, scheduled jobs now run on UTC hours and timestamps stored before the upgrade read shifted by that offset; workspace days still follow the workspace's time zone. Database sessions run in UTC as well, whatever zone the database is set to, so due times and defaults filled by `now()` agree with the server; values the database filled in another zone before the upgrade keep that offset. A connection pooler in between has to accept the `options` startup parameter: PgBouncer does since 1.20; an older one refuses the connection, or drops the setting if `ignore_startup_parameters` lists `options`.
- **Reading a tax return period saves nothing.** `GET /tax/returns/period` no longer stores a draft; a period without a stored return answers an empty `id`, and `GET /tax/returns` lists only returns that were filed (and those reopened).
- **Crypto movements left out for want of a rate** make income, expense and cost basis unknown instead of smaller, and are booked once the rate is entered (database migration: `crypto_wallets.awaiting_rate`).

- **API-key and MCP clients get null totals and empty lists when an exchange rate is missing.** A figure that needs the rate is `null` (a chart or list built from it is empty), where it used to be the sum of what converted. Check for `null` before reading a total; `missingRates` names the currencies. The net worth, balance sheet, payee comparison, metals, investment returns, investment account and allocation responses also carry `missing: [{ currency, firstDay }]`, the day a rate has to cover. An asset with no price is still left out and listed; it blanks nothing.
- **A holding with no rate blanks the balance sheet's asset total** and the Excel export's, and metal cost with no rate gives no cost or gain.
- **The screens that showed only a dash now name the currency and link to "Set a rate"** with that day filled in: Holdings, Returns, the dashboard balances card, the German VAT return and custom-table totals. The rates page also lists the currencies of metal costs and sales, trades and custom-table money.
- **A draft tax return's CSV names the rows left out** for want of a rate.
- **A past month's crypto summary answers `realized: null`**, not 0: gains of a past month are not kept.
- **A goal with contributions refuses a currency change**, including contributions the page no longer lists (from a trashed statement).

### Added

- **Subscription receipts on Statements, downloaded as one ZIP.** Filters → "Subscription receipts only" keeps the receipts, and the manual expenses with a file, whose payment belongs to a subscription. Exporting several documents gives one ZIP in folders by month and vendor (`2026-12/ACME/2026-12-14 ACME.pdf`) instead of many downloads, the selection menu also offers everything the filters found, and the app says how many files are missing from it.
- **Notifications about goals that will miss their date.** Once a day each goal with a target date is checked against its plan, and the workspace is told when it is behind, not growing, out of reach or past its date, with the plan card's own figures. At most one goal a day per workspace and once a week per goal; nothing is sent when the data is too old or a rate is missing, and the message goes away once the goal recovers, is edited or is deleted. Settings → Notifications has a switch for it, which starts with the channels of "Workspace settings" (database migration: `goal_pace_alerts`). The plan card of such a goal says "Behind schedule" instead of "On track", and Advice no longer praises it; while there is too little data to tell, the card shows neither. `GET /goals/:id/plan` carries the same `verdict`. Cents lost to rounding the monthly amount no longer push a goal's forecast a month later. The notifications panel shows messages in full instead of two lines.
- **No partial totals anywhere a rate is missing.** A figure that needs a missing exchange rate is unknown (null in the API, a dash or a gap on the page) with the currencies named, never the sum of what did convert: the net worth page's chart, "What changed it", Money and Revaluation; the monthly and daily cash flow, spend over time, payee comparison, transactions overview and daily/monthly reports; investment contributions and returns, metals, custom-table money totals, balance check, crypto shares, VAT return preview, drafts, documents and the German VAT advance return. A balance-sheet field with no rate shows what was typed, in its own currency, and saves only an edit.
- **No partial totals in report documents, the balance sheet export and trends**: a generated template report and the balance sheet XLSX/PDF print a dash for every figure that needs a missing rate and name the currencies; `GET /dashboard/trends` (read by the assistant's prompts and MCP `get_trends`) answers null totals and empty lists.
- **Dashboard without a rate**: Recent transactions shows a dash instead of 0 for an unrated row, the balances card dashes its group figures, and the net worth card draws no line, high or asset classes.
- **Exchange rates in Settings** also list currencies held only in accounts, balance values, bills, subscriptions, budgets, goals, holdings or crypto (USD), so each can be given a rate there.
- **Settings → Data → Time zone**: pick the zone your workspace's days are cut in (a searchable list with each zone's offset), or leave it on the owner's. "Today", the end of the month and the day a rate is taken from follow it. Owners and admins change it; a zone that is not an IANA region (an offset such as `+01:00`, an abbreviation such as `EST`) is refused, and `timeZone: null` on `PATCH /workspaces/:id` clears it.
- **Habits count "today" on the workspace calendar**, not the server's: a workspace ahead of UTC no longer shows the previous month for the first hours of a new one.
- **Unknown-total messages say what to do.** Every note that names the currencies with no rate (tax threshold, tax year, VAT return, DATEV, balance sheet, holdings and metals) now carries a "Set a rate" link to the exchange-rate settings; the VAT return and cash-flow notes name the earliest day the rate must cover. A refused DATEV download (HTTP 422) now shows its message with the currencies instead of "Request failed with status code 422".
- **A credit note over invoices priced in different units** (whole yen against hundredths) now says so (`CREDIT_NOTE_MIXED_PRICING`) instead of repeating the "one currency" message. In all 35 languages.
- **Top spenders:** rows typed in by hand are headed "Entered by hand" in the reader's language, not the English "Unknown". In all 35 languages.
- **Storage precision (plan D)**: tax rates keep four decimals (8.255 % is stored as typed); exchange rates, manual ones included, and the rate on a statement row keep twelve (0.000012345); balance-sheet values and data entries in a three-decimal currency (KWD, BHD, OMR) are kept to the fils instead of cents; a transaction now records the currency of its foreign amount when the statement names it (Fio, Czech Raiffeisenbank and UniCredit, Hapoalim) and reads as unknown (empty) otherwise. Five migrations, none rewrites a stored amount; invoices stay at two decimals. The ledger now converts a foreign line at the same unrounded rate as the reports and records it to twelve decimals (`journal_lines.fx_rate` widened to match; booked lines are not touched by the upgrade), so a rate such as 0.000012345678 no longer gives a base amount that disagrees with the reports; splitting and merging a transaction keep the foreign amount to its own currency's decimals (a KWD amount keeps its fils). Upgrade note: the retypes take ACCESS EXCLUSIVE locks (reads and writes wait): `transactions` is rewritten once (exchange rate and crypto fee together), `journal_lines` once (on generated tables of 2 million rows, on a busy machine: 47 seconds for `transactions` and 26 for `journal_lines`; not measured on real data); the down of the exchange-rate migration fails loudly, changing nothing, on a stored transaction rate of 1,000,000 or more, and the down of the ledger one on a booked rate under 5e-9.
- **The workspace's day, in more places**: a filed VAT return's document dates the filing, and `TODAY()` in a custom table answers, on the workspace's calendar instead of UTC's.
- **Days written without a time zone keep their day**: date fields of a statement and a table cell, the "last seen" day of a payee, a scanned receipt's date and the default start of the top-categories range are no longer a day off on a server or browser away from UTC.
- **Days on a server that is not on UTC**: a picked dashboard date, the 90-day cash-flow weeks, Excel date cells stored as serial numbers, a subscription's next charge date and the date a failed statement check names are no longer a day (or a week) off.
- **A currency sign names no currency on a statement**: Hapoalim's printed `$`, `€` or `£` no longer becomes USD, EUR or GBP; a foreign amount is stored with its currency only when the file prints the ISO code (as the Czech Fio, Raiffeisenbank and UniCredit parsers already did), and reads as unknown otherwise.
- **Rates for "today" follow the workspace's time zone**: goal limits, subscriptions and other rate lookups without a date ask for the workspace's day, not UTC's; a day the provider has not published yet uses the last rate and makes no request.
- **Top tags are summed by the server too** (`groupBy=tag`): a row with two tags is in both tag rows and counted once in the total; a row with no tag is left out. A currency with no rate blocks the table only when a tagged row is in it.
- **Top categories, payees and spenders are summed by the server** (`GET /reports/top-leaderboard`): the rows the reports count, each at its own day's rate, refunds subtracted, private rows left out. A currency with no rate gives no total and names the currency instead of a partial sum.
- **Top tables: the change against the previous period** now compares with the period of the same length right before it (as the reports do), and shows nothing when that period has no rate for one of its currencies. While a table loads it shows nothing, never the previous month's, tab's or type's figures.

#### Bank sync through your own SimpleFIN account (2026-10-01)

- **Integrations → Bank sync via SimpleFIN**: paste the setup token from your own SimpleFIN Bridge
  account; Lumio exchanges it once (`POST /integrations/simplefin/connect`), keeps the access
  credential encrypted, lists the accounts and pulls them (`POST /integrations/simplefin/sync`) on
  demand or every six hours. Per-account *Pull* switch and target wallet
  (`POST /integrations/simplefin/settings`), *Refresh accounts*, disconnect deletes the credential.
- Each pull becomes an **OFX statement through the regular import**: dedupe, rules, review inbox
  and audit are the same as for an uploaded file. Provider transaction ids are document numbers, so
  nothing is imported twice; the first pull covers 90 days, later ones overlap by a week; pending
  rows wait until they post. A rejected credential flips the integration to *Needs a new token*.
- README positioning: Lumio holds no bank integration of its own; you may connect your own
  provider account. Enable Banking is not wired (needs an application registered with them).

#### Multi-currency: no silent 1.0, manual rates (2026-10-01)

- A missing exchange rate is now said out loud: `GET /exchange-rates` answers `missing: true`, the
  dashboard snapshot lists `missingRates` and shows a banner, Settings → Data → **Exchange rates**
  lists every currency in the workspace's rows with the rate used (or "no rate") and a field to
  **set a rate by hand** (`POST /exchange-rates/manual`; it wins over the provider for that day).
- The transaction drawer shows the amount **in the workspace currency** with the rate and its date,
  or that no rate exists and the row counts at face value in totals.

#### Import formats: OFX/QFX, QIF, camt.053, MT940, bank CSV presets, mailbox (2026-10-01)

- **Four more statement formats**: OFX/QFX (SGML and XML), QIF (date order inferred from the whole
  file), ISO 20022 camt.053 and SWIFT MT940 (structured `:86:` details). Recognised by extension and
  content, whatever MIME type the browser sends; a file that only has the extension is refused.
- **CSV presets for 22 bank layouts** (Revolut, Wise, N26, Monzo, Starling, Chase, Bank of America,
  Capital One, American Express, Wells Fargo, PayPal, ING, Rabobank, Sparkasse/DKB, Commerzbank,
  Nordea, Santander, Barclays, HSBC, Lloyds, Tinkoff): matched by the header row, columns mapped
  exactly instead of guessed, signed amounts and card-style charges handled per bank.
- **Forward a statement to the mailbox**: an export attached to an email in the IMAP inbox goes
  through statement import instead of the receipt pile (PDFs stay receipts).

#### Mobile layer: offline entries and web push (2026-10-01)

- **Works without a network**: a service worker caches the app shell and serves an offline page;
  a manual expense or a receipt photo added while offline is kept on the device (IndexedDB) and
  sent as soon as the connection is back, with an idempotency key so a retry cannot double-book.
  A strip at the top shows "Offline" or "N waiting to send" with a *Send now* button.
- **Web push**: a new *Push* column in notification settings and *Push on this device* to subscribe
  the browser or installed app; budget alerts, subscription price changes, "N waiting for review"
  and the rest reach the phone with the app closed. Digests go as one push. Needs VAPID keys on
  the server (`npx web-push generate-vapid-keys` → `WEB_PUSH_VAPID_*`); without them the channel
  says it is off. Dead subscriptions are dropped on the next send.
- **Home-screen shortcuts**: *Add expense* and *Scan receipt* on a long-press of the app icon.

#### Small-business pack (2026-10-01)

- **Bank reconciliation** (`/statements/reconcile`, linked from Payables): open bills and
  receivables next to the bank rows that look like their payment (same amount and currency, the
  vendor in the row's text, a date near the due date), one row per bill, confidence shown. *Confirm*
  links the row and settles the bill through the existing mark-as-paid path.
- **AR/AP ageing**: open amounts per direction in current / 1–30 / 31–60 / 61–90 / 90+ days past
  due, with the largest counterparties.
- **Duplicate bills**: open bills with the same counterparty, amount and currency due within a week.
- **Dunning reminders**: *Send reminder* on a sent or overdue invoice emails the client (EN/RU) and
  counts it on the invoice; needs SMTP and a client email, and says so otherwise.
- **Owners report** for business subscriptions: every active subscription with owner, monthly cost in
  the workspace currency, next charge and last review, totals per owner, CSV download
  (`GET /subscriptions/business-report?format=csv`).

#### MCP and AI as a trusted agent (2026-10-01)

- **Scoped API keys**: a key names what it may do (the same strings as the permissions the routes
  check), with *Read only* / *Read and write* / hand-picked presets in the MCP panel. A key is never
  wider than its owner's role; managing keys, people, workspace settings or integrations is never
  granted to a key. `GET /api-keys/scopes`; new keys require `scopes`. Keys made before scopes keep
  their owner's full reach (`scopes: null`).
- **Every agent write is on the record and undoable**: requests authenticated with an API key are
  audited as the actor *Integration* with the key's name and prefix; the in-app assistant's writes
  carry `X-Lumio-Actor: ai-chat` and are audited as the new actor *AI assistant*. Both record whom
  they acted for and are undoable wherever rollback knows the entity. The activity log filters by
  *AI assistant*.
- The assistant is told that every number in a reply comes from a tool result, never from an estimate.
- Docs: *MCP and API keys* (Claude Code / Claude Desktop setup, scopes) and *Security posture*
  (threat model, what is encrypted, what leaves the server and when, how to switch AI off entirely).

#### Reports: cash-flow map (2026-10-01)

- **Cash flow** tab on the reports page: a Sankey of income sources → income → categories →
  subcategories, a treemap of spending by size (click a category for its subcategories), and a
  by-category table with the period before and the change.
- Period presets or custom dates, a **"compare with the period before"** switch, an **"include
  transfers and investments"** switch (off by default: they are not spending), category chips
  with All / None, and a CSV export of the table.
- `GET /reports/cash-flow-map?dateFrom&dateTo&compare&includeTransfers&categories&format=csv`.

#### Investments v1 (2026-10-01)

- **Investment and retirement accounts** under the balance sheet's Investments section, with
  holdings entered by hand (ticker, class, quantity, price). The account's value is written as
  today's balance snapshot on every change, so the balance sheet and net worth read the same number.
- **Prices by ticker** from Stooq (free, no key; `AAPL` → `AAPL.US`, `VWCE.DE`), crypto from
  CoinGecko; cached fifteen minutes, egress-guarded. A price that cannot be fetched is simply kept.
- **Contributions count as transfers**: "Mark as a contribution" on an expense in the transaction
  drawer turns it into a one-leg transfer of kind `investment`. It leaves every spending aggregate;
  the account shows contributed, value and gain.
- **Net worth**: ranges 1M / 3M / 6M / 1Y / 3Y / 5Y / All, the all-time high with its date, and an
  allocation by asset class (stocks, ETFs, funds, bonds, crypto, cash, real estate, other).
- Endpoints under `/investments` (accounts, holdings, `refresh-prices`, `contributions`).

#### Cash-flow forecast (2026-10-01)

- **`/forecast`**: the balance 30, 90 or 365 days ahead, day by day, from unpaid bills, active
  subscriptions, sent invoices, dated goals (what each needs per month), paydays detected from
  history and the everyday spending average of the last three months. The low point and its day,
  the first day the balance goes negative, the closing balance.
- **Safe to spend** until the next payday (committed items only, never below zero) for a home
  workspace; **runway** in months at the current burn for a business one.
- **Scenarios**: untick any item ("what if I cancel Netflix"), scale income (50–150%) and spending
  (50–150%). `GET /forecast?days=&exclude=&incomeFactor=&expenseFactor=`.
- The dashboard's cash runway card now opens the forecast.

#### Workspace profile: Home or Business (2026-10-01)

- A workspace now says what it is for. **Home** hides invoices, the ledger, the tax declaration and
  custom tables from the menu (and from the welcome tutorial); nothing is deleted and every page
  still opens by link. **Business** is the default and is how every workspace behaved before.
- Chosen when creating a workspace (first step) and changed any time in Settings → Data →
  Workspace profile (`PATCH /workspaces/:id { profile }`, stored in `settings.profile`).

#### Budget mechanics (2026-10-01)

- **Rollover**: a budget now says what happens to unspent money. *Resets* is the old behaviour;
  *Carries over* moves leftover and overspend whole into the next period (the envelope for
  irregular costs); *Refills to the limit* tops the budget back up but never above it, and still
  deducts an overspend. The card shows the amount available this period and what was carried in.
- **Parent-category budgets**: a budget on "Food" counts "Groceries" and "Restaurants" too, and
  a spend in a subcategory is checked against every budget up the tree.
- **"What would this do"** under the category field of a manual expense: which budgets it pushes over
  (and by how much), and whether it takes the default account below zero. Advice, never a gate
  (`GET /budgets/impact`).

#### Subscriptions 2.0 (2026-10-01)

- **Price change with the yearly effect**: when the last two charges of a known subscription settle
  on a new price (more than 5% off the old one), the row is flagged, the delta per charge and per
  year is shown on the card, and the workspace gets a notification saying both numbers. A change is
  announced once; "Keep" clears the flag.
- **Possible duplicates**: two active or detected rows of one service (same domain, or the same
  name without plan words such as Premium/Basic) are grouped under `GET /subscriptions/duplicates`,
  counted on the page and marked on the row.
- **Cost per use**: a "Used it" tap on the card counts a use; the card then shows the price per use
  since the first tap, so "is Netflix worth it" has a number.
- **Set aside for annual and quarterly bills**: the card offers the monthly amount that covers the
  next charge by its date; one tap creates a savings goal linked to the subscription
  (`POST /subscriptions/:id/sinking-fund`, idempotent; `GET /subscriptions/sinking-funds` lists them).
- **Bills and invoices in the charge calendar**: open payables appear next to subscriptions with a
  "bill" label; sent invoices appear as money coming in and stay out of the month totals.
- **Switch for "is this a subscription?" prompts** in Settings → Notifications (`subscriptionPrompts`).

#### Telegram inbound (2026-10-01)

- **Send the bot a photo of a receipt** (or an image as a file): it goes through the same scan
  pipeline as the in-app camera, lands in the review inbox, and the bot answers with the vendor,
  the amount and a delete button. PDFs still go to statement import.
- **Type an expense**: "coffee 4.50", "taxi 15 EUR", "taxi 1500 KZT" books a manual expense dated
  today, unreviewed and uncategorised on purpose, so the category is picked in the review inbox.
  The reply carries a delete button. `/help` explains both.

#### Receipts meet bank rows (2026-10-01)

- **Receipt → transaction match:** after parsing, a receipt is matched to the bank row it documents
  (same money, same direction, within three days, the name agrees; exactly one plausible row) or to
  the several charges of one order (Amazon bills per shipment). Approving attaches the receipt to
  that row and copies its image as a transaction attachment instead of booking the expense a second
  time; `POST /receipts/:id/approve` takes `{transactionId}` to pick another row or `null` to book
  a new one, `GET /receipts/:id/transaction-matches` lists the candidates.
- **Split by line items:** `GET /receipts/:id/split-suggestion` categorises each line (keywords,
  then the model) and groups them into parts that add up to the transaction; `POST /receipts/:id/split`
  applies it through the ordinary split. Line categories are remembered on the receipt.
- **Receipts in the email body:** order confirmations without an attachment now get their line items
  (and a total when the amount scan found none) from the stripped text, and a `YYYY-MM-DD` date
  instead of the raw header.

#### Review inbox (2026-10-01)

- **One queue for everything that needs a decision** at `/review` (`GET /review-inbox`,
  `GET /review-inbox/counts`): transactions nobody categorised or the model categorised, receipts
  without an amount, suspected duplicates, detected subscriptions. Read from the existing rows,
  so an item leaves the queue the moment it is resolved anywhere.
- Keyboard-first on desktop (`j`/`k`, `x`, `a`, `c`, `Esc`), group by payee with one-click group
  selection, a date range for "everything from the trip → Vacation", approve with a category or as
  is (`POST /review-inbox/transactions/approve`, which records a manual pick and learns from it),
  keep or confirm a duplicate (`POST /review-inbox/duplicates/:id/resolve`), approve receipts,
  confirm or dismiss subscriptions. On mobile, swipe right approves and left skips.
- Settings → Processing: "Trust AI picks" keeps the model's categories out of the queue.
- A weekly notification "N items are waiting for review" (Monday morning, through the existing
  "uncategorised items" preference and digest mode).

#### Data you can trust: transfers, reimbursements, category provenance (2026-10-01)

- **Transfers between your own accounts** are paired automatically after every statement import
  (same money, different account, within three days, exactly one counterpart) and by hand
  (`POST /transactions/:id/link-transfer`, `unlink-transfer`, `transfer-candidates`,
  `POST /transactions/transfers/detect`). Paired rows keep their direction but no longer count as
  spend or income anywhere: dashboard, reports, budgets, goals, insights, subscriptions, tax drafts.
  The list filter `type=transfer` shows them; unlinked pairs are never re-paired automatically.
- **Reimbursements:** an incoming row can be linked to the expense it pays back
  (`link-reimbursement`, `unlink-reimbursement`, `reimbursement-candidates`). A full repayment
  becomes a `reimbursement` pair and leaves the aggregates; a partial one keeps the link and still
  counts gross.
- **Category provenance:** every transaction records which step set its category (`manual`, `rule`,
  `keyword`, `learned`, `history`, `ai`, `default`) and why (the rule name, the learned payee, the
  keyword, the model's confidence). The details drawer shows it. The order is fixed and stated in
  Settings → Processing: your pick → rules → keywords → your corrections → payee history → AI →
  "Uncategorised". A hand-picked category is sticky and bulk re-classification skips it.
- **Switches** in Settings → Processing: AI categorisation (off means no model calls and no reuse of
  what the model taught), AI merchant names, and learning from corrections.
- **Learning guard:** one correction does not replace a payee's established category; the second
  one does, and what you taught outranks what the model taught at any confidence.

### Changed

- **With rounding off, the dashboard prints a dinar amount (KWD, BHD, OMR) with its three decimals**, as the other pages do.
- **A holdings report prints each price's day on the workspace calendar**, not UTC's: a price taken late in the evening ahead of UTC now shows the day the workspace had.
- **A tax return in a three-decimal currency (KWD, BHD, OMR) prints its figures with all three decimals**; they were cut to two.
- **Turning a custom table into a statement rounds half a cent up** (0.015 becomes 0.02), as the rest of the app does.

- New invoices and credit notes in a zero-decimal currency (JPY, KRW, VND and the like) are priced,
  totalled and printed in whole units (pricing version 3, #1216): the PDF, the e-mail, the public
  page and the invoice form show the figure that was counted. Invoices and credit notes issued
  before this keep their numbers and print as they did; nothing stored is rewritten.
  One credit note cannot cover yen invoices of whole and of hundredth units; it is refused with the
  "one currency" message.
- A transaction with no currency is now answered in the workspace's currency by the transactions
  list, the single-row answer and the statement page (API keys and MCP see the code filled in; other
  endpoints still return it empty, and the stored row is unchanged).
- A scanned receipt keeps the currency code it was scanned with, even when it is not a currency
  (such a row shows as unknown, with no total). Before, it was saved in the workspace's currency.

- Cross-statement duplicate detection no longer matches rows from two different accounts: the same
  coffee on two cards is two coffees. Overlapping re-imports of one account are still caught.
- The AI result is applied only where rules, keywords and your corrections found nothing; the
  statement import and the custom-table conversion now agree on that order.

#### One counting rule for money on every screen (2026-12-07)

- **Subscriptions: the rest.** Month status (`paidAmount`, `unpaidAmount`, each item's `amount`), the charge calendar
  (`monthTotals`, each cell of `amounts`) and the business report (`monthlyCost`, `totalMonthlyCost`) are `null` where a
  currency has no rate (they counted it at face value, or a past month left it out). The summary, month status and
  calendar also answer `missing: [{ currency, firstDay }]`. The summary's `realizedAnnualSavings` is now converted from
  the subscription's currency. The business-report CSV still prints the face value with its own code.
- **Bills and invoices summary.** `GET /payables/summary` figures (`toPay`, `overdue`, `dueThisWeek`, `paidThisMonth`,
  `paidTotal`, `unbookedTotal`) are `null` when a bill is in a currency with no rate (they counted it at face value) and the
  answer adds `missing: [{ currency, firstDay }]`. The cards show a dash.
- **Forecast.** When a currency has no rate, `GET /forecast` is unknown instead of counted at face value: the opening and
  closing balance, totals, lowest balance, safe to spend and monthly figures are `null`, `days` and `events` are empty, and
  `missingRates` names the currencies. The dashboard tile shows a dash.
- **Habits.** A habit's `thisMonth`, `averageMonth` and each entry of `months` are `null` when a row in that month (or in the
  twelve behind the average) is in a currency with no rate; they left it out and summed the rest. Cards show a dash.
- **Crypto without a USD rate.** With no USD rate to the workspace currency, `GET /crypto/summary` no longer shows USD
  prices as if they were in it: each holding's `price` and `value` and the `portfolioValue` are `null` (so are `unrealized`
  and its percent), and `missing` names USD. The daily portfolio snapshot is skipped, history days from a USD snapshot with
  no rate are `null`, and the returns page leaves the crypto line out with a `missing_fx` flag (`crypto_face_value` is no
  longer sent).
- **All transactions overview.** `GET /transactions/overview` answers `missing`: currencies with no rate on a row's day,
  whose rows are left out of the pies; the page names them above the pies.
- **Commitments.** `GET /dashboard/commitments` leaves a bill or subscription in a currency with no rate out of its figures
  (it counted them at face value) and answers `missingRates`.
- **Paycheck plan.** `GET /forecast/paychecks` answers no `periods` when a currency it converted has no rate (it counted
  it 1:1); `rates` names it with `rate: null`.
- **Investment accounts and reconciliation.** An investment account's `value` is `null` while a holding has no rate (the gain
  already was). `GET /reconciliation` ageing buckets, totals and top vendors, and each open item's `amountInWorkspace`, are
  `null` where a bill's currency has no rate (they counted it as 0).
- **Insights.** An advice card that would add a figure in a currency with no rate is left out (a category with such a
  row gives no trend) instead of counting it as 0.
- **Exchange-rate endpoints.** `GET /exchange-rates` and `POST /exchange-rates/convert` answer `rate: null` (and
  `converted: null`) with `missing: true` when a pair has no rate, instead of `1`. API-key and MCP clients that read `rate`
  without checking `missing` must handle null.
- **Returns sources.** `GET /investments/returns` rows of an account with an unrated holding have `endValue` and `gain`
  `null` (they showed 0 and a loss).
- **Goals that follow an account with no rate.** `GET /goals` answers `currentAmount`, `remaining` and `percent` `null`
  (and `isReached: false`) when the followed account's currency has no rate to the goal's, instead of 0. Forecast skips
  such a goal; the bot and assistant say the progress is unknown.
- **Commitments.** `GET /dashboard/commitments` answers `openingBalance`, `totalCommitted`, `unscheduledCommitted`, `lowestBalance`,
  `lowestBalanceDate` `null` and an empty `days` while `missingRates` names a currency; `items` lists what could be converted.
- **Accounts, top lists and the payee comparison.** An account with a row in a currency that has no rate has no balance (a dash,
  naming the currency) instead of a smaller figure; the accounts summary, the dashboard balance, the balance chart and the
  running balance follow. The Top categories, merchants and spenders tabs and the payee comparison show only the currencies to
  rate while the period on screen has a row without a rate.
- **`POST /exchange-rates/convert` rounds.** `converted` is now rounded once per row in the target currency's digits (it was the
  raw product). A client that sends an amount of 1 to read a rate should read `rate`, not `converted`.
- **Top spenders also subtract refunds**, and a day with only refunds shows as negative spending. The Top bar charts compare rows
  in the workspace currency (they sorted by face value across currencies) and show no bars while a currency has no rate.
- **Top spenders counts the same rows as Top categories.** Rows typed in by hand (no statement) now count, under a heading of
  their own, and a row with an approved receipt counts from the bank row, not from the receipt.
- **One money formatter** in the transaction table, its detail drawer helpers and the analytics helpers: amounts show the currency's
  own decimals (yen without cents, dinar with three) where the analytics helpers showed two for every currency.
- **Top tables sort by what a row is worth in the workspace currency**, not by its face value across currencies, and an
  unlinked receipt that is money in counts as income in payees and spenders too, as in categories.
- **A metal sale whose cost was entered in a currency with no rate** makes the realized result unknown (a cost that
  was never entered is still left out), and the pay-period plan names the currency a tax reserve lacks.
- **The tax reserve is a dash while a row has no rate.** VAT, the share of earnings, what was carried over, payments
  and the total to hold back are all unknown (not the part that could be converted), the page names the currency,
  and the forecast's safe-to-spend and the pay-period plan are unknown too instead of too generous.
- **Custom-table totals, `SUM`/`SUMIF`/`AVERAGEIF` and `RUNNING_SUM` over money are a dash while one currency has no
  rate**, and name it, instead of the sum of the rest; the export writes "no rate for X" in the cell. Known gap: a
  formula that adds such an unknown total to another term still reads it as 0.
- **The balance sheet prints the currency's own digits**: a dinar balance shows its third digit (12.346) in the sheet,
  the totals, the spreadsheet, the PDF and the input, and a yen balance none (the input keeps a yen's stored hundredths).
  A saved snapshot still keeps two decimals until the column is widened.
- **A row with no currency is in the workspace's currency everywhere**: the transaction list, the overview, goals,
  the forecast, subscriptions, investments, imports, data-entry tables, the VAT return, the DATEV export and the tax pack no longer
  read it as a fixed USD, EUR or KZT, or as the installation default. A subscription created through the API
  without a currency now gets the workspace currency, not USD.
  Only an empty currency is read that way: a code that is not a currency (such as "USDT") stays itself, has no rate, and
  shows as a dash, and the DATEV export refuses it.
- **Amounts print in their own currency's digits** in the Top charts, the payables list and the table preview: a dinar
  keeps its third digit and a yen has none. The converted CSV and the pay-period balances keep the stored digits
  (a dinar's third digit, a yen's hundredths) so a file read back adds up. A bank-sync balance drift in a dinar
  account is kept to three digits.
- **The net-worth milestone date is counted on the reader's own calendar day**, not Greenwich's.
- **Metal sales with no rate leave the realized result unknown** on the card and the summary (a dash), and
  investment returns say a rate is missing instead of blaming the cost; a custom-table total with one unrated
  currency is a dash that names it, in summaries too.
- **No rate, no chart either.** While a row has no rate, "Where the money went", the spend-flow and dashboard flow charts,
  the cash-flow calendar, the account-balance total, the balance-sheet lines, and a category's or tag's breakdowns show
  unknown instead of figures worked out without that row. `GET /reports/cash-flow-map` answers `transfers: null` and an
  empty `sankey` and `treemap`; `GET /tags/:id/summary` answers a `null` amount for such a month.
- **"Set a rate" lands on the day that lacks one.** The link carries the day, and the manual-rate form has a date field:
  the linked day, else the earliest day without a rate, else today. `GET /exchange-rates/coverage` answers `today` and each
  currency's `firstMissingDay`, and lists a currency with only old rows while one of them has no rate.
- **An expense added by hand is headed "Entered by hand"** in Top spenders, not "other", and its source reads "Manual"
  unless a file is attached. `GET /reports/top-leaderboard` can answer `sourceChannel: manual`.
- **The time zone picked in the dark theme is readable** in the Settings drawer.
- **No rate, no total, in three more places.** A metal sale in a currency with no rate on the day sold shows its
  proceeds as unknown (not 0, which read as a loss of the whole cost); a custom-table column that mixes currencies
  gives no converted total while one of them has no rate, and names it; sending an invoice or a credit note into a
  currency with no ledger rate answers a clear 422 instead of a server error.
- **Typed amounts have one reading.** `1,5` and `1.234,56` are read the same on every form that adopted the parser (the row
  editor, the budget notice). `5,000` and `1,234` are refused as ambiguous and the field is marked, instead of being read as 5 or 1.234.
- **The invoice form's totals come from the server's pricing function** (the money core). A half cent of tax on a negative line
  now rounds away from zero in the preview, as the saved invoice does.
- **Top categories and payees subtract refunds.** Money back on a spending category lowers it (a negative spending row) instead
  of showing as income, as the reports count it. `GET /transactions` names the `type` of a row's category.
- **Top tabs.** Top categories, merchants and spenders no longer multiply amounts by rates in the browser: the server converts
  and rounds each row once, as the reports do, and the tabs add the answers up.
- **Planner, pre-spend check, balance check, loans and goals.** The paycheck plan has no periods, the pre-spend check shows no
  balance, the balance check cannot match, a loan has no actual line and a goal account is unknown while an account has a row
  in a currency with no rate on its day.
- **Stoic habits.** Income-drop, savings and generosity reflections are skipped while the month's income or spending left a
  currency with no rate out.
- **Stoic balance and reflections.** `GET /budgets/stoic-balance` answers `missing` (currencies with no rate); the page shows the
  currencies to rate instead of shares built from a part of the money, and the Stoic reflections, the reserve, the
  subscriptions share and the idle-cash advice stay silent until the rate is set.
- **Goal detail.** `GET /goals/:id/flow` answers `goal.currentAmount` and `goal.remaining` `null` for a goal following an
  account with no rate. The paycheck plan is unknown too when a receivable, a goal instalment or the tax reserve is in a
  currency with no rate.
- **Goal plans follow a followed account.** A goal that follows an account in a currency with no rate to the goal's gets
  status `unknown`.
- **Spend flow nodes follow.** A category or merchant node holding spending in a currency with no rate carries
  `incomplete: true` and the chart shows a dash for it.
- **Cash flow map categories follow.** A category or subcategory holding spending in a currency with no rate comes back with
  `incomplete: true` (a category made only of such rows is listed with 0), and the table shows a dash instead of the part
  that has a rate.
- **Top categories rows follow.** In `/reports/top-categories` a category, bank or counterparty entry holding spending in a
  currency with no rate has `amount: null`, and every `percentage` is `null` while the total is unknown.
- **Goal flow follows.** A goal's flow answers `null` for a budget's actual, planned and share, and for the three totals,
  while spending or a limit is in a currency with no rate; `missing` names it. The goal page shows dashes, the same as
  the budget card.
- **Subscriptions follow.** The summary's monthly cost, 30-day amount and yearly price effect are `null` while a currency
  has no rate (they used to count it at face value); `missingRates` still names it.
- **Goal plans follow.** With a currency that has no rate (the goal's, a budget's, an income day) the plan's status is
  `unknown` and its money figures are `null`, with `missing` naming what to add; the Stoic advice skips such a goal.
- **Goal cost lines follow.** A goal's cost-line totals (estimate, committed, paid, outstanding, unallocated) and the
  plan's estimated figures are `null` while a line is in a currency with no rate; `missing` names it.
- **Budgets follow.** A budget with a row that has no rate shows a dash for spent, used and left (and the carry from
  a past period with such a row is unknown); `missing` names the currency and the day a manual rate must cover.
  No alert fires and none is claimed for it, so once a rate is added the next budget check (a new or confirmed row) can still fire it. The dashboard's "left to
  spend", the impact notice on a new expense and the custom-table budgets source say unknown too.
- **Spend flow follows.** Its total is `null` while a row has no rate, and the answer lists `missing`
  (currency and the day a rate must start).
- **Payees follow.** A payee with a row that has no rate shows a dash for its amount on the Payees page; the page
  total, the payee card's year and average, and the dashboard's top payees show a dash too, and a month with such a
  row is a gap in its bars.
- **Category and tag pages follow.** A category page shows a gap for a month that holds a row with no rate, and
  a dash for this month, the average and the year when those figures need it; a tag page shows a dash for spent,
  received and net. A manual rate for the row's day brings them back.
- **Reports follow too.** The monthly report (its month, the month before and the change between them), the
  statements summary and the top-categories report return `null` money totals while a currency in their rows has
  no rate, and the Telegram monthly message shows a dash. Row counts stay.
- **Balances follow: no rate, no total.** Net worth (current, change, assets, liabilities), the balance sheet's
  totals and difference, the accounts summary and the dashboard's balance show a dash while an account's currency
  has no rate, instead of a total that left it out; the accounts still list each currency to fix. Exports and the
  Telegram net-worth line say the same. In the API those fields are `null`. A balance still counts at a first
  quote carried back to earlier days.
- **Dashboard flows follow the same rule.** The month's income, spending, net and the bills still to pay show a dash
  while a currency in them has no rate, instead of a total that left it out. In the API, `income30d`, `expense30d`,
  `netFlow30d`, `totalPayable` and `totalOverdue` can be `null`; `totalBalance` follows with the balance sheet.
- **No rate, no total (cash-flow map first).** When a currency has no exchange rate for one of its days,
  the cash-flow map used to add up what it could and name the currency below. It now shows a dash for
  income, spending and net instead of a partial sum, names the currencies, and links to where a rate is
  added. In the API, `income.total`, `expense.total`, `net` and `previous.*` are `null` and `missing`
  lists each currency with the earliest day a manual rate must cover. Other screens follow one by one.
- **A refund lowers spending everywhere.** Money back into an expense category (a returned jacket) used to
  count as income unless you ticked "Refunds reduce their category" in Reports. It now lowers its category
  on every screen (reports, dashboard, category and payee pages, goals, budgets, habits, tags, insights)
  and the switch is gone, so Food reads the same on each. The `netRefunds` query parameter is still
  accepted and ignored. Past months with refunds now show less spending and less income.
- **Past figures can move by a cent or two.** The reports, the dashboard, the category page, the payee pages, goals, the insights, budgets, habits and tags now
  convert each transaction at its own day's rate, round it half away from zero in its currency's own
  units, and only then add the rows up. A month that read 18.55 on one screen and 18.54
  on another now reads 18.57 on both; a refund mirrors its charge. Issued invoices and filed tax returns
  do not change.
- **Invoices and credit notes remember how they were priced** (`pricing_version`). Everything issued so
  far stays version 1 and prints exactly as before; documents made from now on round a half cent of
  tax away from zero. Today an invoice cannot net below zero (prices and quantities are not
  negative), so the two versions agree on every document that can be made; the version is there so a
  later change cannot reprice an issued one.
- **Tag pages and habits** counted a foreign-currency day at today's rate; they now use each
  transaction's own day rate, as Reports' By tag does, so past figures in a non-base currency can move by
  more than a cent.
- Income and spending figures read one amount for a row: its credit (income) or debit (anything else),
  the `amount` column only when the row has no such side. A row with no `amount` is no longer left out,
  and one whose `amount` differs from its debit counts its debit.
- The cash flow map, spend flow, the top categories report, the dashboard and the category page agree
  for the same period; a refund into a spending category shows as income under that category.

### Removed

#### German VAT return, DATEV export, VAT deadlines and the VAT threshold watch move to the paid edition (2026-12-23)

- These parts follow each country's law and have to be checked again every year, so they leave the
  open-source app and continue, with yearly updates, in the paid edition. The last release that has
  them is v2.0.0:
  - the German VAT advance return (UStVA) card on Reports;
  - the DATEV export on Reports;
  - VAT filing deadlines and their reminders (Reports, the dashboard, the calendar feed, Telegram and
    e-mail reminders, the `tax.deadline.upcoming` webhook, the MCP tool `get_tax_deadlines`);
  - the VAT registration threshold watch (the Reports card, the dashboard row, its alerts and the
    `tax.threshold.reached` webhook).
- What stays: VAT rates and rules, the EU rate check, VAT on receipts, invoices and e-invoices, reverse
  charge, the VAT return with "File and lock", the tax year report, the tax pack and the tax reserve.
  The filing frequency setting stays; the filing extension switch moves with the deadlines.
- Your data stays: no table, column or migration changes. The DATEV settings and the threshold alert
  state are kept as they are.
- **Breaking for API clients:** `GET /tax/returns/ustva`, `GET`/`PUT /tax/datev/settings`,
  `GET /tax/datev/mapping`, `GET /tax/datev/preview`, `GET /tax/datev/export` and
  `GET /tax/settings/threshold` are gone (404). `GET /tax/deadlines` answers an empty list.
  `GET /tax/settings/vat-filing` answers `frequency`, `isDefault` and `extension` only (no
  `extensionName`, `deadlinesKnown` or `knownFrequencies`).
- Payees no longer offer "Goods or services", which only the German VAT return read; the stored value
  is kept.
- Extension points for a paid build: `frontend/app/extensions/slots.tsx` fills named slots on the tax
  pages and the workspace tax settings, adds rows to the dashboard's Taxes card and names the features
  it brings; deadlines still join through `TAX_DEADLINE_SOURCE`.

#### Income tax declaration moves to the paid edition (2026-11-15)

- The year-end income tax declaration (`/tax-declaration`, `/income-tax/*`, the DE/ES/PL form packs
  and the filing calendar) leaves the open-source app and continues, with yearly updates, in the
  paid edition. The last release that has it is v2.0.0.
- Your data stays: the `income_tax_*` tables and their migrations are untouched.
- Onboarding no longer asks how you file; the tax step sets the country only.
- Tax deadlines list VAT returns; another return joins through `TAX_DEADLINE_SOURCE`.
- Extension points for a paid build: `backend/src/extensions.ts`,
  `packages/contracts/src/extensions.ts` and `frontend/app/extensions/nav-items.ts`.

### Fixed

- **A goal needs one sum a month everywhere.** The Forecast page, safe to spend and the payday plan now take the amount the goal's own page names (this month counted, months starting on the workspace's day), and the contributions add up to what is left. This month's contribution is due today, so safe to spend is lower by it; a goal due this month, or today, is held back too, where it was left out.
- **A goal paid for this month is not asked again.** "Needed per month" stays the same after this month's money goes in, and the forecast takes only the part of it still missing. Putting in more than the month needs lowers the sum for the months after; money taken out is spread over all of them. In the goal's last month the sum is what is left. A goal that follows an account counts what the account gained this month.
- **The runway no longer says "Balance is growing" when the balance goes below zero.** On the Forecast page and the dashboard tile of a business, the first day in the year ahead that the balance goes negative comes first, in red, whichever of 30, 90 or 365 days is open, instead of the change over a year or the months left at the average pace. A day past the chosen days is written with its year.
- **The Payees page adds up to Reports.** Money that names nobody (an invoice read by its number, a crypto address without a name) was missing from the total and the list. It now has a "No payee" line at the end, which opens those transactions on the same side and month; the transactions page sums the workspace's own month too, so its summary equals the line, and a note under it names what the list shows but the line does not count (refunds, rows in Review, pending, duplicates, rows on a statement still being read, crypto that does not count, payments of 0, and fees, interest or repayments tied to a row that does not count). Other members' private rows count as on Reports, on a "—" line that names and opens nothing. The month follows the workspace's start of the month, and payments of 0 are not counted. In `GET /payees/overview` the lines are `withoutPayee` and `othersPrivate`, and `totalAmount` and `months` include them; `GET /transactions` and `/transactions/totals` take `side=income|expense`. The shares in the dashboard's Top payees are of all the month's spending.
- **Excel, CSV and Image in the Type filter on Statements find their documents**, and PDF no longer goes by the file's name. A type finds every document whose file has that format, receipts included: a photographed receipt is under both Receipt and Image, a PDF one under both Receipt and PDF. Rows name the real format (CSV, XLSX) instead of "FILE".
- **Invoices keep the figures typed.** A recurring invoice made before whole-yen pricing keeps its older pricing in every copy it generates (3 x 333.33 stays 999.99, not 1000). A line price with more than two decimals (KWD 1.234, USD 1.2345) is refused instead of being cut to 1.23. The time-zone pickers always offer UTC.
- A row with no currency is answered in the workspace's currency by the receipt match picker and by the MCP `get_statement` tool (it was an empty code); a code that is not a currency stays as it is. The received e-invoice panel on a receipt prints its amounts with the shared money formatter in the document's currency, so a yen invoice shows no decimals.
- The tax page prints each currency in its own digits: a Kuwaiti dinar amount shows its thousandths, a yen amount no decimals. Issued documents (the invoice PDF and the public invoice page) keep two decimals for every currency, so they read the same as the file already sent; the received e-invoice panel on a receipt prints each currency in its own digits.
- A saved statement row with no currency is in the workspace's currency (it was the installation default); a code that is not a currency stays as it is. The workspace export file says the same.
- The suggestion of the bank row a receipt documents (and the category it lends a statement row) reads the workspace's currency strictly: when the workspace cannot be read, the receipt gets no suggestion instead of one made in the installation default currency. The manual picker still shows every candidate. A receipt with no currency is shown in the workspace's currency on its page,, and the picker and the suggestion show a code that is not a currency exactly as it was scanned, as the row answers do.
- A new yen invoice, written as an XRechnung or a Peppol document, states its amounts in whole yen (`1100`); EN 16931 allows up to two decimals, so both are valid, and invoices issued earlier keep `1100.00`.
- A new yen invoice refuses a line whose quantity times price is not a whole yen (3 x 333.33), naming the line, instead of rounding it behind the figures typed; the same check runs when a draft is switched to yen. One credit note refuses invoices issued under different rounding (before and after the money core, or whole yen against hundredths) instead of pricing all of them by the first one. The credit note dialog rounds a typed yen amount the way a new yen note is priced.
- The "Receipts" tile of the Top tables shows the part of the total that a receipt documents (it was always 0), at the same rates as the total.
- A Top drill-down shows a busy placeholder while its operations load, not "No operations".

- "Today" on the server follows the workspace time zone, not UTC, everywhere a money figure or a due date depends on it: dashboard, budgets, goals, forecast, subscriptions, payables (overdue and due-soon sweeps judge each workspace on its own day), invoices (ageing, reminders, recurring issue, credit-note date), loans, tax thresholds, reports, insights, crypto, net worth and the day converter fallback. The zone is `settings.timeZone` (an IANA name, set through `PATCH /workspaces/:id` as `timeZone`), falling back to the owner's profile zone, then UTC. An e-mail receipt takes the day from the `Date:` header as the sender wrote it.
- Custom-table formulas treat a total with no figure (a money column where a row has no exchange rate) as unknown, not zero: arithmetic, comparisons, `IF` conditions, nested functions, `IFERROR` and sums over a formula column that holds such a cell all give no figure, with the missing currencies named, instead of reading it as 0 or taking a branch.
- The VAT registration threshold is unknown, not partial, while a counted sale has no exchange rate: turnover and percent show a dash with the currencies named, no alert is raised or cleared from a partial figure, and the DATEV export refuses (422, `TAX_RETURN_MISSING_RATES`) instead of silently leaving those rows out.
- Changing a transaction's category through `PUT /transactions/:id` or `bulk-update` answered with
  the new category but wrote the old one back to the database (TypeORM preferred the loaded
  relation over the changed id). Category, branch and wallet changes now persist.

#### Income tax declaration (2026-09-14)

- **Tax declaration wizard** (`/tax-declaration`, `GET/PUT/POST /income-tax/*`) drafts the annual
  income tax return for the self-employed: disclaimer, profile, category → form-line mapping, data
  check, draft, PDF/XLSX export, finalize and reopen. Only mappings the user confirmed count.
- **Rule packs:** Germany Anlage EÜR (2025–2026), Spain Modelo 100 estimación directa simplificada
  (2025–2026), Poland PIT-36L (2025–2026), PIT-28 and PIT-36 (2025); every other country gets a
  generic annual income and expense summary.
- **Official FX sources** for Poland (NBP table A) and Italy (Banca d'Italia); a missing rate is
  reported as an issue instead of defaulting to 1.
- **Filing information** — form, deadlines, portal and record retention — for 25 EU countries.

#### Receipt locations and self-hosted maps (2026-09-14)

- Receipts get a location from a manual pin, the geocoded merchant address, the photo's EXIF GPS or
  the device position (in-app camera only, after per-device consent); `PATCH/DELETE
  /receipts/:id/location`.
- Optional Compose profiles `maps` (Planetiler + tileserver-gl, four styles) and `geocoder`
  (Nominatim). The backend proxies tiles (`/maps/styles`, `/maps/tiles/...`); the feature stays off
  until `TILESERVER_URL` / `GEOCODER_URL` are set.

#### Account security (2026-09-14)

- Self-service password reset by email (`/auth/forgot-password`, `/auth/reset-password`): single-use
  1-hour tokens, all sessions revoked on reset.
- Email changes take effect only after the confirmation link sent to the new address is opened.

#### Content background (2026-09-14)

- A bundled or uploaded photo behind the app content, with adjustable dimming (Settings → General).

### Changed

#### Cookie sessions and API hardening (2026-09-14)

- **Breaking for API clients:** browsers now authenticate with HttpOnly `access_token` /
  `refresh_token` cookies, and `/auth/login` no longer returns tokens in the body. Scripts can still
  send `Authorization: Bearer` or `X-Api-Key`.
- Double-submit CSRF protection on cookie-authenticated writes (`csrf_token` cookie →
  `x-csrf-token` header).
- The access token lifetime dropped from 30 days (set in `docker-compose.yml` and the JWT module
  default) to **30 minutes**; the refresh token stays at 30 days.
- New settings: `CORS_ORIGINS`, `AUTH_COOKIE_SAMESITE`, `AUTH_COOKIE_DOMAIN`,
  `PASSWORD_RESET_TOKEN_SECRET`, `BCRYPT_ROUNDS`. In production the backend refuses to start without
  a CORS origin.
- helmet security headers, Redis-backed rate limit counters, and an egress guard that blocks
  private and loopback addresses for user-supplied URLs.

#### Self-hosted delivery (2026-09-14)

- CD builds, scans, signs and publishes images on `v*.*.*` tags (or manual runs) and stops there:
  no staging/production environments, no post-deploy smoke check, no `staging` branch triggers.

#### Aurum-style charts (2026-09-13)

- **Cash flow on the Trends tab** is now monthly income/expense bars with a signed net total and an
  All time / 5 years / 12 mo / This year switcher (`?cf=`), backed by the new
  `GET /dashboard/cash-flow?range=` endpoint (whole calendar months, empty months zero-filled).
- **Net worth, category donuts (Overview and Trends) and the ROI projection** moved from ECharts to
  Recharts with the same look: no Y axis or grid, year ticks only across calendar years, first/last
  label row, theme colours via CSS variables.
- Chart design follows [Aurum](https://github.com/ZProger/Aurum) by ZProger; reimplemented, no Aurum
  code included. The goal Sankey, the spend trend forecast and the statements charts stay on ECharts.

### Removed

#### Bundled monitoring and Railway (2026-09-14)

- The Prometheus + Grafana stack: `docker-compose.observability.yml`, `observability/`, and
  `make observability` / `make observability-stop`. `/api/v1/metrics` stays; guard it with
  `METRICS_AUTH_TOKEN` and scrape it with your own collector.
- Railway deployment: `RAILWAY.md`, `railway.json`, its Conftest policy and the docs page.

### Fixed

#### API URL Path in Document Viewer (2025-01-20)

- **Fixed incorrect API URL paths** in `/statements/:id/view` page
  - Added missing `/api/v1/` prefix to statement and transactions fetch requests
  - Previously: `${API_URL}/statements/:id` (404 error)
  - Now: `${API_URL}/api/v1/statements/:id` (works correctly)
  - Impact: Document viewer page now loads data successfully
  - Files changed: `frontend/app/statements/[id]/view/page.tsx`

### Added

#### Transaction Document Viewer (2025-01-XX)

- **New Document View Page** (`/statements/:id/view`)
  - Beautiful, professionally formatted document for viewing bank statements and transactions
  - Optimized for viewing and printing
  - Responsive design for desktop, tablet, and mobile devices
  
- **TransactionDocumentViewer Component**
  - Rich header with gradient background and bank information
  - Summary cards showing: starting balance, income, expenses, ending balance
  - Detailed transaction table with all fields
  - Visual indicators: color-coded borders (green for income, red for expenses)
  - Category chips displayed under transaction purpose
  - Print-optimized styles with color preservation
  
- **Action Panel Features**
  - Back button to return to previous page
  - Edit button to switch to edit mode
  - Print button with browser print dialog integration
  
- **Print Optimization**
  - A4 format with 15mm margins
  - Color preservation (gradients, borders, semantic colors)
  - Smart page breaks (no broken tables/rows)
  - Hidden UI elements (action panel not printed)
  - Optimized fonts and spacing for printing
  
- **Data Formatting**
  - Numbers: localized formatting with thousand separators (e.g., `1 234 567.89 KZT`)
  - Dates: DD.MM.YYYY format (e.g., `27.11.2025`)
  - Currency codes displayed alongside amounts
  
- **Documentation**
  - `DOCUMENT_VIEWER.md` - English technical documentation
  - `PROSMOTR_DOKUMENTA_TRANZAKTSIY.md` (name transliterated) - Russian user guide
  - `TESTING_DOCUMENT_VIEWER.md` - Comprehensive testing guide

### Changed

#### Storage Page Navigation

- **View Button Behavior**
  - Previously: Clicking eye icon (👁️) in Storage navigated to edit page (`/statements/:id/edit`)
  - Now: Clicking eye icon navigates to new document view page (`/statements/:id/view`)
  - Edit page still accessible via "Edit" button in document view or directly from statements list

### Technical Details

#### New Files
- `frontend/app/components/TransactionDocumentViewer.tsx` - Main document viewer component
- `frontend/app/statements/[id]/view/page.tsx` - Document view page wrapper
- `docs/DOCUMENT_VIEWER.md` - English documentation
- `docs/PROSMOTR_DOKUMENTA_TRANZAKTSIY.md` (name transliterated) - Russian documentation
- `docs/TESTING_DOCUMENT_VIEWER.md` - Testing guide

#### Modified Files
- `frontend/app/storage/page.tsx` - Updated `handleView()` navigation target

#### API Endpoints Used
- `GET /api/v1/statements/:id` - Fetch statement data
- `GET /api/v1/statements/:id/transactions` - Fetch transactions list

#### Dependencies
- Material-UI components: Box, Paper, Table, Typography, Chip, etc.
- Material-UI icons: TrendingUp, TrendingDown, AccountBalance, CalendarToday, Receipt
- Next.js navigation: useRouter

#### Browser Support
- Chrome/Edge (recommended for best print quality)
- Firefox
- Safari
- Opera

### Performance

- Fast loading for statements with up to 500 transactions (< 3s)
- Acceptable performance for statements with up to 2000 transactions (< 10s)
- No memory leaks detected in testing
- Smooth scrolling and hover effects

### UX Improvements

- **Visual Clarity**: Color-coded transaction types (green/red)
- **Information Density**: All data visible at once
- **Professional Appearance**: Gradient header, clean layout
- **Easy Navigation**: Clear action buttons
- **Quick Access**: One click from Storage to document view

### Known Limitations

1. Large statements (>5000 transactions) may have performance issues
2. Safari may not preserve gradient colors when printing
3. PDF export only available through browser (no server-side generation yet)
4. Internet Explorer 11 not supported

### Future Enhancements

Planned features:
- [ ] Server-side PDF generation
- [ ] Configurable column visibility
- [ ] Transaction filtering within document
- [ ] Watermark support for printed documents
- [ ] Charts and visualizations
- [ ] Period comparison
- [ ] Multiple document templates
- [ ] Company logo customization

---

## [Previous versions]

(Previous changelog entries would go here)

---

**Note**: This project uses semantic versioning. Version numbers follow the pattern MAJOR.MINOR.PATCH where:
- MAJOR: Incompatible API changes
- MINOR: Backwards-compatible functionality additions
- PATCH: Backwards-compatible bug fixes
