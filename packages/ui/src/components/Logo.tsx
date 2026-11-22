import { cn } from '../lib/cn.js';

/**
 * EakPustak mark: an open book ("pustak") drawn as one folded sheet.
 * Uses currentColor so it is black on light and white on dark.
 */
export function Logo({ className, title = 'EakPustak' }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn('size-8 text-text', className)}
      role="img"
      aria-label={title}
    >
      <rect width="32" height="32" rx="8" fill="currentColor" />
      <path d="M8 10.2c2.9-.6 5.6-.2 8 1.4v11.2c-2.4-1.6-5.1-2-8-1.4V10.2Z" fill="var(--bg)" />
      <path
        d="M24 10.2c-2.9-.6-5.6-.2-8 1.4v11.2c2.4-1.6 5.1-2 8-1.4V10.2Z"
        fill="var(--bg)"
        opacity="0.6"
      />
    </svg>
  );
}
