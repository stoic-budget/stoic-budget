import type { Mock } from 'vitest';
vi.mock('franc', () => ({
  franc: () => 'und',
}));

import type { IdempotencyService } from '@/common/services/idempotency.service';
import { buildContentDisposition } from '@/common/utils/http-file.util';
import { StatementStatus } from '@/entities/statement.entity';
import type { User } from '@/entities/user.entity';
import type { StatementsQuery } from '@/contracts';
import type { ScanUploadService } from '@/modules/statements/services/scan-upload.service';
import type { StatementStageService } from '@/modules/statements/services/statement-stage.service';
import { StatementUploadsController } from '@/modules/statements/statement-uploads.controller';
import { StatementsController } from '@/modules/statements/statements.controller';
import type { StatementsService } from '@/modules/statements/statements.service';
import type { Response } from 'express';
import type { ConvertDroppedSampleBody, UploadReceiptScanBody, UploadStatementBody } from '../../../../src/contracts';
import { fakeIdempotency } from '../../test/fake-idempotency';

type MockResponse = {
  headersSent: boolean;
  setHeader: Mock;
  status: Mock;
  json: Mock;
  destroy: Mock;
};

describe('StatementsController', () => {
  const statementsService = {
    create: vi.fn(),
    createFromReceiptScan: vi.fn(),
    createManualExpense: vi.fn(),
    findAll: vi.fn(),
    convertDroppedSampleToTransaction: vi.fn(),
    getFileStream: vi.fn(),
  };

  const idempotencyService = fakeIdempotency();

  const scanUploadService = {
    upload: vi.fn(),
  };

  const controller = new StatementsController(
    statementsService as unknown as StatementsService,
    {} as unknown as StatementStageService,
  );
  const uploads = new StatementUploadsController(
    statementsService as unknown as StatementsService,
    scanUploadService as unknown as ScanUploadService,
    idempotencyService as unknown as IdempotencyService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    // A fresh key table per test; the controller holds this object.
    Object.assign(idempotencyService, fakeIdempotency());
  });

  it('returns uploaded statements immediately without waiting for parsing', async () => {
    const createdStatement = {
      id: 'stmt-1',
      status: StatementStatus.UPLOADED,
      parsingDetails: null,
    };

    statementsService.create.mockResolvedValue(createdStatement);
    const file = {
      originalname: 'test.pdf',
      mimetype: 'application/pdf',
      size: 1024,
      path: '/tmp/test.pdf',
    };
    const currentUser = { id: 'user-1' } as User;

    const result = await uploads.upload(
      [file as Express.Multer.File],
      {} as UploadStatementBody,
      currentUser,
      'ws-1',
    );

    expect(statementsService.create).toHaveBeenCalledTimes(1);
    expect(scanUploadService.upload).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      cached: false,
      data: [
        {
          id: 'stmt-1',
          status: StatementStatus.UPLOADED,
        },
      ],
    });
  });

  it('manual expense with a repeated idempotency key returns the cached result once', async () => {
    const created = { id: 'stmt-manual-1', status: StatementStatus.PROCESSED };
    statementsService.createManualExpense.mockResolvedValue(created);
    const currentUser = { id: 'user-1' } as User;
    const payload = { amount: 5000, description: 'Такси' } as any;

    const first = await uploads.createManualExpense([], payload, currentUser, 'ws-1', 'key-1');
    expect(first).toEqual(created);
    expect(idempotencyService.once).toHaveBeenCalledWith('key-1', 'user-1', 'ws-1', expect.any(Function));

    const second = await uploads.createManualExpense([], payload, currentUser, 'ws-1', 'key-1');
    expect(second).toMatchObject({ id: 'stmt-manual-1', cached: true });
    expect(statementsService.createManualExpense).toHaveBeenCalledTimes(1);
  });

  it('manual expense without a key runs every time', async () => {
    statementsService.createManualExpense.mockResolvedValue({ id: 'stmt-manual-2' });
    const currentUser = { id: 'user-1' } as User;

    await uploads.createManualExpense([], {} as any, currentUser, 'ws-1');
    await uploads.createManualExpense([], {} as any, currentUser, 'ws-1');

    expect(statementsService.createManualExpense).toHaveBeenCalledTimes(2);
  });

  it('re-reads every row when a decimal mark is chosen, whatever the mode', async () => {
    const reprocess = vi.fn().mockResolvedValue({});
    const direct = new StatementsController({ reprocess } as unknown as StatementsService, {} as unknown as StatementStageService);
    const user = { id: 'user-1' } as User;
    await direct.reprocess({ id: 's1' }, user, 'ws-1', { mode: 'merge', decimalMark: ',' });
    expect(reprocess).toHaveBeenLastCalledWith('s1', 'user-1', 'ws-1', 'replace', ',');
    await direct.reprocess({ id: 's1' }, user, 'ws-1', {});
    expect(reprocess).toHaveBeenLastCalledWith('s1', 'user-1', 'ws-1', 'merge', undefined);
  });

  it('passes filter dto to findAll and keeps items alias', async () => {
    statementsService.findAll.mockResolvedValue({
      data: [{ id: 'stmt-1' }],
      total: 1,
      page: 2,
      limit: 10,
    });

    const filters = {
      page: 2,
      limit: 10,
      search: 'abc',
      categoryId: 'cat-1',
      type: 'pdf',
      statuses: ['processing', 'error'],
    } as StatementsQuery;
    const currentUser = { id: 'user-1' } as User;

    const result = await controller.findAll(currentUser, 'ws-1', filters);

    expect(statementsService.findAll).toHaveBeenCalledWith('ws-1', filters, null);
    expect(result).toEqual({
      data: [{ id: 'stmt-1' }],
      items: [{ id: 'stmt-1' }],
      total: 1,
      page: 2,
      limit: 10,
    });
  });

  it('converts a dropped sample into a transaction', async () => {
    const response = {
      statement: { id: 'stmt-1' },
      transaction: { id: 'tx-1' },
    };
    const payload: ConvertDroppedSampleBody = {
      index: 0,
      transaction: {
        transactionDate: '2026-03-17',
        debit: 1250,
      },
    };
    const currentUser = { id: 'user-1' } as User;

    statementsService.convertDroppedSampleToTransaction.mockResolvedValue(response);

    const result = await controller.convertDroppedSample({ id: 'stmt-1' }, payload, currentUser, 'ws-1');

    expect(statementsService.convertDroppedSampleToTransaction).toHaveBeenCalledWith(
      'stmt-1',
      'user-1',
      'ws-1',
      expect.objectContaining({
        index: 0,
        transaction: expect.objectContaining({ debit: 1250 }),
      }),
    );
    expect(result).toEqual(response);
  });

  it('hands scan uploads to the scan upload flow', async () => {
    const createdStatement = { id: 'stmt-receipt-1', status: StatementStatus.COMPLETED };
    scanUploadService.upload.mockResolvedValue([createdStatement]);

    const file = {
      originalname: 'receipt.jpg',
      mimetype: 'image/jpeg',
      size: 1024,
      path: '/tmp/receipt.jpg',
    };
    const currentUser = { id: 'user-1' } as User;

    const result = await uploads.uploadReceipt(
      [file as Express.Multer.File],
      { language: 'ru' } as UploadReceiptScanBody,
      currentUser,
      'ws-1',
    );

    expect(scanUploadService.upload).toHaveBeenCalledWith({
      user: { id: 'user-1' },
      workspaceId: 'ws-1',
      files: [file],
      language: 'ru',
    });
    expect(result).toEqual({ data: [createdStatement] });
  });

  it('allows receipt scan uploads without optional language', async () => {
    const createdStatement = { id: 'stmt-receipt-2', status: StatementStatus.COMPLETED };
    scanUploadService.upload.mockResolvedValue([createdStatement]);

    const file = {
      originalname: 'receipt.pdf',
      mimetype: 'application/pdf',
      size: 1024,
      path: '/tmp/receipt.pdf',
    };
    const currentUser = { id: 'user-1' } as User;

    const result = await uploads.uploadReceipt(
      [file as Express.Multer.File],
      {} as UploadReceiptScanBody,
      currentUser,
      'ws-1',
    );

    expect(scanUploadService.upload).toHaveBeenCalledWith({
      user: { id: 'user-1' },
      workspaceId: 'ws-1',
      files: [file],
      language: undefined,
    });
    expect(result).toEqual({ data: [createdStatement] });
  });

  it('streams statement downloads with shared file response handling', async () => {
    const handlers: Record<string, (error: NodeJS.ErrnoException) => void> = {};
    const stream = {
      on: vi.fn((event: string, handler: (error: NodeJS.ErrnoException) => void) => {
        handlers[event] = handler;
      }),
      pipe: vi.fn(),
    };
    const response: MockResponse = {
      headersSent: false,
      setHeader: vi.fn(),
      status: vi.fn(),
      json: vi.fn(),
      destroy: vi.fn(),
    };
    const currentUser = { id: 'user-1' } as User;

    response.status.mockReturnValue(response);

    statementsService.getFileStream.mockResolvedValue({
      stream,
      fileName: 'statement.pdf',
      mimeType: 'application/pdf',
    });

    await controller.getFile({ id: 'stmt-1' }, currentUser, 'ws-1', response as unknown as Response);

    expect(statementsService.getFileStream).toHaveBeenCalledWith('stmt-1', 'ws-1');
    expect(response.setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      buildContentDisposition('attachment', 'statement.pdf'),
    );
    expect(stream.pipe).toHaveBeenCalledWith(response);

    handlers.error?.({ code: 'ENOENT' } as NodeJS.ErrnoException);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'NOT_FOUND',
        message: 'File not found on disk',
      },
    });
  });
});
