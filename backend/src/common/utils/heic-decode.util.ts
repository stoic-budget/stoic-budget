import { Worker } from 'node:worker_threads';

/** What decoding a HEIC photo gave: its RGBA pixels, its size when over the limit, or nothing readable. */
export type HeicDecoded =
  | { kind: 'image'; width: number; height: number; data: Uint8Array }
  | { kind: 'too-large'; width: number; height: number }
  | { kind: 'unreadable' };

// A stuck decode would hold the only HEIC slot; no photo takes this long.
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

/**
 * Decodes a HEIC/HEIF photo in a worker thread that is ended afterwards: the
 * decoder is WebAssembly, whose memory only grows, so a worker hands it back
 * to the system. It answers once the worker has ended, so the caller's slot
 * covers the decoder's memory until it is gone. The caller keeps to one photo
 * at a time (see `jpegFromHeic`).
 */
export function decodeHeic(buffer: Buffer, maxPixels: number): Promise<HeicDecoded> {
  return new Promise<HeicDecoded>(resolve => {
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { buffer, maxPixels, decoder: require.resolve('heic-decode') },
    });
    let settled = false;
    const settle = (result: HeicDecoded) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate().finally(() => resolve(result));
    };
    const timer = setTimeout(() => settle({ kind: 'unreadable' }), DECODE_TIMEOUT_MS);
    worker.once('message', (result: HeicDecoded) => settle(result));
    worker.once('error', () => settle({ kind: 'unreadable' }));
    worker.once('exit', () => settle({ kind: 'unreadable' }));
  });
}
