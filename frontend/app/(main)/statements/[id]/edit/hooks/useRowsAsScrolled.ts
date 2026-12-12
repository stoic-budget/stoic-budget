import { useEffect, useRef, useState } from 'react';

/** Rows drawn at first, and added each time the end of the table comes near. */
const STEP = 200;

/**
 * How many of `total` rows to draw. A year of card rows drawn at once freezes
 * the page, so the rest follow as `end` (an element under the table) approaches.
 */
export function useRowsAsScrolled(total: number) {
  const [shown, setShown] = useState(STEP);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const mark = end.current;
    if (!mark || shown >= total) return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setShown(shown + STEP);
      },
      { rootMargin: '800px' },
    );
    observer.observe(mark);
    return () => observer.disconnect();
  }, [shown, total]);
  return { shown, end };
}
