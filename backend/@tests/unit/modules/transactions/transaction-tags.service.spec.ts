import { TransactionTagsService } from '@/modules/transactions/services/transaction-tags.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { In, IsNull } from 'typeorm';

const tag = (id: string, ownerMemberId: string | null = null) => ({
  id,
  name: id,
  color: null,
  description: null,
  tagDate: null,
  workspaceId: 'ws-1',
  ownerMemberId,
});
const view = (id: string, isPrivate = false) => ({
  id,
  name: id,
  color: null,
  description: null,
  tagDate: null,
  isPrivate,
  kind: 'tag',
  icon: null,
});

describe('TransactionTagsService', () => {
  const tagRepo = { find: vi.fn().mockResolvedValue([]) };
  const transactionRepo = {
    findOne: vi.fn().mockResolvedValue(null),
    save: vi.fn(async (entity: unknown) => entity),
    manager: { getRepository: vi.fn(() => tagRepo) },
  } as any;
  let service: TransactionTagsService;

  beforeEach(() => {
    vi.clearAllMocks();
    tagRepo.find.mockResolvedValue([]);
    transactionRepo.save.mockImplementation(async (entity: unknown) => entity);
    service = new TransactionTagsService(transactionRepo);
  });

  it('refuses a transaction from another workspace', async () => {
    transactionRepo.findOne.mockResolvedValue(null);

    await expect(service.setTags('tx-1', 'ws-1', [], null)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(transactionRepo.save).not.toHaveBeenCalled();
  });

  it('refuses tag ids it cannot see: another workspace’s, or another member’s private one', async () => {
    transactionRepo.findOne.mockResolvedValue({ id: 'tx-1', workspaceId: 'ws-1', tags: [] });
    // Only one of the two requested tags is visible to member-1 inside this workspace.
    tagRepo.find.mockResolvedValue([tag('tag-mine')]);

    await expect(
      service.setTags('tx-1', 'ws-1', ['tag-mine', 'tag-hidden'], 'member-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transactionRepo.save).not.toHaveBeenCalled();
    const id = In(['tag-mine', 'tag-hidden']);
    expect(tagRepo.find).toHaveBeenCalledWith({
      where: [
        { id, workspaceId: 'ws-1', ownerMemberId: IsNull() },
        { id, workspaceId: 'ws-1', ownerMemberId: 'member-1' },
      ],
      order: { name: 'ASC' },
    });
  });

  it('replaces the tag set and de-duplicates the requested ids', async () => {
    const transaction = { id: 'tx-1', workspaceId: 'ws-1', tags: [tag('old-tag')] };
    transactionRepo.findOne.mockResolvedValue(transaction);
    tagRepo.find.mockResolvedValue([tag('tag-a')]);

    const result = await service.setTags('tx-1', 'ws-1', ['tag-a', 'tag-a'], null);

    expect(result).toEqual([view('tag-a')]);
    expect(transaction.tags).toEqual([tag('tag-a')]);
  });

  it('keeps another member’s private tag when a set is replaced', async () => {
    const theirs = tag('their-habit', 'member-2');
    const transaction = { id: 'tx-1', workspaceId: 'ws-1', tags: [tag('old-tag'), theirs] };
    transactionRepo.findOne.mockResolvedValue(transaction);

    const result = await service.setTags('tx-1', 'ws-1', [], 'member-1');

    expect(result).toEqual([]);
    expect(transaction.tags).toEqual([theirs]);
    expect(tagRepo.find).not.toHaveBeenCalled();
    expect(transactionRepo.save).toHaveBeenCalled();
  });

  it('shows the viewer’s own private tags and hides another member’s', async () => {
    transactionRepo.findOne.mockResolvedValue({
      id: 'tx-1',
      workspaceId: 'ws-1',
      isPrivate: false,
      ownerMemberId: null,
      tags: [tag('shared'), tag('mine', 'member-1'), tag('theirs', 'member-2')],
    });

    await expect(service.getTags('tx-1', 'ws-1', 'member-1')).resolves.toEqual([
      view('shared'),
      view('mine', true),
    ]);
  });

  it('shows no tags at all on another member’s private row', async () => {
    transactionRepo.findOne.mockResolvedValue({
      id: 'tx-1',
      workspaceId: 'ws-1',
      isPrivate: true,
      ownerMemberId: 'member-2',
      tags: [tag('shared')],
    });

    await expect(service.getTags('tx-1', 'ws-1', 'member-1')).resolves.toEqual([]);
  });
});
