import { NotificationsService } from '../../../../src/modules/notifications/notifications.service';

describe('first read of notification preferences', () => {
  it('answers with the row another request created in the meantime', async () => {
    const winner = { id: 'pref-1', userId: 'user-1', channels: { statementUploaded: {} } };
    const repo = {
      findOne: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(winner),
      create: vi.fn(value => value),
      save: vi.fn().mockRejectedValue({ driverError: { code: '23505' } }),
      update: vi.fn(),
    };
    const service = Object.assign(Object.create(NotificationsService.prototype), {
      preferenceRepository: repo,
    }) as NotificationsService;

    await expect(service.getPreferences('user-1')).resolves.toBe(winner);
  });
});
