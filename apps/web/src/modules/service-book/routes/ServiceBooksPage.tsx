import { BookUser } from 'lucide-react';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, Input, Skeleton, cn } from '@usms/ui';
import { useServiceBook, useServiceStaff } from '../api';
import { BookView } from './BookView';

/** Every staff member's service book (principal and office). */
export default function ServiceBooksPage() {
  const staff = useServiceStaff();
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const list = (staff.data?.data ?? []).filter((s) =>
    `${s.name} ${s.employeeCode}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const id = chosen ?? list[0]?.id ?? null;
  const book = useServiceBook(id);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">Service books</h1>
        <p className="text-sm text-muted">
          Joining, posts, salary changes, qualifications, trainings, awards and relieving for each
          member of staff. Each person sees their own.
        </p>
      </header>
      {staff.isError ? (
        <ErrorState detail={staff.error.message} onRetry={() => void staff.refetch()} />
      ) : !staff.data ? (
        <Skeleton className="h-64" aria-busy />
      ) : !staff.data.data.length ? (
        <EmptyState icon={<BookUser aria-hidden />} title="No staff yet">
          Add staff under Staff first.
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
          <Card className="flex flex-col gap-2 p-3">
            <Input
              aria-label="Find staff"
              placeholder="Find by name or code"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <ul className="max-h-[70vh] overflow-y-auto">
              {list.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setChosen(s.id)}
                    aria-current={s.id === id}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-surface-2',
                      s.id === id && 'bg-surface-2 font-medium',
                    )}
                  >
                    <span>
                      {s.name}
                      <span className="block text-xs font-normal text-muted">
                        {s.designation}
                        {s.active ? '' : ' · left'}
                      </span>
                    </span>
                    {s.entries ? (
                      <span className="text-xs text-muted tabular-nums">{s.entries}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {book.isError ? (
            <ErrorState detail={book.error.message} onRetry={() => void book.refetch()} />
          ) : !book.data ? (
            <Skeleton className="h-64" aria-busy />
          ) : (
            <BookView book={book.data} />
          )}
        </div>
      )}
    </div>
  );
}
