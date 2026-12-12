import { PasswordResetService } from '../../../../src/modules/auth/password-reset.service';

describe('spent password reset tokens', () => {
  it('are purged on a schedule', () => {
    const method = PasswordResetService.prototype.purgeExpiredTokens;

    expect(Reflect.getMetadata('SCHEDULER_TYPE', method)).toBeDefined();
  });
});
