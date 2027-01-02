import { readingLocale, readingLocaleIn } from '../../../../src/common/workspaces/reading-locale';
import { WorkspaceMember } from '../../../../src/entities/workspace-member.entity';

describe('reading locale (#1780)', () => {
  const reader = { id: 'user-1', locale: 'fr' };

  it("prefers the workspace's language, then the account's, then English", () => {
    expect(readingLocale('de', reader)).toBe('de');
    expect(readingLocale(null, reader)).toBe('fr');
    expect(readingLocale(null, null)).toBe('en');
  });

  it("looks the membership up in that workspace only, unless the caller has its language", async () => {
    const manager = { findOne: vi.fn(async () => ({ id: 'm-1', locale: 'de' })) };

    expect(await readingLocaleIn(manager as never, reader, 'ws-1')).toBe('de');
    expect(manager.findOne).toHaveBeenCalledWith(WorkspaceMember, {
      where: { workspaceId: 'ws-1', userId: 'user-1' },
      select: { id: true, locale: true },
    });

    manager.findOne.mockClear();
    expect(await readingLocaleIn(manager as never, reader, 'ws-1', null)).toBe('fr');
    expect(await readingLocaleIn(manager as never, reader, null)).toBe('fr');
    expect(manager.findOne).not.toHaveBeenCalled();
  });
});
