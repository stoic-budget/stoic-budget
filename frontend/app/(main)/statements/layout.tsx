import type { ReactNode } from 'react';

import { StatementsQueueProvider } from './components/statements-queue-context';
import { UploadedStatementAccountPrompt } from './components/UploadedStatementAccountPrompt';

// Mounted once for every /statements route, so the upload actions survive
// switching between Statements, Expenses and Income instead of reloading.
export default function StatementsLayout({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <StatementsQueueProvider>
      {children}
      <UploadedStatementAccountPrompt />
    </StatementsQueueProvider>
  );
}
