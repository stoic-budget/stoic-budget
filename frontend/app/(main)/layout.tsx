import type { ReactNode } from 'react';

import { ChooseColumnsHost } from '@/app/components/choose-columns/ChooseColumnsHost';
import { AlertBanner } from '@/app/components/insights/AlertBanner';
import { MainPageFrame } from '@/app/components/MainPageFrame';
import { SystemHealthBanner } from '@/app/components/system-health/SystemHealthBanner';

export default function MainLayout({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <MainPageFrame>
      {/* Spacing and the page gutter live on the wrapper (.seneca-page-banners), so
          the banners line up with the page below whichever of them shows. */}
      <div className="seneca-page-banners">
        <SystemHealthBanner />
        <AlertBanner />
      </div>
      {children}
      <ChooseColumnsHost />
    </MainPageFrame>
  );
}
