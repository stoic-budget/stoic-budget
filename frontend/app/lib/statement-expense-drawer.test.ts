import { describe, expect, it } from 'vitest';
import { isScanFile } from './statement-expense-drawer';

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
