'use client';

import React from 'react';
import { AlertTriangle } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';
import { ModalFooter, ModalShell } from './ui/modal-shell';

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  isLoading?: boolean;
  /** The main button waits (what it would do is still being found out); Cancel stays. */
  isConfirmDisabled?: boolean;
  icon?: React.ReactNode;
  /** When true, the modal will not auto-close after confirming; caller manages close. */
  manualClose?: boolean;
  zIndex?: number;
  /** A second way to go ahead (its own wording), shown between Cancel and the main button. */
  secondaryAction?: { text: string; onClick: () => void };
}

export default function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText,
  cancelText,
  isDestructive = false,
  isLoading = false,
  isConfirmDisabled = false,
  icon,
  manualClose = false,
  zIndex,
  secondaryAction,
}: ConfirmModalProps) {
  const t = useIntlayer('confirmModal');

  const resolvedConfirmText = confirmText ?? t.buttons.confirm.value;
  const resolvedCancelText = cancelText ?? t.buttons.cancel.value;

  const handleConfirm = () => {
    onConfirm();
    if (!(isLoading || manualClose)) {
      onClose();
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      zIndex={zIndex}
      showCloseButton={true}
      closeOnBackdropClick={!isLoading}
      closeOnEscape={!isLoading}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              padding: 8,
              borderRadius: tokens.radius.full,
              background: isDestructive ? 'var(--color-error-soft-bg)' : 'var(--primary-50)',
              color: isDestructive ? 'var(--money-down)' : 'var(--primary)',
            }}
          >
            {icon ?? <AlertTriangle size={20} />}
          </div>
          <span>{title}</span>
        </div>
      }
      footer={
        <ModalFooter
          onCancel={onClose}
          onConfirm={handleConfirm}
          cancelText={resolvedCancelText}
          confirmText={resolvedConfirmText}
          confirmVariant={isDestructive ? 'destructive' : 'primary'}
          isConfirmLoading={isLoading}
          isConfirmDisabled={isLoading || isConfirmDisabled}
          secondary={secondaryAction}
        />
      }
    >
      {typeof message === 'string' ? (
        <p style={{ color: 'var(--text-secondary)', lineHeight: 1.625 }}>{message}</p>
      ) : (
        message
      )}
    </ModalShell>
  );
}
