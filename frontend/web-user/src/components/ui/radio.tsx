'use client';

import {
  Radio as HeroRadio,
  RadioGroup as HeroRadioGroup,
  type RadioGroupProps,
  type RadioProps,
} from '@heroui/react';
import { cx } from './cx';

export function RadioGroup({ classNames, ...props }: RadioGroupProps) {
  return (
    <HeroRadioGroup
      color="primary"
      classNames={{
        ...classNames,
        label: cx('text-small font-medium text-ink-2', classNames?.label),
        wrapper: cx('gap-2', classNames?.wrapper),
        description: cx('text-small text-ink-2', classNames?.description),
        errorMessage: cx('text-small', classNames?.errorMessage),
      }}
      {...props}
    />
  );
}

const CONTROL = {
  wrapper: 'border-hairline-strong group-data-[selected=true]:border-accent',
  control: 'bg-accent',
};

/** A full-width option card with a title and description. */
export function RadioCard({ classNames, ...props }: RadioProps) {
  return (
    <HeroRadio
      classNames={{
        ...classNames,
        base: cx(
          'm-0 w-full max-w-none cursor-pointer items-start gap-3 rounded-large border border-hairline-strong bg-surface p-4',
          'transition-colors duration-200 ease-calm data-[hover=true]:bg-surface-muted',
          'data-[selected=true]:border-accent data-[selected=true]:bg-accent-soft',
          classNames?.base,
        ),
        wrapper: cx('mt-0.5', CONTROL.wrapper, classNames?.wrapper),
        control: cx(CONTROL.control, classNames?.control),
        labelWrapper: cx('ms-0 gap-1', classNames?.labelWrapper),
        label: cx('text-medium font-medium text-ink', classNames?.label),
        description: cx('text-small text-ink-2', classNames?.description),
      }}
      {...props}
    />
  );
}

/** A compact pill option (40px tall). */
export function RadioPill({ classNames, ...props }: RadioProps) {
  return (
    <HeroRadio
      classNames={{
        ...classNames,
        base: cx(
          'm-0 h-10 max-w-none cursor-pointer items-center gap-2 rounded-full border border-hairline-strong bg-surface px-4',
          'transition-colors duration-200 ease-calm data-[hover=true]:bg-surface-muted',
          'data-[selected=true]:border-accent data-[selected=true]:bg-accent-soft',
          classNames?.base,
        ),
        wrapper: cx('size-4', CONTROL.wrapper, classNames?.wrapper),
        control: cx('size-1.5', CONTROL.control, classNames?.control),
        labelWrapper: cx('ms-0', classNames?.labelWrapper),
        label: cx('text-small font-medium text-ink', classNames?.label),
      }}
      {...props}
    />
  );
}
