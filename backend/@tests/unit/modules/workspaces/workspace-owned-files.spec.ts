import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeStoredFile } from '../../../../src/modules/workspaces/workspace-owned-files';

/** Removal after a workspace delete touches regular files inside uploads only (#642). */
describe('removeStoredFile', () => {
  let root: string;
  let uploads: string;
  let previous: string | undefined;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'owned-files-'));
    uploads = path.join(root, 'uploads');
    fs.mkdirSync(path.join(uploads, 'workspace-backgrounds'), { recursive: true });
    previous = process.env.UPLOADS_DIR;
    process.env.UPLOADS_DIR = uploads;
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('removes a regular file inside uploads', async () => {
    const file = path.join(uploads, 'workspace-backgrounds', 'lake.jpg');
    fs.writeFileSync(file, 'ACME lake');

    expect(await removeStoredFile(file)).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('never removes a folder, whatever it resolves from (a background of ".")', async () => {
    const folder = path.join(uploads, 'workspace-backgrounds', '.');
    fs.writeFileSync(path.join(uploads, 'workspace-backgrounds', 'lake.jpg'), 'ACME lake');

    expect(await removeStoredFile(folder)).toBe(false);
    expect(await removeStoredFile(uploads)).toBe(false);
    expect(fs.existsSync(path.join(uploads, 'workspace-backgrounds', 'lake.jpg'))).toBe(true);
  });

  it('never removes a file outside uploads, or one reached through a link', async () => {
    const outside = path.join(root, 'outside.txt');
    fs.writeFileSync(outside, 'Member Two');
    const link = path.join(uploads, 'workspace-backgrounds', 'link.jpg');
    fs.symlinkSync(outside, link);

    expect(await removeStoredFile(outside)).toBe(false);
    expect(await removeStoredFile(path.join(uploads, '..', 'outside.txt'))).toBe(false);
    expect(await removeStoredFile(link)).toBe(false);
    expect(fs.existsSync(outside)).toBe(true);
    expect(fs.existsSync(link)).toBe(true);
  });

  it('answers false for a file that is already gone', async () => {
    expect(await removeStoredFile(path.join(uploads, 'gone.jpg'))).toBe(false);
  });
});
