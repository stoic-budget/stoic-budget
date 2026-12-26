import { HttpException, type Logger } from '@nestjs/common';
import { isAppErrorBody } from '../../common/errors/app-error';
import { renderTelegramMessage } from './telegram-translations';

/**
 * The reply to a receipt photo that could not be taken, logged: a HEIC photo
 * that could not be decoded, is too large, needs more memory than the server
 * gives it, met a busy server or one that failed to convert it says so;
 * anything else gets the general failure.
 */
export function receiptPhotoFailureReply(locale: string, error: unknown, logger: Logger): string {
  const response = error instanceof HttpException ? error.getResponse() : null;
  const body = isAppErrorBody(response) ? response : null;
  const code = body?.code;
  if (code === 'FILE_HEIC_UNSUPPORTED') {
    logger.warn(`Telegram receipt photo refused: ${code}`);
    return renderTelegramMessage(locale, 'receipt_heic_unreadable');
  }
  if (code === 'FILE_HEIC_TOO_LARGE') {
    logger.warn(`Telegram receipt photo refused: ${code}`);
    return renderTelegramMessage(locale, 'receipt_heic_too_large', body?.params ?? {});
  }
  if (code === 'FILE_HEIC_BUSY') {
    logger.warn(`Telegram receipt photo refused: ${code}`);
    return renderTelegramMessage(locale, 'receipt_heic_busy');
  }
  if (code === 'FILE_HEIC_OVER_MEMORY') {
    logger.warn(`Telegram receipt photo refused: ${code}`);
    return renderTelegramMessage(locale, 'receipt_heic_over_memory');
  }
  if (code === 'FILE_HEIC_CONVERT_FAILED') {
    logger.warn(`Telegram receipt photo refused: ${code}`);
    return renderTelegramMessage(locale, 'receipt_heic_failed');
  }
  const message = error instanceof Error ? error.message : String(error);
  logger.error(`Failed to handle Telegram receipt image: ${message}`);
  return renderTelegramMessage(locale, 'receipt_photo_failed');
}
