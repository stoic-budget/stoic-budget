---
title: Backend Architecture
description: NestJS modules, guards, and decorators
---

The backend is a NestJS 11 application organized into 47 feature modules under `backend/src/modules`.

## Module layout

- Identity and tenancy: `auth`, `users`, `workspaces`, `api-keys`
- Ingestion: `statements`, `parsing`, `import`, `transactions`, `receipts`, `data-entry`
- Categorization: `classification`, `categories`, `insights`
- Finance: `dashboard`, `reports`, `balance`, `ledger` (double-entry journal and its reports), `budgets`, `goals`, `net-worth`, `crypto`, `subscriptions`,
  `payables`, `wallets`, `branches`, `exchange-rates`
- Tax: `tax` (VAT rates, rules, jurisdictions, returns), `tax-pack` and `tax-reminders` (reminders and
  "filed elsewhere" for the deadlines a `TAX_DEADLINE_SOURCE` lists; the open-source build lists none)
- Extensions: `src/extensions.ts` lists the modules a paid build adds; the open-source build has none
- Maps: `maps` (tile proxy) and `geocoding` (Nominatim client)
- Integrations: `open-protocol-integrations` (S3-compatible, WebDAV, IMAP), `mailer`, `telegram`, `webhooks`,
  `application-settings`
- Platform: `audit`, `notifications`, `notes`, `storage`, `custom-tables`, `search`, `backups`, `observability`

## Request pipeline

Three global guards run on every HTTP request:

1. **`CsrfGuard`** — double-submit check on cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE`: the readable
   `csrf_token` cookie must be echoed in the `x-csrf-token` header. Requests carrying `Authorization` or
   `X-Api-Key` are exempt, and `@SkipCsrf()` opts out routes that start a session and the public,
   body-only OAuth registration, token and revocation endpoints.
2. **`JwtAuthGuard`** — authenticates with the HttpOnly `access_token` cookie, a Bearer token, or an `X-Api-Key`
   API key. `@Public()` opts a route out.
3. **`ThrottlerGuard`** — 500 requests per minute by default, counted in Redis when `REDIS_URL` is set. Auth routes
   add tighter `@Throttle()` limits.

Workspace-scoped controllers add `@WorkspaceAuth(Permission.X)`, which applies `JwtAuthGuard`,
`WorkspaceContextGuard`, and `PermissionsGuard` together. `@RequirePermission()` declares permissions for
`PermissionsGuard` directly.

`main.ts` also applies helmet (including a Content-Security-Policy), a CORS allowlist from `CORS_ORIGINS`
(falling back to `FRONTEND_URL`), a global validation pipe, and `trust proxy`, so rate limits key on the client IP
behind a reverse proxy. The exact OAuth paths `/api/v1/oauth/protected-resource` and
`/api/v1/oauth/authorization-server` allow `GET` from any origin; `/api/v1/oauth/register`,
`/api/v1/oauth/token` and `/api/v1/oauth/revoke` allow `POST` from any origin, all without credentials.
Every other path keeps the credentialed allowlist.

## Sessions

Login sets `access_token` (30 minutes by default) and `refresh_token` (30 days) as HttpOnly cookies, plus a
readable `csrf_token` cookie; the response body carries no token. Refresh tokens rotate on every use. A password
reset invalidates every existing session, voids pending MCP OAuth authorization codes and revokes the user's
OAuth grants across all workspaces. Logging out of all devices also voids pending codes but leaves existing
grants untouched.

## Audit logging

Most mutation endpoints are decorated with `@Audit()`, which records old/new values and can generate rollback
instructions. Entries are stored in the `audit_events` table and served under `/audit-events`.

## API documentation

Swagger (OpenAPI) is served when `NODE_ENV` is not `production`:

```
http://localhost:3001/api/docs
```

## Real-time updates

The Socket.IO gateway lives in the `notifications` module: clients join a workspace room and receive
`notification:new` events. Statement parsing runs in the BullMQ processor under `parsing/queue`.

## Health checks

- `GET /api/v1/health` — liveness
- `GET /api/v1/health/ready` — checks the database and Redis and returns 503 when either fails
- `GET /api/v1/system/health` — instance admins: queues, worker heartbeats and the setup checklist

Next: [Frontend Architecture](frontend)
