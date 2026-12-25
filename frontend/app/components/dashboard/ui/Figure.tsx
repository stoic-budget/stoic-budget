'use client';

import clsx from 'clsx';
import type React from 'react';
import { useLayoutEffect, useRef } from 'react';

export interface FigureProps {
  className?: string;
  children: React.ReactNode;
}

/**
 * Full-width scripts (CJK ideographs, kana, Hangul, full-width forms) take about
 * 1em a character, against the ~0.62em the stylesheet assumes for digits.
 */
const WIDE =
  /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u;
const WIDE_WEIGHT = 1.7;

/** The figure's length in narrow characters, so a wide script gets the room it takes. */
function narrowLength(text: string): number {
  let length = 0;
  for (const char of text) {
    length += WIDE.test(char) ? WIDE_WEIGHT : 1;
  }
  return Math.round(length * 10) / 10;
}

/**
 * A card's headline figure, sized by the card: an h3 at least, larger as the
 * card is moved into a wider slot, and smaller than h3 only when the figure
 * would not fit on one line otherwise. The stylesheet does the sizing; this
 * only tells it how long the figure is, in narrow characters.
 */
export function Figure({ className, children }: FigureProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const chars = narrowLength(ref.current?.textContent ?? '');
    ref.current?.style.setProperty('--figure-chars', String(Math.max(chars, 1)));
  });
  return (
    <div className="seneca-figure">
      <div ref={ref} className={clsx('seneca-figure__value', className)}>
        {children}
      </div>
    </div>
  );
}
