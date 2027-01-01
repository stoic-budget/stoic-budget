---
title: Configuration
description: Environment variables and integration setup
---

Stoic Budget ships with working defaults for local development — `npm run setup:env` generates them.
Production deployments need real secrets and a few settings that match how you host Stoic Budget.

## Root environment (.env)

Docker Compose reads the root `.env` for variable substitution and also passes it to the backend
container. `docker-compose.yml` refuses to start without:

```bash
POSTGRES_USER=
POSTGRES_PASSWORD=
POSTGRES_DB=stoic_budget              # optional, defaults to finflow (the name installs made before the rename use)
JWT_SECRET=                      # openssl rand -base64 32
JWT_REFRESH_SECRET=
INTEGRATIONS_ENCRYPTION_KEY=
```

Compose builds the backend's `DATABASE_URL` from the `POSTGRES_*` values, so a `DATABASE_URL` in
`.env` does not change it.

Also set for production:

- `FRONTEND_URL` or `CORS_ORIGINS` — the backend does not start in production without an allowed origin
- `BACKUP_MASTER_KEY` (and `BACKUP_LOCAL_ROOT` for a server folder) for scheduled backups
- `METRICS_AUTH_TOKEN` if you scrape `/api/v1/metrics` — see [Observability](../guides/observability)
- `TELEGRAM_WEBHOOK_SECRET` when the Telegram webhook is enabled

Optional: `IMAGE_TAG` pins the prebuilt GHCR images, and `DB_QUERY_LOGGING=true` logs every SQL
query.

## Product name

`APP_NAME` in the root `.env` (default `Stoic Budget`) is the name people see: the UI and all its
translations, page titles, e-mails, Telegram replies, PDF and e-invoice metadata, and export file
names created from then on. The backend reads it at startup; the frontend bakes it in at build time
(`docker-compose.yml` passes it as `NEXT_PUBLIC_APP_NAME`), so restart the dev stack or rebuild the
frontend image after changing it.

## Admin user

```bash
make admin email=admin@example.com password=admin123 name="Admin User"

# Local, no Docker
cd backend && npm run create-admin -- admin@example.com admin123 "Admin User"
```

Admin users have access to the `/admin` dashboard with full user management and system stats.

## Sessions, CORS and security

Browsers authenticate with HttpOnly cookies (`access_token`, `refresh_token`). Cookie-authenticated
writes must echo the readable `csrf_token` cookie in the `x-csrf-token` header; the frontend does this
for you. Scripts can send `Authorization: Bearer <token>` or `X-Api-Key: lum_…` instead and skip the
CSRF check.

| Variable | Default | When to set it |
|---|---|---|
| `CORS_ORIGINS` | `FRONTEND_URL` | Comma-separated origins allowed to make credentialed requests. In production this is the whole allowlist. |
| `AUTH_COOKIE_SAMESITE` | `lax` | `none` when the frontend and API are on different registrable domains. It forces `Secure`, so HTTPS only. |
| `AUTH_COOKIE_DOMAIN` | unset | Share the cookies across subdomains, e.g. `.example.com`. |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | `30m` / `30d` | Access and refresh token lifetimes; refresh tokens rotate on use. |
| `PASSWORD_RESET_TOKEN_SECRET` | `JWT_SECRET` | A separate HMAC key for password reset tokens. |
| `MCP_CONFIRM_SECRET` | `JWT_SECRET` | The secret MCP confirm tokens are signed with (a key derived from it). |
| `BCRYPT_ROUNDS` | `12` | Work factor for new password hashes (10–15). |
| `OIDC_ALLOW_HTTP` | `false` | `true` lets a single sign-on provider use plain `http` in production. Private networks only, see below. |

### Single sign-on over http on a private network

Single sign-on (OpenID Connect) is set up by an instance admin in **Admin → Users**. In production
the provider's issuer and every endpoint its discovery document names must be `https`. If the
provider runs on a private network next to the API, for example Authentik or Keycloak on the same
Docker network, set `OIDC_ALLOW_HTTP=true` to allow plain `http` for it.

