'use client';

import type { ReactNode } from 'react';
import { Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@heroui/react';
import { Button } from './Button';
import { Notice } from './Notice';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  isBusy?: boolean;
  /** Error from the attempted action, shown verbatim inside the dialog. */
  error?: string | null;
  children: ReactNode;
}

/** Blur-backdrop confirmation for irreversible actions. */
export function ConfirmDialog({ isOpen, onClose, title, confirmLabel, onConfirm, isBusy = false, error, children }: ConfirmDialogProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      backdrop="blur"
      placement="center"
      isDismissable={!isBusy}
      hideCloseButton
      classNames={{
        base: 'rounded-xl border border-hairline bg-surface text-ink shadow-large',
        header: 'px-6 pt-6 pb-2 text-xl text-ink',
        body: 'px-6 py-2 text-base text-ink-2',
        footer: 'px-6 pt-4 pb-6 gap-2',
      }}
    >
      <ModalContent>
        <ModalHeader>{title}</ModalHeader>
        <ModalBody>
          {children}
          {error && <Notice tone="caution">{error}</Notice>}
        </ModalBody>
        <ModalFooter>
          <Button tone="quiet" onPress={onClose} isDisabled={isBusy}>
            Cancel
          </Button>
          <Button tone="anchor" onPress={onConfirm} isLoading={isBusy}>
            {confirmLabel}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
