import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { IsNull } from 'typeorm';
import { Folder } from '@/entities/folder.entity';
import { Tag } from '@/entities/tag.entity';
import { TagsService } from '@/modules/tags/tags.service';

const storedTag = (overrides: Partial<Tag> = {}): Tag =>
  ({
    id: 'tag-1',
    name: 'Trip',
    color: '#ff0000',
    description: null,
    tagDate: null,
    userId: null,
    ownerMemberId: null,
    workspaceId: 'ws-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }) as Tag;

function build(existing: Tag[] = []) {
  const folderRepo = { update: vi.fn().mockResolvedValue(undefined) };
  const txTagRepo = { delete: vi.fn().mockResolvedValue(undefined) };
  const manager = {
    getRepository: vi.fn((entity: unknown) => (entity === Folder ? folderRepo : txTagRepo)),
  };
  const repo = {
    find: vi.fn().mockResolvedValue(existing),
    findOne: vi.fn(),
    create: vi.fn((value: Partial<Tag>) => value as Tag),
    save: vi.fn(async (value: Tag) => ({ id: 'tag-new', ...value })),
    query: vi.fn(),
    manager: {
      transaction: vi.fn(async (work: (m: typeof manager) => Promise<void>) => work(manager)),
    },
  };
  return { service: new TagsService(repo as never), repo, folderRepo, txTagRepo };
}

describe('TagsService', () => {
  it('lists the workspace tags by name without workspace bookkeeping', async () => {
    const { service, repo } = build();
    repo.find.mockResolvedValue([storedTag({ description: 'Summer', tagDate: '2026-07-01' })]);

    await expect(service.list('ws-1', null)).resolves.toEqual([
      {
        id: 'tag-1',
        name: 'Trip',
        color: '#ff0000',
        description: 'Summer',
        tagDate: '2026-07-01',
        isPrivate: false,
        kind: 'tag',
        icon: null,
      },
    ]);
    // Nobody in particular: the shared tags only.
    expect(repo.find).toHaveBeenCalledWith({
      where: [{ workspaceId: 'ws-1', ownerMemberId: IsNull() }],
      order: { name: 'ASC' },
    });
  });

  it('lists a member the shared tags and their own private ones, marked private', async () => {
    const { service, repo } = build();
    repo.find.mockResolvedValue([storedTag({ id: 'tag-mine', ownerMemberId: 'member-1' })]);

    const [tag] = await service.list('ws-1', 'member-1');

    expect(tag.isPrivate).toBe(true);
    expect(repo.find).toHaveBeenCalledWith({
      where: [
        { workspaceId: 'ws-1', ownerMemberId: IsNull() },
        { workspaceId: 'ws-1', ownerMemberId: 'member-1' },
      ],
      order: { name: 'ASC' },
    });
  });

  it('adds statement, receipt and transaction usage per tag, zero when unused', async () => {
    const { service, repo } = build();
    repo.find.mockResolvedValue([storedTag(), storedTag({ id: 'tag-2', name: 'Work' })]);
    repo.query.mockResolvedValue([{ tagId: 'tag-1', count: '7' }]);

    const list = await service.listWithUsage('ws-1', null);

    expect(list.map(tag => [tag.id, tag.usageCount])).toEqual([
      ['tag-1', 7],
      ['tag-2', 0],
    ]);
    const [sql, params] = repo.query.mock.calls[0];
    expect(sql).toContain('statement_tags');
    expect(sql).toContain('receipt_tags');
    expect(sql).toContain('transaction_tags');
    expect(params).toEqual(['ws-1', null]);
  });

  it("counts no use on another member's private row, as the tag page does (#1956)", async () => {
    const { service, repo } = build();
    repo.find.mockResolvedValue([storedTag()]);
    repo.query.mockResolvedValue([]);

    await service.listWithUsage('ws-1', 'member-2');

    const [sql, params] = repo.query.mock.calls[0];
    const compact = (sql as string).replace(/\s+/g, ' ');
    expect(compact).toContain(
      'FROM transaction_tags tt JOIN transactions t ON t.id = tt.transaction_id',
    );
    expect(compact).toContain('(t.is_private = false OR t.owner_member_id = $2)');
    expect(params).toEqual(['ws-1', 'member-2']);
  });

  it('counts no use on a statement in the trash, nor on its rows (#1950)', async () => {
    const { service, repo } = build();
    repo.find.mockResolvedValue([storedTag()]);
    repo.query.mockResolvedValue([]);

    await service.listWithUsage('ws-1', null);

    const [sql] = repo.query.mock.calls[0];
    const compact = (sql as string).replace(/\s+/g, ' ');
    expect(compact).toContain(
      'FROM statement_tags st JOIN statements s ON s.id = st.statement_id AND s.deleted_at IS NULL',
    );
    expect(compact).toContain('(t.statement_id IS NULL OR ts.deleted_at IS NULL)');
  });

  it('creates a tag in the workspace with a trimmed name and description', async () => {
    const { service, repo } = build();

    const view = await service.create(
      { name: '  Trip  ', description: '  Lisbon  ', tagDate: '2026-07-01' } as never,
      'ws-1',
      'member-1',
    );

    expect(repo.create).toHaveBeenCalledWith({
      name: 'Trip',
      color: null,
      description: 'Lisbon',
      tagDate: '2026-07-01',
      ownerMemberId: null,
      workspaceId: 'ws-1',
    });
    expect(view).toEqual({
      id: 'tag-new',
      name: 'Trip',
      color: null,
      description: 'Lisbon',
      tagDate: '2026-07-01',
      isPrivate: false,
      kind: 'tag',
      icon: null,
    });
    expect(view).not.toHaveProperty('workspaceId');
    expect(view).not.toHaveProperty('ownerMemberId');
  });

  it('makes a private tag its author’s', async () => {
    const { service, repo } = build();

    const view = await service.create({ name: 'Smoking', isPrivate: true } as never, 'ws-1', 'member-1');

    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ ownerMemberId: 'member-1' }));
    expect(view.isPrivate).toBe(true);
  });

  it('refuses a private tag without a member to own it', async () => {
    const { service, repo } = build();
    await expect(
      service.create({ name: 'Smoking', isPrivate: true } as never, 'ws-1', null),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('treats another member’s private tag as missing: no update, no delete', async () => {
    const { service, repo } = build();
    repo.findOne.mockResolvedValue(storedTag({ ownerMemberId: 'member-2' }));

    await expect(
      service.update('tag-1', { name: 'X' } as never, 'ws-1', 'member-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('tag-1', 'ws-1', 'member-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.manager.transaction).not.toHaveBeenCalled();
  });

  it('refuses a blank name', async () => {
    const { service, repo } = build();
    await expect(service.create({ name: '   ' } as never, 'ws-1', null)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('stores a whitespace-only description as none', async () => {
    const { service, repo } = build();
    await service.create({ name: 'Trip', description: '   ' } as never, 'ws-1', null);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ description: null }));
  });

  it('updates only the fields sent; null clears the optional ones but never the name', async () => {
    const { service, repo } = build();
    repo.findOne.mockResolvedValue(
      storedTag({ description: 'Old', tagDate: '2026-01-01', color: '#000000' }),
    );

    const view = await service.update(
      'tag-1',
      { name: null, description: null, tagDate: '2026-02-02' } as never,
      'ws-1',
      null,
    );

    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'tag-1', workspaceId: 'ws-1' } });
    expect(view).toEqual(
      expect.objectContaining({
        name: 'Trip',
        color: '#000000',
        description: null,
        tagDate: '2026-02-02',
      }),
    );
  });

  it('cannot update or delete a tag of another workspace', async () => {
    const { service, repo } = build();
    repo.findOne.mockResolvedValue(null);

    await expect(
      service.update('tag-1', { name: 'X' } as never, 'ws-2', null),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('tag-1', 'ws-2', null)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.manager.transaction).not.toHaveBeenCalled();
  });

  it('deletes the tag and unfiles folders under it, inside the workspace, in one transaction', async () => {
    const { service, repo, folderRepo, txTagRepo } = build();
    repo.findOne.mockResolvedValue(storedTag());

    await service.remove('tag-1', 'ws-1', null);

    expect(repo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(folderRepo.update).toHaveBeenCalledWith(
      { tagId: 'tag-1', workspaceId: 'ws-1' },
      { tagId: null },
    );
    expect(txTagRepo.delete).toHaveBeenCalledWith({ id: 'tag-1', workspaceId: 'ws-1' });
  });

  it('refuses a second tag of the same name, whatever its case and spacing', async () => {
    const { service, repo } = build([storedTag({ name: 'Trip' })]);

    await expect(service.create({ name: ' trip ' } as never, 'ws-1', 'member-1')).rejects.toThrow(
      ConflictException,
    );
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('compares only with the tags the viewer sees, so another member’s stay unknown', async () => {
    const { service, repo } = build();

    await service.create({ name: 'Trip' } as never, 'ws-1', 'member-1');

    expect(repo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: [
          { workspaceId: 'ws-1', ownerMemberId: IsNull() },
          { workspaceId: 'ws-1', ownerMemberId: 'member-1' },
        ],
      }),
    );
    expect(repo.save).toHaveBeenCalled();
  });

  it('refuses a rename to another tag’s name', async () => {
    const { service, repo } = build([storedTag(), storedTag({ id: 'tag-2', name: 'Work' })]);
    repo.findOne.mockResolvedValue(storedTag({ id: 'tag-2', name: 'Work' }));

    await expect(
      service.update('tag-2', { name: 'TRIP' } as never, 'ws-1', null),
    ).rejects.toThrow(ConflictException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('still edits a tag that already shares its name, and lets it change its own case', async () => {
    const { service, repo } = build([storedTag(), storedTag({ id: 'tag-2' })]);
    repo.findOne.mockImplementation(async () => storedTag({ id: 'tag-2' }));

    await service.update('tag-2', { name: 'Trip', color: '#000000' } as never, 'ws-1', null);
    await service.update('tag-2', { name: 'TRIP' } as never, 'ws-1', null);

    expect(repo.save).toHaveBeenCalledTimes(2);
  });
});
