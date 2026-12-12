import * as path from 'node:path';
import {
  type _Object,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import type { FileStat, WebDAVClient } from 'webdav';
import { buildContentDisposition } from '../../common/utils/http-file.util';
import type { Statement } from '../../entities';

export interface RemoteFile {
  fileName: string;
  mimeType: string;
  stream: NodeJS.ReadableStream;
}

export interface CopySource {
  load: (statement: Statement) => Promise<RemoteFile>;
  skipped: (statement: Statement, error: unknown) => void;
}

/**
 * Where a statement's copy lives. The name alone is shared by every
 * `statement.pdf`, so the statement's id is part of it.
 */
export function remoteKey(prefix: string, statement: Pick<Statement, 'id' | 'fileName'>): string {
  const base = path.posix.basename(statement.fileName);
  const extension = path.posix.extname(base);
  const name = `${base.slice(0, base.length - extension.length)}-${statement.id.slice(0, 8)}${extension}`;
  const folder = prefix.replace(/^\/+|\/+$/g, '');
  return folder ? `${folder}/${name}` : name;
}

/** Every object under the prefix: S3 answers at most 1000 at a time. */
export async function listS3Objects(
  client: S3Client,
  bucket: string,
  prefix: string,
  limit = Number(process.env.S3_LIST_LIMIT ?? 10_000),
): Promise<_Object[]> {
  const objects: _Object[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix || undefined,
        MaxKeys: Math.min(1000, limit - objects.length),
        ContinuationToken: token,
      }),
    );
    objects.push(...(page.Contents ?? []));
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token && objects.length < limit);
  return objects;
}

export async function putS3Copy(
  client: S3Client,
  bucket: string,
  key: string,
  file: RemoteFile,
): Promise<void> {
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: await toBuffer(file.stream),
      ContentType: file.mimeType,
      ContentDisposition: buildContentDisposition('attachment', file.fileName),
    }),
  );
}

/** Uploads the statements the bucket does not hold yet. Returns how many were sent. */
export async function copyToS3(
  client: S3Client,
  { bucket, prefix }: { bucket: string; prefix: string },
  statements: Statement[],
  source: CopySource,
): Promise<number> {
  // Keys that may not list are still allowed to write: then everything is sent.
  const held = await listS3Objects(client, bucket, prefix, Number.MAX_SAFE_INTEGER).catch(() => []);
  const sizes = new Map(held.map(object => [object.Key, object.Size]));
  let uploaded = 0;
  for (const statement of statements) {
    const key = remoteKey(prefix, statement);
    if (sizes.get(key) === statement.fileSize) continue;
    try {
      await putS3Copy(client, bucket, key, await source.load(statement));
      uploaded += 1;
    } catch (error) {
      source.skipped(statement, error);
    }
  }
  return uploaded;
}

/** The same for a WebDAV folder; a file already there is never overwritten. */
export async function copyToWebdav(
  client: WebDAVClient,
  rootPath: string,
  statements: Statement[],
  source: CopySource,
): Promise<number> {
  const listed = await client.getDirectoryContents(rootPath).catch(() => []);
  const entries = (Array.isArray(listed) ? listed : [listed]) as FileStat[];
  const names = new Set(entries.map(entry => path.posix.basename(entry.filename)));
  let uploaded = 0;
  for (const statement of statements) {
    const key = remoteKey(rootPath, statement);
    if (names.has(path.posix.basename(key))) continue;
    try {
      const file = await source.load(statement);
      const written = await client.putFileContents(key, await toBuffer(file.stream), {
        overwrite: false,
      });
      if (written !== false) uploaded += 1;
    } catch (error) {
      source.skipped(statement, error);
    }
  }
  return uploaded;
}

async function toBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