Only do this when the traffic between the API and the provider never leaves that private network:
the ID token and the client secret travel unencrypted. That covers the addresses the API calls
itself (discovery, token and keys). The sign-in page (the authorization endpoint) is different: the
person's browser opens it, so it must be reachable from the browser, and it should stay `https`.
The setting also allows it to be `http`, and then the person's provider password crosses the
network unencrypted. Addresses with a user name or password in them are refused either way. The
server logs one warning per provider when such a configuration is saved or first used.

## Receipt maps

`TILESERVER_URL`, `GEOCODER_URL`, `MAP_DEFAULT_STYLE` and `MAP_PBF_URL` enable the self-hosted receipt
map. Leave them unset to keep the feature off. See [Receipt Maps](../guides/receipt-maps).

## Backend environment (backend/.env)

When the backend runs on your host, it reads `backend/.env`; edit it to override a value (frontend
overrides go in `frontend/.env.local`). The generated development values:

```bash
DATABASE_URL=postgresql://stoic_budget:stoic_budget@localhost:5434/stoic_budget
REDIS_URL=redis://localhost:6379
JWT_SECRET=<generated>
JWT_REFRESH_SECRET=<generated>
INTEGRATIONS_ENCRYPTION_KEY=<generated>
```

`OCR_LANG_PATH` is the folder with the OCR language data (`<lang>.traineddata`). The Docker images
set it to `/opt/tessdata`, where the data ships; on the host it defaults to `backend/tessdata`,
filled by `npm --prefix backend run ocr:data`.

`RECEIPT_OCR_MODELS_PATH` is the folder with the models that read receipt photos. The backend image
sets it to `/opt/ocr-models`, where they ship; on the host it defaults to `backend/ocr-models`, filled by
`npm --prefix backend run ocr:models`. Without the models receipts are read by Tesseract.

`backend/.env.example` lists every infrastructure setting (parsing timeouts, concurrency,
storage paths and more), all commented out. Copy single values, not the whole file.

## The trash

A deleted statement or receipt goes to the trash and is deleted for good after `STORAGE_TRASH_TTL_DAYS`
days (30 by default). A trashed receipt keeps its row, tags and files until then, and restoring it tries to
bring back the expense its delete took, by undoing that delete in the activity log. The activity log keeps
its entries for a year, so receipts are purged after 360 days at the latest, whatever this setting says
(the server logs a warning when it is set higher). The trash screen shows each item's purge date.

## Integrations

Configure SMTP, S3-compatible storage, WebDAV, IMAP, Telegram and the public App URL in
the app under **Plugins** (account menu) and **Settings**. Their credentials are stored encrypted per workspace;
env values with the same purpose are only temporary fallback defaults. See
[Integrations](../guides/integrations).

## Frontend environment

- `NEXT_PUBLIC_API_URL` — the API base URL seen by the browser
- `NEXT_PUBLIC_SUPPORT_EMAIL` — where "report an error" in the tax screens sends people
- `NEXT_PUBLIC_APP_NAME` — the product name; Docker Compose passes `APP_NAME`
- `NEXT_PUBLIC_DEFAULT_CURRENCY` — currency shown when nothing names one (default `USD`)
- `NEXT_PUBLIC_STORAGE_TRASH_TTL_DAYS` — days the trash screen counts down from; keep it equal to
  `STORAGE_TRASH_TTL_DAYS`

`NEXT_PUBLIC_*` values are compiled into the frontend at build time, so the prebuilt image needs a
rebuild to change them. The frontend server proxies `/api/*` and `/uploads/*` to `API_PROXY_TARGET`
(default `http://127.0.0.1:3001`; the Docker dev stack uses `http://backend:3001`).

## Secrets management

- Never commit `.env` files or API keys.
- Use Docker secrets or a secret manager for infrastructure secrets.
- Store integration credentials through the UI so they are encrypted per workspace.
- Rotate protocol credentials and JWT keys regularly.

Next: [Demo Mode](demo-mode)
