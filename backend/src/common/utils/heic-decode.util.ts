import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { Logger } from '@nestjs/common';

/**
 * What turning a HEIC photo into a JPEG gave: the JPEG's size, the photo's size
 * when over the limit, nothing readable in the photo, a photo that needs more
 * memory to decode than the server gives it, or a failure of the server's own
 * (the conversion timed out, could not start, was stopped, or could not load
 * its tools or write the JPEG), which says nothing about the photo.
 */
export type HeicConverted =
  | { kind: 'jpeg'; width: number; height: number; size: number; peakMemoryKb: number }
  | { kind: 'too-large'; width: number; height: number }
  | { kind: 'unreadable' }
  | { kind: 'over-memory' }
  | { kind: 'failed' };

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
// The decoder's own memory may not grow past this. Photos of 24-25 megapixels
// took 148 MB of it (4:2:0, as phones take them) to 365 MB (8-bit 4:4:4 with
// alpha); a 10-bit 4:4:4 photo with alpha needs more and is refused, not decoded.
const DECODER_MEMORY_BYTES = 512 * 1024 * 1024;
// How often the child's peak memory is read while it runs: once it is killed,
// its figure is gone.
const SAMPLE_EVERY_MS = 250;

const logger = new Logger('HeicToJpeg');

// Runs in a child process of its own, one per photo. libheif-js logs decode
// failures with console.log, so the child is silenced and answers on fd 3.
const CHILD_SOURCE = `
const fs = require('node:fs');
console.log = console.error = console.warn = () => {};
const job = JSON.parse(process.env.HEIC_JOB);
// When memory runs out, the kernel picks this process first, and the photo
// fails as a server failure. That does not promise the backend outlives it.
// Not every system has /proc; the photo is converted all the same.
try {
  fs.writeFileSync('/proc/self/oom_score_adj', '1000');
} catch {}
// Whether the decoder's latest request for more memory was refused. It asks
// again for less when one is; only a decode that then fails ran out of room.
let refused = false;
const grow = WebAssembly.Memory.prototype.grow;
WebAssembly.Memory.prototype.grow = function (pages) {
  if (this.buffer.byteLength + pages * 65536 > job.memoryCeiling) {
    refused = true;
    throw new RangeError('memory ceiling');
  }
  const before = grow.call(this, pages);
  refused = false;
  return before;
};
const answer = result => {
  fs.writeSync(3, JSON.stringify({ ...result, peakMemoryKb: process.resourceUsage().maxRSS }));
  process.exit(0);
};
let step = 'while loading its tools';
(async () => {
  const decode = require(job.decoder);
  const sharp = require(job.sharp);
  // One photo, encoded once: no cache, one thread (each libvips thread keeps its own buffers).
  sharp.cache(false);
  sharp.concurrency(1);
  step = 'while reading the photo';
  const bytes = fs.readFileSync(job.source);
  let image;
  // Only what the decoder throws says something about the photo.
  try {
    const images = await decode.all({ buffer: bytes });
    const { width, height } = images[0];
    if (width * height > job.maxPixels) return answer({ kind: 'too-large', width, height });
    image = await images[0].decode();
  } catch {
    return answer({ kind: refused ? 'over-memory' : 'unreadable' });
  }
  step = 'while writing the JPEG';
  const pixels = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  const info = await sharp(pixels, { raw: { width: image.width, height: image.height, channels: 4 } })
    .resize({ width: job.longEdge, height: job.longEdge, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .jpeg({ quality: job.quality })
    .toFile(job.target);
  answer({ kind: 'jpeg', width: info.width, height: info.height, size: info.size });
})().catch(error => {
  // By its code, never its message: that can carry the photo's path.
  const code = error && typeof error.code === 'string' ? error.code : 'no error code';
  answer({ kind: 'failed', reason: step + ' (' + code + ')' });
});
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
  const started = Date.now();
  return new Promise<HeicConverted>(resolve => {
    // Only the job: the child needs none of this process's settings or secrets.
    const env = {
      HEIC_JOB: JSON.stringify({
        ...job,
        memoryCeiling: DECODER_MEMORY_BYTES,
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
    let timedOut = false;
    let peakKb: number | null = null;
    const sample = () => {
      peakKb = peakMemoryKbOf(child.pid) ?? peakKb;
    };
    const sampler = setInterval(sample, SAMPLE_EVERY_MS);
    child.once('spawn', sample);
    const settle = (result: HeicConverted) => {
      settled = true;
      clearTimeout(timer);
      clearInterval(sampler);
      resolve(result);
    };
    // Never the file's name or content: what happened, how long it took, the memory it used.
    const warn = (what: string, peak: number | null | undefined) => {
      const memory =
        peak == null ? 'peak memory not measured' : `peak memory ${Math.round(peak / 1024)} MB`;
      logger.warn(`HEIC photo ${what} after ${Date.now() - started} ms, ${memory}`);
    };
    const fail = (reason: string, peak = peakKb) => {
      if (settled) return;
      warn(`not converted: ${reason}`, peak);
      settle({ kind: 'failed' });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      sample();
      child.kill('SIGKILL');
    }, CONVERT_TIMEOUT_MS);
    child.once('error', error => fail(`the converter did not start (${error.message})`, null));
    // Answered once the child has gone, so its memory is back before the next photo.
    child.once('close', (code, signal) => {
      if (settled) return;
      const answer = parseAnswer(Buffer.concat(chunks));
      if (answer?.kind === 'failed')
        fail(`the converter failed ${answer.reason}`, answer.peakMemoryKb);
      else if (answer?.kind === 'over-memory') {
        warn(
          `refused: it needed more than the decoder's ${DECODER_MEMORY_BYTES >> 20} MB`,
          answer.peakMemoryKb,
        );
        settle({ kind: 'over-memory' });
      } else if (answer) settle(answer);
      else if (timedOut) fail(`timed out at ${CONVERT_TIMEOUT_MS / 1000} s`);
      else fail(`the converter stopped without an answer (${signal ?? `exit ${code}`})`);
    });
  });
}

/** The child's answer, with the most memory it held and, for a failure of its own, why. */
type Answer = (Exclude<HeicConverted, { kind: 'failed' }> | { kind: 'failed'; reason: string }) & {
  peakMemoryKb?: number;
};

function parseAnswer(bytes: Buffer): Answer | null {
  try {
    return JSON.parse(bytes.toString('utf8')) as Answer;
  } catch {
    return null;
  }
}

/** The most memory a running process has held, from /proc where there is one. */
export function peakMemoryKbOf(pid: number | undefined): number | null {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const peak = /^VmHWM:\s+(\d+) kB/m.exec(status);
    return peak ? Number(peak[1]) : null;
  } catch {
    return null;
  }
}
