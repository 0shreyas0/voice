'use client';

import type { ReactNode } from 'react';
import {
  Modal as HeroModal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  type ModalProps,
} from '@heroui/react';
import { Button } from './button';
import { cx } from './cx';
import { Heading } from './text';

export { ModalBody, ModalContent, ModalFooter, ModalHeader };

/** HeroUI modal with a blurred backdrop, surface panel and hairline border. */
export function Modal({ classNames, backdrop = 'blur', placement = 'center', ...props }: ModalProps) {
  return (
    <HeroModal
      backdrop={backdrop}
      placement={placement}
      radius="lg"
      shadow="lg"
      classNames={{
        ...classNames,
        base: cx('border border-hairline bg-surface text-ink', classNames?.base),
        header: cx('flex flex-col gap-1 px-6 pt-6 pb-2', classNames?.header),
        body: cx('gap-4 px-6 py-2 text-medium text-ink-2', classNames?.body),
        footer: cx('gap-2 px-6 pt-4 pb-6', classNames?.footer),
      }}
      {...props}
    />
  );
}

interface ConfirmModalProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: ReactNode;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  isPending?: boolean;
  /** Shown under the body, e.g. a failed request. */
  error?: ReactNode;
}

/** Confirmation for irreversible actions. The confirm button is the solid slate anchor, never a hue. */
export function ConfirmModal({
  isOpen,
  onOpenChange,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  isPending,
  error,
}: ConfirmModalProps) {
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} isDismissable={!isPending} hideCloseButton>
      <ModalContent>
        {(onClose) => (
          <>
            <ModalHeader>
              <Heading level="h2">{title}</Heading>
            </ModalHeader>
            <ModalBody>
              {children}
              {error}
            </ModalBody>
            <ModalFooter>
              <Button tone="ghost" onPress={onClose} isDisabled={isPending}>
                {cancelLabel}
              </Button>
              <Button tone="anchor" onPress={onConfirm} isLoading={isPending}>
                {confirmLabel}
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
