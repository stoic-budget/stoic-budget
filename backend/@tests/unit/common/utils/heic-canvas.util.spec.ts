import * as fs from 'node:fs';
import * as path from 'node:path';
import { heicCanvas } from '@/common/utils/heic-canvas.util';

const fixture = (name: string) =>
  fs.readFileSync(path.join(__dirname, '../../../fixtures/images', name));

describe('heicCanvas', () => {
  it('reads a single image by its header', () => {
    expect(heicCanvas(fixture('acme-receipt.heic'))).toEqual({ kind: 'size', width: 480, height: 640 });
    expect(heicCanvas(fixture('black-5000x200.heic'))).toEqual({ kind: 'size', width: 5000, height: 200 });
  });

  it("reads a grid by the grid's own output size, the canvas the decoder allocates", () => {
    // 16 × 16 tiles of 512 px, all black: 40 KB on disk, 67 megapixels decoded.
    expect(heicCanvas(fixture('black-grid-8192.heic'))).toEqual({ kind: 'size', width: 8192, height: 8192 });
  });

  it('finds a grid whose header says less than the grid holds unreadable', () => {
    // The same file with its header patched to 1000 × 1000.
    expect(heicCanvas(fixture('black-grid-8192-header-1000.heic'))).toEqual({ kind: 'unreadable' });
  });

  it('checks every grid, not only the primary image: the decoder may lay out another first', () => {
    // A 64 × 64 primary, and before it an 8192 × 8192 grid whose header says 1000 × 1000.
    expect(heicCanvas(fixture('black-grid-lie-behind-small-primary.heic'))).toEqual({
      kind: 'unreadable',
    });
  });

  it('finds a file it cannot read the boxes of unreadable', () => {
    expect(heicCanvas(fixture('acme-receipt.heic').subarray(0, 300))).toEqual({ kind: 'unreadable' });
    expect(heicCanvas(Buffer.from('not a photo at all'))).toEqual({ kind: 'unreadable' });
  });
});
