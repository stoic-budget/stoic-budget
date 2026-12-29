---
title: Security posture
description: Threat model, what is encrypted, what leaves your server and how to turn it off
---

Stoic Budget is self-hosted: your bank statements, receipts and categories stay on your server. This page
says plainly what the app protects against, what it encrypts, what it sends anywhere and how to
turn the outbound parts off.

## Threat model

| We defend against | How |
|---|---|
| Another workspace's member reading your data | Every query filters by `workspaceId`; tenant isolation is tested end to end |
| Strangers signing up on a server open to the internet | Close sign-up under Admin > Users, or with `REGISTRATION_ENABLED=false`: only people with an invitation get in |
| A stolen session cookie | Short-lived JWT in an `HttpOnly` cookie, refresh rotation, CSRF guard on cookie-authenticated writes, 2FA with recovery codes; changing the password, the email address or the SMTP server that sends your reset links asks for the current password |
| An over-reaching script or AI agent | API keys carry scopes; a key never exceeds its owner's role; every write is audited as the key and is undoable |
| The server being used to reach your network | The egress guard rejects private, loopback and link-local hosts for every outbound URL (SMTP, S3, WebDAV, IMAP, prices, maps) |
| Uploaded files executing anything | Files are stored, never served as scripts; parsers run on text extracted from them |

We do not defend against an administrator of the host itself, a compromised database backup stored
in clear, or a browser extension reading the page.

## What is encrypted

- Passwords: bcrypt hashes. API keys: SHA-256 hashes, the raw key is shown once and never stored.
- Integration secrets (SMTP, S3, WebDAV, IMAP, Telegram): encrypted at rest with
  the server's `INTEGRATIONS_ENCRYPTION_KEY`.
- 2FA secrets and recovery codes: encrypted / hashed.
- Transport: run behind TLS; the cookie is `Secure` in production. `OIDC_ALLOW_HTTP=true` allows
  plain HTTP to an OIDC provider in production; use it only on a private network because tokens and
  the client secret travel unencrypted. Keep the browser-facing authorization endpoint on HTTPS:
  the setting also allows HTTP there, exposing the provider password in transit.
- Crypto wallet addresses are stored in clear text, and so is a Bitcoin extended public key
  (xpub, ypub or zpub), in the database, in backups and in exports. It is a public key and cannot
  spend, but it shows every address and balance of that wallet, so treat it as private to its owner.
- Statements and receipts on disk are not encrypted by the app; use disk encryption and encrypted
  backups on the host.
- Deleting a receipt moves it to the trash: its vendor, amount, tags and files stay on the server until
  the nightly purge deletes it for good after `STORAGE_TRASH_TTL_DAYS` days (30 by default), or you
  delete it forever from the Trash screen. The purge removes the row and its files (a photo another
  document still uses stays until that one goes too). The activity log keeps its entries for a year,
  including the entry written when the receipt was deleted and the one for its expense; the entry
  written at the purge holds nothing about the receipt.
- One kind of activity log entry can outlive that year: the one written when a payment was linked as a
  repayment of an expense. It is kept while the link stands and nothing has answered it, because
  Unlink and deleting the expense read it to put the payment back under the category it had. Once
  the link is undone or the expense is gone, it expires like the rest. It holds the payment's
  category before and after the link and which expense it pays back (ids only), not amounts or payees.

## Accounts and sessions

- Sessions live in HttpOnly cookies: access token (30 min) + refresh token (30 d), tracked per device; the login
  response body carries no token.
- Refresh tokens rotate on every use and old tokens are invalidated.
- Double-submit CSRF protection for cookie-authenticated writes; header-authenticated clients (`Authorization`,
  `X-Api-Key`) are exempt, as are the public, body-only OAuth registration, token and revocation endpoints.
- Optional TOTP two-factor authentication with recovery codes.
- Single-use password reset (1 h) and email change (24 h) tokens; the reset endpoint answers the same way for known
  and unknown addresses. A password reset ends every session, voids pending MCP OAuth authorization codes and
  revokes the user's OAuth grants in every workspace. Logging out of all devices voids pending codes but
  leaves existing grants untouched.
- Password reset lets you review and optionally remove the listed passkeys; otherwise they stay registered.
- Log out everywhere keeps passkeys unless you choose to remove them; removal requires your current password.
- Bcrypt password hashing (12 rounds by default, `BCRYPT_ROUNDS`).
- helmet security headers, a CORS allowlist and Redis-backed rate limits. Only the exact OAuth discovery,
  registration, token and revocation paths allow any origin without credentials; the rest of the API,
  including `/api/v1/mcp`, keeps the credentialed allowlist.
