'use client';

import Box from '@mui/material/Box';
import { useRef, useState } from 'react';

const SWIPE_THRESHOLD_PX = 80;
/** How far a finger moves before the gesture is read as a sideways swipe or a scroll. */
const AXIS_LOCK_PX = 10;

/**
 * Right past the threshold approves, left skips; anything shorter snaps back.
 * A gesture that starts more up-and-down than sideways is a scroll, whatever
 * it drifts to later, and never approves.
 */
export function SwipeableRow({
  children,
  disabled,
  onApprove,
  onSkip,
}: {
  children: React.ReactNode;
  disabled: boolean;
  onApprove: () => void;
  onSkip: () => void;
}) {
  const start = useRef<{ x: number; y: number; axis: 'x' | 'y' | null } | null>(null);
  const [dx, setDx] = useState(0);
  const reset = (): void => {
    start.current = null;
    setDx(0);
  };

  return (
    <Box
      data-testid="swipe-row"
      // Vertical scrolling stays the browser's; a sideways swipe is the row's,
      // so it no longer also fires the browser's swipe-back.
      style={{ touchAction: 'pan-y' }}
      onTouchStart={event => {
        reset();
        const touch = event.touches[0];
        if (disabled || !touch) return;
        start.current = { x: touch.clientX, y: touch.clientY, axis: null };
      }}
      onTouchMove={event => {
        const from = start.current;
        const touch = event.touches[0];
        if (!(from && touch) || from.axis === 'y') return;
        const moveX = touch.clientX - from.x;
        const moveY = touch.clientY - from.y;
        if (from.axis === null) {
          if (Math.max(Math.abs(moveX), Math.abs(moveY)) < AXIS_LOCK_PX) return;
          from.axis = Math.abs(moveY) > Math.abs(moveX) ? 'y' : 'x';
          if (from.axis === 'y') return;
        }
        setDx(moveX);
      }}
      onTouchEnd={() => {
        if (start.current?.axis === 'x') {
          if (dx > SWIPE_THRESHOLD_PX) onApprove();
          else if (dx < -SWIPE_THRESHOLD_PX) onSkip();
        }
        reset();
      }}
      // The browser took the gesture over (a scroll): nothing was swiped.
      onTouchCancel={reset}
      sx={{
        transform: `translateX(${dx}px)`,
        transition: dx === 0 ? 'transform 150ms ease-out' : 'none',
        bgcolor:
          dx > SWIPE_THRESHOLD_PX
            ? 'var(--color-success-soft-bg, transparent)'
            : dx < -SWIPE_THRESHOLD_PX
              ? 'action.hover'
              : 'transparent',
      }}
    >
      {children}
    </Box>
  );
}
