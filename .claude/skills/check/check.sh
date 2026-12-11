#!/usr/bin/env bash
# Tests, types and lint for what a checkout changed since origin/main, in throwaway containers.
# They work on a copy without ignored files (.env, private data, uploads) and without the checkout's .git, with their
# own Postgres and Redis on a network without internet: the code checked may be a stranger's.
set -euo pipefail
# A git hook exports GIT_DIR and friends: they would aim the git commands below at the real repository.
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars)

usage() {
  cat >&2 <<'U'
check.sh <checkout> [--only tests,types,lint] [--base <ref>] [--full]
    Checks the changed files: related tests, types and lint. --full runs each touched app's whole unit suite.
check.sh <checkout> [--online] run backend|frontend <command> [args]
    Runs any command in the app's folder, its node_modules/.bin on PATH. For the backend, with a migrated database.
    --online lets it reach the internet (e2e files that need exchange rates).
U
  exit 2
}
die() { echo "check: $*" >&2; exit 2; }

[ $# -ge 1 ] || usage
ROOT=$(git -C "$1" rev-parse --show-toplevel 2>/dev/null) || die "no checkout at $1"
[ -f "$ROOT/backend/vitest.config.mts" ] || die "$ROOT has no backend/vitest.config.mts"
shift
CACHE=${XDG_CACHE_HOME:-$HOME/.cache}/stoic-check
ID=check-$$
TREE=$CACHE/tree/$ID
LOGS=$CACHE/logs/$(basename "$ROOT")-$ID
mkdir -p "$LOGS"
# Failed runs keep their logs for a week.
find "$CACHE/logs" -mindepth 1 -maxdepth 1 -mtime +7 -exec rm -r {} + 2>/dev/null || true

cleanup() { # <run id>
  docker ps -aq --filter "label=stoic.check=$1" | xargs -r docker rm -fv >/dev/null 2>&1 || true
  docker network rm "$1" >/dev/null 2>&1 || true
  # A test may have left folders nobody can enter.
  chmod -R u+rwX "$CACHE/tree/$1" 2>/dev/null || true
  rm -rf "$CACHE/tree/$1" || true
}
trap 'cleanup "$ID"' EXIT
trap 'exit 130' INT TERM

# What a killed run could not clean up itself.
for left in $({ docker ps -a --filter label=stoic.check --format '{{.Label "stoic.check"}}'; docker network ls --filter label=stoic.check --format '{{.Label "stoic.check"}}'
  ls "$CACHE/tree" 2>/dev/null || true; } | sort -u); do
  if [[ $left =~ ^check-([0-9]+)$ ]] && [ "$left" != "$ID" ] && ! [ -d "/proc/${BASH_REMATCH[1]}" ]; then cleanup "$left"; fi
done

# Tracked and new files, as they are on disk.
copy() {
  mkdir -p "$TREE"
  (cd "$ROOT" && git ls-files -z --cached --others --exclude-standard | while IFS= read -r -d '' f; do
    if [ -f "$f" ] || [ -L "$f" ]; then printf '%s\0' "$f"; fi
  done | tar --null --no-recursion -cf - --verbatim-files-from -T -) | tar -xf - -C "$TREE"
  # Read now, before any of the checkout's code runs: it could swap these files for a symlink, and Docker follows one
  # on the host. Without the scripts, which are the checkout's own code: an install has internet.
  local app
  for app in backend frontend; do
    [ ! -L "$TREE/$app" ] && [ ! -L "$TREE/$app/package.json" ] && [ ! -L "$TREE/$app/package-lock.json" ] && [ ! -L "$TREE/$app/node_modules" ] ||
      die "$app, its node_modules or its package files are a symlink"
    mkdir -p "$LOGS/$app"
    node -e '
      const fs = require("node:fs");
      const [from, to] = process.argv.slice(1);
      const manifest = JSON.parse(fs.readFileSync(`${from}/package.json`));
      delete manifest.scripts;
      fs.writeFileSync(`${to}/package.json`, JSON.stringify(manifest));
      const lock = fs.readFileSync(`${from}/package-lock.json`);
      JSON.parse(lock);
      fs.writeFileSync(`${to}/package-lock.json`, lock);' "$TREE/$app" "$LOGS/$app" || die "cannot read $app's package files"
    # Docker would make a missing mount point as root.
    mkdir -p "$TREE/$app/node_modules"
  done
}

# The newest local dev image: the compose project has been renamed over time.
image() {
  local best='' when='' ref created
  for ref in "stoic-budget-$1:dev" "seneca-$1:dev"; do
    created=$(docker image inspect -f '{{.Created}}' "$ref" 2>/dev/null) || continue
    if [[ $created > $when ]]; then best=$ref when=$created; fi
  done
  [ -n "$best" ] || die "no dev image for $1; run 'make dev' once to build it"
  echo "$best"
}

# One read-only node_modules volume per lockfile and manifest, shared by every checkout that has the same one.
deps() { # <app>
  local app=$1 img vol ready
  img=$(image "$app")
  vol=stoic-check-$app-$( (cat "$LOGS/$app/package-lock.json" "$LOGS/$app/package.json"; docker image inspect -f '{{.Id}}' "$img") | md5sum | cut -c1-12)
  ready=$CACHE/$vol.ready
  exec 8>"$CACHE/$vol.lock"
  flock 8
  if [ ! -f "$ready" ] || ! docker volume inspect "$vol" >/dev/null 2>&1; then
    echo "check: installing $app packages (once per lockfile)" >&2
    local flags=()
    [ "$app" = backend ] || flags=(--ignore-scripts)
    docker volume create --label stoic.check.deps="$app" "$vol" >/dev/null
    docker run --rm --memory 14g --memory-swap 14g -u 0 --label "stoic.check=$ID" --entrypoint sh -v "$vol:/w/node_modules" \
      -v "$LOGS/$app/package.json:/w/package.json:ro" -v "$LOGS/$app/package-lock.json:/w/package-lock.json:ro" -w /w "$img" \
      -c 'bun install --frozen-lockfile --network-concurrency=16 "$@" && chmod -R a+rX node_modules' sh ${flags[@]+"${flags[@]}"} >"$LOGS/install-$app.log" 2>&1 ||
      { tail -20 "$LOGS/install-$app.log" >&2; die "installing $app packages failed"; }
    touch "$ready"
  fi
  touch -c "$ready"
  flock -u 8
  # Volumes of lockfiles nobody checked for two weeks.
  local old
  while IFS= read -r old; do
    docker volume rm "$(basename "$old" .ready)" >/dev/null 2>&1 && rm -f "$old"
  done < <(find "$CACHE" -maxdepth 1 -name 'stoic-check-*.ready' -mtime +14)
  echo "$vol"
}

network() {
  docker network inspect "$ID" >/dev/null 2>&1 || docker network create ${INTERNAL:+"$INTERNAL"} --label "stoic.check=$ID" "$ID" >/dev/null
}

database() {
  [ -z "$(docker ps -q --filter "name=^$ID-pg$")" ] || return 0
  network
  docker run -d --memory 4g --name "$ID-pg" --label "stoic.check=$ID" --network "$ID" --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER=check -e POSTGRES_PASSWORD=check -e POSTGRES_DB=check postgres:14-alpine -c fsync=off -c max_connections=300 >/dev/null
  docker run -d --memory 1g --name "$ID-redis" --label "stoic.check=$ID" --network "$ID" redis:7-alpine >/dev/null
  until docker exec "$ID-pg" pg_isready -q -h 127.0.0.1 -U check; do sleep 0.5; done
}

box() { # <app> <command> [args]; BOX_IMAGE and BOX_MOUNT replace the app's image and node_modules
  local app=$1 opts=() deps=()
  shift
  network
  [ -z "${DEPS[$app]:-}" ] || deps=(-v "${DEPS[$app]}:/repo/$app/node_modules:ro")
  [ -z "${BOX_MOUNT:-}" ] || deps=(-v "$BOX_MOUNT")
  if [ "$app" = backend ]; then
    opts+=(-e "DATABASE_URL=postgresql://check:check@$ID-pg:5432/check" -e "REDIS_URL=redis://$ID-redis:6379" -e "REDIS_HOST=$ID-redis"
      -e JWT_SECRET=check-jwt-secret -e JWT_REFRESH_SECRET=check-jwt-refresh -e JWT_EXPIRES_IN=1h -e JWT_REFRESH_EXPIRES_IN=30d
      -e RESEND_API_KEY=check -e RESEND_FROM=noreply@example.com -e RUN_MIGRATIONS=true)
  else
    opts+=(-e NODE_OPTIONS=--max-old-space-size=12288)
  fi
  # In the background, so that Ctrl-C or a kill is acted on at once.
  # A hard cap: Biome's musl build in these Alpine images can grow past 60 GB, and the kernel then kills other programs.
  docker run --rm --init --memory 14g --memory-swap 14g --label "stoic.check=$ID" --network "$ID" -u "$(id -u):$(id -g)" -v "$TREE:/repo" ${deps[@]+"${deps[@]}"} \
    -w "/repo/$app" -e HOME=/tmp -e TZ=UTC -e NODE_ENV=test -e CI=true ${opts[@]+"${opts[@]}"} --entrypoint sh "${BOX_IMAGE:-$(image "$app")}" \
    -c 'PATH=$PWD/node_modules/.bin:$PATH; exec timeout -s KILL 3600 "$@"' sh "$@" &
  wait $!
}

# Biome's musl build, the one in the dev images, can grow past 60 GB while it scans: it runs from a glibc image, in
# the version origin/main pins, so the branch under check does not choose what runs.
BIOME_IMAGE=node:24-bookworm-slim
BIOME_VOL=
biome_install() {
  local version vol
  version=$(git -C "$ROOT" show origin/main:frontend/package-lock.json |
    node -e 'let s = ""; process.stdin.on("data", d => (s += d)).on("end", () => console.log(JSON.parse(s).packages["node_modules/@biomejs/biome"].version))')
  [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "no Biome version on origin/main"
  vol=stoic-check-biome-$version
  exec 7>"$CACHE/$vol.lock"
  flock 7
  if [ ! -f "$CACHE/$vol.ready" ] || ! docker volume inspect "$vol" >/dev/null 2>&1; then
    docker volume create --label stoic.check.deps=biome "$vol" >/dev/null
    docker run --rm --memory 4g --memory-swap 4g --label "stoic.check=$ID" -v "$vol:/biome" -w /biome "$BIOME_IMAGE" \
      sh -c "npm install --ignore-scripts --no-audit --no-fund @biomejs/biome@$version >/dev/null && chmod -R a+rX /biome" ||
      die "installing Biome $version failed"
    touch "$CACHE/$vol.ready"
  fi
  touch -c "$CACHE/$vol.ready"
  flock -u 7
  BIOME_VOL=$vol
}
biome() { # <app> <file…>
  local app=$1
  shift
  BOX_IMAGE=$BIOME_IMAGE BOX_MOUNT="$BIOME_VOL:/biome:ro" box "$app" /biome/node_modules/.bin/biome check --config-path=.. \
    --diagnostic-level=error --no-errors-on-unmatched "$@"
}

declare -A DEPS
VITEST=(vitest --run --configLoader runner --fsModuleCache=false)

migrate() {
  database
  box backend node -r ts-node/register/transpile-only -r tsconfig-paths/register scripts/run-migrations.ts >"$LOGS/migrations.log" 2>&1 ||
    { tail -20 "$LOGS/migrations.log" >&2; die "migrations failed"; }
}

# The frontend's tests and types read the generated dictionaries.
dictionaries() {
  [ ! -d "$TREE/frontend/.intlayer" ] || return 0
  box frontend sh -c 'intlayer build && node scripts/build-locale-packs.mjs' >"$LOGS/dictionaries.log" 2>&1 ||
    { tail -20 "$LOGS/dictionaries.log" >&2; die "intlayer build failed"; }
}

INTERNAL=--internal
if [ "${1:-}" = --online ]; then
  INTERNAL=''
  shift
  [ "${1:-}" = run ] || usage
fi
if [ "${1:-}" = run ]; then
  [ $# -ge 3 ] || usage
  app=$2
  case $app in backend | frontend) ;; *) usage ;; esac
  shift 2
  copy
  DEPS[$app]=$(deps "$app")
  if [ "$app" = backend ]; then migrate; else dictionaries; fi
  code=0
  box "$app" "$@" || code=$?
  rm -rf "$LOGS"
  exit "$code"
fi

ONLY=tests,types,lint BASE=origin/main FULL=
while [ $# -gt 0 ]; do
  case $1 in
    --only) ONLY=${2:?}; shift 2 ;;
    --base) BASE=${2:?}; shift 2 ;;
    --full) FULL=1; shift ;;
    *) usage ;;
  esac
