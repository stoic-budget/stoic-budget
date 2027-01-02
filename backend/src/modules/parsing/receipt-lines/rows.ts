// PP-OCR boxes -> rows of text with money tokens that know their horizontal position.
// Everything is done in a deskewed frame; right-to-left receipts are mirrored, so that
// "name on the left, price on the right" holds for both directions.

import type { TextBox } from '../../../common/utils/photo-reader/photo-job';
import { type Money, money } from './money';

type Cell = { t: string; x0: number; x1: number; y: number; h: number };
export type Row = { text: string; money: Money[]; x0: number; x1: number; y: number };

const HEBREW = /[֐-׿]/g;

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

function cells(boxes: TextBox[]): { cells: Cell[]; rtl: boolean } {
  const angle = median(
    boxes
      .filter(b => b.q[1][0] - b.q[0][0] > 3 * (b.q[3][1] - b.q[0][1]))
      .map(b => Math.atan2(b.q[1][1] - b.q[0][1], b.q[1][0] - b.q[0][0])),
  );
  const all = boxes.map(b => b.t).join('');
  const rtl = (all.match(HEBREW)?.length ?? 0) > (all.match(/[a-zа-я]/gi)?.length ?? 0);
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  return {
    rtl,
    cells: boxes.map(b => {
      const cx = b.q.reduce((s, p) => s + p[0], 0) / 4;
      const cy = b.q.reduce((s, p) => s + p[1], 0) / 4;
      const w = Math.hypot(b.q[1][0] - b.q[0][0], b.q[1][1] - b.q[0][1]);
      const h = Math.hypot(b.q[3][0] - b.q[0][0], b.q[3][1] - b.q[0][1]);
      const x = (cx * cos - cy * sin) * (rtl ? -1 : 1);
      return { t: b.t.trim(), x0: x - w / 2, x1: x + w / 2, y: cx * sin + cy * cos, h };
    }),
  };
}

function group(list: Cell[]): Cell[][] {
  const rows: Cell[][] = [];
  for (const cell of [...list].sort((a, b) => a.y - b.y)) {
    let best: { d: number; row: Cell[] } | undefined;
    for (const row of rows.slice(-6)) {
      const overlaps = row.some(
        o =>
          Math.min(o.x1, cell.x1) - Math.max(o.x0, cell.x0) >
          0.5 * Math.min(o.x1 - o.x0, cell.x1 - cell.x0),
      );
      const near = row.reduce((a, b) =>
        Math.abs(a.x0 - cell.x0) < Math.abs(b.x0 - cell.x0) ? a : b,
      );
      const d = Math.abs(cell.y - near.y);
      if (!overlaps && d < 0.6 * Math.min(near.h, cell.h) && (!best || d < best.d)) {
        best = { d, row };
      }
    }
    if (best) {
      best.row.push(cell);
    } else {
      rows.push([cell]);
    }
  }
  return rows.map(r => r.sort((a, b) => a.x0 - b.x0));
}

export function fromBoxes(boxes: TextBox[]): Row[] {
  const { cells: list } = cells(boxes);
  const withCents = list.reduce((n, c) => n + money(c.t, false).length, 0);
  const whole = withCents < 2;
  const rows = group(list).map(row => {
    let text = '';
    const found: Money[] = [];
    for (const cell of row) {
      const offset = text ? text.length + 2 : 0;
      text = text ? `${text}  ${cell.t}` : cell.t;
      for (const m of money(cell.t, whole)) {
        const xEnd = cell.x0 + (m.to / cell.t.length) * (cell.x1 - cell.x0);
        found.push({ ...m, from: m.from + offset, to: m.to + offset, xEnd });
      }
    }
    return { text, money: found, x0: row[0].x0, x1: Math.max(...row.map(c => c.x1)), y: row[0].y };
  });
  return rows;
}
