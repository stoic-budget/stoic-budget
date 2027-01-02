'use client';

import { Box } from '@mui/material';
import { MotionConfig } from 'framer-motion';

/**
 * Backdrop of every auth page: the app's own flat page, `.seneca-auth-backdrop` in _auth.scss.
 * With the OS "reduce motion" setting on, framer-motion drops the panels' slide and keeps the fade.
 */
export default function AuthRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="seneca-auth-backdrop seneca-auth-page">
      <MotionConfig reducedMotion="user">
        <Box sx={{ position: 'relative', zIndex: 10 }}>{children}</Box>
      </MotionConfig>
    </div>
  );
}
