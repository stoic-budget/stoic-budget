import { describe, expect, it } from 'vitest';
import { isScanFile, SCAN_FILE_ACCEPT } from './statement-expense-drawer';

describe('SCAN_FILE_ACCEPT', () => {
  it('names each image type beside HEIC, so Safari on a Mac does not convert them', () => {
    expect(SCAN_FILE_ACCEPT.split(',')).toEqual(
      expect.arrayContaining(['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'image/bmp']),
    );
  });
});

describe('isScanFile', () => {
  it('takes an iPhone photo dropped with no type, by its name', () => {
    expect(isScanFile({ name: 'IMG_0001.HEIC', type: '' })).toBe(true);
    expect(isScanFile({ name: 'IMG_0002.heif', type: '' })).toBe(true);
    expect(isScanFile({ name: 'IMG_0003.HEIC', type: 'image/heic' })).toBe(true);
  });

  it('takes a bank export with no type by its name, and leaves other files out', () => {
    expect(isScanFile({ name: 'export.ofx', type: '' })).toBe(true);
    expect(isScanFile({ name: 'notes.docx', type: '' })).toBe(false);
  });
});
