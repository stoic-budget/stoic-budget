import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';

interface ThumbnailErrorLike {
  getStatus?: () => number;
  response?: { message?: string };
  message?: string;
}

/** Answers a failed `GET /statements/:id/thumbnail`: retry later, bad request, or nothing there. */
export function sendThumbnailError(res: Response, error: unknown): void {
  const thumbnailError: ThumbnailErrorLike =
    typeof error === 'object' && error !== null ? (error as ThumbnailErrorLike) : {};

  // Try to infer HTTP status from Nest HttpException if present
  const statusCode =
    typeof thumbnailError.getStatus === 'function' ? thumbnailError.getStatus() : null;
  // Prefer structured response message when available, otherwise fallback to generic message
  const message =
    thumbnailError.response?.message || thumbnailError.message || 'Thumbnail not available';

  // If generation failed on the server side (transient), tell client to retry later and cache briefly
  if (
    (statusCode === HttpStatus.BAD_REQUEST &&
      String(message).toLowerCase().includes('failed to generate')) ||
    String(message).toLowerCase().includes('failed to generate')
  ) {
    // Suggest client to retry after 60 seconds and cache the negative result briefly to avoid hammering
    res.setHeader('Retry-After', '60');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
      error: {
        code: 'THUMBNAIL_GENERATION_FAILED',
        message: String(message),
      },
    });
    return;
  }

  // If the service indicated a bad request (e.g. not a PDF), forward a 400 with message
  if (statusCode === HttpStatus.BAD_REQUEST) {
    res.status(HttpStatus.BAD_REQUEST).json({
      error: {
        code: 'BAD_REQUEST',
        message: String(message),
      },
    });
    return;
  }

  // Default fallback: not found (thumbnail not available). Cache briefly to reduce repeated attempts.
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.setHeader('Retry-After', '60');
  res.status(HttpStatus.NOT_FOUND).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Thumbnail not available',
    },
  });
}
