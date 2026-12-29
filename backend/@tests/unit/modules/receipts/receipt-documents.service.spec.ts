import * as fs from 'node:fs';
import sharp from 'sharp';
import type { Receipt } from '../../../../src/entities';
import { ReceiptDocumentsService } from '../../../../src/modules/receipts/services/receipt-documents.service';

describe('ReceiptDocumentsService', () => {
  const workspaceId = 'ws-123';
  const queryBuilder = {
    where: vi.fn(),
    andWhere: vi.fn(),
    leftJoin: vi.fn(),
    leftJoinAndSelect: vi.fn(),
    orderBy: vi.fn(),
    take: vi.fn(),
    skip: vi.fn(),
    getManyAndCount: vi.fn(),
  };
  const receiptRepository = {
    query: vi.fn(async () => [{ hidden: false }]),
    createQueryBuilder: vi.fn(),
    findOne: vi.fn(),
    // The rows a stored suggestion names, to leave out another member's private one.
    manager: { getRepository: () => ({ find: vi.fn(async () => []) }) },
  };
  const categoryRepository = { find: vi.fn() };
  const cache = { get: vi.fn(), set: vi.fn() };
  let service: ReceiptDocumentsService;

  beforeEach(() => {
    vi.clearAllMocks();
    for (const method of [
      'where',
      'andWhere',
      'leftJoin',
      'leftJoinAndSelect',
      'orderBy',
      'take',
      'skip',
    ] as const) {
      queryBuilder[method].mockReturnValue(queryBuilder);
    }
    queryBuilder.getManyAndCount.mockResolvedValue([[], 0]);
    receiptRepository.createQueryBuilder.mockReturnValue(queryBuilder);
    categoryRepository.find.mockResolvedValue([]);
    cache.get.mockResolvedValue(null);
    service = new ReceiptDocumentsService(
      cache as never,
      receiptRepository as never,
      categoryRepository as never,
      {} as never,
    );
    // The privacy check has its own e2e; no row here is private.
    vi.spyOn(service, 'isReadable').mockResolvedValue(true);
  });

  describe('list', () => {
    it('lists the receipts of the current workspace, not of the user', async () => {
      await service.list(workspaceId, {});

      expect(queryBuilder.where).toHaveBeenCalledWith('receipt.workspaceId = :workspaceId', {
        workspaceId,
      });
    });

    it('filters out failed and amountless receipts by default', async () => {
      await service.list(workspaceId, {});

      expect(queryBuilder.andWhere).toHaveBeenCalledWith('receipt.status != :failedStatus', {
        failedStatus: 'failed',
      });
      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        "NULLIF(TRIM(receipt.parsed_data->>'amount'), '') IS NOT NULL",
      );
    });

    it('keeps amountless scans that already have a statement when includeLinkedScans=true', async () => {
      await service.list(workspaceId, { includeLinkedScans: true });

      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        "(NULLIF(TRIM(receipt.parsed_data->>'amount'), '') IS NOT NULL OR (receipt.source = :scanSource AND receipt.statement_id IS NOT NULL))",
        { scanSource: 'scan' },
      );
      expect(queryBuilder.andWhere).not.toHaveBeenCalledWith(
        "NULLIF(TRIM(receipt.parsed_data->>'amount'), '') IS NOT NULL",
      );
    });

    it('allows invalid receipts when includeInvalid=true', async () => {
      await service.list(workspaceId, { includeInvalid: true });

      expect(queryBuilder.andWhere).not.toHaveBeenCalledWith('receipt.status != :failedStatus', {
        failedStatus: 'failed',
      });
      expect(queryBuilder.andWhere).not.toHaveBeenCalledWith(
        "NULLIF(TRIM(receipt.parsed_data->>'amount'), '') IS NOT NULL",
      );
    });

    it('returns only receipts without amount when hasAmount=false', async () => {
      await service.list(workspaceId, { includeInvalid: true, hasAmount: false });

      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        "NULLIF(TRIM(receipt.parsed_data->>'amount'), '') IS NULL",
      );
    });

    it('loads the receipt tags the viewer may see with the list', async () => {
      await service.list(workspaceId, {}, 'member-1');

      expect(queryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'receipt.tags',
        'tags',
        '(tags.owner_member_id IS NULL OR tags.owner_member_id = :privacyViewerId)',
        { privacyViewerId: 'member-1' },
      );
    });

    it('resolves the picked category name for listed receipts', async () => {
      queryBuilder.getManyAndCount.mockResolvedValue([
        [{ id: 'receipt-1', parsedData: { categoryId: 'cat-1' } }, { id: 'receipt-2' }],
        2,
      ]);
      categoryRepository.find.mockResolvedValue([{ id: 'cat-1', name: 'Office supplies' }]);

      const result = await service.list(workspaceId, {});

      expect(result.receipts[0]).toMatchObject({
        id: 'receipt-1',
        category: { id: 'cat-1', name: 'Office supplies' },
      });
      expect(result.receipts[1]).toMatchObject({ id: 'receipt-2', category: null });
    });

    it('filters uncategorized receipts with compatible category id types', async () => {
      await service.list(workspaceId, { categoryId: 'uncategorized' });

      expect(queryBuilder.leftJoin).toHaveBeenCalledWith('receipt.transaction', 'transaction');
      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        "COALESCE(NULLIF(receipt.parsed_data ->> 'categoryId', ''), transaction.category_id::text) IS NULL",
      );
    });
  });

  describe('thumbnail', () => {
    afterEach(() => vi.restoreAllMocks());

    it('reports a receipt of another workspace as not found', async () => {
      receiptRepository.findOne.mockResolvedValue(null);

      await expect(service.thumbnail('missing-receipt', workspaceId, undefined, null)).resolves.toEqual({
        kind: 'missing',
        error: 'Receipt not found',
      });
      expect(receiptRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'missing-receipt', workspaceId },
      });
    });

    it('reports a receipt without a PDF or image attachment as missing', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-1',
        attachmentPaths: ['receipts/not-a-pdf.txt'],
        metadata: { attachments: [{ filename: 'not-a-pdf.txt', mimeType: 'text/plain' }] },
      } as Receipt);
      vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);

      await expect(service.thumbnail('receipt-1', workspaceId, undefined, null)).resolves.toEqual({
        kind: 'missing',
        error: 'No PDF attachment found',
      });
    });

    it('reports an attachment gone from disk as missing', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-1',
        attachmentPaths: ['receipts/gone.pdf'],
        metadata: {},
      } as Receipt);
      vi.spyOn(fs.promises, 'access').mockRejectedValue(new Error('ENOENT'));

      await expect(service.thumbnail('receipt-1', workspaceId, undefined, null)).resolves.toEqual({
        kind: 'missing',
        error: 'No attachment found',
      });
    });

    it('never reads a stored path outside the uploads directory', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-1',
        attachmentPaths: ['/etc/passwd'],
        metadata: {},
      } as Receipt);
      const accessSpy = vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);
      const readFileSpy = vi.spyOn(fs.promises, 'readFile');

      await expect(service.thumbnail('receipt-1', workspaceId, undefined, null)).resolves.toEqual({
        kind: 'missing',
        error: 'No attachment found',
      });
      expect(accessSpy).not.toHaveBeenCalled();
      expect(readFileSpy).not.toHaveBeenCalled();
    });

    it('scales a photo down to the next of a few widths instead of sending the whole picture', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-photo-1',
        attachmentPaths: ['receipts/receipt-photo.jpg'],
        metadata: { attachments: [{ filename: 'receipt-photo.jpg', mimeType: 'image/jpeg' }] },
      } as Receipt);
      const photo = await sharp({
        create: { width: 1600, height: 1200, channels: 3, background: { r: 240, g: 238, b: 230 } },
      })
        .jpeg()
        .toBuffer();
      vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);
      vi.spyOn(fs.promises, 'readFile').mockResolvedValue(photo);

      const thumbnail = await service.thumbnail('receipt-photo-1', workspaceId, 200, null);

      expect(thumbnail.kind).toBe('image');
      if (thumbnail.kind !== 'image') return;
      expect(thumbnail.mimeType).toBe('image/webp');
      const { width, height } = await sharp(thumbnail.data).metadata();
      // 200 is made at 320, the next width a thumbnail is made at.
      expect({ width, height }).toEqual({ width: 320, height: 240 });
      expect(thumbnail.data.length).toBeLessThan(photo.length);
    });

    it('makes a thumbnail once when several ask for it before it is cached', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-photo-3',
        attachmentPaths: ['receipts/receipt-photo.jpg'],
        metadata: { attachments: [{ filename: 'receipt-photo.jpg', mimeType: 'image/jpeg' }] },
      } as Receipt);
      const photo = await sharp({
        create: { width: 800, height: 600, channels: 3, background: { r: 240, g: 238, b: 230 } },
      })
        .jpeg()
        .toBuffer();
      vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);
      const readFile = vi.spyOn(fs.promises, 'readFile').mockResolvedValue(photo);

      const thumbnails = await Promise.all(
        Array.from({ length: 6 }, () => service.thumbnail('receipt-photo-3', workspaceId, 320, null)),
      );

      expect(thumbnails.every(t => t.kind === 'image')).toBe(true);
      expect(readFile).toHaveBeenCalledTimes(1);
      const sets = cache.set.mock.calls.filter(([key]: [string]) => key.includes(':receipt-photo-3:'));
      expect(sets).toHaveLength(1);
    });

    it('makes it again when asked after the first one is done and not cached', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-photo-4',
        attachmentPaths: ['receipts/receipt-photo.jpg'],
        metadata: { attachments: [{ filename: 'receipt-photo.jpg', mimeType: 'image/jpeg' }] },
      } as Receipt);
      const photo = await sharp({
        create: { width: 400, height: 300, channels: 3, background: { r: 240, g: 238, b: 230 } },
      })
        .jpeg()
        .toBuffer();
      vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);
      const readFile = vi.spyOn(fs.promises, 'readFile').mockResolvedValue(photo);

      await Promise.all([1, 2].map(() => service.thumbnail('receipt-photo-4', workspaceId, 320, null)));
      // The cache dropped it (evicted, or a cache that keeps nothing): made afresh, not the first answer held forever.
      await service.thumbnail('receipt-photo-4', workspaceId, 320, null);

      expect(readFile).toHaveBeenCalledTimes(2);
    });

    it('reads a photo only once its turn to be scaled comes', async () => {
      receiptRepository.findOne.mockImplementation(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        attachmentPaths: [`receipts/${where.id}.jpg`],
        metadata: { attachments: [{ filename: `${where.id}.jpg`, mimeType: 'image/jpeg' }] },
      }));
      const photo = await sharp({
        create: { width: 400, height: 300, channels: 3, background: { r: 240, g: 238, b: 230 } },
      })
        .jpeg()
        .toBuffer();
      vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);
      const reads: Array<() => void> = [];
      const readFile = vi.spyOn(fs.promises, 'readFile').mockImplementation(
        () => new Promise(resolve => reads.push(() => resolve(photo))),
      );

      const all = Promise.all(
        ['turn-1', 'turn-2', 'turn-3', 'turn-4', 'turn-5'].map(id =>
          service.thumbnail(id, workspaceId, 320, null),
        ),
      );
      await vi.waitFor(() => expect(readFile).toHaveBeenCalledTimes(2));
      await new Promise(resolve => setTimeout(resolve, 20));
      // Two being scaled; the other three wait without their files.
      expect(readFile).toHaveBeenCalledTimes(2);

      while (reads.length > 0 || readFile.mock.calls.length < 5) {
        reads.shift()?.();
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      const thumbnails = await all;

      expect(thumbnails.every(t => t.kind === 'image' && t.mimeType === 'image/webp')).toBe(true);
    });

    it('keeps a handful of cache entries per receipt, whatever widths are asked for', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-photo-2',
        attachmentPaths: ['receipts/receipt-photo.jpg'],
        metadata: { attachments: [{ filename: 'receipt-photo.jpg', mimeType: 'image/jpeg' }] },
      } as Receipt);
      const photo = await sharp({
        create: { width: 400, height: 300, channels: 3, background: { r: 240, g: 238, b: 230 } },
      })
        .jpeg()
        .toBuffer();
      vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);
      vi.spyOn(fs.promises, 'readFile').mockResolvedValue(photo);

      for (const width of [80, 100, 159, 160, 161, 200, 320, 321, 500, 641, 999, 1281, 1600, 1700]) {
        await service.thumbnail('receipt-photo-2', workspaceId, width, null);
      }

      const widths = new Set(
        cache.set.mock.calls
          .map(([key]: [string]) => key.split(':'))
          .filter(parts => parts[2] === 'receipt-photo-2')
          .map(parts => parts[4]),
      );
      expect([...widths].sort((a, b) => Number(a) - Number(b))).toEqual(['160', '320', '640', '1280', '1600']);
    });

    it('sends an image it cannot read as it is, rather than failing', async () => {
      receiptRepository.findOne.mockResolvedValue({
        id: 'receipt-thumb-1',
        attachmentPaths: ['receipts/receipt-thumb.jpg'],
        metadata: { attachments: [{ filename: 'receipt-thumb.jpg', mimeType: 'image/jpeg' }] },
      } as Receipt);
      vi.spyOn(fs.promises, 'access').mockResolvedValue(undefined);
      vi.spyOn(fs.promises, 'readFile').mockResolvedValue(Buffer.from('thumbnail-image'));

      await expect(service.thumbnail('receipt-thumb-1', workspaceId, 240, null)).resolves.toEqual({
        kind: 'image',
        mimeType: 'image/jpeg',
        data: Buffer.from('thumbnail-image'),
      });
    });
  });
});
