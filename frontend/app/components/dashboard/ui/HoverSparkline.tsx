import Tooltip from '@mui/material/Tooltip';
import type React from 'react';
import { useState } from 'react';
import { pointHeight, Sparkline } from './Sparkline';

const BOX_HEIGHT = 38;

interface Picked {
  index: number;
  /** Where the point is on screen: the hint hangs from it, for a mouse and a finger alike. */
  x: number;
  y: number;
}

/** A sparkline that says which point is under the pointer, at once and with a dot on it. */
export function HoverSparkline({
  points,
  hints,
}: {
  points: number[];
  hints?: React.ReactNode[];
}): React.JSX.Element {
  const [picked, setPicked] = useState<Picked | null>(null);
  if (!hints || points.length < 2) {
    return <Sparkline points={points} h={BOX_HEIGHT} />;
  }
  const min = Math.min(...points);
  const range = Math.max(...points) - min;
  const last = points.length - 1;
  const down = (index: number): number =>
    pointHeight(points[index], { min, range, h: BOX_HEIGHT }) / BOX_HEIGHT;
  const pick = (event: React.PointerEvent<HTMLDivElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = box.width > 0 ? (event.clientX - box.left) / box.width : 0;
    const index = Math.min(Math.max(Math.round(share * last), 0), last);
    setPicked({
      index,
      x: box.left + (index / last) * box.width,
      y: box.top + down(index) * box.height,
    });
  };
  const shown = picked && picked.index <= last ? picked : null;
  return (
    <Tooltip
      open={shown !== null}
      title={shown ? hints[shown.index] : ''}
      placement="top"
      disableInteractive
      slotProps={{
        transition: { timeout: 0 },
        popper: shown
          ? { anchorEl: { getBoundingClientRect: () => new DOMRect(shown.x, shown.y, 0, 0) } }
          : {},
      }}
    >
      <div
        className="seneca-dashboard__stat-hover"
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setPicked(null)}
        onPointerCancel={() => setPicked(null)}
      >
        <Sparkline points={points} h={BOX_HEIGHT} />
        {shown && (
          <span
            className="seneca-dashboard__stat-mark"
            style={{ left: `${(shown.index / last) * 100}%`, top: `${down(shown.index) * 100}%` }}
          />
        )}
      </div>
    </Tooltip>
  );
}
