import type React from 'react';

/**
 * The keyboard's way into a card or row that opens on a click: a real button
 * around its name, looking like the text it replaces. Its click reaches the
 * card's own `onClick`, so it needs none. Also fits `<Typography component>`.
 */
export function RowButton({
  className,
  ...props
}: React.ComponentProps<'button'>): React.JSX.Element {
  return <button {...props} type="button" className={`seneca-row-button ${className ?? ''}`} />;
}
