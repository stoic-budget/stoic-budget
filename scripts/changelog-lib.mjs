// Only what someone using the app can notice is listed.
const COMMIT_TYPE_LABELS = {
  feat: 'Features',
  fix: 'Fixes',
  perf: 'Improvements',
};

const INTERNAL_SCOPES = new Set([
  'build',
  'ci',
  'deps',
  'dev',
  'docs',
  'e2e',
  'lint',
  'migrations',
  'review',
  'test',
  'tests',
]);

// The app loads the newest entry on every start, so a release stays a short read.
const SECTION_LIMIT = 10;

const BREAKING = 'Breaking changes';

const SECTION_ORDER = [BREAKING, 'Features', 'Improvements', 'Fixes'];

const SUMMARY_NOUNS = { [BREAKING]: 'breaking change', Features: 'feature', Improvements: 'improvement', Fixes: 'fix' };

const conventionalCommitPattern = /^(?<type>[a-z]+)(?:\((?<scope>[^)]+)\))?(?<breaking>!)?: (?<description>.+)$/i;

const sentenceCase = value => {
  if (!value) {
    return '';
  }

  const trimmed = value.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
};

const formatDateLabel = isoDate => {
  const date = new Date(isoDate);
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
    year: 'numeric',
  }).format(date);
};

const pluralize = (count, noun) => {
  if (count === 1) {
    return `${count} ${noun}`;
  }

  if (noun.endsWith('x')) {
    return `${count} ${noun}es`;
  }

  return `${count} ${noun}s`;
};

const docsOnlyFilePattern = /^(README(?:\.[^.]+)?|docs\/|website\/|\.github\/FUNDING\.yml$)/i;

const isDocsOnlyCommit = commit => {
  if (!Array.isArray(commit.files) || commit.files.length === 0) {
    return false;
  }

  return commit.files.every(filePath => docsOnlyFilePattern.test(filePath));
};

/** The bullet a commit becomes, or null when it changes nothing a user sees. */
const parseCommit = commit => {
  const match = conventionalCommitPattern.exec(commit.subject);
  if (!match?.groups) {
    return null;
  }

  // A `!` commit is listed whatever its type: it may take something away.
  const section = match.groups.breaking ? BREAKING : COMMIT_TYPE_LABELS[match.groups.type.toLowerCase()];
  const scope = match.groups.scope?.trim();

  if (!section || INTERNAL_SCOPES.has(scope?.toLowerCase()) || isDocsOnlyCommit(commit)) {
    return null;
  }

  return { description: sentenceCase(match.groups.description), section, scope };
};

const createBullet = item => {
  if (item.scope) {
    return `- **${item.scope}**: ${item.description}`;
  }

  return `- ${item.description}`;
};

const buildSummary = groups => {
  const parts = SECTION_ORDER.filter(section => groups[section].length > 0).map(section =>
    pluralize(groups[section].length, SUMMARY_NOUNS[section]),
  );

  if (parts.length === 0) {
    return 'This release includes routine maintenance updates.';
  }

  if (parts.length < 3) {
    return `This release includes ${parts.join(' and ')}.`;
  }

  return `This release includes ${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}.`;
};

const buildMarkdown = groups => {
  const sections = SECTION_ORDER.filter(section => groups[section].length > 0).map(section => {
    const items = groups[section];
    // Breaking changes are all listed: none may hide behind the count.
    const limit = section === BREAKING ? items.length : SECTION_LIMIT;
    const list = `## ${section}\n${items.slice(0, limit).map(createBullet).join('\n')}`;
    const more = items.length - limit;
    return more > 0 ? `${list}\n\nAnd ${more} more.` : list;
  });

  return sections.join('\n\n') || 'Routine maintenance updates.';
};

/** `commits` come oldest first; each section lists the newest ones. */
export const buildReleaseNotes = ({ branchName, commits, headSha, releaseDate }) => {
  const groups = { [BREAKING]: [], Features: [], Improvements: [], Fixes: [] };

  for (const commit of commits.toReversed()) {
    const parsed = parseCommit(commit);
    if (parsed) {
      groups[parsed.section].push(parsed);
    }
  }

  const shortHeadSha = headSha.slice(0, 7);

  return {
    id: `changelog-${releaseDate.slice(0, 10)}-${shortHeadSha}`,
    version: `${branchName}-${shortHeadSha}`,
    branch: branchName,
    date: releaseDate,
    title: `Release update - ${formatDateLabel(releaseDate)}`,
    summary: buildSummary(groups),
    markdown: buildMarkdown(groups),
  };
};

/**
 * The newest entry without a commit list, for `changelog-latest.json`: the app
 * reads that small file on every load to tell whether there is something new,
 * instead of the whole changelog.
 */
export const latestEntry = entries => {
  let latest = null;
  for (const entry of entries) {
    if (!latest || Date.parse(entry.date) > Date.parse(latest.date)) {
      latest = entry;
    }
  }
  if (!latest) {
    return null;
  }
  const { commits: _commits, ...summary } = latest;
  return summary;
};
