import { ConflictException } from '@nestjs/common';
import { HabitsService } from '@/modules/habits/habits.service';

const taken = { id: 'tag-1', name: 'Coffee', kind: 'tag', ownerMemberId: null };

function build() {
  const repo = {
    find: vi.fn(async () => [taken]),
    findOne: vi.fn(async () => ({ id: 'habit-1', name: 'Bar', kind: 'habit' })),
    create: vi.fn((value: unknown) => value),
    save: vi.fn(),
  };
  const none = undefined as never;
  return { service: new HabitsService(repo as never, none, none, none, none), repo };
}

describe('HabitsService tag names', () => {
  it('refuses a new habit named like a tag the member already sees', async () => {
    const { service, repo } = build();

    await expect(
      service.create('ws-1', 'member-1', { name: ' coffee ' } as never),
    ).rejects.toThrow(ConflictException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('refuses renaming a habit to it', async () => {
    const { service, repo } = build();

    await expect(
      service.update('ws-1', 'member-1', 'habit-1', { name: 'COFFEE' } as never),
    ).rejects.toThrow(ConflictException);
    expect(repo.save).not.toHaveBeenCalled();
  });
});
