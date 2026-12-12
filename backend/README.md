# Stoic Budget Backend

Backend application of the bank statement processing system, built on NestJS.

## Installation

```bash
npm install
```

## Environment setup

The easiest way is to generate the env files from the repository root — the command adds missing values and generates secrets without touching the ones already set:

```bash
npm run setup:env
```

`.env.example` is the full variable reference (all lines are commented out).

User-facing integrations are configured through the UI at the workspace level:

- **Integrations → SMTP email** for invitations, password reset links and email change confirmation. The host entered in the UI must be public; an SMTP relay on an internal network goes through `SMTP_HOST`/`SMTP_FROM`.
- **Settings → Telegram** for the bot token.
- **Integrations → S3-compatible/WebDAV/IMAP** for storage and receipt import. Addresses entered in the UI must resolve to public IPs — the egress guard rejects private and loopback hosts on save and on every connection.
- **Integrations → Application URL** for the public URL used in links.

Env is kept for infrastructure and bootstrap/fallback: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `INTEGRATIONS_ENCRYPTION_KEY`, `FRONTEND_URL`/`APP_URL`. If SMTP is set neither in the UI nor via the fallback env, the invitation link is still returned in the API response, but no email is sent; password reset and email change cannot be completed without SMTP — their links arrive only by email.

Sessions and security:

- `CORS_ORIGINS` — comma-separated list of origins for requests with cookies (defaults to `FRONTEND_URL`). In production the backend does not start without it.
- `AUTH_COOKIE_SAMESITE` (`lax` by default; `none` if the frontend and API are on different domains, HTTPS only), `AUTH_COOKIE_DOMAIN`.
- `JWT_EXPIRES_IN` (30m) and `JWT_REFRESH_EXPIRES_IN` (30d).
- `PASSWORD_RESET_TOKEN_SECRET` (defaults to `JWT_SECRET`), `BCRYPT_ROUNDS` (10–15, 12 by default).
- `METRICS_AUTH_TOKEN` — without it `/api/v1/metrics` responds 403 in production.

Receipt maps (optional, self-hosted only): `GEOCODER_URL`, `TILESERVER_URL`, `MAP_DEFAULT_STYLE`. The services are brought up with the profiles `docker compose --profile maps --profile geocoder up -d`, details are in the root README.

## Workspace backups

Backups in **Settings → Sync** create a portable `.stoic-budget-backup` file: the plaintext manifest contains no user data, and the JSON data and original documents are encrypted with AES-256-GCM. A recovery password is required and is not stored in plaintext. Without it the backup cannot be restored.

For daily runs set `BACKUP_MASTER_KEY` (a separate stable secret at least 32 bytes long) and, if a server folder is used, `BACKUP_LOCAL_ROOT` — a dedicated writable directory. The configuration allows only relative folder names inside this root, so a backup cannot write a file to an arbitrary path on the server. For Nextcloud, first connect the WebDAV integration with an app password, then choose Nextcloud in the backup settings. Stoic Budget publishes the finished file atomically and keeps the last seven versions by default.

Import always creates a new workspace for the current user; merging with or replacing an existing workspace is not done. Passwords, sessions, OAuth/API tokens, members, webhooks and notification history are not exported.

## Starting the database

PostgreSQL and Redis are started from the repository root (the root `.env` is required, see above):

```bash
make db-start   # docker compose up -d postgres redis
```

## Migrations

The database schema is managed by migrations (TypeORM synchronize is disabled).

- By default migrations run automatically when the application starts.
- To disable auto-run (for example, in `production`), set `RUN_MIGRATIONS=false` and apply migrations manually.

```bash
# dev: ts-node, no lock
npm run migration:run:dev

# prod path: builds the scripts and takes a lock against concurrent runs
npm run migration:run

# in the backend dev container
docker compose exec backend npm run migration:run:dev
```

## Running the application

### Development

```bash
npm run start:dev
```

### Production

```bash
npm run build
npm run start:prod
```

## Tests and checks

```bash
npm test                # unit tests (Vitest)
npm run test:e2e        # e2e, needs PostgreSQL and Redis
npm run test:golden     # parsing golden tests
npm run lint:check      # Biome
npm run typecheck       # TypeScript
```

## Project structure

```
src/
├── common/          # Shared utilities, filters, guards (incl. CSRF), interceptors
├── config/          # Configuration (DB, etc.)
├── config-assets/   # Bank profiles for parsing
├── emails/          # Email templates (React Email)
├── entities/        # TypeORM entities
├── modules/         # Application modules
├── migrations/      # DB migrations
├── app.module.ts    # Root module
├── data-source.ts   # DataSource for the TypeORM CLI
└── main.ts          # Entry point
@tests/              # unit, integration, e2e, fixtures, helpers
```

## API

The API is available at: `http://localhost:3001/api/v1`

- Swagger: `http://localhost:3001/api/docs` (not published when `NODE_ENV=production`)
- Health: `GET /api/v1/health` (liveness), `GET /api/v1/health/ready` (DB and Redis check), `GET /api/v1/system/health` (for admins: queues, workers, configuration)

The browser client authenticates with the HttpOnly cookies `access_token`/`refresh_token`; mutating requests with these cookies must send the `x-csrf-token` header with the value of the `csrf_token` cookie. Scripts and integrations can use `Authorization: Bearer <token>` or `X-Api-Key` — such requests do not go through the CSRF check.