- Workspace roles are enforced on every request by guards at the controller level.
- The audit log records most mutating operations, with rollback for critical changes.

## What leaves your server, and when

| Destination | Sent | When | Off switch |
|---|---|---|---|
| Public exchange-rate feed (cdn.jsdelivr.net or currency-api.pages.dev) | Currency codes and dates | When a figure needs a rate for a day the server has not stored | Keep everything in one currency (crypto prices come in USD). A rate you set by hand stops the request for its own day only |
| exchangerate-api.com | Your API key and currency codes | Only if `EXCHANGE_RATE_API_KEY` is set: every 4 hours for USD, EUR and RUB, whatever currencies you use, and when a figure needs today's rate | Leave `EXCHANGE_RATE_API_KEY` unset |
| Yahoo Finance / CoinGecko | Tickers and coin names | Daily, for workspaces with holdings or crypto, and "Refresh prices" on the Holdings page | Enter prices by hand |
| CoinGecko | Coin names | Showing the logo of a coin on a crypto page | Do not track crypto |
| Your map tile server / Nominatim | Receipt coordinates | Receipt maps, if enabled | Do not enable receipt location |
| Block explorers (mempool.space for Bitcoin, others per chain) | Wallet addresses; for a Bitcoin extended key, up to a few hundred addresses derived from it, from the server's IP address | When a crypto wallet is connected or synced | Do not connect crypto wallets; enter holdings by hand |
| Telegram | Reports and replies to the bot | Only if the bot is connected | Disconnect Telegram |
| Your SMTP server | Invitations, password resets, e-mail changes and passkey notices; notification texts, invoices with their reminders and scheduled report files, which carry your amounts and names | Only if SMTP is set | Leave SMTP unset |
| Openverse | Your search words | Searching photos for a goal cover or a workspace background | Upload your own picture |
| DuckDuckGo | Website domains of payees and subscriptions, from the server's IP address | Showing a payee or subscription that has a website, only if `WEBSITE_ICONS_ENABLED=true` | Off by default |
| Wikidata / Wikimedia Commons | Your search words | Searching a picture for what a transaction or bill bought | Do not search |
| OpenHolidays / European Commission | Country codes and years | Weekly, for the holidays behind tax deadlines and the official EU VAT rates, when a workspace files taxes | `REFERENCE_DATA_OFFLINE=true` |
| VIES | A payee's EU VAT number and country | Saving a payee with a new or changed EU VAT number, checking it again by hand, and a daily retry of numbers without an answer, including those read from an e-invoice | `REFERENCE_DATA_OFFLINE=true`, or keep no EU VAT numbers on payees |
| Bank sync (SimpleFIN, Enable Banking) | The access you granted, to fetch your transactions | Only if you connect a bank | Import statement files instead |
| Peppol access point | Your invoices | Only if Peppol is set up | Leave Peppol unset |
| IMAP | Your mailbox login | Only if receipts by mail are set up | Leave IMAP unset |
| GitHub | A request for the newest release, from the server's IP address. The running version is not sent; the server compares the two itself | When an administrator opens Settings → Advanced, at most once an hour while GitHub answers | Do not open it |
| Your webhook endpoints | The event's details, including amounts, counterparties, bill and invoice vendors, statement file names, budget limits and spending, and tax turnover | Only for webhooks a workspace sets up | Set up no webhooks |
| Your S3 bucket or WebDAV server | Copies of statement files; to WebDAV also scheduled backups, an encrypted archive of the workspace's data | Only if remote copies or a WebDAV backup are set up | Leave them unset, and keep backups on the server |
| Your browser's push service (Google, Mozilla, Apple) | An encrypted notification; the service sees when one is sent | Only if someone turns on push notifications | Leave them off |
| Your OpenID Connect provider | Sign-in requests | Only if OIDC sign-in is set up | Leave it unset |
| The project's receiving service | Headings, column positions, balance labels and the bank's name of a statement you taught; no amounts, names or account numbers | Only when you press "Help the project" after Teach | `PARSER_SUBMISSIONS_ENABLED=false` |

Nothing is sent to Stoic Budget's authors unless you share a statement layout yourself (the last row). There is no telemetry. To run with no internet at all, see
[Running without internet](running-without-internet).

No external LLM is ever contacted. Statement parsing and categorisation run on your server:
parsers are deterministic, and categories come from your rules, your corrections and payee
history.

## Agents, keys and the record

See [MCP and API keys](mcp): scopes per key, the `Integration` actor in the activity
log, undo on every write rollback understands.

## Reporting a problem

Open a private security advisory on the GitHub repository. Please do not file public issues for
vulnerabilities.
