import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/** A page that is told apart by its search (`?tab=leave`) says itself whether it is `open`. */
export interface PageTab {
  to: string;
  label: string;
  show?: boolean;
  search?: Record<string, string>;
  open?: boolean;
  /** What waits there; 0 and undefined show nothing. */
  count?: number;
}

/**
 * The pages of one module, under its header: `[path, name, may see it]`, or a `PageTab`. Links, so
 * each page keeps its own address. On phones the row slides and starts at the open page. Filters
 * use `Segmented`.
 */
export function PageTabs({
  label,
  tabs,
}: {
  label: string;
  tabs: readonly (PageTab | readonly [to: string, label: string, show?: boolean])[];
}) {
  const nav = useRef<HTMLElement>(null);
  // Each page draws its own row, so on arrival and when the width changes (a turned phone).
  useEffect(() => {
    const row = nav.current;
    if (!row) return;
    const centre = () => {
      const open = row.querySelector<HTMLElement>('[aria-current=page]');
      if (open) row.scrollLeft = open.offsetLeft - (row.clientWidth - open.offsetWidth) / 2;
    };
    centre();
    if (typeof ResizeObserver === 'undefined') return;
    const turned = new ResizeObserver(centre);
    turned.observe(row);
    return () => turned.disconnect();
  }, []);

  const shown = tabs
    .map((t): PageTab => ('to' in t ? t : { to: t[0], label: t[1], show: t[2] }))
    .filter((t) => t.show !== false);
  if (shown.length < 2) return null;
  return (
    <nav
      ref={nav}
      aria-label={label}
      className="relative flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:none] print:hidden"
    >
      {shown.map((t) => (
        <Link
          key={t.label}
          to={t.to as never}
          search={t.search as never}
          // With `open` the router may not decide too: it would mark the same path twice.
          activeOptions={{ exact: true, includeSearch: t.open !== undefined }}
          {...(t.open ? { 'aria-current': 'page' as const } : {})}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-sm whitespace-nowrap text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-[current=page]:border-brand aria-[current=page]:font-medium aria-[current=page]:text-text touch:h-11"
        >
          {t.label}
          {t.count ? (
            <span className="rounded-full bg-warning/15 px-1.5 text-xs font-medium text-text tabular-nums">
              {t.count}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}
