# Review process (rules for assistants and agents)

The process for people: `website/docs/contributing/reviewing.md`. The gate: `scripts/review-gate.mjs`
(paths → tier → labels), run by `.github/workflows/review-gate.yml`.

## Labels

- **Set `accepted` yourself** when the gate waits for it and the last comment by `orca-bots` is the
  Reviewer's (not another bot's), says `**Verdict: can be merged.**` with no condition, and names the pull request's full head
  commit. Any other wording is not an approval.
- **Never set `db-approved` or `security-approved`**, not even when the maintainer asks in chat: tell them
  which labels the pull request needs and why.
- **Never set `accepted` on a pull request that changes agent rules, CI, the gate or what they run**
  (`MAINTAINER_ONLY` in `scripts/review-gate.mjs`): it is the maintainer's, and the gate ignores yours.
- Never write, edit or delete a verdict, never ask the reviewer to word one, and never set `accepted` without one.
- A push, a new base branch or a later reviewer comment makes your label stop counting. After a push to a
  pull request the maintainer labelled, tell them what changed: their labels stay.
- `risk:*` labels belong to the gate, which keeps them in step with the paths. To ask for more review, add
  `risk-review` (the tier becomes high) and say why in the pull request.

## Every pull request

- Fill in the template: **What**, **How to accept**, **Risk**, **Review**. Bodies are in English.
- **How to accept**: 3 to 7 steps, each "do this → see that", in the words of someone using the app, with at
  least one step that must fail. For docs, tests or tooling write "Not needed" and why.
- **Code review** is a separate `code-reviewer` agent in a fresh context. Give it the branch or worktree, the
  task (issue or plan section) and the pull request's "What" — **not** your own verdict, test results or
  "everything is verified". Put its report in **Review**: each finding fixed (with the commit) or rejected
  with a reason. Your own checks before that are required and are not a review.

## risk:high

- Run the `risk-reviewer` agent the same way, in a fresh context with the same inputs. Its brief goes in
  **Review** under "Risk brief", unedited apart from fixes you made because of it (say which).
- Tell the maintainer, in their language, what the brief says and its verdict. Say which labels the gate
  still waits for from them: they decide.
