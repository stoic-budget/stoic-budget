import { ConflictException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Statement } from '@/entities/statement.entity';
import type { User } from '@/entities/user.entity';
import type { ParserFactoryService } from '@/modules/parsing/services/parser-factory.service';
import type { ReceiptStatementService } from '@/modules/statements/services/receipt-statement.service';
import { unlinkAll } from '@/common/utils/file-validator.util';
import { ScanUploadService } from '@/modules/statements/services/scan-upload.service';
import type { StatementsService } from '@/modules/statements/statements.service';

const isBankStatementScan = vi.hoisted(() => vi.fn());
vi.mock('@/common/utils/file-hash.util', () => ({ calculateFileHash: vi.fn(async () => 'hash') }));
// A broker's report is refused before routing; these files are none.
vi.mock('@/modules/entity-imports/broker/broker-statement', () => ({
  rejectBrokerReports: vi.fn(async () => undefined),
}));
vi.mock('@/modules/parsing/helpers/scan-statement.helper', () => ({ isBankStatementScan }));
vi.mock('@/common/utils/file-validator.util', () => ({
  assertReceiptFileSupported: vi.fn(),
  unlinkAll: vi.fn(),
  validateFiles: vi.fn(),
}));

const file = (name: string) =>
  ({ originalname: name, mimetype: 'application/pdf', path: `/uploads/${name}` }) as Express.Multer.File;

describe('ScanUploadService', () => {
  const user = { id: 'user-1' } as User;
  const statementsService = { create: vi.fn() };
  const receiptStatementService = { createFromReceiptScan: vi.fn() };
  const statementRepository = { findOne: vi.fn() };
  const service = new ScanUploadService(
    statementRepository as unknown as Repository<Statement>,
    statementsService as unknown as StatementsService,
    receiptStatementService as unknown as ReceiptStatementService,
    {} as ParserFactoryService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('parses a statement for its transactions and books a receipt, in the order sent', async () => {
    const statement = file('statement.pdf');
    const receipt = file('receipt.pdf');
    isBankStatementScan.mockImplementation(async (f: Express.Multer.File) => f === statement);
    statementsService.create.mockResolvedValue({ id: 'parsed' });
    receiptStatementService.createFromReceiptScan.mockResolvedValue([{ id: 'receipt' }]);

    const result = await service.upload({ user, workspaceId: 'ws-1', files: [receipt, statement] });

    expect(result.map(s => s.id)).toEqual(['receipt', 'parsed']);
    expect(statementsService.create).toHaveBeenCalledWith(user, 'ws-1', statement);
    expect(receiptStatementService.createFromReceiptScan).toHaveBeenCalledWith(
      expect.objectContaining({ files: [receipt], workspaceId: 'ws-1' }),
    );
  });

  it('hands back the statement already filed when the same file comes again', async () => {
    isBankStatementScan.mockResolvedValue(true);
    statementsService.create.mockRejectedValue(
      new ConflictException({ code: 'STATEMENT_DUPLICATE_FILE', duplicateStatementId: 'old' }),
    );
    statementRepository.findOne.mockResolvedValue({ id: 'old' });

    const onAlreadyFiled = vi.fn();

    const result = await service.upload({
      user,
      workspaceId: 'ws-1',
      files: [file('again.pdf')],
      onAlreadyFiled,
    });

    expect(result.map(s => s.id)).toEqual(['old']);
    expect(onAlreadyFiled).toHaveBeenCalledWith('old');
    expect(statementRepository.findOne).toHaveBeenCalledWith({
      where: { id: 'old', workspaceId: 'ws-1' },
    });
  });

  it('keeps only the JPEG for a statement photographed in HEIC, and both files for a receipt', async () => {
    // Already turned into JPEGs (jpegFromHeic leaves those alone); the HEIC behind each is noted.
    const converted = (name: string) =>
      Object.assign(file(`${name}.jpg`), {
        mimetype: 'image/jpeg',
        heicOriginal: {
          path: `/uploads/${name}.heic`,
          filename: `${name}.heic`,
          originalname: `${name}.HEIC`,
          mimetype: 'image/heic',
          size: 10,
        },
      });
    const statement = converted('statement-photo');
    const receipt = converted('receipt-photo');
    isBankStatementScan.mockImplementation(async (f: Express.Multer.File) => f === statement);
    statementsService.create.mockResolvedValue({ id: 'parsed' });
    statementRepository.findOne.mockResolvedValue(null);
    receiptStatementService.createFromReceiptScan.mockResolvedValue([{ id: 'receipt' }]);

    await service.upload({ user, workspaceId: 'ws-1', files: [statement, receipt] });

    const removed = vi.mocked(unlinkAll).mock.calls.flatMap(([files]) => files.map(f => f.path));
    expect(removed).toEqual(['/uploads/statement-photo.heic']);
  });

  it('keeps the HEIC of a photo read again after a failed reading, and calls it no repeat', async () => {
    const photo = Object.assign(file('unread.jpg'), {
      mimetype: 'image/jpeg',
      heicOriginal: { path: '/uploads/unread.heic' },
    });
    isBankStatementScan.mockResolvedValue(false);
    statementRepository.findOne.mockResolvedValueOnce({ id: 'unread' });
    receiptStatementService.createFromReceiptScan.mockResolvedValueOnce([{ id: 'read' }]);
    const onAlreadyFiled = vi.fn();

    await service.upload({ user, workspaceId: 'ws-1', files: [photo], onAlreadyFiled });

    expect(vi.mocked(unlinkAll).mock.calls.flatMap(([files]) => files)).toEqual([]);
    expect(onAlreadyFiled).not.toHaveBeenCalled();
  });

  it('says which receipt was filed before, and only that one', async () => {
    isBankStatementScan.mockResolvedValue(false);
    statementRepository.findOne.mockResolvedValueOnce({ id: 'old' }).mockResolvedValueOnce(null);
    receiptStatementService.createFromReceiptScan
      .mockResolvedValueOnce([{ id: 'old' }])
      .mockResolvedValueOnce([{ id: 'new' }]);
    const onAlreadyFiled = vi.fn();

    await service.upload({
      user,
      workspaceId: 'ws-1',
      files: [file('seen.jpg'), file('fresh.jpg')],
      onAlreadyFiled,
    });

    expect(onAlreadyFiled.mock.calls).toEqual([['old']]);
  });

  it('uploads a statement again when its earlier copy is in the trash', async () => {
    const again = file('trashed.pdf');
    isBankStatementScan.mockResolvedValue(true);
    statementsService.create
      .mockRejectedValueOnce(
        new ConflictException({ code: 'STATEMENT_DUPLICATE_FILE', duplicateStatementId: 'gone' }),
      )
      .mockResolvedValueOnce({ id: 'new' });
    statementRepository.findOne
      .mockResolvedValueOnce({ id: 'gone', fileHash: 'hash', deletedAt: new Date() })
      .mockResolvedValueOnce(null);

    const result = await service.upload({ user, workspaceId: 'ws-1', files: [again] });

    expect(result.map(s => s.id)).toEqual(['new']);
    expect(statementsService.create).toHaveBeenLastCalledWith(
      user,
      'ws-1',
      again,
      undefined,
      undefined,
      true,
    );
  });

  it('still refuses any other failure', async () => {
    isBankStatementScan.mockResolvedValue(true);
    statementsService.create.mockRejectedValue(new Error('disk full'));

    await expect(
      service.upload({ user, workspaceId: 'ws-1', files: [file('broken.pdf')] }),
    ).rejects.toThrow('disk full');
  });
});
