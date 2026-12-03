'use client';

import Box from '@mui/material/Box';
import { Suspense } from 'react';
import { HoldingsContent } from './components/HoldingsContent';

export default function HoldingsPage() {
  return (
    <Box
      component="main"
      sx={{
        minHeight: 'calc(100vh - var(--global-nav-height,0px))',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* The tab lives in the address, and `useSearchParams` needs a boundary. */}
      <Suspense fallback={null}>
        <HoldingsContent />
      </Suspense>
    </Box>
  );
}
