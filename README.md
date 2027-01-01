<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/images/logo-tile-dark.svg" />
  <img width="150" height="150" alt="Stoic Budget logo: an hourglass" src="frontend/public/images/favicon-new.png" />
</picture>



<h1>Stoic Budget</h1>

<p align="center">
  :globe_with_meridians: <a href="https://github.com/stoic-budget/stoic-budget/releases/latest">Download</a> · :eyes: <a href="https://demo-stoic-budget.org">Demo</a> · :book: <a href="https://stoic-budget.github.io/stoic-budget/">Documentation</a>
</p>

[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
[![License](https://img.shields.io/badge/License-MIT-green.svg?style=for-the-badge)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg?style=for-the-badge)](.github/CONTRIBUTING.md)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9%20%7C%206.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Release](https://img.shields.io/github/v/release/stoic-budget/stoic-budget?style=for-the-badge)](https://github.com/stoic-budget/stoic-budget/releases/latest)

**Self-hosted budgeting from your bank statements: 120+ banks, no bank login needed, nothing sent to an AI unless you choose to**


[Quick Start](#quick-start) • [Docs](https://stoic-budget.github.io/stoic-budget/) • [Features](#features) • [Supported Banks](#supported-banks) • [Architecture](https://stoic-budget.github.io/stoic-budget/docs/architecture/overview) • [Contributing](.github/CONTRIBUTING.md)

</div>

<div align="center">



https://github.com/user-attachments/assets/7f37e370-6b91-44f0-addd-eaff03af8a0a



</div>

---

[![Maintainability](https://qlty.sh/gh/symonbaikov/projects/seneca/maintainability.svg)](https://qlty.sh/gh/symonbaikov/projects/seneca)
[![Code Coverage](https://qlty.sh/gh/symonbaikov/projects/seneca/coverage.svg)](https://qlty.sh/gh/symonbaikov/projects/seneca)
[![GitHub Stars](https://img.shields.io/github/stars/stoic-budget/stoic-budget?style=flat-square&logo=github)](https://github.com/stoic-budget/stoic-budget/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/stoic-budget/stoic-budget?style=flat-square&logo=github)](https://github.com/stoic-budget/stoic-budget/network/members)
[![GitHub Issues](https://img.shields.io/github/issues/stoic-budget/stoic-budget?style=flat-square&logo=github)](https://github.com/stoic-budget/stoic-budget/issues)
[![Maintained by Dosu](https://img.shields.io/badge/Maintained%20by-Dosu-6E7358?style=flat-square&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjQuODEgMy44MSAxMi4zOCAxMi4zOCI%2BPHBhdGggZD0iTTUuNTIwNTEgNS41NzE2Mkw3LjMxMjI2IDQuNjkzMzZWMTQuMTYyNEw1LjUyMDUxIDE1LjgxNDRWNS41NzE2MloiIGZpbGw9IiNCNEJCOTEiLz4gPHBhdGggZD0iTTcuMzgzNzEgMTQuMjQyOUwxMy4yNTgzIDE0LjE4OTVMMTIuMTkwMiAxNS41NzhMOC45MzI0OCAxNi4xMzU4TDUuNjU2NDkgMTUuOTcyN0w3LjM4MzcxIDE0LjI0MjlaIiBmaWxsPSIjNzc4NTYxIi8%2BIDxwYXRoIGQ9Ik03LjI3MzM3IDQuMjcxNDhMNS4yNzQ3OCA1LjU2MTE3VjE1Ljc0NjZDNS4yNzQ3OCAxNS45MTU0IDUuNDc2IDE2LjAwMzIgNS41OTk4IDE1Ljg4ODRMNy41ODA2MyAxNC4wNTA4IiBzdHJva2U9ImJsYWNrIiBzdHJva2Utd2lkdGg9IjAuOTIzODk5IiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4gPG1hc2sgaWQ9InBhdGgtNi1pbnNpZGUtMV81NTE3XzM2NzUiIGZpbGw9IndoaXRlIj4gPHBhdGggZD0iTTExLjYyODcgMy44MDg1OUMxNC42MzMyIDMuODA4NTkgMTcuMDY5MSA2LjI0NDUzIDE3LjA2OTEgOS4yNDkwMkMxNy4wNjg5IDEyLjI1MzQgMTQuNjMzMSAxNC42ODg1IDExLjYyODcgMTQuNjg4NUg3LjIwODc0VjMuODA4NTlIMTEuNjI4N1oiLz4gPC9tYXNrPiA8cGF0aCBkPSJNMTEuNjI4NyAzLjgwODU5QzE0LjYzMzIgMy44MDg1OSAxNy4wNjkxIDYuMjQ0NTMgMTcuMDY5MSA5LjI0OTAyQzE3LjA2ODkgMTIuMjUzNCAxNC42MzMxIDE0LjY4ODUgMTEuNjI4NyAxNC42ODg1SDcuMjA4NzRWMy44MDg1OUgxMS42Mjg3WiIgZmlsbD0iI0U2RUFFMiIvPiA8cGF0aCBkPSJNMTcuMDY5MSA5LjI0OTAyTDE4LjA4OTEgOS4yNDkwOFY5LjI0OTAySDE3LjA2OTFaTTcuMjA4NzQgMTQuNjg4NUg2LjE4ODcyVjE1LjcwODVINy4yMDg3NFYxNC42ODg1Wk03LjIwODc0IDMuODA4NTlWMi43ODg1N0g2LjE4ODcyVjMuODA4NTlINy4yMDg3NFpNMTEuNjI4NyAzLjgwODU5VjQuODI4NjJDMTQuMDY5OCA0LjgyODYyIDE2LjA0OTEgNi44MDc4NyAxNi4wNDkxIDkuMjQ5MDJIMTcuMDY5MUgxOC4wODkxQzE4LjA4OTEgNS42ODExOSAxNS4xOTY1IDIuNzg4NTcgMTEuNjI4NyAyLjc4ODU3VjMuODA4NTlaTTE3LjA2OTEgOS4yNDkwMkwxNi4wNDkxIDkuMjQ4OTdDMTYuMDQ4OSAxMS42ODk4IDE0LjA2OTkgMTMuNjY4NSAxMS42Mjg3IDEzLjY2ODVWMTQuNjg4NVYxNS43MDg1QzE1LjE5NjIgMTUuNzA4NSAxOC4wODg5IDEyLjgxNjkgMTguMDg5MSA5LjI0OTA4TDE3LjA2OTEgOS4yNDkwMlpNMTEuNjI4NyAxNC42ODg1VjEzLjY2ODVINy4yMDg3NFYxNC42ODg1VjE1LjcwODVIMTEuNjI4N1YxNC42ODg1Wk03LjIwODc0IDE0LjY4ODVIOC4yMjg3NlYzLjgwODU5SDcuMjA4NzRINi4xODg3MlYxNC42ODg1SDcuMjA4NzRaTTcuMjA4NzQgMy44MDg1OVY0LjgyODYySDExLjYyODdWMy44MDg1OVYyLjc4ODU3SDcuMjA4NzRWMy44MDg1OVoiIGZpbGw9ImJsYWNrIiBtYXNrPSJ1cmwoI3BhdGgtNi1pbnNpZGUtMV81NTE3XzM2NzUpIi8%2BIDxwYXRoIGQ9Ik0xNC42NjQ1IDguOTEwMTNDMTQuNjY0NSA4LjkxMDEzIDE0LjIwNjkgMTAuODQ0NyAxMi4xNDk3IDEwLjg0NDdDMTAuMDkyNSAxMC44NDQ3IDkuNDQxMzQgOS4xMDM1OSA5LjQ0MTM0IDguOTEwMTMiIHN0cm9rZT0iYmxhY2siIHN0cm9rZS13aWR0aD0iMS4xMDU0NCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8%2BIDxwYXRoIGQ9Ik00LjgwOTU3IDE2LjAyMjFDNC44MDk1NyAxNi4wMjIxIDguOTk3MTUgMTYuMDcwNCA5Ljc2MjI0IDE2LjA1MTNDMTEuMjAzIDE2LjAxNTMgMTIuMTMwNSAxNS44NjUgMTMuMDI3MyAxNS4wODQ3QzEzLjc4NyAxNC40MjM2IDE1LjU1NzggMTIuMzEyNSAxNS41NTc4IDEyLjMxMjUiIHN0cm9rZT0iYmxhY2siIHN0cm9rZS13aWR0aD0iMC44ODYwMTIiLz48L3N2Zz4%3D)](https://dosu.dev)

---

<p>The digital gulag is becoming a reality with each passing day. The world is becoming less free, and as a result, people feel the need to avoid handing over their data to corporations that, among other things, collaborate with authoritarian regimes. For those who oppose this destructive path-first and foremost for their own sake-I created this financial app. The server never sends your statements and transactions to an AI model or an analytics service on its own. A few features, such as exchange rates and bank sync, contact outside services, and <a href="https://stoic-budget.github.io/stoic-budget/docs/guides/security-posture#what-leaves-your-server-and-when">the docs list each one</a>. No trackers or underhanded technologies that could lead you astray</p>


> **TL;DR**
>
> - Upload statements from 120+ banks (PDF / CSV / XLSX / OFX / QIF / MT940 / CAMT.053 / image) → auto-parse → deduplicate → categorize → review
> - Private by default: your data is stored on your machine or server, no bank login required, and the server never sends your data to an external AI model
> - Workspaces for yourself, your household or your team — roles, private transactions, audit log and one-click rollback
> - Full stack running locally in one command: `npm run setup:dev`
>
> Built for people who want to understand their money without handing their bank data to someone else's cloud — and for freelancers, small businesses, accountants and developers who need the same control. Self-hosted, open source, no proprietary SaaS lock-in.

---

## 📢 Wanted: real bank statements for parser development

Stoic Budget's parsers are only as good as the statements they were tested on. **I'm looking for people willing to share bank statements** — any bank, any country, any format (PDF, CSV, XLSX, OFX, MT940, CAMT.053, a phone screenshot) — so I can write and test parsers for them.

- **Redact what you like.** Names, account numbers, addresses and counterparties can be blacked out or replaced; the parser needs the layout, the columns and the way dates and amounts are written, not your data. A statement with a handful of rows is enough.
- **Your files stay private.** They are used only to build and test the parser. The originals are never committed to this repository — test fixtures that land in the repo are anonymized first.
- **Even one statement helps**, especially from banks that are not yet in [Supported Banks](#supported-banks).

📧 Send them to **[peterbaikov12@proton.me](mailto:peterbaikov12@proton.me)** — please mention the bank, the country and how you exported the file.

---
<p align="center">
  <a href="https://bank.gov.ua/en/news/all/natsionalniy-bank-vidkriv-rahunok-dlya-gumanitarnoyi-dopomogi-ukrayintsyam-postrajdalim-vid-rosiyskoyi-agresiyi" target="_blank">
    <img
      src="https://upload.wikimedia.org/wikipedia/commons/4/49/Flag_of_Ukraine.svg"
      alt="Ukraine Flag"
      width="520"
      height="120"
    /><br/>
    <strong>Humanitarian Aid for Ukraine</strong><br/>
    Support humanitarian relief via the official National Bank of Ukraine account.
  </a>
</p>


---

## Features

Stoic Budget is a full-stack platform for importing, categorizing and analyzing bank statement data — on your own for personal finances, or together with a partner, an accountant or a team.

### Get your data in

- **Any statement file** — PDF, CSV, XLSX / XLS, DOCX, OFX / QFX, QIF, MT940, CAMT.053, or a photo of a statement (OCR). Native PDF parsers for 120+ banks, CSV presets for 20+ banks and fintechs, and a generic table reader for any other PDF — see [Supported Banks](#supported-banks).
- **Teach the parser** — when a PDF layout is not recognised, mark its columns on the page once; the next statement from that bank is read by itself.
- **No double imports** — the same file is recognised by its hash, and rows repeated across overlapping statements are flagged as duplicates to merge or dismiss.
- **Format-change checks** — when a bank changes its statement layout, the import says so instead of quietly reading it wrong.
- **Bank sync with your own provider account** — SimpleFIN Bridge (US, Canada) or Enable Banking (EU / EEA); pulled rows go through the same import as an uploaded file.
- **Receipts** — from a mailbox (IMAP), a phone photo, Telegram or by hand; merchant, amount, tax and line items are read and matched to the bank row that paid them.

### Sort it out

- **Review queue** — every new row waits until you confirm it; only confirmed rows count in reports, budgets and the ledger. A statement folds into one line, and a payee's rows can be filed in one go.
- **Categorization without AI** — your rules first, then the category the payee was filed under before. Nothing is ever sent to an external AI model.
- **Rules** — an ordered list of conditions on payee, amount, account and direction, with suggestions drawn from your history.
- **Accounts, categories and tags** — bank accounts and wallets with balances linked to their statements, nested categories, and tags across everything.

### Understand your money

- **Dashboard** — this month's budgets, income, spending, net and savings rate, top payees, cash flow as each account's balance day by day, a calendar or a flow, recent transactions and upcoming charges; pick which sections show.
- **Reports** — cash flow, trends, spend flow, tax year and your own report templates, on a schedule if you like; export to CSV, XLSX or PDF.
- **Budgets** — monthly limits per category in any currency, plus the Stoic balance: planned versus actual spending across necessity, work, virtue and leisure.
- **Subscriptions and bills** — recurring charges found automatically, what is paid and still due this month, bills to pay and money to receive.
- **Forecast** — the next 90 days from paydays, bills, subscriptions and receivables: runway, lowest point and safe-to-spend, with a note when history is too short to trust it.
- **Goals and net worth** — savings goals fed by real transactions or following an account's balance, and net worth across accounts, investments, precious metals and crypto.
- **Crypto and investments** — wallets on Ethereum, Base, Arbitrum, Optimism, Polygon, Tron, Bitcoin and Solana kept in sync, investment accounts, metal lots and a returns page.
- **Advice** — observations and suggestions computed from your own numbers.

### Taxes and small business

- **Invoicing** — clients, itemized invoices with tax per line, PDFs, recurring invoices and credit notes; e-invoices in XRechnung, Peppol BIS and ZUGFeRD / Factur-X, sent and received over Peppol.
- **Payables and receivables** — matched against statement rows, with ageing and payment reminders.
- **VAT** — rates, rules and returns, EU VAT numbers checked against VIES.
- **For your accountant** — a tax pack with the year's rows and every receipt behind them.
- **Double-entry ledger** (opt-in) — every transaction posted as a balanced entry; trial balance, profit and loss, balance sheet and reconciliation against statements.

### Work together

- **Workspaces** — for yourself, a household or a team, with invitations and roles: owner, admin, member, viewer and accountant (reads everything, changes nothing).
- **History you can undo** — an audit log with one-click rollback, and nightly versions of the workspace you can open read-only or restore as a new one.

### Your server, your rules

- **Self-hosted** — Docker Compose in one command, encrypted scheduled backups, file storage with folders and S3 / WebDAV sync.
- **Runs without internet** — the server needs no route out: OCR data ships in the Docker images, and only exchange rates, prices, bank sync and the other outside services need a connection ([Running without internet](https://stoic-budget.github.io/stoic-budget/docs/guides/running-without-internet)).
- **Secure accounts** — two-factor authentication, per-device sessions, private transactions.
- **Connect your tools** — API keys, webhooks, an MCP server for AI agents and a Telegram bot for reports, quick expenses and receipt photos.
- **Comfortable to use** — 35 languages, light and dark themes, a privacy mode that hides amounts on screen, a command palette with keyboard shortcuts, and an installable app that, if the connection drops while you use it, keeps new expenses and receipt photos until you are back online.

---

## ⚖️ How it compares

| | Stoic Budget | [Actual Budget](https://actualbudget.org) | [Firefly III](https://www.firefly-iii.org) | [Sure](https://github.com/we-promise/sure) | [YNAB](https://www.ynab.com) |
|---|:---:|:---:|:---:|:---:|:---:|
| Open source | ✅ MIT | ✅ MIT | ✅ AGPL | ✅ AGPL | ❌ |
| Self-hosted, free | ✅ | ✅ | ✅ | ✅ | ❌ subscription |
| Reads PDF bank statements | ✅ no AI needed | ❌ | ❌ | ⚠️ with an AI model | ❌ |
| Imports OFX, QIF and CAMT files | ✅ all three | ✅ all three | ⚠️ CAMT only | ⚠️ QIF only | ⚠️ no CAMT |
| Automatic bank sync | ✅ your provider account | ✅ your provider account | ✅ your provider account | ✅ your provider account | ✅ built in |
| Envelope budgeting | ⚠️ category limits with rollover | ✅ | ⚠️ not zero-based | ✅ | ✅ |
| Several currencies | ✅ | ❌ | ✅ | ✅ | ❌ one per plan |
| Shared use, separate logins | ✅ | ⚠️ needs OpenID | ❌ | ✅ | ✅ |
| Receipts | ✅ read from a photo | ⚠️ community tool | ⚠️ attach files | ⚠️ attach files | ⚠️ attach photos |
| Investment holdings | ✅ | ⚠️ balances only | ❌ | ✅ | ⚠️ balances only |
| Crypto wallet sync | ✅ | ⚠️ community tool | — | ✅ | — |
| Invoicing | ✅ | — | ❌ | — | — |
| Native mobile app | in development | ⚠️ in testing | ⚠️ community apps | ⚠️ companion app | ✅ |
| Works on a device with no connection to the server | ⚠️ new expenses and receipts only | ✅ | ⚠️ community apps | ⚠️ mobile app | ⚠️ limited |

✅ yes · ⚠️ partial or with a condition · ❌ no · — not mentioned in the product's documentation

Based on each product's public documentation and source code, checked December 2026. Spot something outdated? [Open an issue](https://github.com/stoic-budget/stoic-budget/issues) with a source.

---

## What Stoic Budget is NOT

Setting expectations upfront:

- **Not a bank integration** — Stoic Budget holds no bank integration of its own: it parses statement files you export from your bank. If you hold your own account with a data provider (SimpleFIN Bridge for the US and Canada, Enable Banking for the EU/EEA), you can connect it under Integrations and Stoic Budget pulls your statements through the same import; Stoic Budget itself never talks to a bank and holds no provider contract. That arrangement is also the only one in which this is free: every provider's free tier covers the accounts the person who linked them can see, which is why a workspace may hold one connection per person. A wallet's feed can be moved to another provider without losing its history.
- **Not an accrual accounting suite** — The ledger records what your statements and manual entries say. There is no automatic accrual, depreciation schedule, or period-end closing workflow.
- **Not a filing service or tax adviser** — Stoic Budget computes tax figures and drafts VAT returns, but it does not submit anything to a tax authority on your behalf. A draft is not tax advice — check it before you file.
- **Not a replacement for accounting software** — Stoic Budget keeps double-entry books of your bank activity and issues invoices, but it does not run payroll or file statutory reports. Use it next to QuickBooks, Xero, or 1C rather than instead of them.

---

## Supported Banks

| Country | Native PDF parser | CSV preset |
|---|---|---|
| 🇺🇸 United States | Ally Bank, Associated Bank, Bank of America, BECU, BMO, Capital One, Cash App, Charles Schwab, Chase, Chime, Citizens, Comerica, Commerce Bank, Credit One, DCU, Discover, Fifth Third, First Citizens, Found, Frost Bank, GO2bank, Green Dot, HSA Bank, Huntington, IBC Bank, KeyBank, M&T Bank, Marcus by Goldman Sachs, Merrick Bank, Navy Federal Credit Union, Netspend, Optum Bank, PNC Bank, Prosperity Bank, Regions Bank, SoFi, Synchrony Bank, Synovus, Truist, U.S. Bank, USAA, Varo Bank, Walmart MoneyCard, Webster Bank, Wells Fargo, Woodforest National Bank | Chase, Bank of America, Capital One, American Express, Apple Card, Discover |
| 🇬🇧 United Kingdom | Bank of Scotland, Barclays, first direct, Halifax, Handelsbanken, HSBC, iFAST Global Bank, Kroo, Lloyds Bank, Metro Bank, Monzo, Nationwide, NatWest, Royal Bank of Scotland, Santander UK, Starling Bank, The Co-operative Bank, Ulster Bank, Virgin Money | Monzo, Starling, Santander UK, Barclays, Lloyds |
| 🇩🇪 Germany | Deutsche Bank, N26 | N26, Sparkasse / DKB, Commerzbank |
| 🇳🇱 Netherlands | | ING, Rabobank |
| 🇸🇪 🇩🇰 🇳🇴 🇫🇮 Nordics | | Nordea |
| 🇨🇿 🇸🇰 Czech Republic, Slovakia | ČSOB, Fio banka, mBank, Raiffeisenbank, UniCredit Bank CZ (checked on sample layouts only) | |
| 🇫🇷 France | Crédit Agricole, Société Générale, Sogexia | |
| 🇵🇱 Poland | BNP Paribas Bank Polska | |
| 🇨🇦 Canada | ATB Financial, CIBC, Coast Capital, Desjardins, EQ Bank, Laurentian Bank, RBC Royal Bank, Scotiabank, Simplii Financial, Tangerine, TD Bank | |
| 🇦🇺 Australia | ANZ, Bendigo Bank, BOQ, CommBank, Great Southern Bank, Heritage Bank, ING, NAB, Suncorp Bank, Westpac | |
| 🇳🇬 Nigeria | Fidelity Bank, Zenith Bank | |
| 🇧🇪 Belgium | KBC | |
| 🇰🇪 Kenya | NCBA Bank | |
| 🇶🇦 Qatar | QNB | |
| 🇷🇴 Romania | Raiffeisen Bank | |
| 🇨🇭 Switzerland | UBS | |
| 🇮🇹 Italy | UniCredit | |
| 🇿🇦 South Africa | Absa, Capitec, FNB | |
| 🇮🇳 India | Axis Bank, Citibank, HDFC Bank, ICICI Bank, State Bank of India, UCO Bank, Union Bank of India | |
| 🇧🇷 Brazil | Banco do Brasil | |
| 🇭🇰 Hong Kong | Bank of China (Hong Kong) | |
| 🇵🇭 Philippines | BPI, GoTyme Bank | |
| 🇱🇰 Sri Lanka | Commercial Bank of Ceylon | |
| 🇮🇱 Israel | Bank Hapoalim / Isracard (Hebrew) | |
| 🇰🇿 Kazakhstan | Kaspi Bank, Bereke Bank (new and legacy formats) | |
| 🌍 International | Payoneer, PayPal, Revolut, Skrill, Standard Chartered, Wise | Revolut, Wise, PayPal |
| — | | T-Bank (Tinkoff) |

**Any other bank:** CSV with delimiter detection, XLSX / XLS, DOCX tables, OFX / QFX, QIF, MT940, CAMT.053, any PDF through the generic table reader, and images (PNG / JPG) through OCR.

Your bank is missing or parses badly? See [Wanted: real bank statements](#-wanted-real-bank-statements-for-parser-development).

---

## Quick Start

You need Node.js 22.18+ and Docker with Compose. Ports `3000` and `3001` must be free.

```bash
git clone https://github.com/stoic-budget/stoic-budget.git
cd stoic-budget
npm run setup:dev
```

`npm run setup:dev` asks which development mode you want, then prepares env files, starts PostgreSQL and Redis, runs database migrations, seeds a demo user, and starts the app. Once it is up:

- **App:** http://localhost:3000
- **Demo login:** `demo@stoic-budget.dev` / `demo123`

No Docker? See [Local Development](https://stoic-budget.github.io/stoic-budget/docs/getting-started/local-development). Before exposing it beyond localhost, read [Configuration](https://stoic-budget.github.io/stoic-budget/docs/getting-started/configuration).

### Run prebuilt images (no local build)

CD publishes `ghcr.io/stoic-budget/stoic-budget-backend` and `ghcr.io/stoic-budget/stoic-budget-frontend` for every release. To start the production stack without building anything locally:

```bash
npm run setup:env
docker compose pull
docker compose up -d
```

`IMAGE_TAG` in `.env` pins a specific release (defaults to the newest one). To update later, run `make upgrade`; see [Upgrading](https://stoic-budget.github.io/stoic-budget/docs/deployment/docker#upgrading).

### Server requirements

- **Recommended**: 2 GB RAM, 1–2 vCPU. Idle, the whole stack (backend, frontend, PostgreSQL, Redis) uses about 0.6 GB.
- **1 GB RAM**: only with `STATEMENT_PARSING_CONCURRENCY=1` in `.env`, and add swap: the OS needs room too. Parsing is slower but does not crash. Test: ten PDFs uploaded at once (four of them scans), backend container capped at 1 GB. The whole stack peaked at 791 MiB at concurrency 1 (178 s) and 930 MiB at 2 (113 s). At 5 the backend ran out of memory and was killed.
- **Receipt photos**: reading one takes up to about 600 MB (a very large picture up to 800 MB) for a few seconds, so photos are read one at a time and the last of ten waits about a minute. Test: ten 12-megapixel photos uploaded at once, backend container capped at 1 GB without swap. The container peaked at 831 MiB and did not restart. When memory does run out, only that photo is not read: its receipt says so and waits to be filled in by hand.
- **Disk**: about 2.6 GB for images (backend ~1.6 GB, frontend ~0.6 GB, PostgreSQL and Redis ~0.5 GB), plus the database and uploaded files.
- **Receipt maps** (optional): several GB of extra disk, and the first start imports map data: minutes for a small country, hours for a large one. See [receipt maps](https://stoic-budget.github.io/stoic-budget/docs/deployment/docker#optional-receipt-maps).

---

## Documentation

| Document | Description |
|---|---|
| [stoic-budget.github.io/stoic-budget](https://stoic-budget.github.io/stoic-budget/) | Documentation site, built from `website/` |
| [Quick Start](https://stoic-budget.github.io/stoic-budget/docs/getting-started/quick-start), [Local Development](https://stoic-budget.github.io/stoic-budget/docs/getting-started/local-development) | Every way to run it, startup troubleshooting |
| [Configuration](https://stoic-budget.github.io/stoic-budget/docs/getting-started/configuration) | Environment variables, product name, admin user |
| [Makefile Commands](https://stoic-budget.github.io/stoic-budget/docs/reference/makefile) | Every `make` target |
| [Security posture](https://stoic-budget.github.io/stoic-budget/docs/guides/security-posture) | Threat model, sessions, what is encrypted, what leaves your server |
| [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) | How to contribute — workflow, code style, PR process |
| [.github/SECURITY.md](.github/SECURITY.md) | Security policy, vulnerability reporting, disclosure process |
| [.github/CODE_OF_CONDUCT.md](.github/CODE_OF_CONDUCT.md) | Community guidelines |
| [CHANGELOG.md](CHANGELOG.md) | Release history |
| [docs/ui-principles.md](docs/ui-principles.md) | UI stability principles the product follows |
| [website/docs/](website/docs/) | Documentation site: getting started, guides, architecture, API and deployment reference |
| [docs/plans/](docs/plans/) | Feature design and implementation plan documents |
| [docs/CI/](docs/CI/) | CI/CD pipeline documentation |
| [docs/security/](docs/security/) | CVE allowlists and license exceptions |

Interactive API documentation: http://localhost:3001/api/docs (when backend is running).

---

## Contributing

We welcome contributions from the community: bug reports, feature requests, documentation fixes, pull requests, [new bank parsers](https://stoic-budget.github.io/stoic-budget/docs/contributing/adding-a-bank-parser), [a bank statement to test against](#-wanted-real-bank-statements-for-parser-development), and translations of the 35 UI locales (`*.content.ts` dictionaries).

Start with [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md), then see [Development Workflow](https://stoic-budget.github.io/stoic-budget/docs/contributing/development-workflow), [Testing](https://stoic-budget.github.io/stoic-budget/docs/contributing/testing) and [Coding Standards](https://stoic-budget.github.io/stoic-budget/docs/contributing/coding-standards).

---

## Community

- **GitHub Discussions** — ask questions, share ideas, get help
- **GitHub Issues** — report bugs or request features
- **Star this repo** — helps others discover the project

---

## Security

Security is a top priority. Please read [.github/SECURITY.md](.github/SECURITY.md) for supported versions, the vulnerability disclosure process, and security best practices.

**Found a security issue?** Report it privately through [GitHub Security Advisories](../../security/advisories/new), not in public issues.

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

---

## Acknowledgments

Built on great open-source foundations:

[NestJS](https://nestjs.com/) · [Next.js](https://nextjs.org/) · [vinext](https://vinext.dev/) · [Vite](https://vite.dev/) · [PostgreSQL](https://www.postgresql.org/) · [TypeORM](https://typeorm.io/) · [Redis](https://redis.io/) · [MUI](https://mui.com/) · [Emotion](https://emotion.sh/) · [TanStack Table](https://tanstack.com/table) · [ECharts](https://echarts.apache.org/) · [Recharts](https://recharts.org/) · [Tesseract.js](https://tesseract.projectnaptha.com/) · [Socket.IO](https://socket.io/) · [Intlayer](https://intlayer.org/) · [Biome](https://biomejs.dev/) · and many more.

The cash flow, net worth, category and ROI charts follow the chart design of [Aurum](https://github.com/ZProger/Aurum) by [ZProger](https://github.com/ZProger). They were reimplemented for Stoic Budget; no Aurum source code is included (Aurum is licensed under PolyForm Noncommercial 1.0.0).

The Czech and Slovak statement parsers (Fio banka, ČSOB and those that follow) port the behaviour of the parsers in [zumfi-finance](https://github.com/Simmak7/zumfi-finance) by [Simmak7](https://github.com/Simmak7), MIT licensed; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

<div align="center">

**[back to top](#stoic-budget)**

Made with care by the Stoic Budget community

</div>
