import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import sharp from 'sharp';
import type { Repository } from 'typeorm';
import { resolveUploadsDir } from '@/common/utils/uploads.util';
import { type Receipt, ReceiptSource } from '@/entities';
import { scaleReceiptImage } from '@/modules/receipts/helpers/scale-receipt-image';
import { receiptFromFile } from '@/modules/receipts/receipt-from-file';

const FIXTURE = path.join(__dirname, '../../../fixtures/images/acme-receipt.heic');

describe('receiptFromFile', () => {
  const repository = { create: (fields: Partial<Receipt>) => fields } as unknown as Repository<Receipt>;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(resolveUploadsDir(), 'receipt-heic-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reads and shows a HEIC photo as the JPEG made from it, and keeps the photo as its second file', async () => {
    const filename = `${randomUUID()}.heic`;
    const sentPath = path.join(dir, filename);
    fs.copyFileSync(FIXTURE, sentPath);
    const size = fs.statSync(sentPath).size;
    const file = {
      originalname: 'IMG_0001.HEIC',
      mimetype: 'image/heic',
      size,
      filename,
      path: sentPath,
    } as Express.Multer.File;

    const receipt = await receiptFromFile(repository, {
      userId: 'user-1',
      workspaceId: 'workspace-1',
      source: ReceiptSource.TELEGRAM,
      file,
    });

    expect(receipt.subject).toBe('IMG_0001.jpg');
    expect(receipt.attachmentPaths).toEqual([file.path, sentPath]);
    expect(receipt.metadata?.attachments).toEqual([
      { id: file.filename, filename: 'IMG_0001.jpg', mimeType: 'image/jpeg', size: file.size },
      { id: filename, filename: 'IMG_0001.HEIC', mimeType: 'image/heic', size },
    ]);

    // What OCR, the preview and the thumbnail read is the first file: a JPEG.
    const first = fs.readFileSync(receipt.attachmentPaths[0]);
    expect((await sharp(first).metadata()).format).toBe('jpeg');
    const thumbnail = await scaleReceiptImage(first, 200);
    expect(thumbnail?.mimeType).toBe('image/webp');
    const { width, height } = await sharp(thumbnail?.data).metadata();
    expect({ width, height }).toEqual({ width: 200, height: 267 });
  });

  it('keeps any other file as the one file it is', async () => {
    const file = {
      originalname: 'receipt.jpg',
      mimetype: 'image/jpeg',
      size: 3,
      filename: 'stored.jpg',
      path: path.join(dir, 'stored.jpg'),
    } as Express.Multer.File;
    fs.writeFileSync(file.path, Buffer.from([0xff, 0xd8, 0xff]));

    const receipt = await receiptFromFile(repository, {
      userId: 'user-1',
      workspaceId: 'workspace-1',
      source: ReceiptSource.UPLOAD,
      file,
    });

    expect(receipt.attachmentPaths).toEqual([file.path]);
    expect(receipt.metadata?.attachments).toEqual([
      { id: 'stored.jpg', filename: 'receipt.jpg', mimeType: 'image/jpeg', size: 3 },
    ]);
  });
});
