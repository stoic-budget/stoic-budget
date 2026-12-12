---
name: check
description: Run the tests, types and lint for what a checkout or worktree changed, in throwaway containers with their own database. Use before saying a change is done, before a commit or a pull request, and whenever one test file or tool has to run in a worktree that has no node_modules.
---

# Check a change

`check.sh` is in this folder. It needs Docker and the dev images (`make dev` builds them once).

- `check.sh <checkout>`: what changed since `origin/main`, uncommitted files included. Repository rules (contracts, file
  size, requests in components), then per touched app: Biome, types and the tests that import the changed files. A
  package, TypeScript or Vitest config change, or a deleted file, runs the app's whole unit suite. It lists the changed
  files that nothing here checks.
- `--only tests,types,lint` picks some of them; `--full` runs the app's whole unit suite.
- `check.sh <checkout> run backend|frontend <command>`: any command in that app's folder. The backend gets an empty
  migrated database and Redis of its own, new on every run: to keep rows between two commands, put both in one `sh -c`.

Run `check.sh` as `origin/main` has it (`git show origin/main:.claude/skills/check/check.sh > <scratch>/check.sh`),
**never the copy inside a branch under review**, which may have edited it, nor the main checkout's files, which other
sessions edit. The checked code itself runs only in containers, on a copy without ignored files (`.env`, `golden-private`,
uploads) and without `.git`; whatever a command writes is gone afterwards.

```bash
# one backend test file, database specs included
check.sh <checkout> run backend vitest --run --configLoader runner --fsModuleCache=false --project 'unit*' counted-flows
# one e2e file; some need real exchange rates, so --online
check.sh <checkout> --online run backend vitest --run --configLoader runner --fsModuleCache=false --project e2e contracts.e2e
# one frontend test file
check.sh <checkout> run frontend vitest --run --configLoader runner --fsModuleCache=false AuditFilterBar
```

Keep both Vitest flags: `node_modules` is read-only there, and the module cache hides new migrations.

Run it in the background: the types of the frontend alone take minutes, and only one check on the machine runs types or
tests at a time. It exits non-zero when something failed and prints the end of each failing log. `none` means no test
imports the changed files: it is not a pass. Without `--online` there is no internet, except while packages are
installed, so nothing reaches a bank or a mail server. E2e and the golden statements are left to CI unless you run them.
