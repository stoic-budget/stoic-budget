/**
 * The picture a HEIC/HEIF file says it holds, read from its boxes (ISO BMFF)
 * before any pixel is decoded. The decoder sizes its canvas from a grid or
 * overlay's own output size, not from the `ispe` header, and checks that the
 * two agree only after the whole canvas is allocated. A file whose header says
 * 1000 × 1000 over a 24576 × 24576 grid would take about 1 GB to find out.
 */
export type HeicCanvas = { kind: 'size'; width: number; height: number } | { kind: 'unreadable' };

type Box = { type: string; body: number; end: number };
type Location = { method: number; base: number; offset: number; length: number };

// Every count in the file is checked against the bytes that would have to hold
// it, and capped: a few kilobytes must not make this walk millions of records.
// Phone photos have a few hundred items at most (one per tile).
const MAX_RECORDS = 10_000;

/** Item types holding a coded picture of their own, each with a declared size (`ispe`). */
const CODED = new Set(['hvc1', 'av01', 'avc1', 'vvc1', 'jpeg', 'j2k1', 'unci']);

const refuse = (what: string): never => {
  throw new RangeError(what);
};

function boxesIn(buffer: Buffer, start: number, end: number): Box[] {
  const found: Box[] = [];
  let at = start;
  while (at + 8 <= end) {
    if (found.length >= MAX_RECORDS) refuse('too many boxes');
    let size = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    let body = at + 8;
    if (size === 1) {
      size = Number(buffer.readBigUInt64BE(at + 8));
      body = at + 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < body - at) throw new RangeError(`box ${type} is shorter than its header`);
    found.push({ type, body, end: Math.min(at + size, end) });
    at += size;
  }
  return found;
}

/**
 * The one box of each type a file may hold once. Listed twice, the decoder
 * reads one of them and a check might read the other.
 */
function once(boxes: Box[], types: string[]): Map<string, Box> {
  const found = new Map<string, Box>();
  for (const box of boxes) {
    if (!types.includes(box.type)) continue;
    if (found.has(box.type)) refuse(`more than one ${box.type}`);
    found.set(box.type, box);
  }
  return found;
}

/** Reads big-endian fields of 0, 1, 2, 4 or 8 bytes one after another, never past `end`. */
class Fields {
  constructor(
    private readonly buffer: Buffer,
    public at: number,
    private readonly end: number,
  ) {}
  /** The bytes not read yet. */
  get left(): number {
    return this.end - this.at;
  }
  read(bytes: number): number {
    const at = this.at;
    if (at + bytes > this.end) refuse('field past the end of its box');
    this.at += bytes;
    if (bytes === 0) return 0;
    if (bytes === 1) return this.buffer.readUInt8(at);
    if (bytes === 2) return this.buffer.readUInt16BE(at);
    if (bytes === 4) return this.buffer.readUInt32BE(at);
    if (bytes === 8) return Number(this.buffer.readBigUInt64BE(at));
    throw new RangeError(`no field of ${bytes} bytes`);
  }
}

/** Where each of the `wanted` items keeps its data: one extent, of a length. */
function locations(buffer: Buffer, iloc: Box, wanted: Set<number>): Map<number, Location> {
  const version = buffer[iloc.body];
  const f = new Fields(buffer, iloc.body + 4, iloc.end);
  const sizes = f.read(1);
  const more = f.read(1);
  const [offsetSize, lengthSize, baseSize] = [sizes >> 4, sizes & 15, more >> 4];
  const indexSize = version === 1 || version === 2 ? more & 15 : 0;
  const idSize = version < 2 ? 2 : 4;
  const extentSize = indexSize + offsetSize + lengthSize;
  const itemSize = idSize + (version === 1 || version === 2 ? 2 : 0) + 2 + baseSize + 2;
  const count = f.read(idSize);
  if (count > MAX_RECORDS || count * itemSize > f.left) refuse('more items than the box holds');
  const found = new Map<number, Location>();
  const seen = new Set<number>();
  for (let n = count; n > 0; n--) {
    const id = f.read(idSize);
    // Listed twice, the decoder takes one entry and a check might read the other.
    if (seen.has(id)) refuse('an item located twice');
    seen.add(id);
    const method = version === 1 || version === 2 ? f.read(2) & 15 : 0;
    f.read(2); // data reference index
    const base = f.read(baseSize);
    const extents = f.read(2);
    // An extent of no bytes would be read without moving on.
    if (extents > 0 && extentSize === 0) refuse('extents without fields');
    if (extents > MAX_RECORDS || extents * extentSize > f.left)
      refuse('more extents than the box holds');
    let last = { offset: 0, length: 0 };
    for (let e = extents; e > 0; e--) {
      f.read(indexSize);
      last = { offset: f.read(offsetSize), length: f.read(lengthSize) };
    }
    if (!wanted.has(id)) continue;
    // A grid's or overlay's data must be one extent with a length: then the
    // bytes read here are the bytes the decoder reads.
    if (extents !== 1 || last.length === 0) refuse('item data in pieces');
    found.set(id, { method, base, ...last });
  }
  return found;
}

/** The first bytes of an item's data, where a grid or overlay keeps its output size. */
function itemStart(buffer: Buffer, where: Location, idat: Box | undefined): Buffer {
  // In the file (0) or in `idat` (1); the decoder refuses anything else, and so does this.
  if (where.method > 1 || (where.method === 1 && !idat)) refuse('item data out of reach');
  const [from, to] = where.method === 1 && idat ? [idat.body, idat.end] : [0, buffer.length];
  const start = from + where.base + where.offset;
  if (start + where.length > to) refuse('item data out of reach');
  return buffer.subarray(start, start + where.length);
}

