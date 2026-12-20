import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/**
 * The pages of one module, under its header: `[path, name, may see it]`. Links, so each page keeps
 * its own address. On phones the row slides and starts at the open page. Filters use `Segmented`.
 */
export function PageTabs({
  label,
  tabs,
}: {
  label: string;
  tabs: readonly (readonly [to: string, label: string, show?: boolean])[];
}) {
  const nav = useRef<HTMLElement>(null);
  // Each page draws its own row, so once is enough.
  useEffect(() => {
    const row = nav.current;
    const open = row?.querySelector<HTMLElement>('[aria-current=page]');
    if (row && open) row.scrollLeft = open.offsetLeft - (row.clientWidth - open.offsetWidth) / 2;
  }, []);

  const shown = tabs.filter(([, , show]) => show !== false);
  if (shown.length < 2) return null;
  return (
    <nav
      ref={nav}
      aria-label={label}
      className="relative flex gap-1 overflow-x-auto [scrollbar-width:none] border-b border-border print:hidden"
    >
      {shown.map(([to, name]) => (
        <Link
          key={to}
          to={to as never}
          activeOptions={{ exact: true, includeSearch: false }}
          className="inline-flex h-10 shrink-0 touch:h-11 items-center border-b-2 border-transparent px-3 text-sm whitespace-nowrap text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
          activeProps={{ className: '!border-brand font-medium !text-text' }}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
