import { spawn } from 'node:child_process';

/** What turning a HEIC photo into a JPEG gave: the JPEG's size, the photo's size when over the limit, or nothing readable. */
export type HeicConverted =
  | { kind: 'jpeg'; width: number; height: number; size: number; peakMemoryKb: number }
  | { kind: 'too-large'; width: number; height: number }
  | { kind: 'unreadable' };

export type HeicJob = {
  /** The HEIC photo on disk. */
  source: string;
  /** Where the JPEG goes. */
  target: string;
  maxPixels: number;
  longEdge: number;
  quality: number;
};

// A stuck decode would hold the only HEIC slot; no photo takes this long.
const CONVERT_TIMEOUT_MS = 60_000;

// Runs in a child process of its own, one per photo. libheif-js logs decode
// failures with console.log, so the child is silenced and answers on fd 3.
const CHILD_SOURCE = `
const fs = require('node:fs');
console.log = console.error = console.warn = () => {};
const job = JSON.parse(process.env.HEIC_JOB);
const answer = result => {
  fs.writeSync(3, JSON.stringify({ ...result, peakMemoryKb: process.resourceUsage().maxRSS }));
  process.exit(0);
};
(async () => {
  const decode = require(job.decoder);
  const sharp = require(job.sharp);
  // One photo, encoded once: no cache, one thread (each libvips thread keeps its own buffers).
  sharp.cache(false);
  sharp.concurrency(1);
  const images = await decode.all({ buffer: fs.readFileSync(job.source) });
  const { width, height } = images[0];
  if (width * height > job.maxPixels) return answer({ kind: 'too-large', width, height });
  const image = await images[0].decode();
  const pixels = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  const info = await sharp(pixels, { raw: { width: image.width, height: image.height, channels: 4 } })
    .resize({ width: job.longEdge, height: job.longEdge, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .jpeg({ quality: job.quality })
    .toFile(job.target);
  answer({ kind: 'jpeg', width: info.width, height: info.height, size: info.size });
})().catch(() => answer({ kind: 'unreadable' }));
`;

/**
 * Decodes a HEIC/HEIF photo and writes it as a JPEG, in a child process that
 * ends with it. The decoder is WebAssembly, whose memory only grows, and sharp
 * and the allocator keep part of what a photo used: in this process that stayed
 * behind after every photo and added up across a queue. A process of its own
 * hands all of it back to the system when the photo is done. The caller keeps
 * to one photo at a time (see `jpegFromHeic`).
 */
export function heicToJpeg(job: HeicJob): Promise<HeicConverted> {
  return new Promise<HeicConverted>(resolve => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      // A loader meant for this process (ts-node in dev) has no use there; spawn skips undefined.
      NODE_OPTIONS: undefined,
      HEIC_JOB: JSON.stringify({
        ...job,
        decoder: require.resolve('heic-decode'),
        sharp: require.resolve('sharp'),
      }),
    };
    const child = spawn(process.execPath, ['-e', CHILD_SOURCE], {
      env,
      stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
    });
    const chunks: Buffer[] = [];
    child.stdio[3]?.on('data', (chunk: Buffer) => chunks.push(chunk));
    let settled = false;
    const settle = (result: HeicConverted) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => child.kill('SIGKILL'), CONVERT_TIMEOUT_MS);
    child.once('error', () => settle({ kind: 'unreadable' }));
    // Answered once the child has gone, so its memory is back before the next photo.
    child.once('close', () => {
      try {
        settle(JSON.parse(Buffer.concat(chunks).toString('utf8')) as HeicConverted);
      } catch {
        settle({ kind: 'unreadable' });
      }
    });
  });
}
