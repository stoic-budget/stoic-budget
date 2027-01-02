#!/usr/bin/env node

// Adds the in-app changelog entries for the releases made since the committed
// changelog.json. cd.yml runs it before building the images and commits nothing
// back, so every build derives the same entries from git again: one per release
// tag, plus one for a HEAD no release tag names (a manual CD run).

import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { buildReleaseNotes, latestEntry } from './changelog-lib.mjs';

const execFileAsync = promisify(execFile);

const CHANGELOG_PATH = process.env.CHANGELOG_PATH ?? 'frontend/public/changelog.json';
const LATEST_PATH = process.env.CHANGELOG_LATEST_PATH ?? 'frontend/public/changelog-latest.json';
const BRANCH_NAME = 'main';
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

const git = async (...args) => {
  const { stdout } = await execFileAsync('git', args, { maxBuffer: 100 * 1024 * 1024 });
  return stdout.trim();
};

const isAncestor = (ancestor, ref) =>
  git('merge-base', '--is-ancestor', ancestor, ref).then(
    () => true,
    () => false,
  );

const commitsIn = async range => {
  const output = await git(
    'log',
    '--no-merges',
    '--reverse',
    '--name-only',
    '--format=%x1e%H%x1f%s',
    range,
  );
  return output
    .split('\u001e')
    .filter(Boolean)
    .map(record => {
      const [header, ...files] = record.trim().split('\n');
      const [sha, subject] = header.split('\u001f');
      return { sha, subject, files: files.filter(Boolean) };
    });
};

// Dated by the released commit, not by the clock: the app remembers the id it has
// seen, so a later build must produce the same id for the same release.
const releaseEntry = async (commits, ref, version) => {
  const [headSha, committedAt] = (await git('log', '-1', '--format=%H %cI', ref)).split(' ');
  const entry = buildReleaseNotes({
    branchName: BRANCH_NAME,
    commits,
    headSha,
    releaseDate: new Date(committedAt).toISOString(),
  });
  return { ...entry, version: version ?? `sha-${headSha.slice(0, 7)}` };
};

const main = async () => {
  const changelog = JSON.parse(await readFile(CHANGELOG_PATH, 'utf8'));
  const cursor = changelog.meta?.lastProcessedCommitByBranch?.[BRANCH_NAME];
  if (!(cursor && (await isAncestor(cursor, 'HEAD')))) {
    throw new Error(
      `The commit ${CHANGELOG_PATH} ends at (${cursor}) is not in the history of HEAD. Check out with full history.`,
    );
  }

  const tags = (await git('tag', '--merged', 'HEAD', '--sort=v:refname'))
    .split('\n')
    .filter(tag => RELEASE_TAG.test(tag));

  const added = [];
  let since = cursor;
  for (const tag of tags) {
    // Releases from before the committed entries are already in them.
    if (!(await isAncestor(cursor, tag))) {
      continue;
    }
    const commits = await commitsIn(`${since}..${tag}`);
    // A tag on the commit the file already ends at is listed there. Any other
    // release is listed even with nothing new, such as a second tag on a commit.
    if (commits.length > 0 || since !== cursor) {
      const entry = await releaseEntry(commits, tag, tag);
      // Without new commits the date and sha repeat, so the tag keeps the id apart.
      const id = commits.length > 0 ? entry.id : `${entry.id}-${tag.replaceAll('.', '-')}`;
      added.unshift({ ...entry, id });
    }
    since = tag;
  }
  const untagged = await commitsIn(`${since}..HEAD`);
  if (untagged.length > 0) {
    added.unshift(await releaseEntry(untagged, 'HEAD'));
  }

  // The app reads no commit lists, and the committed entries carry megabytes of them.
  const earlier = changelog.entries.map(({ commits: _commits, ...entry }) => entry);
  const entries = [...added, ...earlier];
  await writeFile(CHANGELOG_PATH, `${JSON.stringify({ ...changelog, entries }, null, 2)}\n`);
  const latest = { entry: latestEntry(entries) };
  await writeFile(LATEST_PATH, `${JSON.stringify(latest, null, 2)}\n`);
  console.log(`Added ${added.length} changelog entries; newest: ${latest.entry?.version}.`);
};

await main();
