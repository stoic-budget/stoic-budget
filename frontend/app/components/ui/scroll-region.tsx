import type React from 'react';

/** A box that scrolls sideways: focusable and named, so a keyboard can scroll it too. */
export function ScrollRegion({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable content has to take focus
    <section aria-label={label} className={className} tabIndex={0}>
      {children}
    </section>
  );
}
