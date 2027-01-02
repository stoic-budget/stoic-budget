import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildReleaseNotes, latestEntry } from './changelog-lib.mjs';

test('buildReleaseNotes lists only features, fixes and performance work', () => {
  const releaseDate = '2026-04-01T12:00:00.000Z';
  const commits = [
    {
      sha: '1111111111111111111111111111111111111111',
      shortSha: '1111111',
      subject: 'feat(auth): add passwordless sign in',
      author: 'Dev',
      date: releaseDate,
    },
    {
      sha: '2222222222222222222222222222222222222222',
      shortSha: '2222222',
      subject: 'fix(frontend): stop modal flicker',
      author: 'Dev',
      date: releaseDate,
    },
    {
      sha: '3333333333333333333333333333333333333333',
      shortSha: '3333333',
      subject: 'refactor(seed): simplify demo bootstrap',
      author: 'Dev',
      date: releaseDate,
    },
    {
      sha: '4444444444444444444444444444444444444444',
      shortSha: '4444444',
      subject: 'chore(ci): update workflow cache',
      author: 'Dev',
      date: releaseDate,
    },
    {
      sha: '5555555555555555555555555555555555555555',
      shortSha: '5555555',
      subject: 'update dashboard filters',
      author: 'Dev',
      date: releaseDate,
    },
  ];

  const entry = buildReleaseNotes({
    branchName: 'main',
    commits,
    headSha: 'abcdef0123456789',
    releaseDate,
  });

  assert.equal(entry.id, 'changelog-2026-04-01-abcdef0');
  assert.equal(entry.title, 'Release update - April 1, 2026');
  assert.equal(entry.version, 'main-abcdef0');
  assert.equal(entry.summary, 'This release includes 1 feature and 1 fix.');
  assert.equal(
    entry.markdown,
    '## Features\n- **auth**: Add passwordless sign in\n\n## Fixes\n- **frontend**: Stop modal flicker',
  );
});

test('buildReleaseNotes leaves out internal scopes, merges and docs-only commits', () => {
  const commit = (subject, files = ['backend/src/main.ts']) => ({ subject, files });
  const entry = buildReleaseNotes({
    branchName: 'main',
    commits: [
      commit('Merge pull request #1 from example/branch'),
      commit('fix(ci): retry the upload'),
      commit('fix(review): only a verdict approves'),
      commit('feat(website): new landing page', ['website/src/index.tsx']),
      commit('perf(reports): load totals once'),
    ],
    headSha: 'fedcba9876543210',
    releaseDate: '2026-04-03T09:30:00.000Z',
  });

  assert.equal(entry.summary, 'This release includes 1 improvement.');
  assert.equal(entry.markdown, '## Improvements\n- **reports**: Load totals once');
});

test('buildReleaseNotes caps a section at the newest ten and counts the rest', () => {
  const entry = buildReleaseNotes({
    branchName: 'main',
    commits: Array.from({ length: 13 }, (_, index) => ({ subject: `fix: case ${index + 1}` })),
    headSha: 'fedcba9876543210',
    releaseDate: '2026-04-03T09:30:00.000Z',
  });

  const lines = entry.markdown.split('\n');
  assert.equal(entry.summary, 'This release includes 13 fixes.');
  assert.equal(lines.filter(line => line.startsWith('- ')).length, 10);
  assert.equal(lines[1], '- Case 13');
  assert.equal(lines.at(-1), 'And 3 more.');
});

