'use client';

import type React from 'react';
import { FULL_SCREEN_ON_PHONE, ModalFooter, ModalShell } from './modal-shell';

interface SplitFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  title: React.ReactNode;
  /** What the form will produce, held beside it; without it the dialog is one narrow column. */
  aside?: React.ReactNode;
  cancelText: string;
  confirmText: string;
  confirmLoading?: boolean;
  confirmDisabled?: boolean;
  children: React.ReactNode;
}

/** A dialog with the form on the left and a live preview of its result on the right. */
export function SplitFormDialog(props: SplitFormDialogProps): React.JSX.Element {
  const { open, onClose, onSubmit, aside, children } = props;
  return (
    <ModalShell
      isOpen={open}
      onClose={onClose}
      size={aside ? 'lg' : 'md'}
      paperSx={{ maxWidth: aside ? 960 : 720, ...FULL_SCREEN_ON_PHONE }}
      title={props.title}
      footer={
        <ModalFooter
          onCancel={onClose}
          onConfirm={onSubmit}
          cancelText={props.cancelText}
          confirmText={props.confirmText}
          isConfirmLoading={props.confirmLoading}
          isConfirmDisabled={props.confirmDisabled}
        />
      }
    >
      <form
        className={aside ? 'seneca-ct__create seneca-ct__create--split' : 'seneca-ct__create'}
        onSubmit={event => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {children}
        {aside ? <aside className="seneca-ct__create-side">{aside}</aside> : null}
      </form>
    </ModalShell>
  );
}
