# Bun only installs packages (from package-lock.json); Node runs the app.
FROM oven/bun:1.5.0-debian@sha256:5093ee12bc622d7a9bff71ead39a6f248e68d4161646ed6a208daa9464464709 AS bun

# --- Base: runtime OS deps shared by every stage ---
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base

# Pinned explicitly (not just relying on the base image's default) so a date
# built from local Date parts (new Date(year, month, day), used throughout
# statement parsing) round-trips through toISOString()/Postgres without a
# timezone-dependent day shift.
ENV TZ=UTC

WORKDIR /app

# Python + pdfplumber for PDF parsing + pdf2image for thumbnails. Lives in the
# first stage so it is cached independently of package.json and source changes.
# Pillow comes from requirements.txt rather than the distro's python3-pil so the
# pinned version is the one that actually ships.
COPY requirements.txt ./
# `upgrade` takes OS security fixes newer than the base image, as the Alpine images do.
RUN apt-get update && \
  apt-get upgrade -y --no-install-recommends && \
  apt-get install -y --no-install-recommends python3 python3-pip poppler-utils && \
  pip3 install --no-cache-dir --break-system-packages --require-hashes -r requirements.txt && \
  rm -rf /var/lib/apt/lists/*

# OCR language data lives outside /app (the dev stage bind-mounts the source over /app),
# so tesseract.js never downloads it at runtime. See src/common/utils/ocr-worker.util.ts.
ENV OCR_LANG_PATH=/opt/tessdata
# The models that read receipt photos. See src/common/utils/photo-reader.
ENV RECEIPT_OCR_MODELS_PATH=/opt/ocr-models

# --- OCR data: the 16 languages OcrService can ask for, checked against pinned SHA-256 (~50 MB) ---
FROM base AS ocr-data

COPY scripts/fetch-ocr-data.mjs /tmp/fetch-ocr-data.mjs
RUN node /tmp/fetch-ocr-data.mjs /opt/tessdata

# --- Receipt models: what reads receipt photos, checked against pinned SHA-256 (~47 MB) ---
FROM base AS receipt-models

COPY scripts/fetch-receipt-models.mjs /tmp/fetch-receipt-models.mjs
RUN node /tmp/fetch-receipt-models.mjs /opt/ocr-models

# --- Deps: node_modules keyed only by the lockfile ---
FROM base AS deps

COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY package*.json ./
# onnxruntime-node would fetch its CUDA build on install; the CPU one is in the package.
ENV ONNXRUNTIME_NODE_INSTALL=skip

# The marker lets scripts/dev-entrypoint.sh detect a lockfile or Node change and
# refresh the node_modules volume without rebuilding the image.
RUN --mount=type=cache,target=/root/.bun/install/cache \
  bun install --frozen-lockfile --network-concurrency=16 && \
  echo "$(md5sum package-lock.json) $(node -v)" > node_modules/.lockfile-hash

# --- Dev stage (used by docker-compose.dev.yml) ---
# Source is bind-mounted at runtime, so nothing is copied or compiled here.
FROM deps AS dev

ENV NODE_ENV=development
COPY --from=ocr-data /opt/tessdata /opt/tessdata
COPY --from=receipt-models /opt/ocr-models /opt/ocr-models

CMD ["sh", "scripts/dev-entrypoint.sh", "npm", "run", "start:dev"]

# --- Builder: compile src/ and scripts/ into dist/, then drop devDependencies ---
FROM deps AS builder

COPY . .

RUN npm run build && npm run build:scripts
# A fresh production-only install rather than pruning the dev tree. onnxruntime-node carries
# its library for every system (~300 MB); only this image's own stays.
RUN --mount=type=cache,target=/root/.bun/install/cache \
  rm -rf node_modules && bun install --frozen-lockfile --network-concurrency=16 --production && \
  find node_modules/onnxruntime-node/bin -mindepth 3 -maxdepth 3 -type d \
    ! -path "*/linux/$(node -p process.arch)" -exec rm -rf {} +

# --- Production stage ---
FROM base

# The runtime only runs `node`; npm and corepack (kept in the earlier stages,
# which install with them) would only carry npm's bundled packages into the image.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
  /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

RUN groupadd --system app && useradd --system --gid app app && \
  mkdir -p uploads/reports update && chown -R app:app /app

# Pruned in the builder so the runtime image carries only production deps.
COPY --chown=app:app --from=builder /app/package*.json ./
COPY --chown=app:app --from=builder /app/node_modules ./node_modules
COPY --chown=app:app --from=builder /app/dist ./dist
COPY --chown=app:app --from=builder /app/scripts ./scripts
COPY --from=ocr-data /opt/tessdata /opt/tessdata
COPY --from=receipt-models /opt/ocr-models /opt/ocr-models
# Release tag (vX.Y.Z) the Settings page compares with the newest GitHub release.
ARG APP_VERSION=""
ENV APP_VERSION=${APP_VERSION}

USER app

# Expose port
EXPOSE 3001

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=40s --retries=3 \
  CMD ["node", "-e", "require('http').get('http://localhost:3001/api/v1/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"]

# Start application
CMD ["node", "dist/main.js"]
