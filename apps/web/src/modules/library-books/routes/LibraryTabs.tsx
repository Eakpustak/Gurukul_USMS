import { LIBRARY_BOOKS_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../../lib/bootstrap';
import { PageTabs } from '../../../lib/PageTabs';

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
  return <PageTabs label="Library books" tabs={tabs} />;
}
