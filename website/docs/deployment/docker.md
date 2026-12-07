---
title: Docker Deployment
description: Production deployment with Docker Compose
---

Stoic Budget ships a production Docker Compose setup in the repository root. CD publishes signed backend and frontend
images to GHCR for every release tag.

## Configuration

Generate a root `.env` with fresh secrets:

```bash
npm run setup:env   # or: make setup
```

The generated file targets development, so review it before production. Compose refuses to start without:

- `POSTGRES_USER`, `POSTGRES_PASSWORD`
- `JWT_SECRET`, `JWT_REFRESH_SECRET`
- `INTEGRATIONS_ENCRYPTION_KEY`

Compose builds `DATABASE_URL` from the `POSTGRES_*` values. For a public deployment also set:

- `FRONTEND_URL` (defaults to `http://localhost:3000`) or `CORS_ORIGINS` to the public frontend origin — the
  backend refuses to start in production without an allowed origin
- `AUTH_COOKIE_SAMESITE=none` (HTTPS only) when the frontend and API sit on different registrable domains, and
  `AUTH_COOKIE_DOMAIN` to share cookies across subdomains
- `METRICS_AUTH_TOKEN` if you scrape `/api/v1/metrics`

## Start services

Run the published images:

```bash
docker compose pull
docker compose up -d
```

Pin a release with `IMAGE_TAG` in `.env`. `make start` builds the images locally instead
(`docker compose up -d --build`).

This starts:

- PostgreSQL 14
- Redis 7
- NestJS backend
- React frontend on vinext

Migrations run automatically when the backend starts (`RUN_MIGRATIONS=true`). PostgreSQL and Redis publish their
ports on `127.0.0.1` only.

## Upgrading

```bash
make upgrade                    # newest release (or IMAGE_TAG from .env)
make upgrade VERSION=v1.2.0     # a specific release
```

`make upgrade` does four things:

1. Dumps the database to `backup_<timestamp>.sql` in the repository root.
2. Pulls the backend and frontend images from GHCR.
3. Recreates the containers.
4. Waits up to five minutes for `/api/v1/health/ready`.

The backend applies any pending migrations when it starts. Your volumes and `.env` are left as they are. Without
make, run the same two steps that `make upgrade` runs after the backup:

```bash
docker compose pull
docker compose up -d
```

To roll back, pin the previous tag with `make upgrade VERSION=<old tag>`. If the newer release has already migrated
the schema, also restore the backup into an empty database:

```bash
docker compose stop backend frontend
docker compose exec postgres sh -c 'dropdb -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
make db-restore file=backup_<timestamp>.sql
make upgrade VERSION=<old tag>
```

The `make upgrade VERSION=<old tag>` at the end takes a fresh backup of the restored database before it starts the
old release.

### Updating from Settings

Instance admins see the running version and the newest release under **Settings → Advanced → Changelog**. To install
a release from there, turn on the updater container once:

```bash
echo 'COMPOSE_PROFILES=updater' >> .env
docker compose up -d
```

**Update to vX.Y.Z** then runs the same steps as `make upgrade`: it backs up the database to `backup_<timestamp>.sql`,
pulls the images, recreates the backend and frontend and waits for the backend. The page follows the progress and
reloads once the new version answers. A failed step is reported with its error output and the backup's file name.

The updater mounts `/var/run/docker.sock`, which gives it root on the host. It publishes no port and only reads
release tags (`vX.Y.Z`) that the backend writes to a shared volume. Only users with the `admin` role who are signed
in to the app can ask for an update; API keys cannot. Leave the profile off if you prefer to update over SSH.

Releases that change `docker-compose.yml` or `infra/updater/updater.sh` still need a `git pull` on the server, as with
`make upgrade`.

## Recomputing the VAT of old invoice payments

An invoice payment now carries the VAT of its invoices rate by rate. A bank row paid before that keeps the
figures it was stored with (a single rate over the whole row) until a payment on it changes. An operator can recompute
those rows once. It changes stored VAT figures, so take a backup first (`make db-backup`) and read the counts of a dry
run before the real one:

```bash
docker compose exec backend node dist/scripts/backfill-invoice-vat.js --dry-run
docker compose exec backend node dist/scripts/backfill-invoice-vat.js
```

From a source checkout, `npm run backfill:invoice-vat -- --dry-run` does the same (`:dev` in the backend runs it with
`ts-node`). `--workspace=<id>` limits the run to one workspace. Each row is changed in its own short transaction, and a
second run changes nothing. Left as they are: rows in a filed return (tax-locked), rows whose rate was picked by hand,
rows in another currency than their invoices, and rows that also pay something other than an invoice. The output is
counts per workspace; a real run writes one audit event with the same counts. A row is rewritten only when its rate or
amounts differ; the rewritten row is marked as read from the invoice (`parsed`), like a payment recorded today.

