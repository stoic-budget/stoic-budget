import { open } from 'node:fs/promises';

const startsWith = (head: Buffer, bytes: number[]) =>
  head.subarray(0, bytes.length).equals(Buffer.from(bytes));

/**
 * The extension a receipt's first bytes say it has, for a file sent with no
 * usable name or type: the photos, PDF and XML the receipt upload takes.
 * Null for anything else, which the receipt checks then refuse.
 */
export function receiptExtensionOf(head: Buffer): string | null {
  const text = head.toString('latin1');
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47])) {
    return '.png';
  }
  if (startsWith(head, [0xff, 0xd8, 0xff])) {
    return '.jpg';
  }
  if (text.startsWith('%PDF')) {
    return '.pdf';
  }
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') {
    return '.webp';
  }
  if (text.startsWith('BM')) {
    return '.bmp';
  }
  if (startsWith(head, [0x49, 0x49, 0x2a, 0x00]) || startsWith(head, [0x4d, 0x4d, 0x00, 0x2a])) {
    return '.tif';
  }
  // XML, after a byte-order mark or white space.
  if (/^(\uFEFF|\u00EF\u00BB\u00BF)?\s*</.test(text)) {
    return '.xml';
  }
  return null;
}

/** The first bytes of a base64 file, enough for `receiptExtensionOf`. */
export const base64Head = (base64?: string | null) =>
  Buffer.from((base64 ?? '').slice(0, 64), 'base64');

/** The first bytes of a file on disk. */
export async function fileHead(path: string): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const head = Buffer.alloc(48);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}
