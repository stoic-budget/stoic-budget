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

  describe('a malformed index (iloc)', () => {
    // Each takes no time and no memory to refuse: the counts in the box are checked
    // against the bytes that would hold them before anything is read in a loop.
    const refusedFast = (bytes: Buffer) => {
      const started = performance.now();
      const heapBefore = process.memoryUsage().heapUsed;
      expect(heicCanvas(bytes)).toEqual({ kind: 'unreadable' });
      expect(performance.now() - started).toBeLessThan(100);
      expect(process.memoryUsage().heapUsed - heapBefore).toBeLessThan(20 * 1024 * 1024);
    };

    it('refuses records of no bytes that a loop would never get past', () => {
      // 100 items, each claiming 65,535 extents written in zero-byte fields.
      refusedFast(fixture('malformed-index-100.heic'));
      refusedFast(fixture('malformed-index-same-id.heic'));
    });

    it('refuses a real photo whose index field sizes were zeroed, fast', () => {
      // One byte changed in a tiled photo: the item records no longer line up.
      const bytes = Buffer.from(fixture('black-grid-8192.heic'));
      bytes[bytes.indexOf('iloc', 0, 'latin1') + 8] = 0x00;
      refusedFast(bytes);
    });

    it('refuses an item located twice', () => {
      // A second entry for the grid says 1000 × 1000, as its patched header does.
      refusedFast(fixture('black-grid-8192-header-1000-second-location.heic'));
    });

    it('refuses an item described twice', () => {
      // The third tile described with the second tile's id.
      refusedFast(fixture('black-grid-8192-item-described-twice.heic'));
    });

    it('refuses an item given properties twice', () => {
      // The third tile's properties listed under the second tile's id.
      refusedFast(fixture('black-grid-8192-properties-given-twice.heic'));
    });

    it('refuses more items or extents than the box has bytes for', () => {
      const bytes = Buffer.from(fixture('malformed-index-100.heic'));
      const iloc = bytes.indexOf('iloc', 0, 'latin1');
      // Four-byte offsets and lengths: 65,535 extents would take 512 KB, the box has a few hundred bytes.
      bytes[iloc + 8] = 0x44;
      refusedFast(bytes);
      // 65,535 items in a box that holds 100.
      bytes[iloc + 8] = 0x00;
      bytes.writeUInt16BE(0xffff, iloc + 10);
      refusedFast(bytes);
    });
  });
});
