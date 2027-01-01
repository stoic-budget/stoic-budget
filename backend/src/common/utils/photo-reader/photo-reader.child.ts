// Reads one photo and ends; `read-photo.ts` starts it. The job is in PHOTO_JOB, the photo comes on
// standard input and the answer goes to file descriptor 3. The only file that loads
// onnxruntime-node: loaded into the backend it would keep its memory there and send telemetry.
import { writeFileSync, writeSync } from 'node:fs';
import { DETECTOR } from './models';
import type { PhotoJob, PhotoResult } from './photo-job';

// Decoded, a photo takes three bytes a pixel. A larger one is read scaled down to this, the
// largest HEIC photo taken; the biggest receipt tried had 16 megapixels.
const MAX_PIXELS = 25_000_000;

const LOADING = 'while loading its tools';
// What sharp says of a format it has no decoder for, a BMP say.
const UNKNOWN_FORMAT = /unsupported image format/;

const job = JSON.parse(process.env.PHOTO_JOB ?? '{}') as PhotoJob;
// When memory runs out, the kernel picks this process first. Not every system has /proc.
try {
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch {}

function answer(result: PhotoResult): never {
  const bytes = Buffer.from(
    JSON.stringify({ ...result, peakMemoryKb: process.resourceUsage().maxRSS }),
  );
  // A long receipt's answer may not fit the pipe at once.
  for (let sent = 0; sent < bytes.length; ) {
    sent += writeSync(3, bytes, sent);
  }
  process.exit(0);
}

async function readStdin(): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

let step = LOADING;

async function main(): Promise<void> {
  const ort = await import('onnxruntime-node');
  const { default: sharp } = await import('sharp');
  const { detect } = await import('./detect');
  const { cropSize } = await import('./image');
  const { Recogniser, trust } = await import('./recognise');
  const { openSession } = await import('./session');
  sharp.cache(false);
  sharp.concurrency(1);
  step = 'while reading the photo';
  const bytes = await readStdin();
  const { width, height } = await sharp(bytes).metadata();
  const side = Math.floor(
    Math.max(width, height) * Math.min(1, Math.sqrt(MAX_PIXELS / (width * height))),
  );
  const { data, info } = await sharp(bytes)
    .autoOrient()
    .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const image = { data, w: info.width, h: info.height };
  step = 'while finding the text';
  const detector = await openSession(ort, `${job.models}/${DETECTOR}/inference.onnx`, job.threads);
  // A mark set at 45 degrees (a stamp, a logo) comes out with no height: there is no line in it.
  const quads = (await detect(ort, detector, image)).filter(q => {
    const { w, h } = cropSize(q);
    return w >= 2 && h >= 2;
  });
  await detector.release();
  step = 'while reading the text';
  const reads = await new Recogniser(ort, job.models, job.threads).read(image, quads);
  const boxes = reads
    .map((read, i) => ({
      q: quads[i].map(point => point.map(v => Math.round(v * 10) / 10)),
      t: read.t,
      c: Math.round(read.c * 1000) / 1000, // not money: a confidence
    }))
    .filter(box => box.t.trim());
  const kind = trust(boxes);
  answer(kind === 'read' ? { kind, height: image.h, boxes } : { kind });
}

main().catch((error: unknown) => {
  const { code, message } = error as { code?: unknown; message?: unknown };
  const why = typeof code === 'string' ? code : String(message).slice(0, 200);
  if (UNKNOWN_FORMAT.test(String(message))) {
    answer({ kind: 'unsupported' });
  }
  answer({ kind: step === LOADING ? 'unavailable' : 'failed', reason: `${step} (${why})` });
});
