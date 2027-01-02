import type React from 'react';
import type { CSSProperties, Ref } from 'react';
import type { SkeletonBox, SkeletonSnapshot } from '@/app/lib/snapshot-skeleton/snapshot';
import { WIDTH_SCALE } from '@/app/lib/snapshot-skeleton/snapshot';
import { tokens } from '@/lib/theme-tokens';

/** A text bar is thinner than its line box, like the glyphs inside it. */
const TEXT_BAR_SHARE = 0.62;
const MIN_TEXT_BAR = 6;

const THIN_BAR = 12;
const LARGE_TEXT_BAR = 16;
const SMALL_BOX = 24;
const PILL_MAX_HEIGHT = 32;

// The measured corners differ from element to element; the skeleton keeps a few
// from the scale so that shapes of one size always look alike.
function cornerOf({ k, h, r }: SkeletonBox): string {
  if (k === 'frame') {
    return tokens.radius.lg;
  }
  if (h <= THIN_BAR || (h <= PILL_MAX_HEIGHT && r >= h / 2 - 1)) {
    return tokens.radius.full;
  }
  return h < SMALL_BOX ? tokens.radius.xs : tokens.radius.md;
}

const percent = (share: number): string => `${(share / WIDTH_SCALE) * 100}%`;

function boxStyle(box: SkeletonBox): CSSProperties {
  if (box.k === 'text') {
    const bar = Math.max(MIN_TEXT_BAR, Math.round(box.h * TEXT_BAR_SHARE));
    return {
      left: percent(box.x),
      width: percent(box.w),
      top: box.y + Math.round((box.h - Math.min(bar, box.h)) / 2),
      height: Math.min(bar, box.h),
      // A headline figure is a block, not a capsule.
      borderRadius: bar > LARGE_TEXT_BAR ? tokens.radius.sm : tokens.radius.full,
    };
  }
  // A circle keeps its shape at any width: its height sets its width.
  if (box.k === 'circle') {
    return { left: percent(box.x), width: box.h, top: box.y, height: box.h };
  }
  return {
    left: percent(box.x),
    width: percent(box.w),
    top: box.y,
    height: box.h,
    borderRadius: cornerOf(box),
  };
}

interface SkeletonBoxesProps {
  snapshot: SkeletonSnapshot;
  label: string;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/** Draws a snapshot as placeholder shapes, scaled to the current width. */
export function SkeletonBoxes({
  snapshot,
  label,
  className,
  ref,
}: SkeletonBoxesProps): React.JSX.Element {
  return (
    <div
      ref={ref}
      role="status"
      aria-label={label}
      aria-busy="true"
      className={['seneca-snapshot-skeleton', className].filter(Boolean).join(' ')}
      style={{ height: snapshot.h }}
    >
      {snapshot.boxes.map((box, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: boxes have no identity; the list is redrawn as a whole
          key={index}
          aria-hidden="true"
          className={`seneca-snapshot-skeleton__box seneca-snapshot-skeleton__box--${box.k}`}
          style={boxStyle(box)}
        />
      ))}
    </div>
  );
}
