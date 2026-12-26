import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { heicToJpeg } from '@/common/utils/heic-decode.util';

// The real child process, started with a preload that watches its writes to
// /proc/self/oom_score_adj (and, when asked, makes them fail).
const preloaded = vi.hoisted(() => ({ script: '', envKeys: [] as string[] }));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    spawn: (command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
      preloaded.envKeys = Object.keys(options.env);
      return actual.spawn(command, args, {
        ...options,
        env: {
          ...options.env,
          NODE_OPTIONS: `--require ${preloaded.script}`,
          OOM_LOG: process.env.OOM_LOG,
          OOM_FAIL: process.env.OOM_FAIL,
        },
      });
    },
  };
});

const FIXTURE = path.join(__dirname, '../../../fixtures/images/acme-receipt.heic');

const PRELOAD = `
const fs = require('node:fs');
const write = fs.writeFileSync;
const log = process.env.OOM_LOG;
const seen = [];
fs.writeFileSync = function (file, ...rest) {
  if (file === '/proc/self/oom_score_adj') {
    seen.push('tried ' + rest[0]);
    if (process.env.OOM_FAIL) throw Object.assign(new Error('denied'), { code: 'EACCES' });
  }
  return write.call(this, file, ...rest);
};
process.on('exit', () => {
  let now = 'no /proc';
  try { now = fs.readFileSync('/proc/self/oom_score_adj', 'utf8').trim(); } catch {}
  write(log, JSON.stringify({ seen, now }));
});
`;

describe('heicToJpeg, the child process', () => {
  let dir: string;
  let log: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heic-child-'));
    log = path.join(dir, 'oom.json');
    preloaded.script = path.join(dir, 'preload.js');
    fs.writeFileSync(preloaded.script, PRELOAD);
    process.env.OOM_LOG = log;
  });

  afterEach(() => {
    delete process.env.OOM_LOG;
    delete process.env.OOM_FAIL;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const job = () => ({
    source: FIXTURE,
    target: path.join(dir, 'receipt.jpg'),
    maxPixels: 25_000_000,
    longEdge: 4096,
    quality: 88,
  });

  it('offers itself to the kernel first when memory runs out, then converts', async () => {
    const converted = await heicToJpeg(job());

    expect(converted).toMatchObject({ kind: 'jpeg', width: 480, height: 640 });
    const watched = JSON.parse(fs.readFileSync(log, 'utf8'));
    expect(watched.seen).toEqual(['tried 1000']);
    if (fs.existsSync('/proc/self/oom_score_adj')) expect(watched.now).toBe('1000');
    // None of the backend's settings or secrets go with it.
    expect(preloaded.envKeys).toEqual(['HEIC_JOB']);
  }, 30_000);

  it('converts all the same when it cannot', async () => {
    process.env.OOM_FAIL = '1';

    const converted = await heicToJpeg(job());

    expect(converted).toMatchObject({ kind: 'jpeg', width: 480, height: 640 });
    expect(JSON.parse(fs.readFileSync(log, 'utf8')).seen).toEqual(['tried 1000']);
  }, 30_000);
});
