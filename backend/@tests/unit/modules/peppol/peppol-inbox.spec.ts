import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PeppolService } from '../../../../src/modules/peppol/peppol.service';

describe('Peppol inbox with a document that always fails', () => {
  let uploads: string;
  beforeEach(async () => {
    uploads = await mkdtemp(join(tmpdir(), 'peppol-'));
    vi.stubEnv('UPLOADS_DIR', uploads);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(uploads, { recursive: true });
  });

  const build = (ids: string[]) => {
    const connections = { update: vi.fn() };
    const inbound = { insert: vi.fn(async () => ({})), update: vi.fn(), delete: vi.fn() };
    const recommand = {
      inbox: vi.fn(async () => ids.map(id => ({ id, type: 'invoice' }))),
      document: vi.fn(async (_c: unknown, id: string) => ({ xml: `<Invoice>${id}</Invoice>` })),
      markAsRead: vi.fn(),
    };
    const receipts = {
      createFromScan: vi.fn(async ({ file }: { file: { originalname: string } }) => {
        if (file.originalname.includes('broken')) throw new Error('unreadable invoice');
        return { id: 'receipt-1' };
      }),
    };
    const service = new PeppolService(
      connections as never,
      {} as never,
      inbound as never,
      {} as never,
      recommand as never,
      {} as never,
      receipts as never,
    );
    vi.spyOn(service as never, 'requireConnection').mockResolvedValue({
      connection: { companyId: 'company-1' },
      credentials: {},
    } as never);
    return { service, connections, recommand };
  };

  it('takes in the documents behind it, records the error and keeps no file of the failed one', async () => {
    const { service, connections, recommand } = build(['broken', 'good']);

    await expect(service.poll('ws-1', 'user-1')).resolves.toEqual({ imported: 1 });

    expect(recommand.markAsRead).toHaveBeenCalledWith({}, 'good');
    expect(recommand.markAsRead).not.toHaveBeenCalledWith({}, 'broken');
    expect(connections.update).toHaveBeenCalledWith(
      { workspaceId: 'ws-1' },
      expect.objectContaining({ lastError: 'unreadable invoice' }),
    );
    expect(await readdir(join(uploads, 'peppol'))).toHaveLength(1);
  });

  it('still fails the call when nothing came in', async () => {
    const { service } = build(['broken']);

    await expect(service.poll('ws-1', 'user-1')).rejects.toThrow('unreadable invoice');
  });
});
