# Docker instructions for Stoic Budget

All commands are run from the repository root and require Docker Compose v2 (`docker compose`).

## Quick start in Docker

### 1. Setting up environment variables

Generate `.env`, `backend/.env` and `frontend/.env.local` with random secrets (values already set are not overwritten):

```bash
npm run setup:env   # or: make setup
```

Compose will not start without these variables in the root `.env`:

```bash
POSTGRES_USER=stoic_budget
POSTGRES_PASSWORD=<openssl rand -base64 32>
JWT_SECRET=<openssl rand -base64 32>
JWT_REFRESH_SECRET=<openssl rand -base64 32>
INTEGRATIONS_ENCRYPTION_KEY=<openssl rand -base64 32>
```

Integrations (SMTP, AI, S3/WebDAV/IMAP, Telegram) are configured in the UI; the env variables for them are only a fallback.

### 2. Starting all services

```bash
# Prebuilt images from GHCR (IMAGE_TAG in .env pins the version)
docker compose pull
docker compose up -d

# Or a local build
docker compose up -d --build

# View logs
docker compose logs -f

# Stop
docker compose down
```

### 3. Accessing the application

- Frontend: http://localhost:3000 (`FRONTEND_PORT`)
- Backend API: http://localhost:3001/api/v1 (`BACKEND_PORT`)
- PostgreSQL: 127.0.0.1:`POSTGRES_PORT` (5434 in the generated `.env`, 5432 by default in compose)
- Redis: 127.0.0.1:`REDIS_PORT` (6379)

PostgreSQL and Redis are reachable only from localhost.

## Run modes

### Production mode

```bash
docker compose up -d
```

### Development mode (with hot reload)

```bash
npm run setup:dev:docker   # env, build, wait for the backend to be ready, demo user
# or manually:
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

In development mode the code is mounted into the containers, and changes apply without rebuilding. `node_modules` live in named volumes; when `package-lock.json` changes, the container reinstalls the dependencies itself on the next start.

### Receipt maps (optional)

```bash
# OSM extract of the region (Kazakhstan by default)
echo 'MAP_PBF_URL=https://download.geofabrik.de/europe/switzerland-latest.osm.pbf' >> .env
docker compose --profile maps --profile geocoder up -d
```

Then set the backend's `TILESERVER_URL=http://tileserver:8080` and `GEOCODER_URL=http://nominatim:8080` and restart it. The first import takes from minutes to hours and several GB of disk.

## Managing containers

### Viewing status

```bash
docker compose ps
```

### Viewing logs

```bash
# All services
docker compose logs -f

# A specific service
docker compose logs -f backend
docker compose logs -f frontend
```

### Restarting a service

```bash
docker compose restart backend
docker compose restart frontend
```

### Stopping and removing

```bash
# Stop
docker compose stop

# Stop and remove containers
docker compose down

# Stop and remove with volumes (deletes the DB data!)
docker compose down -v
```

## Working with the database

The services are named `postgres`, `redis`, `backend`, `frontend`; the commands below reach them via `docker compose exec <service>`.

### Connecting to PostgreSQL

```bash
make db-shell
# or
docker compose exec postgres psql -U "$POSTGRES_USER" -d "${POSTGRES_DB:-finflow}"
```

### Running migrations

Migrations run automatically when the backend starts (`RUN_MIGRATIONS`, enabled by default). In the dev container they can be run manually:

```bash
make migrate
```

The production image has no npm, so `make migrate` works only with the dev container.

### Database backup

```bash
make db-backup
```

### Database restore

```bash
make db-restore file=backup.sql
```

## Rebuilding containers

```bash
# Rebuild all services
docker compose build --no-cache

# Rebuild a specific service
docker compose build --no-cache backend
docker compose build --no-cache frontend

# Rebuild and restart
docker compose up -d --build
```

## Environment variables

Environment variables can be set:

1. **Via a .env file** (recommended): the root `.env` is read by compose and passed to the backend.

2. **Via docker-compose.yml**:
   ```yaml
   environment:
     - JWT_SECRET=${JWT_SECRET}
   ```

3. **Via the command line** (the other required variables must also be set):
   ```bash
   JWT_SECRET=secret docker compose up
   ```

## Troubleshooting

### Problem: A container does not start

```bash
# Check the logs
docker compose logs backend

# Check the status
docker compose ps

# Rebuild the container
docker compose build --no-cache backend
docker compose up -d backend
```

A common cause is a required variable that is not set: compose reports `... is required`, the backend in production fails with `Missing required environment variable`.

### Problem: The database does not connect

```bash
# Check that PostgreSQL is running
docker compose ps postgres

# Check the PostgreSQL logs
docker compose logs postgres

# Check the connection
docker compose exec postgres psql -U "$POSTGRES_USER" -d "${POSTGRES_DB:-finflow}" -c "SELECT 1;"
```

### Problem: Ports are in use

Change the port in `.env`, there is no need to edit `docker-compose.yml`:

```bash
BACKEND_PORT=3002
FRONTEND_PORT=3005
POSTGRES_PORT=5435
REDIS_PORT=6380
```

### Problem: Code changes are not applied

In production mode you need to rebuild the container:

```bash
docker compose up -d --build
```

In development mode changes apply automatically.

### Problem: Right after login you are thrown back to the sign-in page

The session is stored in cookies. Check that `CORS_ORIGINS` (or `FRONTEND_URL`) matches the frontend address, and that when the frontend and API are on different domains, `AUTH_COOKIE_SAMESITE=none` is set and HTTPS is enabled.

### Cleaning up Docker

```bash
# Remove all stopped containers
docker container prune

# Remove unused images
docker image prune

# Full cleanup (careful!)
docker system prune -a --volumes
```

## Production deployment

For production:

1. Use the prebuilt images `ghcr.io/stoic-budget/stoic-budget-backend` and `stoic-budget-frontend` with a pinned `IMAGE_TAG`
2. Set up HTTPS through a reverse proxy (nginx, Caddy, Traefik)
3. Set `CORS_ORIGINS` (or `FRONTEND_URL`); without it the backend does not start
4. Use an external database (not in Docker)
5. For monitoring, set `METRICS_AUTH_TOKEN` and scrape `/api/v1/metrics` with your own collector (`Authorization: Bearer <token>`)
6. Use secrets from a secure vault

The backend trusts one proxy and rate-limits by client IP, so the proxy must pass `X-Forwarded-For` and `X-Forwarded-Proto`. Example with nginx:

```nginx
upstream backend {
    server backend:3001;
}

upstream frontend {
    server frontend:3000;
}

server {
    listen 443 ssl;
    server_name your-domain.com;

    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    location /api {
        proxy_pass http://backend;
    }

    location / {
        proxy_pass http://frontend;
    }
}
```

## Health Checks

PostgreSQL and Redis are checked by healthchecks in compose; the backend and frontend production images contain their own `HEALTHCHECK`.

```bash
curl http://localhost:3001/api/v1/health         # liveness
curl http://localhost:3001/api/v1/health/ready   # DB and Redis check, 503 on error
curl http://localhost:3000
```

## Volumes

Data is persisted in volumes:

- `postgres_data` - PostgreSQL data
- `redis_data` - Redis data
- `backend_uploads` - uploaded files
- `map_data`, `nominatim_data` - tiles and the geocoder database (`maps`/`geocoder` profiles)

In dev mode: `postgres_dev_data`, `redis_dev_data`, `backend_node_modules`, `frontend_node_modules`, `frontend_next`.

To view volumes (the name gets the compose project prefix, usually the directory name):

```bash
docker volume ls --filter name=postgres_data
```
