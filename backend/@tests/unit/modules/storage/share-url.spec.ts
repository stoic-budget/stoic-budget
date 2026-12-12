import { StorageSharingController } from '../../../../src/modules/storage/storage-sharing.controller';

describe('the address of a new shared link', () => {
  const create = async () => {
    const service = { createSharedLink: vi.fn(async () => ({ token: 'token-1' })) };
    const controller = new StorageSharingController(service as never);
    const result = await controller.createSharedLink(
      { id: 'statement-1' } as never,
      { id: 'user-1' } as never,
      {} as never,
    );
    return result.shareUrl;
  };

  afterEach(() => vi.unstubAllEnvs());

  it('is a plain path, not "undefined/…", when no public address is configured', async () => {
    vi.stubEnv('APP_URL', '');
    vi.stubEnv('FRONTEND_URL', undefined);

    expect(await create()).toBe('/shared/token-1');
  });

  it('starts with the first configured address', async () => {
    vi.stubEnv('APP_URL', '');
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com/,https://other.example.com');

    expect(await create()).toBe('https://app.example.com/shared/token-1');
  });
});
