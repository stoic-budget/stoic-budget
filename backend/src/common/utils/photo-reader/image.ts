// Pixels as interleaved RGB bytes, and the two resamplings the models need (as OpenCV does them).
export type Image = { data: Uint8Array; w: number; h: number };
export type Point = [number, number];

export function resize(src: Image, w: number, h: number): Image {
  const out = new Uint8Array(w * h * 3);
  const xs = new Int32Array(w * 2);
  const fx = new Float32Array(w);
  for (let x = 0; x < w; x += 1) {
    const s = Math.min(Math.max(((x + 0.5) * src.w) / w - 0.5, 0), src.w - 1);
    xs[x * 2] = Math.floor(s) * 3;
    xs[x * 2 + 1] = Math.min(Math.floor(s) + 1, src.w - 1) * 3;
    fx[x] = s - Math.floor(s);
  }
  for (let y = 0, o = 0; y < h; y += 1) {
    const s = Math.min(Math.max(((y + 0.5) * src.h) / h - 0.5, 0), src.h - 1);
    const a = Math.floor(s) * src.w * 3;
    const b = Math.min(Math.floor(s) + 1, src.h - 1) * src.w * 3;
    const fy = s - Math.floor(s);
    for (let x = 0; x < w; x += 1) {
      const l = xs[x * 2];
      const r = xs[x * 2 + 1];
      for (let c = 0; c < 3; c += 1, o += 1) {
        const top = src.data[a + l + c] + (src.data[a + r + c] - src.data[a + l + c]) * fx[x];
        const low = src.data[b + l + c] + (src.data[b + r + c] - src.data[b + l + c]) * fx[x];
        out[o] = top + (low - top) * fy + 0.5;
      }
    }
  }
  return { data: out, w, h };
}

/** 3x3 matrix taking the corners of a w x h rectangle to the quad. */
function homography(w: number, h: number, q: Point[]): number[] {
  const from: Point[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const m = from.flatMap(([x, y], i) => {
    const [u, v] = q[i];
    return [
      [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
      [0, 0, 0, x, y, 1, -v * x, -v * y, v],
    ];
  });
  for (let c = 0; c < 8; c += 1) {
    let p = c;
    for (let r = c + 1; r < 8; r += 1) {
      if (Math.abs(m[r][c]) > Math.abs(m[p][c])) {
        p = r;
      }
    }
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r += 1) {
      if (r === c) {
        continue;
      }
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 9; k += 1) {
        m[r][k] -= f * m[c][k];
      }
    }
  }
  return [...m.map((row, i) => row[8] / row[i]), 1];
}

// Cubic convolution weights with a = -0.75, as OpenCV's INTER_CUBIC.
function weights(t: number, out: Float64Array): void {
  const a = -0.75;
  out[0] = ((a * (t + 1) - 5 * a) * (t + 1) + 8 * a) * (t + 1) - 4 * a;
  out[1] = ((a + 2) * t - (a + 3)) * t * t + 1;
  out[2] = ((a + 2) * (1 - t) - (a + 3)) * (1 - t) * (1 - t) + 1;
  out[3] = 1 - out[0] - out[1] - out[2];
}

export function cropSize(q: Point[]): { w: number; h: number } {
  const d = (a: number, b: number) => Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]);
  return { w: Math.floor(Math.max(d(0, 1), d(2, 3))), h: Math.floor(Math.max(d(0, 3), d(1, 2))) };
}

/** The quad cut out and straightened; edge pixels repeat beyond the border. */
export function crop(src: Image, q: Point[]): Image {
  const { w, h } = cropSize(q);
  const m = homography(w, h, q);
  const out = new Uint8Array(w * h * 3);
  const wx = new Float64Array(4);
  const wy = new Float64Array(4);
  const clamp = (v: number, max: number) => (v < 0 ? 0 : v > max ? max : v);
  for (let y = 0, o = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1, o += 3) {
      const z = m[6] * x + m[7] * y + m[8];
      const u = (m[0] * x + m[1] * y + m[2]) / z;
      const v = (m[3] * x + m[4] * y + m[5]) / z;
      const iu = Math.floor(u);
      const iv = Math.floor(v);
      weights(u - iu, wx);
      weights(v - iv, wy);
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < 4; j += 1) {
        const row = clamp(iv + j - 1, src.h - 1) * src.w;
        for (let i = 0; i < 4; i += 1) {
          const p = (row + clamp(iu + i - 1, src.w - 1)) * 3;
          const k = wx[i] * wy[j];
          r += src.data[p] * k;
          g += src.data[p + 1] * k;
          b += src.data[p + 2] * k;
        }
      }
      out[o] = clamp(Math.round(r), 255);
      out[o + 1] = clamp(Math.round(g), 255);
      out[o + 2] = clamp(Math.round(b), 255);
    }
  }
  return { data: out, w, h };
}
