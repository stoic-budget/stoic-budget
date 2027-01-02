// The detector's probability map -> one quad per line of text, in the photo's coordinates.
import { type Image, type Point, resize } from './image';
import type { Ort, Session } from './session';

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** Convex hull (monotone chain). */
function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const q of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) {
        out.pop();
      }
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half([...p].reverse())];
}

/** The smallest rectangle round the points, grown by the detector's unclip distance. */
function box(points: Point[]): Point[] | null {
  const h = hull(points);
  let best:
    | { area: number; u: Point; lo: number; hi: number; lo2: number; hi2: number }
    | undefined;
  for (let i = 0; i < h.length; i += 1) {
    const a = h[i];
    const b = h[(i + 1) % h.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!len) {
      continue;
    }
    const u: Point = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let lo = Infinity;
    let hi = -Infinity;
    let lo2 = Infinity;
    let hi2 = -Infinity;
    for (const [x, y] of h) {
      const s = x * u[0] + y * u[1];
      const t = y * u[0] - x * u[1];
      lo = Math.min(lo, s);
      hi = Math.max(hi, s);
      lo2 = Math.min(lo2, t);
      hi2 = Math.max(hi2, t);
    }
    const area = (hi - lo) * (hi2 - lo2);
    if (!best || area < best.area) {
      best = { area, u, lo, hi, lo2, hi2 };
    }
  }
  if (!best) {
    return null;
  }
  const { u, lo, hi, lo2, hi2 } = best;
  const bw = hi - lo;
  const bh = hi2 - lo2;
  if (Math.min(bw, bh) < 3) {
    return null;
  }
  const d = (bw * bh * 1.6) / (2 * (bw + bh));
  return [
    [lo - d, lo2 - d],
    [hi + d, lo2 - d],
    [hi + d, hi2 + d],
    [lo - d, hi2 + d],
  ].map(([s, t]) => [s * u[0] - t * u[1], s * u[1] + t * u[0]]);
}

/** Top-left, top-right, bottom-right, bottom-left. */
function order(q: Point[]): Point[] {
  const pick = (f: (p: Point) => number) => q.reduce((a, b) => (f(b) < f(a) ? b : a));
  return [
    pick(p => p[0] + p[1]),
    pick(p => p[1] - p[0]),
    pick(p => -p[0] - p[1]),
    pick(p => p[0] - p[1]),
  ];
}

/** 8-connected regions over the threshold whose mean probability is high enough. */
function regions(prob: Float32Array, w: number, h: number): Point[][] {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const out: Point[][] = [];
  for (let first = 0; first < w * h; first += 1) {
    if (seen[first] || prob[first] <= 0.3) {
      continue;
    }
    const rows = new Map<number, [number, number]>();
    let top = 0;
    let sum = 0;
    let n = 0;
    stack[top++] = first;
    seen[first] = 1;
    while (top) {
      const i = stack[--top];
      const x = i % w;
      const y = (i - x) / w;
      sum += prob[i];
      n += 1;
      const r = rows.get(y);
      if (!r) {
        rows.set(y, [x, x]);
      } else if (x < r[0]) {
        r[0] = x;
      } else if (x > r[1]) {
        r[1] = x;
      }
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          const j = ny * w + nx;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[j] || prob[j] <= 0.3) {
            continue;
          }
          seen[j] = 1;
          stack[top++] = j;
        }
      }
    }
    if (sum / n >= 0.6) {
      out.push(
        [...rows].flatMap(([y, [a, b]]): Point[] => [
          [a, y],
          [b, y],
        ]),
      );
    }
  }
  return out;
}

// The detector's input decides the peak memory of a read: 1600 keeps it under 600 MB, 1920 reached 880.
const LONG_SIDE = 1600;

export async function detect(ort: Ort, session: Session, img: Image): Promise<Point[][]> {
  const ratio = Math.min(1, LONG_SIDE / Math.max(img.w, img.h));
  const h = Math.max(32, Math.round((img.h * ratio) / 32) * 32);
  const w = Math.max(32, Math.round((img.w * ratio) / 32) * 32);
  const small = resize(img, w, h);
  const x = new Float32Array(3 * w * h);
  // The models take the channels in BGR order.
  for (let c = 0; c < 3; c += 1) {
    for (let i = 0; i < w * h; i += 1) {
      x[c * w * h + i] = (small.data[i * 3 + 2 - c] / 255 - MEAN[c]) / STD[c];
    }
  }
  const out = await session.run({
    [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]),
  });
  const prob = out[session.outputNames[0]].data as Float32Array;
  return regions(prob, w, h).flatMap(points => {
    const q = box(points);
    return q ? [order(q.map(([px, py]): Point => [(px * img.w) / w, (py * img.h) / h]))] : [];
  });
}
