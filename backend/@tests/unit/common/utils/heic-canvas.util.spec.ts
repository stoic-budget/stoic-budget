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

  it('finds a picture with no declared size unreadable: the decoder would size it from its stream', () => {
    // The grid's tiles (and the grid) lose their size property.
    const bytes = Buffer.from(fixture('black-grid-8192.heic'));
    for (let at = bytes.indexOf('ispe', 0, 'latin1'); at >= 0; at = bytes.indexOf('ispe', at + 4, 'latin1')) {
      bytes.write('xspe', at, 'latin1');
    }
    expect(heicCanvas(bytes)).toEqual({ kind: 'unreadable' });
  });

  it('finds sizes given in two property maps (ipma) unreadable: the decoder joins them', () => {
    const bytes = fixture('black-5000x200.heic');
    const at = bytes.indexOf('ipma', 0, 'latin1') - 4;
    const size = bytes.readUInt32BE(at);
    const twice = Buffer.concat([bytes.subarray(0, at + size), bytes.subarray(at, at + size), bytes.subarray(at + size)]);
    for (const type of ['meta', 'iprp']) {
      const box = twice.indexOf(type, 0, 'latin1') - 4;
      twice.writeUInt32BE(twice.readUInt32BE(box) + size, box);
    }
    expect(heicCanvas(twice)).toEqual({ kind: 'unreadable' });
  });

  describe('a box the file may hold only once, given twice', () => {
    // Listed twice, the decoder reads one of them and a check might read the other.
    const bytes = fixture('black-5000x200.heic');
    const boxOf = (from: Buffer, type: string) => {
      const at = from.indexOf(type, 0, 'latin1') - 4;
      return from.subarray(at, at + from.readUInt32BE(at));
    };
    const empty = (type: string) => Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from(type, 'latin1')]);
    // `extra` added at the end of the last box named, every box named grown to hold it.
    const grown = (boxes: string[], extra: Buffer) => {
      const starts = boxes.map(type => bytes.indexOf(type, 0, 'latin1') - 4);
      const inner = starts[starts.length - 1];
      const end = inner + bytes.readUInt32BE(inner);
      const out = Buffer.concat([bytes.subarray(0, end), extra, bytes.subarray(end)]);
      for (const start of starts) out.writeUInt32BE(out.readUInt32BE(start) + extra.length, start);
      return out;
    };

    it('refuses a grid whose index (meta) is given twice', () => {
      // The patched 1000 × 1000 grid with a second index that says 1000 × 1000.
      expect(heicCanvas(fixture('black-grid-8192-header-1000-index-given-twice.heic'))).toEqual({
        kind: 'unreadable',
      });
    });

    it.each(['meta', 'ftyp'])('refuses a second top-level %s', type => {
      expect(heicCanvas(Buffer.concat([bytes, boxOf(bytes, type)]))).toEqual({ kind: 'unreadable' });
    });

    it('refuses an index (meta) alongside a minimal one (mini)', () => {
      expect(heicCanvas(Buffer.concat([bytes, empty('mini')]))).toEqual({ kind: 'unreadable' });
    });

    it.each(['hdlr', 'iinf', 'iloc', 'iprp', 'pitm'])('refuses a second %s in the index', type => {
      expect(heicCanvas(grown(['meta'], boxOf(bytes, type)))).toEqual({ kind: 'unreadable' });
    });

    it.each(['idat', 'iref'])('refuses two %s boxes in the index', type => {
      expect(heicCanvas(grown(['meta'], Buffer.concat([empty(type), empty(type)])))).toEqual({
        kind: 'unreadable',
      });
    });

    it('refuses a second list of properties (ipco)', () => {
      expect(heicCanvas(grown(['meta', 'iprp'], boxOf(bytes, 'ipco')))).toEqual({ kind: 'unreadable' });
    });

    it('still reads the photo with one of each', () => {
      expect(heicCanvas(grown(['meta'], empty('idat')))).toEqual({ kind: 'size', width: 5000, height: 200 });
    });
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

    it('refuses records of no bytes within the record caps, before looping over them', () => {
      // 10,000 items of 10,000 extents each, every field zero bytes wide: under
      // both caps, so only the zero-width rule stops a loop of 100 million reads.
      refusedFast(fixture('malformed-index-10000x10000.heic'));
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

    it('refuses a grid whose data the decoder could read another way', () => {
      // The patched 1000 × 1000 grid, its index changed two ways so that a reader
      // taking one part of the grid's data, first or last, would see 1000 × 1000.
      refusedFast(fixture('black-grid-8192-header-1000-split-index.heic'));
      refusedFast(fixture('black-grid-8192-header-1000-split-index-2.heic'));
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
