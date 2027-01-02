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
 * A tesseract.js worker that reads the language data from {@link ocrLangDir} and never from the
 * internet. A requested language whose file is not there is left out with a warning, and when
 * none is there it reads English, so a missing file costs accuracy instead of a download.
 */
export async function createOcrWorker(languages: string): Promise<Worker> {
  const langPath = ocrLangDir();
  const requested = languages.split('+');
  const present = requested.filter(lang =>
    fs.existsSync(path.join(langPath, `${lang}.traineddata`)),
  );
  const missing = requested.filter(lang => !present.includes(lang));
  const loading = present.length > 0 ? present.join('+') : 'eng';
  if (present.length === 0 && !fs.existsSync(path.join(langPath, 'eng.traineddata'))) {
    // Checked here because a worker that fails to load is never handed back, so it cannot be ended.
    const wanted = [...new Set([...requested, 'eng'])].join(', ');
    throw new Error(`OCR has no language data: ${wanted} not in ${langPath}`);
  }
  if (missing.length > 0) {
    logger.warn(
      `OCR data for ${missing.join(', ')} is not in ${langPath}; reading ${loading} instead (npm run ocr:data fetches every language)`,
    );
  }
  const { createWorker, OEM } = await import('tesseract.js');
  // Without a handler tesseract.js throws a failed language load out of its message listener,
  // which ends the process; with one, its createWorker never settles. So the handler rejects
  // this promise instead. Later failures (a recognize) reject their own call.
  return new Promise<Worker>((resolve, reject) => {
    createWorker(loading, OEM.LSTM_ONLY, {
      // A local langPath is read from disk; cacheMethod 'none' skips the cache, which would
      // otherwise fall back to the CDN, write files into the working directory and delete
      // them after a failed start. gzip: false because the files are stored unpacked.
      langPath,
      cacheMethod: 'none',
      gzip: false,
      errorHandler: (error: unknown) => {
        logger.warn(`OCR worker: ${String(error)}`);
        reject(new Error(`OCR could not load ${loading}: ${String(error)}`));
      },
    }).then(resolve, reject);
  });
}

/**
 * The OCR workers one document is read with: one per language set, made on
 * first use and kept for the next page, so the language data is loaded once
 * per file rather than once per page. `close` ends them all.
 */
export class OcrWorkerPool {
  private readonly workers = new Map<string, Promise<Worker>>();

  readonly workerFor = (languages: string): Promise<Worker> => {
    let worker = this.workers.get(languages);
    if (!worker) {
      worker = createOcrWorker(languages);
      this.workers.set(languages, worker);
    }
    return worker;
  };

  /** Ends every worker but the one for `languages`: the rest of the file needs no other. */
  keepOnly(languages: string): Promise<void> {
    return this.end([...this.workers.keys()].filter(key => key !== languages));
  }

  close(): Promise<void> {
    return this.end([...this.workers.keys()]);
  }

  private async end(keys: string[]): Promise<void> {
    for (const key of keys) {
      const worker = this.workers.get(key);
      this.workers.delete(key);
      try {
        await (await worker)?.terminate();
      } catch {
        // A worker that never started has nothing to end.
      }
    }
  }
}
