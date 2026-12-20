import { Link } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';

/** The way back, above a page's title (`PageHeader back`). Only for a page under another one. */
export function BackLink({
  to,
  params,
  search,
  children,
}: {
  to: string;
  params?: Record<string, string>;
  search?: Record<string, string>;
  children: ReactNode;
}) {
  return (
    <Link
      to={to as never}
      params={params as never}
      search={search as never}
      className="inline-flex w-fit items-center gap-1.5 rounded-[var(--radius-input)] text-sm text-muted hover:text-text touch:min-h-11 focus-visible:outline-2 focus-visible:outline-brand"
    >
      <ArrowLeft className="size-4" aria-hidden /> {children}
    </Link>
  );
}
