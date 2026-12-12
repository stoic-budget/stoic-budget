import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { OpenProtocolIntegrationsService } from '../../../../src/modules/open-protocol-integrations/open-protocol-integrations.service';

const send = vi.hoisted(() => vi.fn());
vi.mock('@aws-sdk/client-s3', () => {
  class Command {
    constructor(readonly input: Record<string, unknown>) {}
  }
  return {
    S3Client: class {
      send = send;
    },
    PutObjectCommand: class extends Command {},
    ListObjectsV2Command: class extends Command {},
    GetObjectCommand: class extends Command {},
    HeadBucketCommand: class extends Command {},
  };
});

const statements = ['aaaaaaaa-1111', 'bbbbbbbb-2222'].map(id => ({
  id,
  fileName: 'statement.pdf',
  fileSize: 3,
}));

const queryBuilder = {
  where: () => queryBuilder,
  andWhere: () => queryBuilder,
  orderBy: () => queryBuilder,
  getMany: async () => statements,
};

const service = () =>
  new OpenProtocolIntegrationsService(
    { findOne: vi.fn(async () => null) } as never,
    {} as never,
    { createQueryBuilder: () => queryBuilder } as never,
    {} as never,
    {} as never,
    {
      getStatementFileStream: async (statement: { fileName: string }) => ({
        fileName: statement.fileName,
        mimeType: 'application/pdf',
        stream: Readable.from([Buffer.from('abc')]),
      }),
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

const user = { id: 'user-1' } as never;

describe('statement copies on S3 and WebDAV', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = {
      ...env,
      S3_ENDPOINT: 'https://s3.example.com',
      S3_BUCKET: 'books',
      S3_PREFIX: 'copies',
    };
    delete process.env.S3_LIST_LIMIT;
    send.mockReset();
  });
  afterAll(() => {
    process.env = env;
  });

  const puts = () =>
    send.mock.calls.filter(([command]) => command instanceof PutObjectCommand).map(c => c[0].input.Key);

  it('keeps two statements with one file name apart, and sends a held one once', async () => {
    const stored: Array<{ Key: string; Size: number }> = [];
    send.mockImplementation(async command => {
      if (command instanceof ListObjectsV2Command) return { Contents: [...stored] };
      stored.push({ Key: command.input.Key, Size: 3 });
      return {};
    });

    await service().syncS3(user, 'ws-1');
    expect(new Set(puts()).size).toBe(2);

    send.mockClear();
    await expect(service().syncS3(user, 'ws-1')).resolves.toMatchObject({ uploaded: 0 });
    expect(puts()).toEqual([]);
  });

  it('writes both to WebDAV and nothing the second time', async () => {
    const stored: Array<{ filename: string }> = [];
    const putFileContents = vi.fn(async (name: string) => {
      stored.push({ filename: `/${name}` });
      return true;
    });
    const target = service();
    // The real client is behind a dynamic import Vitest cannot run.
    vi.spyOn(target as never, 'createWebdavClient').mockResolvedValue({
      client: { getDirectoryContents: async () => [...stored], putFileContents },
      config: { rootPath: '/copies' },
    } as never);

    await expect(target.syncWebdav(user, 'ws-1')).resolves.toMatchObject({ uploaded: 2 });
    expect(new Set(putFileContents.mock.calls.map(call => call[0])).size).toBe(2);
    await expect(target.syncWebdav(user, 'ws-1')).resolves.toMatchObject({ uploaded: 0 });
  });

  it('lists past the first page of a bucket', async () => {
    send.mockImplementation(async command =>
      command.input.ContinuationToken
        ? { Contents: [{ Key: 'copies/b.pdf' }] }
        : { Contents: [{ Key: 'copies/a.pdf' }], IsTruncated: true, NextContinuationToken: 'next' },
    );

    const { files } = await service().listS3Files('ws-1');

    expect(files.map(file => file.name)).toEqual(['a.pdf', 'b.pdf']);
  });
});

describe('importing a file that is refused', () => {
  it('leaves nothing in the uploads folder', async () => {
    const uploads = await mkdtemp(join(tmpdir(), 'uploads-'));
    process.env.UPLOADS_DIR = uploads;
    const target = new OpenProtocolIntegrationsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { create: vi.fn(async () => Promise.reject(new Error('already imported'))) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const importFile = (mimeType: string, originalName: string) =>
      (target as any).importStatementFile(user, 'ws-1', {
        id: originalName,
        originalName,
        mimeType,
        contents: Buffer.from('date,amount\n2026-01-02,3'),
      });

    await expect(importFile('text/csv', 'a.csv')).rejects.toThrow('already imported');
    await expect(importFile('application/x-msdownload', 'a.exe')).rejects.toThrow();

    expect(await readdir(uploads)).toEqual([]);
    await rm(uploads, { recursive: true });
    delete process.env.UPLOADS_DIR;
  });
});
