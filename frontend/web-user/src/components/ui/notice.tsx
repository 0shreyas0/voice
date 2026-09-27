import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { cx } from './cx';

/**
 * Inline message. `sand` is for errors and cautions (icon + clear words, never a panic hue),
 * `accent` for confirmations, `neutral` for information.
 */
export type NoticeTone = 'neutral' | 'accent' | 'sand';

const TONES: Record<NoticeTone, { box: string; icon: ReactNode }> = {
  neutral: {
    box: 'border-hairline bg-surface-muted text-ink-2',
    icon: <Info aria-hidden="true" className="size-4 text-ink-3" />,
  },
  accent: {
    box: 'border-transparent bg-accent-soft text-ink',
    icon: <CircleCheck aria-hidden="true" className="size-4 text-accent" />,
  },
  sand: {
    box: 'border-caution-line bg-caution-soft text-invalid',
    icon: <CircleAlert aria-hidden="true" className="size-4" />,
  },
};

export function Notice({
  tone = 'neutral',
  title,
  children,
  id,
  className,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  id?: string;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <div
      id={id}
      role={tone === 'sand' ? 'alert' : 'status'}
      className={cx('flex items-start gap-3 rounded-medium border px-4 py-3 text-small', t.box, className)}
    >
      <span className="mt-0.5">{t.icon}</span>
      <div className="flex min-w-0 flex-col gap-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className="break-words">{children}</div>}
      </div>
    </div>
  );
}
