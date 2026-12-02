import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { buildContentDisposition } from '../../common/utils/http-file.util';
import type { ReceiptThumbnail } from './services/receipt-documents.service';

/** Answers `GET /receipts/:id/thumbnail`: the image, or why there is none. */
export function sendReceiptThumbnail(res: Response, thumbnail: ReceiptThumbnail) {
  if (thumbnail.kind === 'image') {
    res.setHeader('Content-Type', thumbnail.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.send(thumbnail.data);
  }
  res.setHeader('Cache-Control', 'public, max-age=60');
  if (thumbnail.kind === 'missing') {
    return res.status(HttpStatus.NOT_FOUND).json({ error: thumbnail.error });
  }
  res.setHeader('Retry-After', '60');
  return res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
    error: { code: 'THUMBNAIL_GENERATION_FAILED', message: 'Failed to generate thumbnail' },
  });
}

/** Answers `GET /receipts/:id/file`: the receipt's file inline, or 404. */
export function sendReceiptFile(
  res: Response,
  payload: { buffer: Buffer; fileName: string; mimeType: string } | null,
) {
  if (!payload) {
    return res.status(HttpStatus.NOT_FOUND).json({ error: 'Receipt file not found' });
  }
  res.setHeader('Content-Type', payload.mimeType);
  res.setHeader('Content-Disposition', buildContentDisposition('inline', payload.fileName));
  res.setHeader('Cache-Control', 'private, max-age=600');
  return res.send(payload.buffer);
}
