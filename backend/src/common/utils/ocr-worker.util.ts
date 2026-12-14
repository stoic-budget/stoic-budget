import fs from 'node:fs';
import path from 'node:path';
import { Logger } from '@nestjs/common';
import type { Worker } from 'tesseract.js';

const logger = new Logger('OcrWorker');

/**
 * Where the OCR language data lives: `<lang>.traineddata` files.
 * The Docker images ship all of them at OCR_LANG_PATH; on the host it is `tessdata` in the
 * backend's working directory (English and Hebrew are in git, `npm run ocr:data` adds the rest).
 */
export function ocrLangDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(env.OCR_LANG_PATH?.trim() || 'tessdata');
}

/**
 * A tesseract.js worker that reads the language data from {@link ocrLangDir}.
 * tesseract.js reads that folder before anything else; only a language missing there is
 * downloaded from cdn.jsdelivr.net (and saved there, so it happens once).
 */
export async function createOcrWorker(languages: string): Promise<Worker> {
  const cachePath = ocrLangDir();
  // A missing folder would make tesseract.js download the data again on every run.
  await fs.promises.mkdir(cachePath, { recursive: true }).catch(() => undefined);
  const missing = languages
    .split('+')
    .filter(lang => !fs.existsSync(path.join(cachePath, `${lang}.traineddata`)));
  if (missing.length > 0) {
    logger.warn(
      `OCR data for ${missing.join(', ')} is not in ${cachePath}; downloading it from cdn.jsdelivr.net (npm run ocr:data fetches every language ahead)`,
    );
  }
  const { createWorker, OEM } = await import('tesseract.js');
  // Without a handler tesseract.js throws a failed language load (no internet) out of its
  // message listener, which ends the process; with one, its createWorker never settles. So the
  // handler rejects this promise instead. Later failures (a recognize) reject their own call.
  return new Promise<Worker>((resolve, reject) => {
    createWorker(languages, OEM.LSTM_ONLY, {
      cachePath,
      errorHandler: (error: unknown) => {
        logger.warn(`OCR worker: ${String(error)}`);
        reject(new Error(`OCR could not load ${languages}: ${String(error)}`));
      },
    }).then(resolve, reject);
  });
}
