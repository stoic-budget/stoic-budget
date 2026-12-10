import Tooltip from '@mui/material/Tooltip';
import type React from 'react';
import { useState } from 'react';
import { pointHeight, Sparkline } from './Sparkline';

const BOX_HEIGHT = 38;

/** A sparkline that says which point is under the pointer, at once and with a dot on it. */
export function HoverSparkline({
  points,
  hints,
}: {
  points: number[];
  hints?: React.ReactNode[];
}): React.JSX.Element {
  const [index, setIndex] = useState<number | null>(null);
  if (!hints || points.length < 2) {
    return <Sparkline points={points} h={BOX_HEIGHT} />;
  }
  const min = Math.min(...points);
  const range = Math.max(...points) - min;
  const pick = (event: React.PointerEvent<HTMLDivElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = box.width > 0 ? (event.clientX - box.left) / box.width : 0;
    setIndex(Math.min(Math.max(Math.round(share * (points.length - 1)), 0), points.length - 1));
  };
  return (
    <Tooltip
      title={index === null ? '' : hints[index]}
      followCursor
      disableInteractive
      enterDelay={0}
      // A finger would otherwise have to rest for most of a second.
      enterTouchDelay={0}
      leaveDelay={0}
      slotProps={{ transition: { timeout: 0 } }}
    >
      <div
        className="seneca-dashboard__stat-hover"
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setIndex(null)}
      >
        <Sparkline points={points} h={BOX_HEIGHT} />
        {index !== null && index < points.length && (
          <span
            className="seneca-dashboard__stat-mark"
            style={{
              left: `${(index / (points.length - 1)) * 100}%`,
              top: `${(pointHeight(points[index], { min, range, h: BOX_HEIGHT }) / BOX_HEIGHT) * 100}%`,
            }}
          />
        )}
      </div>
    </Tooltip>
  );
}