test('buildReleaseNotes lists every breaking change first, whatever its type', () => {
  const entry = buildReleaseNotes({
    branchName: 'main',
    commits: [
      ...Array.from({ length: 11 }, (_, index) => ({ subject: `refactor!: drop ${index + 1}` })),
      { subject: 'feat: add goals' },
    ],
    headSha: 'fedcba9876543210',
    releaseDate: '2026-04-03T09:30:00.000Z',
  });

  assert.equal(entry.summary, 'This release includes 11 breaking changes and 1 feature.');
  assert.match(entry.markdown, /^## Breaking changes\n- Drop 11\n/);
  assert.equal(entry.markdown.match(/^- Drop/gm).length, 11);
  assert.doesNotMatch(entry.markdown, /more\./);
});

test('latestEntry picks the newest entry by date and leaves its commits out', () => {
  const entry = (id, date) => ({ id, date, title: id, markdown: '', commits: [{ sha: id }] });
  const entries = [
    entry('changelog-2026-04-01-1111111', '2026-04-01T12:00:00.000Z'),
    entry('changelog-2026-04-03-3333333', '2026-04-03T08:00:00.000Z'),
    entry('changelog-2026-04-02-2222222', '2026-04-02T12:00:00.000Z'),
  ];

  const latest = latestEntry(entries);

  assert.equal(latest.id, 'changelog-2026-04-03-3333333');
  assert.equal('commits' in latest, false);
  assert.equal(latestEntry([]), null);
});

const SCRIPT = fileURLToPath(new URL('./generate-changelog.mjs', import.meta.url));

// A repository with a committed changelog.json that ends before the first commit
// of v2.0.0, like the one this script extends in CD.
const releaseRepo = t => {
  const dir = mkdtempSync(join(tmpdir(), 'changelog-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Dev',
    GIT_AUTHOR_EMAIL: 'dev@example.com',
    GIT_COMMITTER_NAME: 'Dev',
    GIT_COMMITTER_EMAIL: 'dev@example.com',
  };
  const git = (...args) => execFileSync('git', args, { cwd: dir, env }).toString().trim();
  const commit = (subject, date) => {
    execFileSync('git', ['commit', '--allow-empty', '-m', subject], {
      cwd: dir,
      env: { ...env, GIT_COMMITTER_DATE: date },
    });
    return git('rev-parse', 'HEAD');
  };
  git('init', '--initial-branch=main');
  commit('feat: older than the file', '2025-12-01T10:00:00+00:00');
  git('tag', 'v0.9.0');
  const cursor = commit('feat: already listed', '2026-01-01T10:00:00+00:00');
  git('tag', 'v1.0.0');
  const old = { id: 'changelog-2026-01-01-0000000', date: '2026-01-01T10:00:00.000Z' };
  const committed = JSON.stringify({
    meta: { lastProcessedCommitByBranch: { main: cursor } },
    entries: [{ ...old, commits: [{ sha: cursor, files: ['a.ts'] }] }],
  });
  const path = join(dir, 'changelog.json');
  const latestPath = join(dir, 'latest.json');
  // Every CD run starts from the committed file again.
  const generate = () => {
    writeFileSync(path, committed);
    execFileSync('node', [SCRIPT], {
      cwd: dir,
      env: { ...env, CHANGELOG_PATH: path, CHANGELOG_LATEST_PATH: latestPath },
      stdio: 'pipe',
    });
    return {
      entries: JSON.parse(readFileSync(path, 'utf8')).entries,
      latest: JSON.parse(readFileSync(latestPath, 'utf8')).entry,
    };
  };
  return { git, commit, generate, old };
};

test('each release tag gets its own entry, the same in every later build', t => {
  const { git, commit, generate, old } = releaseRepo(t);
  commit('feat: budgets', '2026-02-01T12:00:00+02:00');
  git('tag', '-a', 'v2.0.0', '-m', 'v2.0.0');

  const second = generate();
  assert.deepEqual(
    second.entries.map(entry => entry.version),
    ['v2.0.0', undefined],
  );
  assert.equal(second.latest.date, '2026-02-01T10:00:00.000Z');
  assert.deepEqual(second.entries[1], old);

  // A single commit is enough for a release to be listed.
  commit('fix: rounding', '2026-03-01T10:00:00+00:00');
  git('tag', 'v3.0.0');
  const third = generate();

  assert.deepEqual(third.entries.slice(1), second.entries);
  assert.equal(third.latest.version, 'v3.0.0');
  assert.match(third.latest.markdown, /Rounding/);
  assert.doesNotMatch(third.latest.markdown, /Budgets/);
  assert.equal(
    third.entries.some(entry => 'commits' in entry),
    false,
  );
});

test('a second tag on a released commit still gets its own entry', t => {
  const { git, commit, generate } = releaseRepo(t);
  commit('feat: budgets', '2026-02-01T10:00:00+00:00');
  git('tag', 'v2.0.0');
  git('tag', 'v2.0.1');

  const { entries } = generate();

  assert.deepEqual(
    entries.map(entry => entry.version),
    ['v2.0.1', 'v2.0.0', undefined],
  );
  assert.equal(entries[0].id, `${entries[1].id}-v2-0-1`);
});

test('a build of an untagged commit lists what came after the last release', t => {
  const { git, commit, generate } = releaseRepo(t);
  commit('feat: budgets', '2026-02-01T10:00:00+00:00');
  git('tag', 'v2.0.0');
  const head = commit('feat: goals', '2026-02-02T10:00:00+00:00');
  git('tag', 'v3.0.0-rc.1');

  const { entries, latest } = generate();

  assert.equal(entries.length, 3);
  assert.equal(latest.version, `sha-${head.slice(0, 7)}`);
  assert.match(latest.markdown, /Goals/);
  assert.doesNotMatch(latest.markdown, /Budgets/);
});

test('generation fails when the history does not reach the committed changelog', t => {
  const { git, commit, generate } = releaseRepo(t);
  git('checkout', '--orphan', 'other');
  commit('feat: unrelated', '2026-02-01T10:00:00+00:00');

  assert.throws(generate, /not in the history of HEAD/);
});
