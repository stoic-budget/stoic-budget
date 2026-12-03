'use client';

import Box from '@mui/material/Box';
import type React from 'react';
import { useState } from 'react';

/**
 * One group of the settings. It mounts the first time it is opened and then stays,
 * hidden, so what was typed and not yet saved is still there on the way back.
 */
export function SectionPanel({
  active,
  children,
}: {
  active: boolean;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const [opened, setOpened] = useState(active);
  if (active && !opened) {
    setOpened(true);
  }
  return opened || active ? (
    <Box sx={{ display: active ? 'contents' : 'none' }}>{children}</Box>
  ) : null;
}
