// Risk tier of a pull request from the files it changes, and the labels it needs before
// it may merge. .github/workflows/review-gate.yml runs on pull_request_target and checks out
// the default branch, so the workflow and this file always come from main: a pull request
// cannot change the rules it is judged by. The process: website/docs/contributing/reviewing.md.

export const TIERS = ['low', 'feature', 'high'];

// The maintainer sets these; a coding agent may set `accepted` too, on the reviewer's verdict.
export const LABELS = {
  accepted: 'accepted',
  db: 'db-approved',
  security: 'security-approved',
};

// The author asks for the risk reviewer: the tier becomes high whatever the paths say.
export const RAISE_LABEL = 'risk-review';

// Who may approve. An approval label counts when an approver was the last to add it. A coding
// agent's `accepted` counts too when the reviewer approved the current head; database and
// security approvals stay the approvers'.
export const APPROVERS = ['symonbaikov'];
export const AGENTS = ['stoic-budget-agent'];
// A GitHub App the coding agents do not post as.
export const REVIEWER = 'orca-bots[bot]';

// Only the comment's opening counts (a rejection may quote an approval), under the Reviewer's
// header or none: a repeat review has none, and the app's other bots head theirs with their name.
// The full stop inside the bold matters: "can be merged, once ..." is a condition, not a yes.
const APPROVAL = /^(\*\*Reviewer\*\*\s+)?\*\*Verdict: can be merged\.\*\*/;

/**
 * Whether the reviewer approved this head. `comments` are the pull request's issue comments,
 * oldest first. The bot's last comment must be the approval itself, so anything it says later
 * withdraws it, whatever the wording. It must name the full commit (a short id can be forged),
 * be unedited (write access can edit it) and be newer than the last change of the base branch.
 */
export function reviewerApproved(comments, headSha, events = []) {
  const last = comments.filter(({ user }) => user?.login === REVIEWER).at(-1);
  if (!last || last.updated_at !== last.created_at) {
    return false;
  }
  const retargeted = events.some(
    event => event.event === 'base_ref_changed' && event.created_at >= last.created_at,
  );
  const body = last.body ?? '';
  return !retargeted && APPROVAL.test(body) && body.includes(headSha);
}

// What an agent never approves: the rules, CI and the gate, and what decides what they run.
const MAINTAINER_ONLY =
  /(^|\/)(\.[^/]+|scripts)(\/|$)|^infra\/policy\/|^website\/docs\/(contributing\/reviewing|deployment\/ci-cd)\.md$|(^|\/)(Makefile|CLAUDE\.md|AGENTS\.md|package(-lock)?\.json|audit-ci\.json|biome\.jsonc?|tsconfig[^/]*\.json|[^/]+\.config\.[cm]?[jt]s)$/;

/**
 * The labels the gate may trust: approval labels last added by an approver, and every other
 * label. `events` are the pull request's issue events (`labeled` ones carry label and actor).
 * `delegated` lets an agent's `accepted` count too: the reviewer approved this head.
 */
export function trustedLabels(labels, events, { approvers = APPROVERS, delegated = false } = {}) {
  const mayAdd = label =>
    delegated && label === LABELS.accepted ? [...approvers, ...AGENTS] : approvers;
  const approvals = Object.values(LABELS);
  const lastAdder = new Map();
  for (const event of events) {
    if (event.event === 'labeled' && event.label) {
      lastAdder.set(event.label.name, event.actor?.login ?? '');
    }
  }
  const ignored = labels.filter(
    label => approvals.includes(label) && !mayAdd(label).includes(lastAdder.get(label)),
  );
  return {
    trusted: labels.filter(label => !ignored.includes(label)),
    ignored: ignored.map(label => ({ label, by: lastAdder.get(label) ?? 'unknown' })),
  };
}

const TEST_FILE =
  /(^|\/)(@tests|__tests__)\/|\.(test|spec|e2e-spec)\.[cm]?[jt]sx?$|^backend\/golden\//;

