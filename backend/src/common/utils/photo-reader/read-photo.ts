import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import { peakMemoryKbOf } from '../heic-decode.util';
import { onePhotoAtATime } from '../one-photo-at-a-time.util';
import { MODEL_FILES } from './models';
import type { PhotoAnswer, PhotoJob, PhotoResult } from './photo-job';

/**
 * What reading one photo gave: its lines of text with their places; a script the models do not
 * know, nothing read surely or a picture format it cannot open; (next to) no text at all; a reader
 * that cannot run on this system; or a read that did not finish (killed, timed out, crashed),
 * which says nothing about the photo.
 */
export type PhotoReading =
  Exclude<PhotoResult, { reason: string }> | { kind: 'unavailable' | 'failed' };

// A stuck read would hold the queue; the slowest receipt measured took 14 s on a busy machine.
const READ_TIMEOUT_MS = 120_000;
// How often the child's peak memory is read while it runs: once it is killed, its figure is gone.
const SAMPLE_EVERY_MS = 250;
// Past two threads a receipt is hardly read any faster.
const MAX_THREADS = 2;

const CHILD = path.join(__dirname, `photo-reader.child${path.extname(__filename)}`);
// The dev server and the tests run the TypeScript source, the build runs its JavaScript.
const NODE_ARGS = CHILD.endsWith('.ts') ? ['-r', 'ts-node/register/transpile-only'] : [];

const logger = new Logger('PhotoReader');

/**
 * Where the models live. The backend image ships them at RECEIPT_OCR_MODELS_PATH; on the host it
 * is `ocr-models` in the backend's working directory (`npm run ocr:models` fills it).
 */
export function photoModelsDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(env.RECEIPT_OCR_MODELS_PATH?.trim() || 'ocr-models');
}

let warned = false;
let warnedUnavailable = false;

/** Whether the models are there. Without them receipts are read by Tesseract, said once in the log. */
export function photoReaderReady(): boolean {
  const dir = photoModelsDir();
  const ready = MODEL_FILES.every(file => existsSync(path.join(dir, file)));
  if (!(ready || warned)) {
    warned = true;
    logger.warn(
      `The models that read receipt photos are not in ${dir}; reading them with Tesseract, which misses most item lines`,
    );
  }
  return ready;
}

/**
 * Reads the text of one photo in a process of its own, one photo at a time in the whole backend.
 * The process hands all its memory back when it ends, and when memory runs out the kernel stops
 * it, not the backend.
 */
export function readPhoto(image: Buffer): Promise<PhotoReading> {
  return onePhotoAtATime(() => readInChild(image));
}

function readInChild(image: Buffer): Promise<PhotoReading> {
  const started = Date.now();
  const job: PhotoJob = {
    models: photoModelsDir(),
    threads: Math.min(MAX_THREADS, availableParallelism()),
  };
  return new Promise<PhotoReading>(resolve => {
    const child = spawn(process.execPath, [...NODE_ARGS, CHILD], {
      // Only the job: the child needs none of this process's settings or secrets. The official
      // onnxruntime builds send telemetry to Microsoft unless told not to, before they load.
      env: { PHOTO_JOB: JSON.stringify(job), ORT_DISABLE_TELEMETRY: '1' },
      stdio: ['pipe', 'ignore', 'ignore', 'pipe'],
    });
    const chunks: Buffer[] = [];
    child.stdio[3]?.on('data', (chunk: Buffer) => chunks.push(chunk));
    // A child that died before taking the photo says so by its exit.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(image);
    let timedOut = false;
    let peakKb: number | null = null;
    const sample = () => {
      peakKb = peakMemoryKbOf(child.pid) ?? peakKb;
    };
    const sampler = setInterval(sample, SAMPLE_EVERY_MS);
    const timer = setTimeout(() => {
      timedOut = true;
      sample();
      child.kill('SIGKILL');
    }, READ_TIMEOUT_MS);
    // Never the photo's name or text: what happened, how long it took, the memory it used.
    const settle = (reading: PhotoReading, outcome: string, peak = peakKb) => {
      clearTimeout(timer);
      clearInterval(sampler);
      const memory =
        peak === null ? 'peak memory not measured' : `peak memory ${Math.round(peak / 1024)} MB`;
      const message = `Photo ${outcome} after ${Date.now() - started} ms, ${memory}`;
      if (reading.kind === 'failed') {
        logger.warn(message);
      } else {
        logger.debug(message);
      }
      resolve(reading);
    };
    child.once('error', error =>
      settle({ kind: 'failed' }, `not read: the reader did not start (${error.message})`, null),
    );
    // Answered once the child has gone, so its memory is back before the next photo.
    child.once('close', (code, signal) => {
      const answer = parseAnswer(Buffer.concat(chunks));
      if (answer?.kind === 'unavailable') {
        if (!warnedUnavailable) {
          warnedUnavailable = true;
          logger.warn(
            `The reader of receipt photos does not run on this system, it failed ${answer.reason}; reading them with Tesseract, which misses most item lines`,
          );
        }
        settle({ kind: 'unavailable' }, 'left to Tesseract', answer.peakMemoryKb);
      } else if (answer?.kind === 'failed') {
        const outcome = `not read: the reader failed ${answer.reason}`;
        settle({ kind: 'failed' }, outcome, answer.peakMemoryKb);
      } else if (answer) {
        const { peakMemoryKb, ...reading } = answer;
        settle(reading, answer.kind, peakMemoryKb);
      } else {
        const how = timedOut
          ? `timed out at ${READ_TIMEOUT_MS / 1000} s`
          : `the reader stopped without an answer (${signal ?? `exit ${code}`})`;
        settle({ kind: 'failed' }, `not read: ${how}`);
      }
    });
  });
}

function parseAnswer(bytes: Buffer): PhotoAnswer | null {
  try {
    return JSON.parse(bytes.toString('utf8')) as PhotoAnswer;
  } catch {
    return null;
  }
}
