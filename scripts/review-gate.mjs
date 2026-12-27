// Risk tier of a pull request from the files it changes, and the labels it needs before
// it may merge. .github/workflows/review-gate.yml runs on pull_request_target and checks out
// the default branch, so the workflow and this file always come from main: a pull request
// cannot change the rules it is judged by. The process: website/docs/contributing/reviewing.md.

export const TIERS = ['low', 'feature', 'high'];

// The maintainer sets these; a coding agent may too, on the reviewer's verdict (see below).
export const LABELS = {
  accepted: 'accepted',
  db: 'db-approved',
  security: 'security-approved',
};

// The author asks for the risk reviewer: the tier becomes high whatever the paths say.
export const RAISE_LABEL = 'risk-review';

// Who may approve. An approval label counts when an approver was the last to add it, or when
// a coding agent was and the reviewer approved the current head.
export const APPROVERS = ['symonbaikov'];
export const AGENTS = ['stoic-budget-agent'];
// A GitHub App the coding agents do not post as.
export const REVIEWER = 'orca-bots[bot]';

const VERDICT = /^\*\*Verdict:/m;
const MERGEABLE = /^\*\*Verdict: can be merged/m;
const REVIEWED_SHA = /(?:Reviewed at head(?: commit)?|Head commit:)\s*`([0-9a-f]{7,40})`/i;

/**
 * Whether the reviewer's latest verdict approves this head. `comments` are the pull request's
 * issue comments, oldest first. An edited comment does not count: write access can edit it.
 */
export function reviewerApproved(comments, headSha) {
  const verdict = comments
    .filter(({ user, body }) => user?.login === REVIEWER && VERDICT.test(body ?? ''))
    .at(-1);
  if (!verdict || verdict.updated_at !== verdict.created_at) {
    return false;
  }
  const sha = REVIEWED_SHA.exec(verdict.body)?.[1];
  return MERGEABLE.test(verdict.body) && Boolean(sha) && headSha.startsWith(sha.toLowerCase());
}

/**
 * The labels the gate may trust: approval labels last added by an approver, and every other
 * label. `events` are the pull request's issue events (`labeled` ones carry label and actor).
 * `delegated` lets an agent's approval label count too: the reviewer approved this head.
 */
export function trustedLabels(labels, events, { approvers = APPROVERS, delegated = false } = {}) {
  const allowed = delegated ? [...approvers, ...AGENTS] : approvers;
  const approvals = Object.values(LABELS);
  const lastAdder = new Map();
  for (const event of events) {
    if (event.event === 'labeled' && event.label) {
      lastAdder.set(event.label.name, event.actor?.login ?? '');
    }
  }
  const ignored = labels.filter(
    label => approvals.includes(label) && !allowed.includes(lastAdder.get(label)),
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

/**
 * Whether an agent may approve this pull request. Never one that changes the rules, CI or
 * the gate: an agent could loosen the check and approve itself.
 */
export function agentMayApprove(files, comments, headSha) {
  return !classify(files).areas.includes('process') && reviewerApproved(comments, headSha);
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
