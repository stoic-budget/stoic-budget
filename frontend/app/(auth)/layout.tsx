'use client';

import { Box } from '@mui/material';

/** Backdrop of every auth page: the app's own flat page, `.seneca-auth-backdrop` in _auth.scss. */
export default function AuthRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="seneca-auth-backdrop seneca-auth-page">
      <Box sx={{ position: 'relative', zIndex: 10 }}>{children}</Box>
    </div>
  );
}
