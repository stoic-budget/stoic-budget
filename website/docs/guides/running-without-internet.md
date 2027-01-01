---
title: Running without internet
description: What works on a server with no internet access, what needs it, and how to set exchange rates by hand
---

Stoic Budget runs on a server with no route to the internet. Statements are read on your server,
categories come from your rules and history, and the Docker images carry everything the app needs,
including the OCR language data and the models that read photos and scans.

## Works offline

These were checked on a stack with no route out:

- Signing in
- Importing a PDF statement
- Photos of receipts and scanned PDFs (OCR; the Docker images ship 16 languages)
- The review queue, duplicates and categories
- Budgets, reports, net worth, the forecast and the dashboard

## Needs internet

| Feature | Without internet |
|---|---|
| Exchange rates | Totals in another currency stay unknown until you set a rate by hand (below) |
| Stock and fund prices (Yahoo Finance) | Enter prices by hand on the Holdings page |
| Crypto prices and coin logos (CoinGecko) and wallet sync (block explorers) | Wallets do not sync; enter holdings by hand; coins show without a logo |
| VAT number checks (VIES) and EU VAT rates | The check cannot run |
| Peppol e-invoices | Not sent or received |
| Bank sync (SimpleFIN, Enable Banking) | Import statement files instead |
| Telegram bot | Does not answer |
| Webhooks | Not delivered |
| Remote copies of statements (S3, WebDAV) and backups to WebDAV | Not copied; keep backups on the server |
| Push notifications | Not delivered |
| Sign-in with an OpenID Connect provider | Sign in with a password or passkey |
| E-mail: SMTP (invitations, password resets, reports) and IMAP (receipts by mail) | Nothing is sent or fetched |
| Checking for a newer release (Settings → Advanced, administrators only) | The check cannot run |
| Photo search for goal covers and workspace backgrounds (Openverse) | Upload your own picture |
| Receipt maps | Work only with your own tile and geocoding servers ([Receipt maps](receipt-maps)) |
| Website icons for payees and subscriptions (DuckDuckGo, sees each company's domain). Off unless `WEBSITE_ICONS_ENABLED=true` | Payees show their brand mark or first letter |
| Picture search for what a transaction or bill bought (Wikidata, Wikimedia Commons) | The search finds nothing |
| Public holidays for tax deadlines (OpenHolidays). `REFERENCE_DATA_OFFLINE=true` stops it | Deadlines move past weekends only, not past holidays |
| Sharing a taught statement layout with the project ("Help the project" after Teach). `PARSER_SUBMISSIONS_ENABLED=false` hides it | Not sent |

If you run the backend on the host instead of Docker, it has English and Hebrew OCR data. OCR never
downloads a language: a scan in any other language is read with the languages that are there (English
when none is) and the backend logs a warning. Fetch every language once with `npm --prefix backend run ocr:data`,
and the models that read receipt photos with `npm --prefix backend run ocr:models`.

## Setting exchange rates by hand

Settings → Data → Exchange rates lists each currency in your rows and whether a rate to the workspace
currency exists. For a currency marked "no rate", pick the date, type the rate to your workspace
currency and press **Set**. A rate you set covers that day and the days after it until a newer one.

## If your firewall drops traffic

On a network that refuses outbound connections, a missing rate or price fails at once. If the firewall
drops them silently instead, the server waits for the first one to time out (5 seconds for a rate
source, 5 for CoinGecko), so the first page that needs a rate nobody has set, or a crypto price, can take
10 to 20 seconds. After that the server leaves that source alone for 10 minutes: pages load at normal
speed and use the rates you set by hand, the last rate or price it stored (with its date), or say the
rate is missing. Every 10 minutes it tries once more. To avoid even that wait, set the missing rates by
hand, or make the firewall reject rather than drop.
