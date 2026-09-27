import { cx } from './cx';

/** Quiet placeholder rows (opacity pulse only, no shimmer gradient). */
export function Loading({ label, rows = 3, className }: { label: string; rows?: number; className?: string }) {
  return (
    <div role="status" className={cx('flex flex-col gap-3', className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="block h-12 animate-pulse rounded-medium bg-surface-muted motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}
