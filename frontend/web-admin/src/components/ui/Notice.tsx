import type { ReactNode } from 'react';
import { cn } from '@heroui/react';
import { CircleAlert, CircleCheck, Info } from 'lucide-react';

export type NoticeTone = 'info' | 'success' | 'caution';

const TONES: Record<NoticeTone, { box: string; icon: ReactNode }> = {
  info: {
    box: 'border-hairline bg-route-soft text-ink',
    icon: <Info size={16} strokeWidth={2} className="text-route" aria-hidden />,
  },
  success: {
    box: 'border-hairline bg-accent-soft text-ink',
    icon: <CircleCheck size={16} strokeWidth={2} className="text-accent" aria-hidden />,
  },
  caution: {
    box: 'border-sand-200 bg-sand-50 text-sand-800 dark:border-sand-800 dark:bg-sand-900 dark:text-sand-200',
    icon: <CircleAlert size={16} strokeWidth={2} className="text-sand-600 dark:text-sand-300" aria-hidden />,
  },
};

/** Inline message. Caution is announced as an alert, the others as status. */
export function Notice({ tone = 'info', className, children }: { tone?: NoticeTone; className?: string; children: ReactNode }) {
  const t = TONES[tone];
  return (
    <div
      role={tone === 'caution' ? 'alert' : 'status'}
      className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-base', t.box, className)}
    >
      <span className="mt-0.5 shrink-0">{t.icon}</span>
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}
