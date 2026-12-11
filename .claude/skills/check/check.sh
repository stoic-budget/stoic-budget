#!/usr/bin/env bash
# Tests, types and lint for what a checkout changed since origin/main, in throwaway containers.
# Never touches the dev stack: each run has its own Postgres and Redis on a network without internet.
set -euo pipefail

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
LOGS=$CACHE/logs/$(basename "$ROOT")-$ID
mkdir -p "$LOGS"
# Failed runs keep their logs for a week.
find "$CACHE/logs" -mindepth 1 -maxdepth 1 -mtime +7 -exec rm -r {} + 2>/dev/null || true

cleanup() {
  docker ps -aq --filter "label=stoic.check=$ID" | xargs -r docker rm -fv >/dev/null 2>&1 || true
  docker network rm "$ID" >/dev/null 2>&1 || true
  [ ! -f "$LOGS/index" ] || rm -f "$LOGS/index"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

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

# One read-only node_modules volume per lockfile, shared by every checkout that has the same one.
deps() { # <app>
  local app=$1 img vol ready
  img=$(image "$app")
  vol=stoic-check-$app-$( (cat "$ROOT/$app/package-lock.json"; docker image inspect -f '{{.Id}}' "$img") | md5sum | cut -c1-12)
  ready=$CACHE/$vol.ready
  exec 8>"$CACHE/$vol.lock"
  flock 8
  if [ ! -f "$ready" ] || ! docker volume inspect "$vol" >/dev/null 2>&1; then
    echo "check: installing $app packages (once per lockfile)" >&2
    local flags=()
    [ "$app" = backend ] || flags=(--ignore-scripts)
    docker volume create --label stoic.check.deps="$app" "$vol" >/dev/null
    docker run --rm -u 0 --label "stoic.check=$ID" --entrypoint sh -v "$vol:/w/node_modules" \
      -v "$ROOT/$app/package.json:/w/package.json:ro" -v "$ROOT/$app/package-lock.json:/w/package-lock.json:ro" -w /w "$img" \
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
  docker run -d --name "$ID-pg" --label "stoic.check=$ID" --network "$ID" --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER=check -e POSTGRES_PASSWORD=check -e POSTGRES_DB=check postgres:14-alpine -c fsync=off -c max_connections=300 >/dev/null
  docker run -d --name "$ID-redis" --label "stoic.check=$ID" --network "$ID" redis:7-alpine >/dev/null
  until docker exec "$ID-pg" pg_isready -q -h 127.0.0.1 -U check; do sleep 0.5; done
}

box() { # <app> <command> [args]
  local app=$1 f opts=()
  shift
  network
  # A checkout's own .env may name a real database or real keys.
  for f in .env backend/.env frontend/.env frontend/.env.local; do
    [ ! -e "$ROOT/$f" ] || opts+=(-v "/dev/null:/repo/$f:ro")
  done
  # Docker would make a missing mount point as root.
  mkdir -p "$ROOT/$app/node_modules"
  if [ "$app" = backend ]; then
    opts+=(-e "DATABASE_URL=postgresql://check:check@$ID-pg:5432/check" -e "REDIS_URL=redis://$ID-redis:6379" -e "REDIS_HOST=$ID-redis"
      -e JWT_SECRET=check-jwt-secret -e JWT_REFRESH_SECRET=check-jwt-refresh -e JWT_EXPIRES_IN=1h -e JWT_REFRESH_EXPIRES_IN=30d
      -e RESEND_API_KEY=check -e RESEND_FROM=noreply@example.com -e RUN_MIGRATIONS=true)
  else
    opts+=(-e NODE_OPTIONS=--max-old-space-size=12288)
  fi
  docker run --rm --label "stoic.check=$ID" --network "$ID" -u "$(id -u):$(id -g)" -v "$ROOT:/repo" -v "${DEPS[$app]}:/repo/$app/node_modules:ro" \
    -w "/repo/$app" -e HOME=/tmp -e TZ=UTC -e NODE_ENV=test -e CI=true ${opts[@]+"${opts[@]}"} --entrypoint sh "$(image "$app")" \
    -c 'PATH=$PWD/node_modules/.bin:$PATH; exec "$@"' sh "$@"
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
  local made=$ROOT/frontend/.intlayer
  if [ ! -d "$made" ] || [ -n "$(find "$ROOT/frontend/app" "$ROOT/frontend/components" -name '*.content.ts' -newer "$made" -print -quit)" ]; then
    box frontend sh -c 'intlayer build && node scripts/build-locale-packs.mjs' >"$LOGS/dictionaries.log" 2>&1 ||
      { tail -20 "$LOGS/dictionaries.log" >&2; die "intlayer build failed"; }
    touch "$made"
  fi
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
  DEPS[$app]=$(deps "$app")
  if [ "$app" = backend ]; then migrate; else dictionaries; fi
  box "$app" "$@"
  exit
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
FROM=$(git -C "$ROOT" merge-base "$BASE" HEAD) || die "no common commit with $BASE"
mapfile -t CHANGED < <({ git -C "$ROOT" diff --name-only --diff-filter=d "$FROM"; git -C "$ROOT" ls-files --others --exclude-standard; } | sort -u)
GONE=$(git -C "$ROOT" diff --name-only --diff-filter=D "$FROM")
[ ${#CHANGED[@]} -gt 0 ] || [ -n "$GONE" ] || { echo "nothing changed since $BASE"; exit 0; }

of() { # <app> <pattern>: changed files, relative to the app
  local f
  for f in "${CHANGED[@]}"; do [[ $f == "$1"/* ]] && [[ $f =~ $2 ]] && echo "${f#"$1"/}"; done
  return 0
}
wants() { [[ ,$ONLY, == *",$1,"* ]]; }

FAILED=0
step() { # <name> <command…>
  local name=$1 start=$SECONDS log
  shift
  log=$LOGS/${name// /-}.log
  if "$@" >"$log" 2>&1; then
    local said
    said=$(sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -E '^ +Tests ' | tail -1 | sed 's/^ *//' || true)
    echo "ok    $name ($((SECONDS - start)) s)${said:+: $said}"
  else
    FAILED=1
    echo "FAIL  $name ($((SECONDS - start)) s), log: $log"
    sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -vE '^\s*$' | tail -45 | sed 's/^/      /'
  fi
}

types() { # <app>: one at a time on this machine, the frontend needs 12 GB
  exec 9>"$CACHE/types.lock"
  flock 9
  box "$1" tsc -p tsconfig.json --noEmit
}

# The repository's own gates, for committed and uncommitted changes alike.
gate() { # <script>
  local index=$LOGS/index
  node "scripts/$1" --base "$BASE"
  cp "$(git rev-parse --absolute-git-dir)/index" "$index"
  GIT_INDEX_FILE=$index git add -A
  GIT_INDEX_FILE=$index node "scripts/$1" --staged
}
gates() {
  cd "$ROOT"
  node scripts/sync-contracts.mjs --check
  gate check-file-size.mjs
  gate check-component-requests.mjs
  git diff --check "$FROM"
}

# `set -e` is off inside a tested function, so each gate runs in its own strict shell.
export -f gate gates
export ROOT BASE FROM LOGS
wants lint && step "repository rules" bash -euo pipefail -c gates

for app in backend frontend; do
  files=$(of "$app" . ; grep "^$app/" <<<"$GONE" || true)
  [ -n "$files" ] || continue
  DEPS[$app]=$(deps "$app")
  code='\.(ts|tsx|js|jsx|mjs|mts)$'
  mapfile -t changed < <(of "$app" "$code")
  if [ "$app" = frontend ]; then dictionaries; fi
  if wants lint; then
    [ ${#changed[@]} -eq 0 ] || step "$app lint" box "$app" biome check --config-path=.. --diagnostic-level=error --no-errors-on-unmatched "${changed[@]}"
    mapfile -t styles < <(of "$app" '^frontend/app/.*\.scss$')
    [ ${#styles[@]} -eq 0 ] || step "$app styles" box "$app" stylelint "${styles[@]}"
  fi
  if wants types && { [ ${#changed[@]} -gt 0 ] || grep -q "^$app/" <<<"$GONE"; }; then step "$app types" types "$app"; fi
  if wants tests; then
    [ "$app" = frontend ] || database
    project=()
    [ "$app" = frontend ] || project=(--project 'unit*')
    # A deleted file or a package change can break a test that no changed file leads to.
    if [ -n "$FULL" ] || grep -q "^$app/" <<<"$GONE" || [ -n "$(of "$app" "^$app/(package-lock\.json|vitest\.config.*)$")" ]; then
      step "$app tests (all)" box "$app" "${VITEST[@]}" ${project[@]+"${project[@]}"}
    elif [ ${#changed[@]} -gt 0 ]; then
      step "$app tests" box "$app" vitest related --run --passWithNoTests "${VITEST[@]:2}" ${project[@]+"${project[@]}"} "${changed[@]}"
    fi
  fi
done

if [ -n "$(of backend '^backend/@tests/e2e/|^backend/src/(modules|common|entities|migrations)/')" ]; then
  echo "note: e2e is left to CI; to run one: check.sh <checkout> --online run backend vitest --run --configLoader runner --fsModuleCache=false --project e2e <file>"
fi
[ "$FAILED" -eq 0 ] && rm -rf "$LOGS"
exit "$FAILED"
