import { Worker } from 'node:worker_threads';
import { Semaphore } from './semaphore.util';

/** What decoding a HEIC photo gave: its RGBA pixels, its size when over the limit, or nothing readable. */
export type HeicDecoded =
  | { kind: 'image'; width: number; height: number; data: Uint8Array }
  | { kind: 'too-large'; width: number; height: number }
  | { kind: 'unreadable' };

// A stuck decode would hold the only slot below; no photo takes this long.
const DECODE_TIMEOUT_MS = 60_000;

// Runs inside the worker. libheif-js logs decode failures with console.log, so
// the worker is silenced: a damaged photo is answered, not printed.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
console.log = console.error = console.warn = () => {};
const decode = require(workerData.decoder);
(async () => {
  const images = await decode.all({ buffer: workerData.buffer });
  try {
    const { width, height } = images[0];
    if (width * height > workerData.maxPixels) {
      parentPort.postMessage({ kind: 'too-large', width, height });
      return;
    }
    const image = await images[0].decode();
    const data = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
    parentPort.postMessage({ kind: 'image', width: image.width, height: image.height, data }, [data.buffer]);
  } finally {
    images.dispose();
  }
})().catch(() => parentPort.postMessage({ kind: 'unreadable' }));
`;

// One photo at a time: decoding holds the whole picture as RGBA (about 100 MB
// at 24 megapixels) plus the decoder's own buffers, on a server that may have 1 GB.
const decodeSlot = new Semaphore(1);

/**
 * Decodes a HEIC/HEIF photo in a worker thread that is ended afterwards: the
 * decoder is WebAssembly, whose memory only grows, so a worker hands it back
 * to the system. The size is read from the header before any pixel is decoded.
 */
export function decodeHeic(buffer: Buffer, maxPixels: number): Promise<HeicDecoded> {
  return decodeSlot.use(
    () =>
      new Promise<HeicDecoded>(resolve => {
        const worker = new Worker(WORKER_SOURCE, {
          eval: true,
          workerData: { buffer, maxPixels, decoder: require.resolve('heic-decode') },
        });
        let settled = false;
        const settle = (result: HeicDecoded) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(result);
          void worker.terminate();
        };
        const timer = setTimeout(() => settle({ kind: 'unreadable' }), DECODE_TIMEOUT_MS);
        worker.once('message', (result: HeicDecoded) => settle(result));
        worker.once('error', () => settle({ kind: 'unreadable' }));
        worker.once('exit', () => settle({ kind: 'unreadable' }));
      }),
  );
}
