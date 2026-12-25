import { BadRequestException, type Logger, ServiceUnavailableException } from '@nestjs/common';
import { appError } from '@/common/errors/app-error';
import { receiptPhotoFailureReply } from '@/modules/telegram/receipt-photo-failure';

describe('receiptPhotoFailureReply', () => {
  const logger = { warn: vi.fn(), error: vi.fn() } as unknown as Logger;

  it('says a HEIC photo could not be read', () => {
    const error = new BadRequestException(appError('FILE_HEIC_UNSUPPORTED'));

    expect(receiptPhotoFailureReply('en', error, logger)).toBe(
      "Couldn't read this HEIC photo. Save it as JPEG and send it again.",
    );
  });

  it('says how large a HEIC photo is and how large one can be', () => {
    const error = new BadRequestException(
      appError('FILE_HEIC_TOO_LARGE', { megapixels: 48.8, limit: 25 }),
    );

    expect(receiptPhotoFailureReply('de', error, logger)).toBe(
      'Dieses Foto hat 48.8 Megapixel; HEIC-Fotos werden bis 25 Megapixel gelesen. Senden Sie es mit geringerer Auflösung oder als JPEG.',
    );
  });

  it('says the server is busy turning photos, and to send it again', () => {
    const error = new ServiceUnavailableException(appError('FILE_HEIC_BUSY'));

    expect(receiptPhotoFailureReply('en', error, logger)).toBe(
      'The server is busy turning photos into JPEG. Try again in a minute.',
    );
  });

  it('gives the general failure for anything else', () => {
    expect(receiptPhotoFailureReply('en', new Error('socket hang up'), logger)).toBe(
      'Could not process the photo. Try again or upload it through the web app.',
    );
  });
});
