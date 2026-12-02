'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { Checkbox } from '@/app/components/ui/checkbox';
import { ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import { useIntlayer } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';
import { useRemoteBackupDestination } from './hooks/useRemoteBackupDestination';

type Props = {
  isOpen: boolean;
  deleting: boolean;
  workspaceName: string;
  onClose: () => void;
  /** `deleteRemoteBackups` is true only when the owner ticked the box. */
  onDelete: (options: { deleteRemoteBackups: boolean }) => void;
};

/** Asks for the workspace's name before it is deleted for good; offers the WebDAV archives too. */
export function DeleteWorkspaceModal({
  isOpen,
  deleting,
  workspaceName,
  onClose,
  onDelete,
}: Props) {
  const t = useIntlayer('workspaceOverview');
  const [confirmationName, setConfirmationName] = useState('');
  const [deleteRemoteBackups, setDeleteRemoteBackups] = useState(false);
  const hasRemoteBackups = useRemoteBackupDestination(isOpen);
  const matched = confirmationName.trim() === workspaceName;

  // A reopened dialog starts blank and with the box off.
  useEffect(() => {
    if (isOpen) return;
    setConfirmationName('');
    setDeleteRemoteBackups(false);
  }, [isOpen]);

  const close = () => {
    if (!deleting) onClose();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={close}
      size="sm"
      closeOnBackdropClick={!deleting}
      closeOnEscape={!deleting}
      title={t.deleteModal.title.value}
      paperSx={{
        borderRadius: tokens.radius.xl,
        border: '1px solid var(--border)',
        bgcolor: 'var(--card)',
        boxShadow: 24,
      }}
      footer={
        <ModalFooter
          onCancel={close}
          onConfirm={() =>
            onDelete({ deleteRemoteBackups: hasRemoteBackups && deleteRemoteBackups })
          }
          cancelText={t.deleteModal.cancel.value}
          confirmText={deleting ? t.danger.deleting.value : t.deleteModal.confirm.value}
          confirmVariant="destructive"
          isConfirmLoading={deleting}
          isConfirmDisabled={!matched || deleting}
        />
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Typography variant="body2" sx={{ lineHeight: 1.75, color: 'var(--muted-foreground)' }}>
          {t.deleteModal.body}
        </Typography>
        <Box>
          <label
            htmlFor="delete-workspace-name"
            style={{
              display: 'block',
              fontSize: 14,
              fontWeight: 500,
              color: 'var(--foreground)',
              marginBottom: 6,
            }}
          >
            {t.details.name}
          </label>
          <input
            id="delete-workspace-name"
            type="text"
            value={confirmationName}
            onChange={event => setConfirmationName(event.target.value)}
            placeholder={workspaceName}
            autoComplete="off"
            style={{
              width: '100%',
              border: '1px solid var(--border)',
              background: 'var(--background)',
              padding: '10px 12px',
              fontSize: 14,
              color: 'var(--foreground)',
              borderRadius: tokens.radius.md,
              boxSizing: 'border-box',
            }}
          />
        </Box>
        {hasRemoteBackups ? (
          <Box>
            <Checkbox
              checked={deleteRemoteBackups}
              onCheckedChange={setDeleteRemoteBackups}
              disabled={deleting}
              label={t.deleteModal.remoteBackupsLabel.value}
            />
            <Typography
              variant="caption"
              sx={{ display: 'block', color: 'var(--muted-foreground)' }}
            >
              {t.deleteModal.remoteBackupsHint}
            </Typography>
          </Box>
        ) : null}
      </Box>
    </ModalShell>
  );
}
