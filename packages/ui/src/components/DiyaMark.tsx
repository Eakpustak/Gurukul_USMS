import { useId } from 'react';
import { cn } from '../lib/cn.js';

/**
 * EakPusta brand mark: a lit diya (lamp) whose flame doubles as an open-book page.
 * Original SVG, brand colours only.
 */
export function DiyaMark({
  className,
  title = 'EakPusta Gurukul',
}: {
  className?: string;
  title?: string;
}) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} role="img" aria-label={title}>
      <defs>
        <linearGradient id={`f${id}`} x1="0" y1="1" x2="0.4" y2="0">
          <stop offset="0" stopColor="var(--brand-2)" />
          <stop offset="0.55" stopColor="var(--accent-pink)" />
          <stop offset="1" stopColor="var(--brand)" />
        </linearGradient>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand)" />
          <stop offset="1" stopColor="var(--accent-pink)" />
        </linearGradient>
      </defs>
      <path
        d="M16 3c3.6 4 5 7 5 9.4A5 5 0 0 1 16 17.5a5 5 0 0 1-5-5.1C11 10 12.4 7 16 3Z"
        fill={`url(#f${id})`}
      />
      <path
        d="M16 9.5c1.3 1.6 1.9 2.8 1.9 3.8a1.9 1.9 0 1 1-3.8 0c0-1 .6-2.2 1.9-3.8Z"
        fill="var(--bg)"
        opacity="0.55"
      />
      <path
        d="M4 19.5c3.4 0 7.4.7 12 3 4.6-2.3 8.6-3 12-3-.6 4.9-5.6 8.5-12 8.5S4.6 24.4 4 19.5Z"
        fill={`url(#b${id})`}
      />
      <path
        d="M16 22.5v5.4"
        stroke="var(--bg)"
        strokeOpacity="0.5"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
