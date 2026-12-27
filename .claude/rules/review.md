# Review process (rules for assistants and agents)

The process for people: `website/docs/contributing/reviewing.md`. The gate: `scripts/review-gate.mjs`
(paths → tier → labels), run by `.github/workflows/review-gate.yml`.

## Labels

- **Set `accepted`, `db-approved` and `security-approved` yourself** when the Reviewer agent's latest verdict
  (a comment by `orca-bots` starting `**Verdict:`) says "can be merged" and names the pull request's current
  head. Set exactly the labels the gate waits for. A verdict "after #N": set them once #N is merged.
- **Never on a pull request that changes agent rules, CI or the gate** (the `process` area in
  `scripts/review-gate.mjs`): those labels are the maintainer's. The gate ignores yours there.
- Never write, edit or delete a verdict, and never set a label without one.
- A push makes your labels stop counting. After a new verdict, remove the label and add it again, so the gate
  runs. After a push to a pull request the maintainer labelled, tell them what changed since.
- `risk:*` labels belong to the gate, which keeps them in step with the paths. To ask for more review, add
  `risk-review` (the tier becomes high) and say why in the pull request.
- After a push to a pull request that already has an approval label, tell the maintainer what changed since:
  the labels stay, and they approved the earlier code.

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
- Tell the maintainer, in their language, what the brief says and its verdict. On a change to agent rules,
  CI or the gate, also say which labels the gate waits for: they decide.
