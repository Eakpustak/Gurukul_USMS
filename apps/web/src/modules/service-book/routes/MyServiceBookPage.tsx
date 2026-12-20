import { ErrorState, Skeleton, PageHeader } from '@usms/ui';
import { useMyServiceBook } from '../api';
import { BookView } from './BookView';

/** A staff member's own service book, read only. */
export default function MyServiceBookPage() {
  const book = useMyServiceBook();
  return (
    <div className="flex w-full max-w-4xl flex-col gap-4">
      <PageHeader title="My service book">
        Your record at the school. If something is wrong, ask the office.
      </PageHeader>
      {book.isError ? (
        <ErrorState detail={book.error.message} onRetry={() => void book.refetch()} />
      ) : !book.data ? (
        <Skeleton className="h-64" aria-busy />
      ) : (
        <BookView book={book.data} />
      )}
    </div>
  );
}
