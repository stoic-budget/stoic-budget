import fs from 'node:fs';
import path from 'node:path';
import type { Worker } from 'tesseract.js';

/**
 * Where the OCR language data lives: `<lang>.traineddata` files.
 * The Docker image ships all of them at OCR_LANG_PATH; natively it is `tessdata` in the
 * backend's working directory, filled by `npm run ocr:data` (setup-dev does it).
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
  const { createWorker, OEM } = await import('tesseract.js');
  return createWorker(languages, OEM.LSTM_ONLY, { cachePath });
}
