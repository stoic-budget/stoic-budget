import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';

/** The XML as an uploaded file, where receipts keep theirs. */
export async function storeXml(
  xml: string,
  providerDocumentId: string,
): Promise<Express.Multer.File> {
  const directory = path.join(
    process.env.UPLOADS_DIR || path.join(process.cwd(), 'uploads'),
    'peppol',
  );
  await mkdir(directory, { recursive: true });
  const filename = `${randomUUID()}.xml`;
  const target = path.join(directory, filename);
  const buffer = Buffer.from(xml, 'utf8');
  await writeFile(target, buffer);
  return {
    fieldname: 'file',
    originalname: `peppol-${providerDocumentId}.xml`,
    encoding: '7bit',
    mimetype: 'application/xml',
    size: buffer.length,
    destination: directory,
    filename,
    path: target,
    buffer,
  } as Express.Multer.File;
}

/**
 * Takes the entries one by one, so one that always fails does not hold back
 * those behind it. Answers how many came in and what first went wrong.
 */
export async function takeEach<T>(
  entries: readonly T[],
  takeIn: (entry: T) => Promise<boolean>,
): Promise<{ imported: number; failure: Error | null }> {
  let imported = 0;
  let failure: Error | null = null;
  for (const entry of entries) {
    try {
      if (await takeIn(entry)) imported += 1;
    } catch (error) {
      failure ??= error as Error;
    }
  }
  return { imported, failure };
}