The command exists only in the backend image (`backend/Dockerfile` builds `dist/scripts`). The all-in-one image built
from the root `Dockerfile` has no `dist/scripts`, so it does not work there: run it from the compose backend image or a
source checkout.

Do not file a VAT return while it runs. Filing computes its totals before it locks the rows, so a filing in the same
moment can snapshot the old figure of a row that ends up with the new one.

## Repair documents trashed before their copies were counted

Documents moved to the trash before a row's copies elsewhere were counted in its place left those copies hidden: the
payment counted nowhere until the document was restored. A one-off command sets such documents' rows aside the way
trashing does today, so the copies count again, and a later restore gives the rows their place back. Take a backup
(`make db-backup`), then read the dry run before the real one:

```bash
docker compose exec backend node dist/scripts/repair-trashed-statement-copies.js --dry-run
docker compose exec backend node dist/scripts/repair-trashed-statement-copies.js
```

From a source checkout, `npm run repair:trashed-copies -- --dry-run` does the same (`:dev` in the backend runs it with
`ts-node`); `--workspace=<id>` limits the run to one workspace. A document in the trash with a row in a filed tax
return is left whole and reported as "left for a person": those rows' payments stay out of every total until someone
restores the document or unlocks the row. Do not run the command beside user actions on documents or while a tax
return is being filed. The
output is counts per workspace (documents in the trash, rows set aside, copies counting instead); a real run writes one
audit event with the same counts when it changed something, and a second run changes nothing. It needs the backend image, like the VAT command
above.

## Optional: receipt maps

```bash
docker compose --profile maps --profile geocoder up -d
```

Then set `TILESERVER_URL=http://tileserver:8080` and `GEOCODER_URL=http://nominatim:8080` for the backend and
restart it. `MAP_PBF_URL` selects the OpenStreetMap extract. See [Receipt Maps](../guides/receipt-maps).

## Reverse proxy

Terminate HTTPS in front of the stack and forward `X-Forwarded-For` and `X-Forwarded-Proto`. The backend trusts one
proxy hop by default, so rate limits key on the real client IP.

That trust is only safe while the proxy is the way in. Compose publishes the API on `BACKEND_PORT` (3001) on all
interfaces, and a client that connects to it directly can send its own `X-Forwarded-For` and choose the IP the login
and password-reset limits count against. Either keep that port closed to everything but the proxy (firewall, or
`"127.0.0.1:${BACKEND_PORT:-3001}:3001"` in `docker-compose.yml` when the browser reaches the API through the proxy), or
set `TRUST_PROXY` to the proxy's networks instead of a hop count:

```bash
# proxy on this host or in the Docker network
TRUST_PROXY=loopback, linklocal, uniquelocal
# or: proxy elsewhere in a private network
TRUST_PROXY=10.0.0.0/8
```

Direct clients with a public address are then never believed. Have the proxy replace, not append to, a client's own
`X-Forwarded-For` (Caddy does this by default; in nginx use `proxy_set_header X-Forwarded-For $remote_addr`).

## Single sign-on provider on the Docker network

An OpenID Connect provider (Authentik, Keycloak…) must be `https` in production. One that runs in the same Docker
network as the backend may use plain `http` with `OIDC_ALLOW_HTTP=true` in `.env`. Use it for private networks only:
the ID token and the client secret are not encrypted on the way. Only the addresses the backend calls itself
(discovery, token and keys) belong on the Docker network. The sign-in page (the authorization endpoint) is opened by
the person's browser, so it must be reachable from there, and it should stay `https`: the setting allows it to be
`http` too, and then the person's provider password crosses the network unencrypted. The backend logs a warning once
per provider. See [Configuration](../getting-started/configuration#single-sign-on-over-http-on-a-private-network).

## Health checks

```bash
curl http://localhost:3001/api/v1/health         # liveness
curl http://localhost:3001/api/v1/health/ready   # also checks the database and Redis
```

The production backend and frontend images define Docker `HEALTHCHECK`s.

## Storage

Data lives in named volumes: `postgres_data`, `redis_data`, and `backend_uploads` (mounted at `/app/uploads`),
plus `map_data` and `nominatim_data` when the map profiles run. Back them up or map them to persistent storage.

To check that every statement still has its file, run these from `backend/` in a source checkout (the production
image has no npm):

```bash
npm run storage:verify   # reports statements whose file is neither on disk nor in the database
npm run storage:repair   # also restores to disk the files only the database still holds
```

## Logs

```bash
make logs
make logs-backend
```

Next: [CI/CD](ci-cd)
