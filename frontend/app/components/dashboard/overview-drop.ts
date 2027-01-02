import { canSitBeside, type DropZone, type OverviewRows } from './overview-layout';

export interface Drop {
  target: string;
  zone: DropZone;
}

export interface Point {
  x: number;
  y: number;
}

/** How far into a card, from either side, a drop counts as "next to it". */
const SIDE_BAND_SHARE = 0.3;
const SIDE_BAND_MAX_PX = 200;

/** Where a card dragged to `point` would land on the target's rectangle. */
export function zoneFor(
  rows: OverviewRows,
  active: string,
  target: string,
  rect: DOMRect,
  point: Point,
): DropZone {
  const band = Math.min(rect.width * SIDE_BAND_SHARE, SIDE_BAND_MAX_PX);
  if (canSitBeside(rows, active, target)) {
    if (point.x < rect.left + band) {
      return 'left';
    }
    if (point.x > rect.right - band) {
      return 'right';
    }
  }
  return point.y < rect.top + rect.height / 2 ? 'above' : 'below';
}
