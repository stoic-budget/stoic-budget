import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Mock } from 'vitest';
import { heicOriginalOf } from '../../../../src/common/utils/heic-to-jpeg.util';
import { resolveUploadsDir } from '../../../../src/common/utils/uploads.util';
import { HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from '../../../../src/common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../../src/common/guards/permissions.guard';
import { WorkspaceContextGuard } from '../../../../src/common/guards/workspace-context.guard';
import { ReceiptApprovalsController } from '../../../../src/modules/receipts/receipt-approvals.controller';
import { ReceiptFilesController } from '../../../../src/modules/receipts/receipt-files.controller';
import { ReceiptLocationController } from '../../../../src/modules/receipts/receipt-location.controller';
import { ReceiptTagsController } from '../../../../src/modules/receipts/receipt-tags.controller';
import { ReceiptsController } from '../../../../src/modules/receipts/receipts.controller';
import { ReceiptsService } from '../../../../src/modules/receipts/receipts.service';
import { ReceiptLocationService } from '../../../../src/modules/receipts/services/receipt-location.service';
import { ReceiptStageService } from '../../../../src/modules/receipts/services/receipt-stage.service';
import { ReceiptMatchService } from '../../../../src/modules/receipts/services/receipt-match.service';
import { ReceiptSplitService } from '../../../../src/modules/receipts/services/receipt-split.service';
import { ReceiptPlaceSuggestionService } from '../../../../src/modules/receipts/services/receipt-place-suggestion.service';
import { ReceiptDocumentsService } from '../../../../src/modules/receipts/services/receipt-documents.service';
import { ReceiptDuplicateService } from '../../../../src/modules/receipts/services/receipt-duplicate.service';
import { ReceiptTagsService } from '../../../../src/modules/receipts/services/receipt-tags.service';

describe('ReceiptsController', () => {
  let controller: ReceiptsController;
  let locationController: ReceiptLocationController;
  let files: ReceiptFilesController;
  let approvals: ReceiptApprovalsController;
  let locationService: { setManual: Mock; resetToAuto: Mock };
  let placeSuggestionService: { suggest: Mock };
  let tagsController: ReceiptTagsController;
  let tagsService: { getTags: Mock; setTags: Mock };
  let service: {
    createFromUpload: Mock;
    createFromScan: Mock;
    findAll: Mock;
    findOne: Mock;
    update: Mock;
    approve: Mock;
    bulkApprove: Mock;
    delete: Mock;
    getFilePayload: Mock;
  };

  beforeEach(async () => {
    service = {
      createFromUpload: vi.fn().mockResolvedValue({ id: 'receipt-1' }),
      createFromScan: vi.fn().mockResolvedValue({ id: 'receipt-2' }),
      findAll: vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 }),
      findOne: vi.fn().mockResolvedValue({ id: 'receipt-1' }),
      update: vi.fn().mockResolvedValue({ id: 'receipt-1', status: 'draft' }),
      approve: vi.fn().mockResolvedValue({
        receipt: { id: 'receipt-1', status: 'approved' },
        transaction: { id: 'tx-1' },
      }),
      bulkApprove: vi.fn().mockResolvedValue({ approved: 2, failed: 0, errors: [] }),
      delete: vi.fn().mockResolvedValue({ success: true }),
      getFilePayload: vi.fn().mockResolvedValue({
        buffer: Buffer.from('file-data'),
        fileName: 'receipt.jpg',
        mimeType: 'image/jpeg',
      }),
    };

    locationService = {
      setManual: vi.fn().mockResolvedValue({ id: 'receipt-1', locationSource: 'manual' }),
      resetToAuto: vi.fn().mockResolvedValue({ id: 'receipt-1', locationSource: 'device' }),
    };

    placeSuggestionService = { suggest: vi.fn().mockResolvedValue({ needed: false }) };
    tagsService = {
      getTags: vi.fn().mockResolvedValue([{ id: 'tag-1', name: 'Trip' }]),
      setTags: vi.fn().mockResolvedValue([]),
    };

    const moduleBuilder = Test.createTestingModule({
      controllers: [
        ReceiptsController,
        ReceiptApprovalsController,
        ReceiptTagsController,
        ReceiptLocationController,
        ReceiptFilesController,
      ],
      providers: [
        { provide: ReceiptsService, useValue: service },
        { provide: ReceiptLocationService, useValue: locationService },
        { provide: ReceiptStageService, useValue: {} },
        {
          provide: ReceiptMatchService,
          // Answers pass through as they are: who may read a suggestion is tested end to end.
          useValue: {
            refresh: vi.fn(),
            candidates: vi.fn(),
            seenBy: vi.fn(async (receipt: unknown) => receipt),
            seenAllBy: vi.fn(async (receipts: unknown[]) => receipts),
          },
        },
        { provide: ReceiptSplitService, useValue: { suggest: vi.fn(), apply: vi.fn() } },
        { provide: ReceiptPlaceSuggestionService, useValue: placeSuggestionService },
        { provide: ReceiptDocumentsService, useValue: { isReadable: vi.fn().mockResolvedValue(true) } },
        { provide: ReceiptDuplicateService, useValue: {} },
        { provide: ReceiptTagsService, useValue: tagsService },
      ],
    });

    moduleBuilder.overrideGuard(JwtAuthGuard).useValue({ canActivate: vi.fn().mockReturnValue(true) });
    moduleBuilder
      .overrideGuard(WorkspaceContextGuard)
      .useValue({ canActivate: vi.fn().mockReturnValue(true) });
    moduleBuilder
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: vi.fn().mockReturnValue(true) });

    const module: TestingModule = await moduleBuilder.compile();

    controller = module.get(ReceiptsController);
    files = module.get(ReceiptFilesController);
    approvals = module.get(ReceiptApprovalsController);
    tagsController = module.get(ReceiptTagsController);
    locationController = module.get(ReceiptLocationController);
  });

  it('delegates upload to service', async () => {
    const user = { id: 'user-1' } as any;
    await controller.upload(
      [
        {
          originalname: 'receipt.jpg',
          mimetype: 'image/jpeg',
          size: 1024,
          filename: 'receipt.jpg',
          path: '/tmp/receipt.jpg',
        } as Express.Multer.File,
      ],
      { language: 'eng' } as any,
      user,
      'workspace-1',
    );

    expect(service.createFromUpload).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', workspaceId: 'workspace-1', language: 'eng' }),
    );
  });

  it('leaves nothing on disk when a later file of the upload is refused', async () => {
    const dir = path.join(resolveUploadsDir(), `receipts-upload-${randomUUID()}`);
    fs.mkdirSync(dir, { recursive: true });
    const fixtures = path.join(__dirname, '../../../fixtures/images');
    const sent = (name: string, bytes: Buffer, mimetype: string) => {
      const filePath = path.join(dir, `${randomUUID()}${path.extname(name)}`);
      fs.writeFileSync(filePath, bytes);
      return {
        originalname: name,
        mimetype,
        size: bytes.length,
        filename: path.basename(filePath),
        path: filePath,
      } as Express.Multer.File;
    };
    const heic = fs.readFileSync(path.join(fixtures, 'acme-receipt.heic'));
    // A plain photo, an iPhone photo, then a photo cut short.
    const photo = sent('shop.png', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), 'image/png');
    const iphone = sent('IMG_0001.HEIC', heic, 'image/heic');
    const broken = sent('IMG_0002.HEIC', heic.subarray(0, 400), 'image/heic');

    try {
      await expect(
        controller.upload([photo, iphone, broken], {} as any, { id: 'user-1' } as any, 'workspace-1'),
      ).rejects.toMatchObject({ response: { code: 'FILE_HEIC_UNSUPPORTED' } });

      // The JPEG made from the iPhone photo was there, and is gone with everything else.
      expect(heicOriginalOf(iphone)).not.toBeNull();
      expect(fs.readdirSync(dir)).toEqual([]);
      expect(service.createFromUpload).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('delegates scan upload to service', async () => {
    const user = { id: 'user-1' } as any;
    await controller.scan(
      {
        originalname: 'scan.jpg',
        mimetype: 'image/jpeg',
        size: 1024,
        filename: 'scan.jpg',
        path: '/tmp/scan.jpg',
      } as Express.Multer.File,
      { language: 'auto' } as any,
      user,
      'workspace-1',
    );

    expect(service.createFromScan).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', workspaceId: 'workspace-1', language: 'auto' }),
    );
  });

  it('delegates approval to service', async () => {
    await approvals.approve(
      { id: 'receipt-1' },
      'workspace-1',
      { id: 'user-1' } as any,
      { transactionId: null },
      'member-1',
    );

    expect(service.approve).toHaveBeenCalledWith('receipt-1', 'workspace-1', 'user-1', {
      attachTo: null,
      viewerMemberId: 'member-1',
    });
  });

  describe("an approve's answer when its row is another member's private row (#1795)", () => {
    const hidingTheRow = () => {
      const matcher = (approvals as unknown as { receiptMatchService: { seenBy: Mock } })
        .receiptMatchService;
      matcher.seenBy.mockImplementationOnce(async (receipt: object) => ({
        ...receipt,
        transactionId: null,
      }));
    };
    const approve = () =>
      approvals.approve({ id: 'receipt-1' }, 'workspace-1', { id: 'user-1' } as any, {}, 'member-1');

    it('names the row neither in the receipt nor in the transaction', async () => {
      service.approve.mockResolvedValueOnce({
        receipt: { id: 'receipt-1', status: 'approved', transactionId: 'tx-private' },
        transaction: { id: 'tx-private' },
        attached: true,
      });
      hidingTheRow();

      const answer = await approve();

      expect(answer.transaction).toBeNull();
      expect(answer.receipt.transactionId).toBeNull();
      expect(JSON.stringify(answer)).not.toContain('tx-private');
    });

    it('answers not found when the receipt was approved onto it before', async () => {
      service.approve.mockResolvedValueOnce({
        receipt: { id: 'receipt-1', status: 'approved', transactionId: 'tx-private' },
        transaction: { id: 'tx-private' },
        attached: false,
      });
      hidingTheRow();

      await expect(approve()).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
    });
  });

  it('delegates bulk approval to service', async () => {
    await approvals.bulkApprove(
      { receiptIds: ['receipt-1', 'receipt-2'] } as any,
      'workspace-1',
      { id: 'user-1' } as any,
      'member-1',
    );

    // As the member who approves: another member's private row is no row to attach to.
    expect(service.bulkApprove).toHaveBeenCalledWith(
      ['receipt-1', 'receipt-2'],
      'workspace-1',
      'user-1',
      undefined,
      'member-1',
    );
  });

  it('passes the editing user to update', async () => {
    await controller.update({ id: 'receipt-1' }, 'workspace-1', { status: 'reviewed' } as any, {
      id: 'user-1',
    } as any);

    expect(service.update).toHaveBeenCalledWith(
      'receipt-1',
      'workspace-1',
      { status: 'reviewed' },
      'user-1',
    );
  });

  it('delegates delete to service', async () => {
    const user = { id: 'user-1' } as any;
    await controller.delete({ id: 'receipt-1' }, {}, 'workspace-1', user, {} as any);

    expect(service.delete).toHaveBeenCalledWith('receipt-1', 'workspace-1', 'user-1', {
      withExpense: undefined,
      apiKey: undefined,
    });

    const apiKey = { id: 'key-1', name: 'Scripts', prefix: 'sk', scopes: ['statement.edit'] };
    await controller.delete({ id: 'receipt-2' }, { withExpense: true }, 'workspace-1', user, {
      apiKey,
    } as any);

    expect(service.delete).toHaveBeenCalledWith('receipt-2', 'workspace-1', 'user-1', {
      withExpense: true,
      apiKey,
    });
  });

  it('returns receipt file content', async () => {
    const response = {
      setHeader: vi.fn(),
      status: vi.fn().mockReturnThis(),
      send: vi.fn(),
    } as any;

    await files.getFile('workspace-1', 'member-1', { id: 'receipt-1' }, response);

    expect(service.getFilePayload).toHaveBeenCalledWith('receipt-1', 'workspace-1');
    expect(response.setHeader).toHaveBeenCalledWith('Content-Type', 'image/jpeg');
    expect(response.send).toHaveBeenCalledWith(Buffer.from('file-data'));
  });

  it('returns 404 when receipt file is missing', async () => {
    service.getFilePayload.mockResolvedValue(null);

    const response = {
      setHeader: vi.fn(),
      status: vi.fn().mockReturnThis(),
      send: vi.fn(),
      json: vi.fn(),
    } as any;

    await files.getFile('workspace-1', 'member-1', { id: 'receipt-1' }, response);

    expect(response.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
  });

  it('forwards the device point sent with a scan', async () => {
    await controller.scan(
      {
        originalname: 'scan.jpg',
        mimetype: 'image/jpeg',
        size: 1024,
        filename: 'scan.jpg',
        path: '/tmp/scan.jpg',
      } as Express.Multer.File,
      { language: 'eng', latitude: 43.2383, longitude: 76.9453, accuracy: 12.4 } as any,
      { id: 'user-1' } as any,
      'workspace-1',
    );

    expect(service.createFromScan).toHaveBeenCalledWith(
      expect.objectContaining({
        captureLocation: { lat: 43.2383, lng: 76.9453, accuracyM: 12 },
      }),
    );
  });

  it('pins a manual location inside the workspace', async () => {
    await expect(
      locationController.setLocation({ id: 'receipt-1' }, 'workspace-1', { latitude: 1, longitude: 2 }, {
        id: 'user-1',
      } as any),
    ).resolves.toMatchObject({ locationSource: 'manual' });

    expect(locationService.setManual).toHaveBeenCalledWith(
      'receipt-1',
      'workspace-1',
      { latitude: 1, longitude: 2 },
      'user-1',
    );
  });

  it('rejects a manual location for a receipt outside the workspace', async () => {
    locationService.setManual.mockResolvedValue(null);

    await expect(
      locationController.setLocation({ id: 'receipt-1' }, 'workspace-2', { latitude: 1, longitude: 2 }, {
        id: 'user-1',
      } as any),
    ).rejects.toThrow('Receipt not found');
  });

  it('resets the location to automatic', async () => {
    const user = { id: 'user-1' } as any;
    await expect(locationController.resetLocation({ id: 'receipt-1' }, 'workspace-1', user)).resolves.toMatchObject({
      locationSource: 'device',
    });
    expect(locationService.resetToAuto).toHaveBeenCalledWith('receipt-1', 'workspace-1', 'user-1');

    locationService.resetToAuto.mockResolvedValue(null);
    await expect(locationController.resetLocation({ id: 'receipt-1' }, 'workspace-2', user)).rejects.toThrow(
      'Receipt not found',
    );
  });

  it('passes a picked shop through to the location service', async () => {
    const place = { name: 'Carrefour', category: 'shop', osmType: 'node', osmId: '274497719' };
    locationService.setManual.mockResolvedValue({ id: 'receipt-1', locationSource: 'place' });

    await expect(
      locationController.setLocation({ id: 'receipt-1' }, 'workspace-1', { latitude: 1, longitude: 2, place }, {
        id: 'user-1',
      } as any),
    ).resolves.toMatchObject({ locationSource: 'place' });
    expect(locationService.setManual).toHaveBeenCalledWith(
      'receipt-1',
      'workspace-1',
      { latitude: 1, longitude: 2, place },
      'user-1',
    );
  });

  it('suggests places for a statement inside the workspace', async () => {
    const dto = { statementId: 'statement-1', latitude: 43.73, longitude: 7.417, accuracy: 30 };
    placeSuggestionService.suggest.mockResolvedValue({ needed: true, candidates: [] });

    await expect(controller.placeSuggestions('workspace-1', dto)).resolves.toMatchObject({
      needed: true,
    });
    expect(placeSuggestionService.suggest).toHaveBeenCalledWith('statement-1', 'workspace-1', dto);

    placeSuggestionService.suggest.mockResolvedValue(null);
    await expect(controller.placeSuggestions('workspace-2', dto)).rejects.toThrow(
      'Receipt not found',
    );
  });

  it('reads and replaces a receipt\'s tags inside the workspace', async () => {
    await expect(
      tagsController.getTags({ id: 'receipt-1' }, 'workspace-1', 'member-1'),
    ).resolves.toEqual([{ id: 'tag-1', name: 'Trip' }]);
    // The member reads as themselves: their private tags are theirs alone.
    expect(tagsService.getTags).toHaveBeenCalledWith('receipt-1', 'workspace-1', 'member-1');

    await expect(
      tagsController.setTags(
        { id: 'receipt-1' },
        { tagIds: ['tag-1', 'tag-2'] },
        'workspace-1',
        'member-1',
      ),
    ).resolves.toEqual([]);
    expect(tagsService.setTags).toHaveBeenCalledWith(
      'receipt-1',
      'workspace-1',
      ['tag-1', 'tag-2'],
      'member-1',
    );
  });
});
