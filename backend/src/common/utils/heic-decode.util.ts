import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { Logger } from '@nestjs/common';

/**
 * What turning a HEIC photo into a JPEG gave: the JPEG's size, the photo's size
 * when over the limit, nothing readable in the photo, or a failure of the
 * server's own (the conversion timed out, could not start or was stopped), which
 * says nothing about the photo.
 */
export type HeicConverted =
  | { kind: 'jpeg'; width: number; height: number; size: number; peakMemoryKb: number }
  | { kind: 'too-large'; width: number; height: number }
  | { kind: 'unreadable' }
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
// The decoder's own memory may not grow past this. The 25-megapixel photos
// tried took 210-300 MB of it (8-bit, 4:2:0 to 4:4:4, with or without alpha);
// a file that asks for more is refused, not decoded.
const DECODER_MEMORY_BYTES = 512 * 1024 * 1024;

const logger = new Logger('HeicToJpeg');

// Runs in a child process of its own, one per photo. libheif-js logs decode
// failures with console.log, so the child is silenced and answers on fd 3.
const CHILD_SOURCE = `
const fs = require('node:fs');
console.log = console.error = console.warn = () => {};
const job = JSON.parse(process.env.HEIC_JOB);
// When memory runs out, the kernel kills this process, not the backend: the
// photo then fails as a server failure and the backend stays up. Not every
// system has /proc; the photo is converted all the same.
try {
  fs.writeFileSync('/proc/self/oom_score_adj', '1000');
} catch {}
let ceiling = false;
const grow = WebAssembly.Memory.prototype.grow;
WebAssembly.Memory.prototype.grow = function (pages) {
  if (this.buffer.byteLength + pages * 65536 > job.memoryCeiling) {
    ceiling = true;
    throw new RangeError('memory ceiling');
  }
  return grow.call(this, pages);
};
const answer = result => {
  fs.writeSync(3, JSON.stringify({ ...result, ceiling, peakMemoryKb: process.resourceUsage().maxRSS }));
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
    const settle = (result: HeicConverted) => {
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    // Never the file's name or content: the reason, how long it took, the memory it used.
    const fail = (reason: string) => {
      if (settled) return;
      const memory = peakKb === null ? '' : `, peak memory ${Math.round(peakKb / 1024)} MB`;
      logger.warn(`HEIC photo not converted: ${reason} after ${Date.now() - started} ms${memory}`);
      settle({ kind: 'failed' });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      peakKb = peakMemoryKbOf(child.pid);
      child.kill('SIGKILL');
    }, CONVERT_TIMEOUT_MS);
    child.once('error', error => fail(`the converter did not start (${error.message})`));
    // Answered once the child has gone, so its memory is back before the next photo.
    child.once('close', (code, signal) => {
      if (settled) return;
      const answer = parseAnswer(Buffer.concat(chunks));
      if (answer) {
        if (answer.ceiling) {
          logger.warn(
            `HEIC photo refused: it needed more than the decoder's ${DECODER_MEMORY_BYTES >> 20} MB after ${Date.now() - started} ms`,
          );
        }
        settle(answer);
      } else if (timedOut) fail(`timed out at ${CONVERT_TIMEOUT_MS / 1000} s`);
      else fail(`the converter stopped without an answer (${signal ?? `exit ${code}`})`);
    });
  });
}

type Answer = HeicConverted & { ceiling?: boolean };

function parseAnswer(bytes: Buffer): Answer | null {
  try {
    return JSON.parse(bytes.toString('utf8')) as Answer;
  } catch {
    return null;
  }
}

/** The most memory a running process has held, from /proc where there is one. */
function peakMemoryKbOf(pid: number | undefined): number | null {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const peak = /^VmHWM:\s+(\d+) kB/m.exec(status);
    return peak ? Number(peak[1]) : null;
  } catch {
    return null;
  }
}
