import type { Mock } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  assertReceiptFileSupported,
  removeUploadedFile,
  validateFile,
  validateFiles,
} from '../../../../src/common/utils/file-validator.util';
import { WebhookInboundService } from '../../../../src/modules/webhooks/webhook-inbound.service';

// Base64 uploads are written to the uploads directory; keep them out of the real one.
const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbound-spec-'));
const previousUploadsDir = process.env.UPLOADS_DIR;
process.env.UPLOADS_DIR = uploadsDir;

vi.mock('../../../../src/common/utils/file-validator.util', () => ({
  validateFiles: vi.fn(),
  validateFile: vi.fn(),
  assertReceiptFileSupported: vi.fn(),
  removeUploadedFile: vi.fn(),
}));

const endpoint = {
  id: 'ep-1',
  workspaceId: 'ws-1',
  defaultWalletId: 'wallet-default',
  defaultBranchId: null,
} as any;
const owner = { id: 'user-1' };
const multipartFile = { path: '/uploads/abc.pdf', originalname: 'a.pdf' } as any;
const toBase64 = (text: string) => Buffer.from(text).toString('base64');

describe('WebhookInboundService', () => {
  const memberRepo = { findOne: vi.fn() };
  const statementsService = { create: vi.fn() };
  const receiptsService = { createFromUpload: vi.fn() };
  const service = new WebhookInboundService(
    memberRepo as any,
    statementsService as any,
    receiptsService as any,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    memberRepo.findOne.mockResolvedValue({ user: owner });
    (validateFiles as Mock).mockResolvedValue(undefined);
    (validateFile as Mock).mockImplementation(() => undefined);
    (assertReceiptFileSupported as Mock).mockImplementation(() => undefined);
  });

  afterAll(() => {
    process.env.UPLOADS_DIR = previousUploadsDir;
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  });

  describe('uploadStatement', () => {
    it('validates the file and keeps it once the statement is created', async () => {
      statementsService.create.mockResolvedValue({ id: 'st-1', status: 'uploaded' });

      await service.uploadStatement(endpoint, multipartFile, {});

      expect(validateFiles).toHaveBeenCalledWith([multipartFile]);
      expect(statementsService.create).toHaveBeenCalledWith(
        owner,
        'ws-1',
        multipartFile,
        'wallet-default',
        undefined,
        true,
      );
      expect(removeUploadedFile).not.toHaveBeenCalled();
    });

    it('keeps a base64 upload on disk: the statement points at it', async () => {
      statementsService.create.mockResolvedValue({ id: 'st-1', status: 'uploaded' });
      const content = 'OFXHEADER:100\nDATA:OFXSGML\n<OFX></OFX>';

      await service.uploadStatement(endpoint, null, {
        fileBase64: Buffer.from(content).toString('base64'),
        fileName: 'bank.ofx',
      });

      const file = statementsService.create.mock.calls[0][2];
      expect(file.mimetype).toBe('application/x-ofx');
      expect(fs.readFileSync(file.path, 'utf8')).toBe(content);
      expect(removeUploadedFile).not.toHaveBeenCalled();
    });

    it('removes the file when the statement is refused', async () => {
      statementsService.create.mockRejectedValue(new ConflictException('duplicate'));

      await expect(service.uploadStatement(endpoint, multipartFile, {})).rejects.toThrow(
        ConflictException,
      );
      expect(removeUploadedFile).toHaveBeenCalledWith(multipartFile);
    });

    it('never creates a statement from a file that fails validation', async () => {
      (validateFiles as Mock).mockRejectedValue(new BadRequestException('bad type'));

      await expect(service.uploadStatement(endpoint, multipartFile, {})).rejects.toThrow(
        BadRequestException,
      );
      expect(statementsService.create).not.toHaveBeenCalled();
    });

    it('asks for a file when neither multipart nor base64 is sent', async () => {
      await expect(service.uploadStatement(endpoint, null, {})).rejects.toThrow(
        'No file provided',
      );
    });
  });

  describe('uploadReceipt', () => {
    it('keeps the file once the receipt is created', async () => {
      receiptsService.createFromUpload.mockResolvedValue({ id: 'r-1', status: 'parsed' });

      await service.uploadReceipt(endpoint, multipartFile, { language: 'en' });

      expect(receiptsService.createFromUpload).toHaveBeenCalledWith({
        userId: 'user-1',
        workspaceId: 'ws-1',
        files: [multipartFile],
        language: 'en',
      });
      expect(removeUploadedFile).not.toHaveBeenCalled();
    });

    it('refuses a file the receipt upload in the app refuses (#2105)', async () => {
      const actual = await vi.importActual<
        typeof import('../../../../src/common/utils/file-validator.util')
      >('../../../../src/common/utils/file-validator.util');
      (validateFile as Mock).mockImplementation(actual.validateFile);
      (assertReceiptFileSupported as Mock).mockImplementation(actual.assertReceiptFileSupported);
      const spreadsheet = {
        fileBase64: toBase64('Date,Amount\n2026-12-01,10\n'),
        fileName: 'expenses.csv',
      };
      const pdfNamedAsPhoto = {
        fileBase64: toBase64('%PDF-1.7\nACME Store\n%%EOF'),
        fileName: 'receipt.jpg',
      };

      for (const dto of [spreadsheet, pdfNamedAsPhoto]) {
        await expect(service.uploadReceipt(endpoint, null, dto)).rejects.toThrow(
          BadRequestException,
        );
      }
      expect(receiptsService.createFromUpload).not.toHaveBeenCalled();
      expect(removeUploadedFile).toHaveBeenCalledTimes(2);
    });

    it('takes a photo, a PDF sent without a name and an e-invoice XML (#2105)', async () => {
      const actual = await vi.importActual<
        typeof import('../../../../src/common/utils/file-validator.util')
      >('../../../../src/common/utils/file-validator.util');
      (validateFile as Mock).mockImplementation(actual.validateFile);
      (assertReceiptFileSupported as Mock).mockImplementation(actual.assertReceiptFileSupported);
      const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.alloc(24),
      ]).toString('base64');
      const accepted = [
        { fileBase64: png },
        { fileBase64: toBase64('%PDF-1.7\nACME Store\n%%EOF') },
        {
          fileBase64: toBase64(
            '<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"><ID>ACME-1</ID></Invoice>',
          ),
          fileName: 'acme.xml',
        },
      ];

      for (const dto of accepted) {
        await service.uploadReceipt(endpoint, null, dto);
      }
      const types = receiptsService.createFromUpload.mock.calls.map(
        ([call]: [{ files: Express.Multer.File[] }]) => call.files[0].mimetype,
      );
      expect(types).toEqual(['image/png', 'application/pdf', 'application/xml']);
      expect(removeUploadedFile).not.toHaveBeenCalled();
    });

    it('reads the type from the first bytes when the name is missing, empty or has no extension (#2105)', async () => {
      const actual = await vi.importActual<
        typeof import('../../../../src/common/utils/file-validator.util')
      >('../../../../src/common/utils/file-validator.util');
      (validateFile as Mock).mockImplementation(actual.validateFile);
      (assertReceiptFileSupported as Mock).mockImplementation(actual.assertReceiptFileSupported);
      const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(28)]);
      const bmp = Buffer.concat([Buffer.from('BM'), Buffer.alloc(30)]).toString('base64');
      const xml = toBase64(
        '<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"><ID>ACME-2</ID></Invoice>',
      );
      const accepted = [
        { fileBase64: xml },
        { fileBase64: bmp },
        { fileBase64: jpeg.toString('base64'), fileName: '' },
        { fileBase64: jpeg.toString('base64'), fileName: 'receipt' },
      ];
      for (const dto of accepted) {
        await service.uploadReceipt(endpoint, null, dto);
      }
      // A multipart photo sent as application/octet-stream is read by its bytes too.
      const sent = path.join(uploadsDir, 'acme-photo');
      fs.writeFileSync(sent, jpeg);
      await service.uploadReceipt(
        endpoint,
        { path: sent, originalname: 'acme-photo', mimetype: 'application/octet-stream', size: jpeg.length } as any,
        {},
      );

      const types = receiptsService.createFromUpload.mock.calls.map(
        ([call]: [{ files: Express.Multer.File[] }]) => call.files[0].mimetype,
      );
      expect(types).toEqual(['application/xml', 'image/bmp', 'image/jpeg', 'image/jpeg', 'image/jpeg']);
      expect(removeUploadedFile).not.toHaveBeenCalled();
    });

    it('takes a dot in a time, date or year for part of the name, not an extension (#2105)', async () => {
      const actual = await vi.importActual<
        typeof import('../../../../src/common/utils/file-validator.util')
      >('../../../../src/common/utils/file-validator.util');
      (validateFile as Mock).mockImplementation(actual.validateFile);
      (assertReceiptFileSupported as Mock).mockImplementation(actual.assertReceiptFileSupported);
      const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(28)]);
      const fileBase64 = jpeg.toString('base64');

      for (const fileName of ['Screenshot 2026-12-05 at 12.05.33', 'Scan 12.05', 'receipt.2026']) {
        await service.uploadReceipt(endpoint, null, { fileBase64, fileName });
      }
      // An extension the webhook knows is still held against the bytes.
      await expect(
        service.uploadReceipt(endpoint, null, { fileBase64, fileName: 'receipt.xlsx' }),
      ).rejects.toThrow(BadRequestException);

      const types = receiptsService.createFromUpload.mock.calls.map(
        ([call]: [{ files: Express.Multer.File[] }]) => call.files[0].mimetype,
      );
      expect(types).toEqual(['image/jpeg', 'image/jpeg', 'image/jpeg']);
    });

    it('removes the file when the receipt is refused', async () => {
      receiptsService.createFromUpload.mockRejectedValue(new Error('parse failed'));

      await expect(service.uploadReceipt(endpoint, multipartFile, {})).rejects.toThrow(
        'parse failed',
      );
      expect(removeUploadedFile).toHaveBeenCalledWith(multipartFile);
    });
  });
});
