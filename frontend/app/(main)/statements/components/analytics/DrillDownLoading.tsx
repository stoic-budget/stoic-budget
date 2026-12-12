import Skeleton from '@mui/material/Skeleton';
import type React from 'react';

/**
 * What a Top drill-down shows while its operations load: lines where the rows will be, so an
 * unfinished answer is never read as "no operations".
 */
export function DrillDownLoading(): React.JSX.Element {
  return (
    <div
      aria-busy="true"
      role="status"
      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      {[1, 0.7, 0.85, 0.6].map(share => (
        <Skeleton key={share} variant="text" width={`${Math.round(share * 100)}%`} height={28} />
      ))}
    </div>
  );
}
