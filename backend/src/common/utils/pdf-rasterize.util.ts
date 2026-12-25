import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const RASTERIZE_TIMEOUT_MS = 30_000;
const RASTERIZE_DPI = '150';

/**
 * One page of a PDF (counted from 1) as a PNG, for OCR: Tesseract cannot read
 * a PDF, and feeding it one makes its worker throw outside the promise chain
 * and take the process down. Only that page is rendered, so a long scan never
 * holds more than one page image in memory.
 */
export async function rasterizePdfPage(pdfBuffer: Buffer, page: number): Promise<Buffer> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ocr-pdf-'));
  const prefix = path.join(dir, 'page');
  const pageArg = String(page);

  try {
    await new Promise<void>((resolve, reject) => {
      const proc = spawn('pdftoppm', [
        '-png',
        '-r',
        RASTERIZE_DPI,
        '-f',
        pageArg,
        '-l',
        pageArg,
        '-singlefile',
        '-',
        prefix,
      ]);

      let settled = false;
      const settle = (fn: () => void) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        fn();
      };

      const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        settle(() => reject(new Error(`pdftoppm timed out after ${RASTERIZE_TIMEOUT_MS}ms`)));
      }, RASTERIZE_TIMEOUT_MS);

      proc.on('error', error => settle(() => reject(error)));
      proc.stdin.on('error', error => settle(() => reject(error)));
      proc.on('close', code =>
        settle(() =>
          code === 0 ? resolve() : reject(new Error(`pdftoppm exited with code ${code}`)),
        ),
      );

      proc.stdin.end(pdfBuffer);
    });

    return await fs.promises.readFile(`${prefix}.png`);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}
