import { Check, Copy, RotateCcw } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { Button } from './Button.js';

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-12 text-center',
        className,
      )}
    >
      {icon ? (
        <div className="grid size-12 place-items-center rounded-2xl border border-border bg-surface-2 text-muted [&_svg]:size-5">
          {icon}
        </div>
      ) : null}
      <div className="flex max-w-sm flex-col gap-1">
        <p className="font-display text-base font-semibold">{title}</p>
        {children ? <div className="text-sm text-muted">{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

/** Copyable request ID chip — shown on every error so support can trace it (DESIGN §8). */
export function RequestIdChip({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(id).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 font-mono text-[0.786rem] text-muted hover:text-text"
      aria-label={`Copy request ID ${id}`}
    >
      {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
      {id.slice(0, 18)}
      {id.length > 18 ? '…' : ''}
    </button>
  );
}

export function ErrorState({
  title = "That didn't load",
  detail,
  requestId,
  onRetry,
  className,
}: {
  title?: string;
  detail?: string;
  requestId?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center gap-3 px-6 py-10 text-center', className)}
    >
      <p className="font-display text-base font-semibold">{title}</p>
      <p className="max-w-sm text-sm text-muted">
        {detail ?? 'Check your connection and try again.'}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onRetry ? (
          <Button size="sm" variant="outline" onClick={onRetry}>
            <RotateCcw /> Try again
          </Button>
        ) : null}
        {requestId ? <RequestIdChip id={requestId} /> : null}
      </div>
    </div>
  );
}
