import { Link } from '@tanstack/react-router';
import { cn } from '@usms/ui';

/** Expenses | Categories & limit. */
export function ExpensesTabs() {
  const tabs = [
    ['/expenses', 'Expenses'],
    ['/expenses/setup', 'Categories & limit'],
  ] as const;
  return (
    <nav aria-label="Expenses" className="flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map(([to, label]) => (
        <Link
          key={to}
          to={to as never}
          activeOptions={{ exact: true, includeSearch: false }}
          className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted transition-colors hover:text-text"
          activeProps={{ className: cn('!border-brand font-medium !text-text') }}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
