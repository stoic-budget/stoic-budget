# CLAUDE.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

Tradeoff: These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

Don't assume. Don't hide confusion. Surface tradeoffs.

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

Minimum code that solves the problem. Nothing speculative.

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

Touch only what you must. Clean up only your own mess.

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

Define success criteria. Loop until verified.

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

These guidelines are working if: fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

---

## Project Context (Stoic Budget)

Detailed policy lives in `.claude/rules/*.md` (security, database, idempotency, api-standards, clean-architecture, frontend-perf, observability, best-practices, effect, design-tokens, review). Read those before changes in those domains; `review.md` before opening or reviewing any pull request.

**Styling:** every colour, size and weight follows the light and dark theme tokens; no raw hex, MUI colour defaults or Tailwind palette classes. See `.claude/rules/design-tokens.md`.

**Design:** any UI or design work (new screens, redesigns, motion, materials, typography) uses the `apple-design` skill (`.claude/skills/apple-design`): springs instead of fixed-duration easing, feedback on pointer-down, translucent materials, size-dependent tracking, reduced-motion support. The shared pieces already live in `frontend/app/styles/themes/_fluid.scss` and `frontend/app/theme-type-motion.ts`; build on them. Where the skill differs from `.claude/rules/design-tokens.md` or the review rules (raw colours in its examples, system font, heavier weights, sound and haptics), the repo rules win; for animation use the installed `framer-motion`, never a new dependency.

**Test fixtures:** invented, never lifted from real statements, receipts, the dev DB or the user's data. Keep the shape that matters to the case and make up the content: `'KSP - AirPods Pro'` → `'ACME Store - Wireless Buds'` (same hyphen, two words, a product inside). Same for people, e-mails, domains and IBANs (`Member One`, `member-1@example.com`, `example.co.il`). Name the value once and derive expectations from it.

## Quick Commands

```bash
# Dev (Docker, full stack)
make quick-dev                    # one-shot dev bring-up
make dev                          # docker compose dev with hot reload

# Build / test / lint
npm --prefix backend run test:e2e
npm --prefix backend run test:golden   # parsing golden tests (GOLDEN_ENABLED=1)
npm --prefix backend run lint:fix      # Biome only
npm --prefix frontend run lint:fix     # Biome
npm --prefix backend run typecheck
npm --prefix frontend run type-check

# Migrations (TypeORM)
npm run migration:run                         # prod path: builds scripts, uses migration lock
npm --prefix backend run migration:run:dev    # dev path: ts-node, no lock
npm run migration:generate -- src/migrations/<Name>
```

## Gotchas

- Bank statement parsers: a bank's parser (`backend/src/modules/parsing/parsers/<bank>.parser.ts`) extends `GenericPdfParser` and keeps only what is that bank's alone: how to recognise it, payee clean-up, splitting accounts. Anything another bank could print the same way (a date or amount shape, a header wording, a layout or OCR quirk, a currency hint) goes into the generic helpers under `backend/src/modules/parsing/helpers/` with a unit test, so every new bank leaves the generic parser better. Run the whole golden suite (`GOLDEN_ENABLED=1 npx vitest run --project golden` in `backend`) before and after: every bank stays green. Golden files are anonymized copies; the real statement stays in the git-ignored `backend/golden-private/`.
- No source file may exceed 300 lines of code (blank and comment lines excluded): a new file over it is refused, and a file already over it must not grow (`scripts/check-file-size.mjs`, run by the pre-commit hook and CI). Tests, `*.content.ts`, `*-translations.ts`, migrations and generated contracts are exempt. Split into hooks, helpers or lib instead.
- No component makes a request: `apiClient`, `apiQuery*`, `fetch` and `*Api.x()` calls go in a hook (`hooks/`) or an api module (`lib/*-api.ts`). A new `.tsx` with one is refused, and one that already has them must not gain more (`scripts/check-component-requests.mjs`, run by the pre-commit hook and CI). `goals/` and `statements/components/payables/` show the shape.
- Dependency licenses: `npm run licenses:check` (CI, `npm test`, pre-push) checks root, backend, frontend and website against `ALLOWED` in `scripts/check-licenses.mjs`; a new dependency outside it blocks the push. Replace it, or extend `ALLOWED` with a comment saying which package needs it.
- Lint is Biome only (ESLint was removed). In the frontend an `eslint-disable … react-hooks/*` comment is still meaningful: React Compiler skips that function.
- The frontend builds with vinext (Next.js App Router API on Vite), not `next`: `vite dev`/`vite build`, output in `frontend/dist/standalone` (bind address is `HOST`, not `HOSTNAME`). `next.config.mjs` carries only headers, rewrites and `output`; Vite plugins live in `vite.config.ts`. `next` stays as a dev dependency for types and peers. React Compiler is the oxc port (`oxc-transform-react`); it honours `'use no memo'` and `eslint-disable react-hooks/*` the same way.
- `prebuild`, `postinstall` and `predev` on the frontend run `intlayer build` and `scripts/build-locale-packs.mjs`; deleting the intlayer config or skipping it breaks install, build and dev. The browser reads translations from the locale packs, so a new `*.content.ts` key shows up only after both run: restart the dev frontend after pulling code.
- Backend dev uses a manual nodemon command, not `nest start`, and bumps Node heap to 2 GB. Dev scripts (`migration:run:dev`, `seed:demo:dev`, `create-admin:dev`) run ts-node with `--transpile-only`; type-checking is `npm run typecheck`.
- Backend Vitest compiles with SWC (`unplugin-swc`, see `backend/vitest.config.mts`). Every TypeORM relation property is typed `Relation<T>`: its decorator metadata must not name the related class, or SWC's CommonJS getter exports hit a TDZ on circular entity imports. Type new relations the same way.
- Docker dev: backend and frontend `node_modules` are named volumes; `scripts/dev-entrypoint.sh` in each app re-runs the install only when `package-lock.json` changed. Dev images never compile source (bind mount).
- Installs in CI and Docker use `bun install --frozen-lockfile --network-concurrency=16`, straight from `package-lock.json`; npm still owns the lockfile (`npm install <pkg>`, Dependabot, `npm audit`), and Node runs everything. Keep `--network-concurrency=16`: Bun's default of 48 stalls on registry downloads (135 s instead of 8 s). A package whose install script must run goes in `trustedDependencies` — the list replaces Bun's built-in one, so keep bcrypt and the rest there. Import only declared packages: Bun hoists differently from npm, so an undeclared transitive dependency can resolve to another version.
- Never run Biome in the Alpine dev image (`seneca-frontend:dev`): the musl build ate ~60 GB and was OOM-killed. Run it on the host, or cap memory. See `.claude/rules/biome-memory.md`.
- TypeORM SQL logging is off unless `DB_QUERY_LOGGING=true`.
- Always run migrations via the npm scripts, not raw `typeorm` — `migration:run` acquires a lock to prevent concurrent runs in deployment.
- Product name comes from `APP_NAME` (root `.env`): never write the name into UI text, e-mails or bot replies — use `APP_NAME`/`APP_SLUG` from `frontend/app/lib/brand.ts` or `backend/src/common/brand.ts` (in `*.content.ts` as a template literal). Seneca inside the Stoic quotes is the philosopher, not the product.
- Tenant isolation: every backend query must filter by `workspaceId`. See `.claude/rules/security.md`.
- API schemas live in `packages/contracts/src`; `backend/src/contracts` and `frontend/app/lib/contracts` are generated copies. Edit the source, then `npm run contracts:sync` (pre-commit and CI run `contracts:check`). See `.claude/rules/effect.md`.