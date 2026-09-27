'use client';

import { Input as HeroInput, type InputProps as HeroInputProps } from '@heroui/react';
import { CircleAlert } from 'lucide-react';
import { cx } from './cx';

export type InputProps = HeroInputProps;

/**
 * Bordered text field, label on top. Pass `isInvalid` + `errorMessage` to show a server error
 * verbatim; the invalid state is the sand scale (HeroUI `danger`), with an icon.
 */
export function Input({ classNames, errorMessage, variant = 'bordered', ...props }: InputProps) {
  return (
    <HeroInput
      variant={variant}
      labelPlacement="outside-top"
      errorMessage={
        typeof errorMessage === 'string' ? (
          <span className="inline-flex items-start gap-1">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5" />
            <span>{errorMessage}</span>
          </span>
        ) : (
          errorMessage
        )
      }
      classNames={{
        ...classNames,
        label: cx('pb-2 text-small font-medium text-ink-2', classNames?.label),
        inputWrapper: cx(
          'h-10 min-h-10 bg-surface-muted shadow-none',
          variant === 'bordered' &&
            'border-hairline-strong data-[hover=true]:border-ink-3 group-data-[focus=true]:border-route group-data-[focus=true]:data-[hover=true]:border-route',
          'group-data-[invalid=true]:bg-caution-soft',
          classNames?.inputWrapper,
        ),
        input: cx('text-medium text-ink placeholder:text-ink-3', classNames?.input),
        helperWrapper: cx('px-0 pt-2 pb-0', classNames?.helperWrapper),
        description: cx('text-small text-ink-2', classNames?.description),
        errorMessage: cx('text-small', classNames?.errorMessage),
      }}
      {...props}
    />
  );
}