/** A grid's or overlay's output size, the canvas the decoder allocates for it. */
function outputSize(type: string, data: Buffer): [number, number] {
  const f = new Fields(data, 0, data.length);
  f.read(1); // version
  const wide = (f.read(1) & 1) === 1 ? 4 : 2;
  if (type === 'grid')
    f.read(2); // rows and columns, each less one
  else f.read(8); // four fill colour channels
  return [f.read(wide), f.read(wide)];
}

/**
 * The size of the largest picture the decoder may lay out for this file: any
 * image's declared size, or a grid or overlay's canvas, whichever image is
 * decoded (not only the primary one: the decoder may pick another first).
 * Unreadable when the boxes cannot be read, when any grid or overlay's
 * canvas disagrees with its own header, or wherever the decoder could read the
 * file another way than this does (a picture with no declared size, a canvas
 * kept in pieces, a box given twice).
 */
export function heicCanvas(buffer: Buffer): HeicCanvas {
  try {
    const top = once(boxesIn(buffer, 0, buffer.length), ['ftyp', 'meta', 'mini']);
    const meta = top.get('meta');
    if (!meta || top.has('mini')) return { kind: 'unreadable' };
    const inMeta = once(boxesIn(buffer, meta.body + 4, meta.end), [
      'hdlr',
      'iinf',
      'iloc',
      'idat',
      'iprp',
      'iref',
      'pitm',
    ]);
    const iinf = inMeta.get('iinf');
    const iprp = inMeta.get('iprp');
    const inIprp = iprp ? boxesIn(buffer, iprp.body, iprp.end) : [];
    const ipco = once(inIprp, ['ipco']).get('ipco');
    const ipmas = inIprp.filter(b => b.type === 'ipma');
    // The decoder joins every `ipma`; one read here could miss a size given in another.
    if (!(iinf && ipco && ipmas.length === 1)) return { kind: 'unreadable' };
    const ipma = ipmas[0];

    // Items laid out from others: a grid of tiles, an overlay of images.
    const composed = new Map<number, string>();
    const coded = new Set<number>();
    const items = new Set<number>();
    const iinfVersion = buffer[iinf.body];
    for (const infe of boxesIn(buffer, iinf.body + (iinfVersion === 0 ? 6 : 8), iinf.end)) {
      const version = buffer[infe.body];
      if (infe.type !== 'infe' || version < 2) continue;
      const id =
        version === 2 ? buffer.readUInt16BE(infe.body + 4) : buffer.readUInt32BE(infe.body + 4);
      if (items.has(id)) refuse('an item described twice');
      items.add(id);
      const typeAt = infe.body + (version === 2 ? 8 : 10);
      const type = buffer.toString('latin1', typeAt, typeAt + 4);
      if (type === 'grid' || type === 'iovl') composed.set(id, type);
      if (CODED.has(type)) coded.add(id);
    }

    // Each item's declared size (its `ispe`), and the largest of them all.
    const properties = boxesIn(buffer, ipco.body, ipco.end);
    const sizeOf = (index: number): [number, number] | null => {
      const box = properties[index - 1];
      return box?.type === 'ispe'
        ? [buffer.readUInt32BE(box.body + 4), buffer.readUInt32BE(box.body + 8)]
        : null;
    };
    const headers = new Map<number, [number, number]>();
    const ipmaVersion = buffer[ipma.body];
    const wideIndex = (buffer.readUInt32BE(ipma.body) & 1) === 1;
    const f = new Fields(buffer, ipma.body + 4, ipma.end);
    const entries = f.read(4);
    // An entry is at least an id and a count of associations.
    if (entries > MAX_RECORDS || entries * 3 > f.left) refuse('more entries than the box holds');
    const associated = new Set<number>();
    for (let n = entries; n > 0; n--) {
      const id = f.read(ipmaVersion < 1 ? 2 : 4);
      if (associated.has(id)) refuse('an item given properties twice');
      associated.add(id);
      for (let a = f.read(1); a > 0; a--) {
        const size = sizeOf(wideIndex ? f.read(2) & 0x7fff : f.read(1) & 0x7f);
        if (size) headers.set(id, size);
      }
    }
    // Without a declared size the decoder lays a picture out at whatever its
    // stream says, which nothing here reads (a tile of a grid as much as a photo).
    for (const id of coded) if (!headers.has(id)) return { kind: 'unreadable' };
    let largest: [number, number] = [0, 0];
    const consider = (size: [number, number]) => {
      if (size[0] * size[1] > largest[0] * largest[1]) largest = size;
    };
    headers.forEach(consider);

    if (composed.size > 0) {
      const iloc = inMeta.get('iloc');
      const where = iloc
        ? locations(buffer, iloc, new Set(composed.keys()))
        : new Map<number, Location>();
      const idat = inMeta.get('idat');
      for (const [id, type] of composed) {
        const location = where.get(id);
        if (!location) return { kind: 'unreadable' };
        const canvas = outputSize(type, itemStart(buffer, location, idat));
        const header = headers.get(id);
        if (header && (header[0] !== canvas[0] || header[1] !== canvas[1])) {
          return { kind: 'unreadable' };
        }
        consider(canvas);
      }
    }
    if (largest[0] * largest[1] === 0) return { kind: 'unreadable' };
    return { kind: 'size', width: largest[0], height: largest[1] };
  } catch {
    return { kind: 'unreadable' };
  }
}
