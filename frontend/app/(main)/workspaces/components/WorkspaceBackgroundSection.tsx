'use client';

import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { ImageIcon } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';
import { PLAIN_BACKGROUND } from '../constants';
import { SettingsSection } from './SettingsSection';

export const resolveBackgroundSrc = (backgroundImage: string | null) => {
  if (!backgroundImage || backgroundImage === PLAIN_BACKGROUND) {
    return null;
  }

  if (
    backgroundImage.startsWith('http://') ||
    backgroundImage.startsWith('https://') ||
    backgroundImage.startsWith('/')
  ) {
    return backgroundImage;
  }

  return `/workspace-backgrounds/${backgroundImage}`;
};

interface WorkspaceBackgroundSectionProps {
  currentWorkspace: {
    backgroundImage: string | null;
    backgroundAttribution?: string | null;
    backgroundSourceUrl?: string | null;
  };
  savingBackground: boolean;
  onOpen: () => void;
}

/** The workspace card's picture: the preview itself is the button that changes it. */
export function WorkspaceBackgroundSection({
  currentWorkspace,
  savingBackground,
  onOpen,
}: WorkspaceBackgroundSectionProps): React.JSX.Element {
  const t = useIntlayer('workspaceOverview');
  return (
    <SettingsSection
      title={t.background.title}
      description={t.background.description}
      tourId="workspace-background"
    >
      {/* The preview is the control: click it (or its hover label) to change the image. */}
      <Box
        component="button"
        type="button"
        data-testid="workspace-background-trigger"
        aria-label={t.background.changeAria.value}
        onClick={onOpen}
        disabled={savingBackground}
        sx={{
          position: 'relative',
          display: 'block',
          aspectRatio: '2.8/1',
          width: '100%',
          maxWidth: 360,
          p: 0,
          overflow: 'hidden',
          border: '1px solid var(--border)',
          borderRadius: tokens.radius.md,
          bgcolor: 'transparent',
          cursor: 'pointer',
          opacity: savingBackground ? 0.6 : 1,
          '&:hover .workspace-background-change, &:focus-visible .workspace-background-change': {
            opacity: 1,
          },
        }}
      >
        {resolveBackgroundSrc(currentWorkspace.backgroundImage) ? (
          <img
            src={resolveBackgroundSrc(currentWorkspace.backgroundImage) || ''}
            alt={t.background.currentAlt.value}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : currentWorkspace.backgroundImage === PLAIN_BACKGROUND ? (
          <Box sx={{ height: '100%', bgcolor: 'var(--icon-badge-bg)' }} />
        ) : (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              px: 2,
              textAlign: 'center',
            }}
          >
            <Typography variant="caption" sx={{ color: 'var(--muted-foreground)' }}>
              {t.background.none}
            </Typography>
          </Box>
        )}
        <Box
          component="span"
          className="workspace-background-change"
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 0.5,
            fontSize: 13,
            fontWeight: 500,
            color: '#fff',
            bgcolor: 'rgba(0, 0, 0, 0.45)',
            opacity: 0,
            transition: 'opacity 150ms ease',
            // Always shown on touch, so in a corner: not over the photo or the "none" text.
            '@media (hover: none)': {
              opacity: 1,
              inset: 'auto 8px 8px auto',
              px: 1.25,
              py: 0.5,
              borderRadius: tokens.radius.sm,
              color: 'var(--background)',
              bgcolor: 'var(--foreground)',
            },
          }}
        >
          <ImageIcon size={15} />
          {t.background.change}
        </Box>
      </Box>
      {/* A searched photo is shown only with its credit — the CC licence asks for it. */}
      {currentWorkspace.backgroundAttribution && (
        <Typography
          variant="caption"
          data-testid="workspace-background-credit"
          sx={{ display: 'block', maxWidth: 360, mt: 1, color: 'var(--muted-foreground)' }}
        >
          {currentWorkspace.backgroundAttribution}
          {currentWorkspace.backgroundSourceUrl && (
            <>
              {' '}
              <Link
                href={currentWorkspace.backgroundSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t.background.source}
              </Link>
            </>
          )}
        </Typography>
      )}
    </SettingsSection>
  );
}
