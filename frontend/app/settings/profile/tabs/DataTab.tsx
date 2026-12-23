'use client';

import Stack from '@mui/material/Stack';
import type React from 'react';
import {
  CalendarRange,
  DollarSign,
  Globe,
  Home,
  Link2,
  MapPin,
  Shield,
  SlidersHorizontal,
} from '@/app/components/icons';
import { useWorkspace } from '@/app/contexts/WorkspaceContext';
import { useIntlayer } from '@/app/i18n';
import { ConnectionSection } from '@/app/settings/profile/components/ConnectionSection';
import { ExchangeRatesSection } from '@/app/settings/profile/components/ExchangeRatesSection';
import { MonthStartSection } from '@/app/settings/profile/components/MonthStartSection';
import { MyDataSection } from '@/app/settings/profile/components/MyDataSection';
import { ProcessingSection } from '@/app/settings/profile/components/ProcessingSection';
import { ReceiptLocationCaptureSection } from '@/app/settings/profile/components/ReceiptLocationCaptureSection';
import { SettingsAccordion } from '@/app/settings/profile/components/SettingsAccordion';
import { WorkspaceProfileSection } from '@/app/settings/profile/components/WorkspaceProfileSection';
import { WorkspaceTimeZoneSection } from '@/app/settings/profile/components/WorkspaceTimeZoneSection';
import { resolveOpenSection } from '@/app/settings/profile/helpers/settings-url-state';
import { useProcessing } from '@/app/settings/profile/hooks/useProcessing';
import { useSettingsText } from '@/app/settings/profile/hooks/useSettingsText';

import type { SettingsTabProps } from './types';

export function DataTab({ section, user, logout }: SettingsTabProps): React.JSX.Element {
  const { currentWorkspace } = useWorkspace();
  const { tx } = useSettingsText();
  const receiptLocationText = useIntlayer('receiptLocationConsent');
  const monthStartText = useIntlayer('monthStartSection');
  const timeZoneText = useIntlayer('workspaceTimeZoneSection');
  const openSection = resolveOpenSection('data', section);

  const processing = useProcessing(!!user, currentWorkspace?.id, {
    loadError: tx(['processingCard', 'loadError']),
    saveError: tx(['processingCard', 'saveError']),
    savedMessage: tx(['notificationsCard', 'messages', 'saved']),
  });

  // The account is gone; clear the client session rather than leaving a dead token around.
  const handleAccountDeleted = (): void => {
    void logout('/login?account=deleted');
  };

  return (
    <Stack spacing={2}>
      <SettingsAccordion
        id="workspace-profile"
        title={tx(['workspaceProfileCard', 'title'])}
        description={tx(['workspaceProfileCard', 'description'])}
        icon={Home}
        defaultExpanded={openSection === 'workspace-profile'}
      >
        <WorkspaceProfileSection tx={tx} />
      </SettingsAccordion>

      <ConnectionSection
        connection="app-url"
        icon={Link2}
        defaultExpanded={openSection === 'app-url'}
      />

      <SettingsAccordion
        id="month-start"
        title={monthStartText.title.value}
        description={monthStartText.description.value}
        icon={CalendarRange}
        defaultExpanded={openSection === 'month-start'}
      >
        <MonthStartSection />
      </SettingsAccordion>

      <SettingsAccordion
        id="time-zone"
        title={timeZoneText.title.value}
        description={timeZoneText.description.value}
        icon={Globe}
        defaultExpanded={openSection === 'time-zone'}
      >
        <WorkspaceTimeZoneSection />
      </SettingsAccordion>

      <SettingsAccordion
        id="processing"
        title={tx(['processingCard', 'title'])}
        description={tx(['processingCard', 'description'])}
        icon={SlidersHorizontal}
        defaultExpanded={openSection === 'processing'}
      >
        <ProcessingSection tx={tx} processing={processing} />
      </SettingsAccordion>

      <SettingsAccordion
        id="exchange-rates"
        title={tx(['exchangeRatesCard', 'title'])}
        description={tx(['exchangeRatesCard', 'description'])}
        icon={DollarSign}
        defaultExpanded={openSection === 'exchange-rates'}
      >
        <ExchangeRatesSection tx={tx} />
      </SettingsAccordion>

      <SettingsAccordion
        id="receipt-location"
        title={receiptLocationText.settingsTitle.value}
        description={receiptLocationText.settingsDescription.value}
        icon={MapPin}
        defaultExpanded={openSection === 'receipt-location'}
      >
        <ReceiptLocationCaptureSection />
      </SettingsAccordion>

      <SettingsAccordion
        id="my-data"
        title={tx(['myDataCard', 'title'])}
        description={tx(['myDataCard', 'description'])}
        icon={Shield}
        defaultExpanded={openSection === 'my-data'}
      >
        <MyDataSection tx={tx} onAccountDeleted={handleAccountDeleted} />
      </SettingsAccordion>
    </Stack>
  );
}
