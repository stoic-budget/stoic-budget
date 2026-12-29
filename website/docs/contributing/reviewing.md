---
title: Reviewing changes
description: Risk tiers, who reviews what, and how a change is accepted
---

Every pull request is reviewed in proportion to what it can break. It is checked by CI and by reviewers that
start without the author's conclusions.

## Risk tiers

The [review gate](../deployment/ci-cd#review-gate) gives each pull request a tier from the files it changes.
The highest match wins. The `risk-review` label makes any pull request high; nothing lowers a tier, and a wrong
path rule is fixed in `scripts/review-gate.mjs`, which is itself high risk.

| Tier | What falls in it | Needed before merge |
|---|---|---|
| `risk:low` | only a fixed list: docs and the website, Markdown, tests, agent skills, issue templates, Dependabot's dependency updates | green CI, a code review |
| `risk:feature` | everything not on that list and not high: app code, contracts, build and Docker files, scripts, a dependency a person adds | + a "How to accept" scenario, `accepted` |
| `risk:high` | migrations, entities and the migration runner (`db-approved`); auth, API keys, guards, permissions and roles (`security-approved`); CI workflows, repository guards, git hooks and the rules that steer coding agents (`security-approved`); the shared money code: sums, currencies, counted rows, balances, ledger, tax (`accepted`) | + a risk brief and the area's label; `accepted` too whenever app code changes |

## Who sets the labels

The maintainer may always set `accepted`, `db-approved` and `security-approved`. `db-approved` and
`security-approved` are theirs alone. A coding agent, under its own GitHub account without admin rights, may set
`accepted`, and the gate counts it only when all of this holds:

- the reviewer bot's (`orca-bots`) last comment on the pull request is the Reviewer's and opens with
  `**Verdict: can be merged.**`, with no condition after "merged";
- it names the full head commit, was not edited, and is newer than the last change of the base branch;
- the pull request changes no agent rules, CI, gate or what they run (dot files, `scripts/`, the Makefile,
  package manifests and lockfiles, build, lint, type, test and audit settings).

The maintainer's labels stay when new commits arrive (bots push documentation updates to pull requests); whoever
pushes after an approval says what changed. An agent's label stops counting until the reviewer approves the new
head. The check cannot see a deleted comment, and it trusts whoever can post as the bot.

## Who reviews

1. **The author** runs the tests, linters and guards. That is required, and it is not a review.
2. **A code reviewer** (every tier) gets the branch, the task and the pull request's "What" section, and
   nothing of the author's own verdict. It runs the tests, writes probe tests for risky claims, breaks the key
   lines on purpose to see the tests catch it, and adds a **Review** section: each finding with the command and
   its output, marked fixed or rejected with a reason.
3. **A risk reviewer** (`risk:high`) starts the same way and tries to break the change:
   - workspace isolation: another workspace's rows, read or written through the new path;
   - permissions: a role without the right, an API key, a stolen session;
   - money: rounding, currencies, double counting, transfers;
   - migrations: data of real shape, a second run, `down`, lock time on big tables;
   - secrets in logs, audit rows, backups and responses.

   Its **risk brief** fits one screen: what changes for people and their data, what can go wrong and the
   evidence it was checked, what was not checked, questions for the maintainer, and a verdict (approve,
   approve with conditions, do not approve).
4. **Copilot** reviews every push as an extra reader. Every review thread is resolved before merge: fixed, or
   answered with why not.

## How to accept

For `risk:feature`, and `risk:high` with UI or money code, the pull request has a "How to accept" section: 3 to
7 steps, each "do this, see that", one of them a step that must fail (a refused input, a missing permission).
The reviewer checks the change against it.

## Contributors from outside

Write the "How to accept" steps in your pull request; the maintainer's tooling runs the reviewers. You do not need to set or ask for any label.
