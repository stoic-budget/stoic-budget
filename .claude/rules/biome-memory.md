# Running Biome (memory)

Biome inside the Alpine image `seneca-frontend:dev` (musl) scans the project pathologically: about 60 s of wall time
(15 min of sys CPU) against 0.8 s on the host, with the same files, version and `node_modules`. On
2026-12-11 three such runs were killed by the kernel OOM-killer at ~60 GB each (plus ~37 GB swap), taking
the desktop down with them. `biome.json` is not the cause.

- **Run Biome on the host**: `npm --prefix frontend run lint:fix` / `npm --prefix backend run lint:fix`, or
  `cd frontend && node_modules/.bin/biome check --config-path=.. <files>` (`--config-path=..` is relative to
  the folder you run it in). The host needs an installed `node_modules`; if Biome stops with "configuration
  resulted in errors", the binary is older than the version in `biome.json`: run `npm --prefix frontend install`.
- **Never** `docker run … seneca-frontend:dev … npx @biomejs/biome …` (or any Alpine image, such as the
  frontend dev image from `docker-compose.dev.yml`). If there is no
  other way, cap it: `--memory=8g --memory-swap=8g`.
- On the host, cap long or unknown runs: `systemd-run --user --scope -p MemoryMax=8G -p MemorySwapMax=0 <cmd>`.
- A glibc image (for example `node:25-bookworm-slim`) is fine when a container is needed.
