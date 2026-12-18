import { ErrorState, Skeleton } from '@usms/ui';
import { useMyServiceBook } from '../api';
import { BookView } from './BookView';

/** A staff member's own service book, read only. */
export default function MyServiceBookPage() {
  const book = useMyServiceBook();
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">My service book</h1>
        <p className="text-sm text-muted">
          Your record at the school. If something is wrong, ask the office.
        </p>
      </header>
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
