import { Link } from '@tanstack/react-router';
import { LIBRARY_BOOKS_PERMISSIONS as P } from '@usms/shared';
import { cn } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';

/** Books | Issue desk | Books out (the last two for those who see loans). */
export function LibraryTabs() {
  const loans = useCan(P.loanRead);
  const desk = useCan(P.loanManage);
  if (!loans) return null;
  const tabs = [
    ['/library-books', 'Books'],
    ...(desk ? [['/library-books/desk', 'Issue desk'] as const] : []),
    ['/library-books/loans', 'Books out'],
  ] as const;
  return (
    <nav aria-label="Library books" className="flex gap-1 border-b border-border">
      {tabs.map(([to, label]) => (
        <Link
          key={to}
          to={to as never}
          activeOptions={{ exact: true, includeSearch: false }}
          className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted transition-colors hover:text-text"
          activeProps={{ className: cn('!border-brand font-medium !text-text') }}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
