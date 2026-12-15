'use client';

import { Box } from '@mui/material';
import { useState } from 'react';
import { PanelBackTitle } from '@/app/components/panels/panel-ui';
import { DrawerShell } from '@/app/components/ui/drawer-shell';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer } from '@/app/i18n';
import { PluginOffBanner } from '../components/PluginOffBanner';
import { InboundTab } from './InboundTab';
import { OutboundTab } from './OutboundTab';

interface WebhooksDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /** Set when the drawer is the second layer of the plugins panel. */
  onBack?: () => void;
  zIndex?: number;
}

export function WebhooksDrawer({ isOpen, onClose, onBack, zIndex }: WebhooksDrawerProps) {
  const t = useIntlayer('webhooksDrawer');
  const pluginsText = useIntlayer('pluginsPage');
  const [activeTab, setActiveTab] = useState<'inbound' | 'outbound'>('inbound');

  return (
    <DrawerShell
      isOpen={isOpen}
      onClose={onClose}
      title={onBack ? <PanelBackTitle title={t.title} onBack={onBack} /> : t.title}
      position="right"
      width="lg"
      zIndex={zIndex}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, height: '100%' }}>
        <PluginOffBanner plugin="webhooks" message={pluginsText.offBanner.webhooks} />
        <TextTabs
          ariaLabel={t.title.value}
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'inbound', label: t.inbound },
            { value: 'outbound', label: t.outbound },
          ]}
        />
        <Box sx={{ flex: 1, overflow: 'auto' }}>
          {activeTab === 'inbound' ? <InboundTab /> : <OutboundTab />}
        </Box>
      </Box>
    </DrawerShell>
  );
}