// Areas where a mistake costs data, money or access. Each names the label it needs. A test
// file inside one still counts: a migration named *.spec.ts is compiled and run like any other.
export const HIGH_AREAS = [
  {
    area: 'db',
    label: LABELS.db,
    pattern:
      /^backend\/(src\/migrations\/|migrations\/|src\/entities\/|src\/modules\/(.+\/)?entities\/|src\/data-source\.ts$|src\/config\/database\.config\.ts$|scripts\/run-migrations)/,
  },
  {
    area: 'auth',
    label: LABELS.security,
    pattern:
      /^backend\/src\/(modules\/(auth|api-keys)\/|common\/(guards|decorators|authz|workspaces)\/|common\/utils\/(transaction-privacy|password-hash)\.util\.ts$|common\/enums\/permissions\.enum\.ts$|modules\/users\/services\/permissions\.|(.+\/)?(permissions|roles)\/|.+\.guard\.ts$)|^frontend\/proxy\.ts$/,
  },
  {
    // What switches checks off or steers the agents that write and review code.
    area: 'process',
    label: LABELS.security,
    pattern:
      /^(\.github\/(workflows|actions)\/|\.github\/CODEOWNERS$|scripts\/(review-gate|check-[^/]+)\.(test\.)?mjs$|infra\/policy\/|\.husky\/|\.gitleaksignore$|CLAUDE\.md$|AGENTS\.md$|\.claude\/(rules|agents|skills|commands)\/|\.agents\/|\.claude\/settings[^/]*\.json$)/,
  },
  {
    // Where sums, currencies and counted rows are worked out once for the whole app.
    area: 'money',
    label: LABELS.accepted,
    pattern:
      /^(backend\/src\/common\/utils\/(counted-transactions|currency|money|receipt-amount)\.util\.ts$|backend\/src\/modules\/(exchange-rates|balance|ledger|net-worth|tax|income-tax|tax-pack|datev)\/|frontend\/app\/lib\/(currency|format-money|useCurrencyConversion)\.ts$|(packages\/contracts\/src|backend\/src\/contracts|frontend\/app\/lib\/contracts)\/(money\/|common\/currency-minor-units\.ts$)|backend\/@tests\/(unit\/money\/|e2e\/(money-convergence\.e2e-spec\.ts$|helpers\/money-fixture\.ts$)))/,
  },
];

// Low is a whitelist: anything not listed here, and not high, is at least a feature.
// The website's docs are low; its code, config and packages are built and deployed.
const LOW =
  /^(docs|website\/docs|website\/static)\/|\.md$|^\.github\/(ISSUE_TEMPLATE\/|PULL_REQUEST_TEMPLATE\.md$|FUNDING\.yml$|dependabot\.yml$)|^(LICENSE|\.gitignore|\.env\.example|\.mcp\.json\.example|\.jscpd\.json|knip\.json|sonar-project\.properties)$/;

// Dependency updates are low only from Dependabot (dependency-review checks them); a person
// adding a package is a feature.
const MANIFEST = /(^|\/)package(-lock)?\.json$/;
const DEPENDABOT = 'dependabot[bot]';

const UI = /^frontend\/(app|components)\//;

// Deleting a test takes a check away, so a removed test file is not low.
const isLow = (file, author, removed) =>
  (TEST_FILE.test(file) && !removed.includes(file)) ||
  LOW.test(file) ||
  (author === DEPENDABOT && MANIFEST.test(file));

/**
 * The tier the paths alone call for, the high areas touched, whether app code beyond the
 * review process changes, and whether there is UI.
 */
export function classify(files, { author = '', removed = [] } = {}) {
  const areas = HIGH_AREAS.filter(({ pattern }) => files.some(file => pattern.test(file))).map(
    ({ area }) => area,
  );
  const process = HIGH_AREAS.find(({ area }) => area === 'process').pattern;
  const code = files.some(file => !(isLow(file, author, removed) || process.test(file)));
  const ui = files.some(file => UI.test(file) && !TEST_FILE.test(file));
  let tier = 'low';
  if (areas.length) {
    tier = 'high';
  } else if (files.some(file => !isLow(file, author, removed))) {
    tier = 'feature';
  }
  return { tier, areas, code, ui };
}

/** Labels the pull request needs for its tier and areas. */
export function requiredLabels(tier, areas, code) {
  const required = new Set();
  if (tier === 'feature') {
    required.add(LABELS.accepted);
  }
  if (tier === 'high') {
    for (const { label } of HIGH_AREAS.filter(({ area }) => areas.includes(area))) {
      required.add(label);
    }
    // A migration or an auth change never takes away the acceptance a behaviour change needs.
    if (code || !areas.length) {
      required.add(LABELS.accepted);
    }
  }
  return [...required].sort();
}

/** Whether an agent may approve this pull request. */
export function agentMayApprove(files, comments, headSha, events) {
  return (
    !files.some(file => MAINTAINER_ONLY.test(file)) && reviewerApproved(comments, headSha, events)
  );
}

/** Everything the gate decides, from the changed files and the labels on the pull request. */
export function decide(files, labels, { author = '', removed = [] } = {}) {
  const { tier: pathTier, areas, code, ui } = classify(files, { author, removed });
  const tier = labels.includes(RAISE_LABEL) ? 'high' : pathTier;
  const required = requiredLabels(tier, areas, code);
  const missing = required.filter(label => !labels.includes(label));
  const riskLabel = `risk:${tier}`;
  const staleRiskLabels = labels.filter(label => label.startsWith('risk:') && label !== riskLabel);
  return { tier, pathTier, areas, code, ui, required, missing, riskLabel, staleRiskLabels };
}
