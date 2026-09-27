import { cx } from '@/components/ui/cx';

/** SilentSignal mark: a calm wave on the teal accent. */
export default function BrandMark({ size = 'md', withName = true }: { size?: 'md' | 'lg'; withName?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3">
      <span
        aria-hidden="true"
        className={cx(
          'grid shrink-0 place-items-center bg-accent text-on-accent',
          size === 'lg' ? 'size-10 rounded-medium' : 'size-8 rounded-small',
        )}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={size === 'lg' ? 'size-6' : 'size-5'}
        >
          <path d="M3 14c2-5 4.5-5 6.5-1.5S14 17 16 12s3.5-5 5-2" />
        </svg>
      </span>
      {withName && <span className="text-h3 text-ink">SilentSignal</span>}
    </span>
  );
}
