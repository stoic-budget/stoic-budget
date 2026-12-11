'use client';

import { usePathname } from 'next/navigation';
import type React from 'react';

const PAGE_HEIGHT = 'calc(var(--seneca-viewport-height, 100vh) - var(--global-nav-height,0px))';

/** Page-height wrapper of the signed-in pages; /statements scrolls inside itself. */
export function MainPageFrame({ children }: { children: React.ReactNode }) {
  const isStatementsPage = usePathname()?.startsWith('/statements');

  return (
    <div
      style={{
        display: 'flex',
        minHeight: PAGE_HEIGHT,
        ...(isStatementsPage ? { height: PAGE_HEIGHT, overflow: 'hidden' } : {}),
      }}
    >
      <div
        className={isStatementsPage ? 'seneca-statements-shell' : undefined}
        style={{
          flex: 1,
          // A flex item defaults to min-width:auto; without this, wide nowrap
          // content (month chips, tables) pushes the page past the viewport.
          minWidth: 0,
          ...(isStatementsPage ? { height: '100%', overflow: 'hidden' } : {}),
        }}
      >
        {children}
      </div>
    </div>
  );
}
