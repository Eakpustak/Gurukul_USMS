import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

const STEP: Record<string, (at: number, n: number) => number> = {
  ArrowRight: (at, n) => (at + 1) % n,
  ArrowLeft: (at, n) => (at - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

/**
 * Arrow keys, Home and End for a `role="tablist"`: moves to the next choice and picks it. The
 * chosen tab has `tabIndex={0}` and the others -1, so Tab leaves the strip in one step.
 */
export function tabKeys(e: KeyboardEvent<HTMLElement>) {
  const step = STEP[e.key];
  if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
  const tabs = [
    ...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]:not(:disabled)'),
  ];
  const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  const next = tabs[step(at, tabs.length)];
  next?.focus();
  next?.click();
}

export interface SegmentedOption<V extends string> {
  value: V;
  label: ReactNode;
  /** How many there are; left out while loading. */
  count?: number;
}

/** Choose what a list shows: one look for every filter (DESIGN §6). Pages use `PageTabs`. */
export function Segmented<V extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly SegmentedOption<V>[];
  value: V;
  onChange: (value: V) => void;
  className?: string;
}) {
  // Nothing chosen (an unknown value in the address): the strip must still be reachable with Tab.
  const known = options.some((o) => o.value === value);
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={tabKeys}
      className={cn('flex flex-wrap gap-1.5', className)}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on || (!known && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-9 touch:h-11 touch:min-w-11 items-center justify-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors',
              'focus-visible:outline-none focus-visible:shadow-focus motion-reduce:transition-none',
              on
                ? 'border-brand bg-brand/10 font-medium text-text'
                : 'border-border text-muted hover:border-border-strong hover:text-text',
            )}
          >
            {o.label}
            {o.count === undefined ? null : <span className="tabular-nums">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