done
for part in ${ONLY//,/ }; do
  case $part in tests | types | lint) ;; *) die "--only takes tests, types and lint, not '$part'" ;; esac
done
FROM=$(git -C "$ROOT" merge-base "$BASE" HEAD) || die "no common commit with $BASE"
mapfile -d '' -t CHANGED < <({ git -C "$ROOT" diff -z --no-renames --name-only --diff-filter=d "$FROM"; git -C "$ROOT" ls-files -z --others --exclude-standard; } | sort -zu)
mapfile -d '' -t GONE < <(git -C "$ROOT" diff -z --no-renames --name-only --diff-filter=D "$FROM")
[ ${#CHANGED[@]} -gt 0 ] || [ ${#GONE[@]} -gt 0 ] || { echo "nothing changed since $BASE"; exit 0; }
copy

CODE='\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$'
CONFIG='/(package(-lock)?\.json|tsconfig[^/]*\.json|vitest\.config\.[a-z]+)$'
of() { # <app> <pattern>: changed files, relative to the app
  local f
  for f in "${CHANGED[@]}"; do if [[ $f == "$1"/* && $f =~ $2 ]]; then printf '%s\0' "${f#"$1"/}"; fi; done
}
any() { # <pattern> <file…>
  local f pattern=$1
  shift
  for f in "$@"; do if [[ $f =~ $pattern ]]; then return 0; fi; done
  return 1
}
wants() { [[ ,$ONLY, == *",$1,"* ]]; }

FAILED=0
step() { # <name> <command…>
  local name=$1 start=$SECONDS log said
  shift
  log=$LOGS/${name// /-}.log
  if "$@" >"$log" 2>&1; then
    said=$(sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -E '^ +Tests ' | tail -1 | sed 's/^ *//' || true)
    if [[ $name == *tests* && $said != *passed* ]]; then
      echo "none  $name: ${said:-no test imports the changed files}"
    else
      echo "ok    $name ($((SECONDS - start)) s)${said:+: $said}"
    fi
  else
    FAILED=1
    echo "FAIL  $name ($((SECONDS - start)) s), log: $log"
    { sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -vE '^\s*$' || echo "(no output; killed, perhaps out of memory)"; } | tail -45 | sed 's/^/      /'
  fi
}
heavy() { # a step that takes the machine: one at a time across all checks
  exec 9>"$CACHE/heavy.lock"
  flock 9
  step "$@"
  flock -u 9
}

# The repository's own gates, over committed and uncommitted changes alike: the copy becomes a repository whose only
# commit is the base. The two that need git run outside a container, so they are origin/main's, never the checkout's.
rules() {
  # Chained: `set -e` is off inside a tested command.
  git init -q --template= "$TREE" &&
    git -C "$TREE" -c protocol.file.allow=always fetch -q --depth=1 "file://$ROOT" "$FROM" &&
    git -C "$TREE" update-ref HEAD FETCH_HEAD &&
    git -C "$TREE" add -A -f &&
    mkdir -p "$TREE/.git/rules" &&
    git -C "$ROOT" archive origin/main scripts/check-file-size.mjs scripts/check-component-requests.mjs | tar -xf - -C "$TREE/.git/rules" &&
    (cd "$TREE" && node .git/rules/scripts/check-file-size.mjs --staged && node .git/rules/scripts/check-component-requests.mjs --staged) &&
    box backend node ../scripts/sync-contracts.mjs --check
}
if wants lint; then
  step "repository rules" rules
fi

for app in backend frontend; do
  any "^$app/" "${CHANGED[@]}" "${GONE[@]}" || continue
  DEPS[$app]=$(deps "$app")
  mapfile -d '' -t code < <(of "$app" "$CODE")
  wide='' # a change that can break files that import nothing changed
  if any "^$app/.*$CODE" "${GONE[@]}" || any "^$app$CONFIG" "${CHANGED[@]}" "${GONE[@]}"; then wide=1; fi
  if wants lint; then
    mapfile -d '' -t lint < <(of "$app" '\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|json|css)$')
    [ ${#lint[@]} -eq 0 ] || [ -n "$BIOME_VOL" ] || biome_install
    [ ${#lint[@]} -eq 0 ] || step "$app lint" biome "$app" "${lint[@]}"
  fi
  [ -n "$FULL$wide" ] || [ ${#code[@]} -gt 0 ] || continue
  if wants types || wants tests; then
    [ "$app" = backend ] || dictionaries
  fi
  if wants types; then heavy "$app types" box "$app" tsc -p tsconfig.json --noEmit; fi
  if wants tests; then
    more=()
    if [ "$app" = backend ]; then
      database
      # As in CI: the database specs slow each other down until they time out.
      more=(--project 'unit*' --no-file-parallelism)
    fi
    if [ -n "$FULL$wide" ]; then
      heavy "$app tests (all)" box "$app" "${VITEST[@]}" ${more[@]+"${more[@]}"}
    else
      heavy "$app tests" box "$app" vitest related --run --passWithNoTests "${VITEST[@]:2}" ${more[@]+"${more[@]}"} "${code[@]}"
    fi
  fi
done

rest=()
for f in "${CHANGED[@]}"; do
  if [[ ! $f =~ \.md$ ]] && ! [[ $f =~ ^(backend|frontend)/ && ($f =~ $CODE || $f =~ $CONFIG) ]]; then rest+=("$f"); fi
done
if [ ${#rest[@]} -gt 0 ]; then
  echo "note: no test or type check covers these here:"
  printf '      %s\n' "${rest[@]}" | head -20
fi
if any '^backend/(@tests/e2e|src)/' "${CHANGED[@]}"; then
  echo "note: e2e is left to CI; to run one: check.sh <checkout> --online run backend vitest --run --configLoader runner --fsModuleCache=false --project e2e <file>"
fi
[ "$FAILED" -eq 0 ] && rm -rf "$LOGS"
exit "$FAILED"
