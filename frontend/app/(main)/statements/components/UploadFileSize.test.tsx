import { describe, expect, it } from 'vitest';
import { formatFileBytes } from './UploadFileSize';

describe('formatFileBytes', () => {
  it('reads a small file in bytes, not as 0.00 MB', () => {
    expect(formatFileBytes(312, 'en')).toBe('312 B');
  });

  it('reads a few kilobytes in kB, with one decimal at most', () => {
    expect(formatFileBytes(4300, 'en')).toBe('4.2 kB');
  });

  it('reads a large file in MB', () => {
    expect(formatFileBytes(1.8 * 1024 * 1024, 'en')).toBe('1.8 MB');
  });

  it('reads 0 bytes and a byte below a kilobyte in bytes', () => {
    expect(formatFileBytes(0, 'en')).toBe('0 B');
    expect(formatFileBytes(1023, 'en')).toBe('1,023 B');
  });

  it('rolls 1 MiB minus a byte over to MB instead of 1,024 kB', () => {
    expect(formatFileBytes(1024 * 1024 - 1, 'en')).toBe('1 MB');
  });

  it('writes the figure the way the locale does', () => {
    expect(formatFileBytes(4300, 'de')).toBe('4,2 kB');
  });
});
