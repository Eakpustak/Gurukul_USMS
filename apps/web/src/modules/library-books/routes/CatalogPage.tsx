import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { BookCopy, Plus, Search, Settings2, Upload, Tags } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Card, EmptyState, ErrorState, Input, Skeleton, TableScroll } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { useBookTitles } from '../api';
import { Cover } from '../Cover';
import { AddBookDialog, LoanRulesDialog } from '../BookDialogs';
import { LibraryTabs } from './LibraryTabs';

const LABELS: string = '/library-books/labels';

/** The catalogue: search books, see copies on the shelf, add a book (slice 1). */
const IMPORT: string = '/library-books/import';

export default function CatalogPage() {
  const navigate = useNavigate();
  const canImport = useCan('data-tools:import:create');
  const search = useSearch({ strict: false }) as { q?: string; page?: number; add?: string };
  const [rules, setRules] = useState(false);
  const [text, setText] = useState(search.q ?? '');
  const q = search.q ?? '';
  const page = Number(search.page ?? 1) || 1;
  const go = (next: { q?: string; page?: number; add?: string }) =>
    void navigate({ to: '/library-books' as never, search: next as never, replace: true });
  const list = useBookTitles(q, page);

  // Search as you type, a moment after the last key.
  useEffect(() => {
    const id = setTimeout(() => {
      if (text.trim() !== q) go({ q: text.trim() || undefined });
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const d = list.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Library books</h1>
          <p className="text-sm text-muted">
            {d
              ? `${d.totals.titles} ${d.totals.titles === 1 ? 'book' : 'books'} · ${d.totals.copies} copies · ${d.totals.available} on the shelf`
              : 'The school library’s books and copies.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setRules(true)}>
            <Settings2 aria-hidden /> Loan rules
          </Button>
          {d?.canManage ? (
            <Button asChild variant="outline">
              <Link to={LABELS}>
                <Tags aria-hidden /> Labels
              </Link>
            </Button>
          ) : null}
          {d?.canManage && canImport ? (
            <Button asChild variant="outline">
              <Link to={IMPORT}>
                <Upload aria-hidden /> Import
              </Link>
            </Button>
          ) : null}
          {d?.canManage ? (
            <Button variant="primary" onClick={() => go({ q: q || undefined, add: '1' })}>
              <Plus aria-hidden /> Add a book
            </Button>
          ) : null}
        </div>
      </header>
      <LibraryTabs />

      <div className="relative max-w-md">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
        />
        <Input
          aria-label="Search books"
          placeholder="Title, author, ISBN or accession no."
          className="pl-9"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>

      {list.isError ? (
        <Card>
          <ErrorState
            detail={list.error.message}
            requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
            onRetry={() => void list.refetch()}
          />
        </Card>
      ) : !d ? (
        <Skeleton className="h-64" />
      ) : d.data.length ? (
        <Card className="overflow-hidden">
          <TableScroll>
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Book</th>
                  <th className="hidden px-4 py-2 font-medium md:table-cell">Subject</th>
                  <th className="hidden px-4 py-2 font-medium sm:table-cell">ISBN</th>
                  <th className="px-4 py-2 text-right font-medium">On the shelf</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.data.map((b) => (
                  <tr key={b.id} className="hover:bg-surface-2">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <Cover url={b.coverUrl} className="w-8" />
                        <div>
                          <Link
                            to={`/library-books/${b.id}` as string}
                            className="font-medium hover:underline focus-visible:underline"
                          >
                            {b.title}
                          </Link>
                          <span className="block text-xs text-muted">
                            {[b.authors, b.publisher, b.year].filter(Boolean).join(' · ') || '—'}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-4 py-2.5 md:table-cell">{b.subject ?? '—'}</td>
                    <td className="hidden px-4 py-2.5 tabular-nums sm:table-cell">
                      {b.isbn ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {b.available} of {b.copies}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          {pages > 1 ? (
            <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2 text-sm">
              <span className="text-muted">
                Page {page} of {pages}
              </span>
              <span className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => go({ q: q || undefined, page: page - 1 })}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= pages}
                  onClick={() => go({ q: q || undefined, page: page + 1 })}
                >
                  Next
                </Button>
              </span>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card>
          <EmptyState icon={<BookCopy />} title={q ? 'No book found' : 'No books yet'}>
            {q
              ? 'Try part of the title, the author’s name, the ISBN or an accession number.'
              : 'Add the library’s books with their copies. Each copy gets an accession number.'}
          </EmptyState>
        </Card>
      )}
      {rules ? <LoanRulesDialog onClose={() => setRules(false)} /> : null}
      {search.add && d?.canManage ? (
        <AddBookDialog
          nextAccessionNo={d.nextAccessionNo}
          onClose={() => go({ q: q || undefined })}
          onAdded={(id) => void navigate({ to: `/library-books/${id}` as never })}
        />
      ) : null}
    </div>
  );
}
