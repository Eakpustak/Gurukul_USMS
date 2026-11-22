import { cn } from '../lib/cn.js';

/** Shimmer placeholder matching the final layout — never page spinners (DESIGN §5). */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-md bg-[linear-gradient(90deg,var(--surface-2)_25%,var(--surface-3)_50%,var(--surface-2)_75%)] bg-[length:200%_100%] animate-shimmer',
        className,
      )}
    />
  );
}
