import * as fs from 'node:fs';

vi.mock('webdav', () => ({
  createClient: vi.fn(),
}));

import { OpenProtocolIntegrationsService } from '../../../../src/modules/open-protocol-integrations/open-protocol-integrations.service';
import { IntegrationProvider, IntegrationStatus } from '../../../../src/entities';

describe('OpenProtocolIntegrationsService', () => {
  const originalEnv = process.env;
  const integrationRepository = {
    findOne: vi.fn().mockResolvedValue(null),
  };

  const createService = () =>
    new OpenProtocolIntegrationsService(
      integrationRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

  beforeEach(() => {
    process.env = { ...originalEnv };
    integrationRepository.findOne.mockResolvedValue(null);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('sync audit', () => {
    const auditService = { createEvent: vi.fn().mockResolvedValue(undefined) };
    const serviceWithAudit = () =>
      new OpenProtocolIntegrationsService(
        integrationRepository as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        auditService as never,
      );
    const auditSync = (service: OpenProtocolIntegrationsService) =>
      (service as any).auditProtocolSync(
        { id: 'user-1' },
        'workspace-1',
        IntegrationProvider.WEBDAV,
        3,
      );

    beforeEach(() => {

      auditService.createEvent.mockClear();

    });

    it('records the sync against the integration row', async () => {
      // audit_events.entity_id is NOT NULL: an event without it never got written.
      integrationRepository.findOne.mockResolvedValue({ id: 'integration-1' });

      await auditSync(serviceWithAudit());

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ entityId: 'integration-1', meta: { provider: 'webdav', uploaded: 3 } }),
      );
    });

    it('records nothing for storage configured only from the environment', async () => {
      await auditSync(serviceWithAudit());

      expect(auditService.createEvent).not.toHaveBeenCalled();
    });
  });

  it('reports S3-compatible storage as connected when endpoint and bucket are configured', async () => {
    process.env.S3_ENDPOINT = 'http://localhost:9000';
    process.env.S3_BUCKET = 'seneca';
    process.env.S3_ACCESS_KEY_ID = 'access-key';
    process.env.S3_SECRET_ACCESS_KEY = 'secret-key';

    const status = await createService().s3Status('workspace-1');

    expect(status.connected).toBe(true);
    expect(status.status).toBe(IntegrationStatus.CONNECTED);
    expect(status.settings).toMatchObject({
      endpoint: 'http://localhost:9000',
      bucket: 'seneca',
      accessKeyConfigured: true,
      secretKeyConfigured: true,
    });
    expect(status.settings).not.toHaveProperty('secretAccessKey');
  });

  it('reports WebDAV storage without exposing credentials', async () => {
    process.env.WEBDAV_URL = 'https://nextcloud.example.com/remote.php/dav/files/seneca';
    process.env.WEBDAV_USERNAME = 'user';
    process.env.WEBDAV_PASSWORD = 'password';

    const status = await createService().webdavStatus('workspace-1');

    expect(status.connected).toBe(true);
    expect(status.settings).toMatchObject({
      url: 'https://nextcloud.example.com/remote.php/dav/files/seneca',
      usernameConfigured: true,
      passwordConfigured: true,
    });
    expect(status.settings).not.toHaveProperty('password');
  });

  it('reports IMAP inbox as disconnected until host and username are configured', async () => {
    delete process.env.IMAP_HOST;
    process.env.IMAP_USER = 'receipts@example.com';

    const status = await createService().imapStatus('workspace-1');

    expect(status.connected).toBe(false);
    expect(status.status).toBe(IntegrationStatus.DISCONNECTED);
    expect(status.settings).toMatchObject({
      host: null,
      usernameConfigured: false,
    });
  });

  it('reads the integration of the workspace it is given', async () => {
    await createService().s3Status('ws-open');

    expect(integrationRepository.findOne).toHaveBeenCalledWith({
      where: { workspaceId: 'ws-open', provider: IntegrationProvider.S3_COMPATIBLE },
      relations: { openProtocolSettings: true },
    });
  });

  it('removes a refused synced file under the name it was given after its bytes were read', async () => {
    const statementsService = { create: vi.fn().mockRejectedValue(new Error('already imported')) };
    const service = new OpenProtocolIntegrationsService(
      integrationRepository as never,
      {} as never,
      {} as never,
      {} as never,
      statementsService as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    // A JPEG synced under a .heic name: read as the JPEG it is and stored as .jpg.
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

    await expect(
      (service as unknown as { importStatementFile: (...args: unknown[]) => Promise<unknown> }).importStatementFile(
        { id: 'member-1' },
        'ws-open',
        { id: 'remote-1', originalName: 'scan.heic', mimeType: 'image/heic', contents: jpeg },
      ),
    ).rejects.toThrow('already imported');

    const stored: string = statementsService.create.mock.calls[0][2].path;
    expect(stored).toMatch(/-scan\.jpg$/);
    expect(fs.existsSync(stored)).toBe(false);
    expect(fs.existsSync(stored.replace(/\.jpg$/, '.heic'))).toBe(false);
  });
});

