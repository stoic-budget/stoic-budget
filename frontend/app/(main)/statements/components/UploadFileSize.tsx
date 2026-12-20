'use client';

import type React from 'react';
import { useLocale } from '@/app/i18n';

/** A file's size in the unit that reads: "312 B", "4.2 kB", "1.8 MB". Never "0.00 MB". */
export function formatFileBytes(bytes: number, locale: string): string {
  const kilobytes = bytes / 1024;
  // Pick the unit from the rounded figure, so 1 MiB minus a byte reads "1 MB", not "1,024 kB".
  const unit = bytes < 1024 ? 'B' : Math.round(kilobytes * 10) / 10 < 1024 ? 'kB' : 'MB';
  const value = unit === 'B' ? bytes : unit === 'kB' ? kilobytes : kilobytes / 1024;
  const figure = new Intl.NumberFormat(locale, {
    maximumFractionDigits: unit === 'B' ? 0 : 1,
  }).format(value);
  return `${figure} ${unit}`;
}

/** The size under a chosen file's name in the upload drawer. */
export function UploadFileSize({ bytes }: { bytes: number }): React.JSX.Element {
  const { locale } = useLocale();
  return (
    <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
      {formatFileBytes(bytes, locale)}
    </span>
  );
}
