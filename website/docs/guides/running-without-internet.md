---
title: Running without internet
description: What works on a server with no internet access, what needs it, and how to set exchange rates by hand
---

Stoic Budget runs on a server with no route to the internet. Statements are read on your server,
categories come from your rules and history, and the Docker images carry everything the app needs,
including the OCR language data for photos and scans.

## Works offline

- Signing in, passkeys, two-factor codes
- Importing statements: PDF, CSV, Excel, OFX, QIF, MT940, CAMT
- Photos of receipts and scanned PDFs (OCR in 16 languages)
- The review queue, duplicates, categories, tags and rules
- Budgets, goals, reports, net worth, the forecast and the dashboard
- Transactions entered by hand, exports and backups

## Needs internet

| Feature | Without internet |
|---|---|
| Exchange rates | Totals in another currency stay unknown until you set a rate by hand (below) |
| Stock and fund prices (Yahoo Finance) | Enter prices by hand on the Holdings page |
| Crypto prices (CoinGecko) and wallet sync (block explorers) | Wallets do not sync; enter holdings by hand |
| VAT number checks (VIES) and EU VAT rates | The check cannot run |
| Peppol e-invoices | Not sent or received |
| Bank sync (SimpleFIN, Enable Banking) | Import statement files instead |
| Telegram bot | Does not answer |
| E-mail: SMTP (invitations, password resets, reports) and IMAP (receipts by mail) | Nothing is sent or fetched |
| The update check in Settings | Shows no newer release |
| Photo search for goal covers and workspace backgrounds (Openverse) | Upload your own picture |
| Receipt maps | Work only with your own tile and geocoding servers ([Receipt maps](receipt-maps)) |

If you run the backend on the host instead of Docker, it has English and Hebrew OCR data; any other
language is downloaded the first time a scan needs it. Offline, that scan fails with an error and
the rest of the app carries on. Fetch every language beforehand with `npm --prefix backend run ocr:data`.

## Setting exchange rates by hand

Settings → Data → Exchange rates lists each currency in your rows and whether a rate to the workspace
currency exists. For a currency marked "no rate", pick the date, type the rate to your workspace
currency and press **Set**. A rate you set covers that day and the days after it until a newer one.

## If your firewall drops traffic

On a network that refuses outbound connections, a missing rate or price fails at once. If the firewall
drops them silently instead, the server waits for each one to time out: pages that need a rate
nobody has set, or a crypto price, can take 10 to 20 seconds to load, each time. Set the missing rates by
hand, or make the firewall reject rather than drop.
