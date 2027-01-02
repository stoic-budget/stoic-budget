import type { Repository } from 'typeorm';
import type { CaptureLocation } from '../../common/utils/capture-location.util';
import { heicOriginalOf, jpegFromHeic } from '../../common/utils/heic-to-jpeg.util';
import { Receipt, ReceiptSource, ReceiptStatus } from '../../entities';

/**
 * A new receipt for an uploaded file, not yet saved. A HEIC photo is turned
 * into a JPEG first (refused with a plain reason when it cannot be read): the
 * JPEG is the file read, scaled and shown, and the photo as sent is kept as
 * the receipt's second file.
 */
export async function receiptFromFile(
  repository: Repository<Receipt>,
  params: {
    userId: string;
    workspaceId: string;
    source: ReceiptSource;
    file: Express.Multer.File;
    language?: string;
    captureLocation?: CaptureLocation;
  },
): Promise<Receipt> {
  await jpegFromHeic(params.file);
  const original = heicOriginalOf(params.file);
  const files = original ? [params.file, original] : [params.file];
  return repository.create({
    userId: params.userId,
    workspaceId: params.workspaceId,
    source: params.source,
    messageId: null,
    subject: params.file.originalname,
    sender:
      params.source === ReceiptSource.SCAN
        ? 'camera-scan'
        : params.source === ReceiptSource.TELEGRAM
          ? 'telegram'
          : 'manual-upload',
    receivedAt: new Date(),
    status: ReceiptStatus.NEW,
    attachmentPaths: files.map(file => file.path),
    metadata: {
      attachments: files.map(file => ({
        id: file.filename,
        filename: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
      })),
      ...(params.captureLocation
        ? {
            captureLocation: {
              ...params.captureLocation,
              source: 'device' as const,
              capturedAt: new Date().toISOString(),
            },
          }
        : {}),
    },
    language: params.language && params.language !== 'auto' ? params.language : null,
    extractionMethod: null,
    confidence: null,
    isDuplicate: false,
  });
}
