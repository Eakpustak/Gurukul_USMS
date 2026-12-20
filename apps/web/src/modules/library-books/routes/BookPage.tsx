import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, Pencil, Plus, RotateCcw, Trash2, Tags } from 'lucide-react';
import { useState } from 'react';
import {
  LIBRARY_COPY_SOURCE_LABEL,
  LIBRARY_COPY_STATUS_LABEL,
  formatPaise,
  type LibraryCopy,
  type LibraryCopyStatus,
} from '@usms/shared';
import { Badge, Button, Card, ErrorState, Skeleton, toast, TableScroll } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { useBookActions, useBookTitle, useBookTitles } from '../api';
import { BookCover } from '../Cover';
import { AddCopiesDialog, EditBookDialog, EditCopyDialog, WithdrawDialog } from '../BookDialogs';

const LABELS: string = '/library-books/labels';

const TONE: Record<LibraryCopyStatus, 'success' | 'outline' | 'warning' | 'danger'> = {
  available: 'success',
  issued: 'warning',
  lost: 'danger',
  withdrawn: 'outline',
};

/** One book with every copy (slice 1). */
export default function BookPage() {
  const { titleId } = useParams({ strict: false }) as { titleId: string };
  const q = useBookTitle(titleId);
  const next = useBookTitles('', 1).data?.nextAccessionNo ?? 1;
  const acts = useBookActions(titleId);
  const [dialog, setDialog] = useState<
    | { kind: 'edit' }
    | { kind: 'copies' }
    | { kind: 'copy'; copy: LibraryCopy }
    | { kind: 'withdraw'; copy: LibraryCopy }
    | null
  >(null);

  if (q.isError)
    return (
      <Card>
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-96" />;
  const b = q.data;
  const details: Array<[string, string | number | null]> = [
    ['Author(s)', b.authors],
    ['Publisher', b.publisher],
    ['Edition', b.edition],
    ['Year', b.year],
    ['ISBN', b.isbn],
    ['Language', b.language],
    ['Subject', b.subject],
    ['Call no.', b.callNumber],
  ];

  return (
    <div className="flex flex-col gap-6">
      <Link
        to={'/library-books' as string}
        className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text touch:min-h-11"
      >
        <ArrowLeft aria-hidden className="size-4" /> Library books
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">{b.title}</h1>
          <p className="text-sm text-muted">
            {b.available} of {b.copies} {b.copies === 1 ? 'copy' : 'copies'} on the shelf
          </p>
        </div>
        {b.canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to={LABELS} search={{ title: b.id } as never}>
                <Tags aria-hidden /> Labels
              </Link>
            </Button>
            <Button variant="outline" onClick={() => setDialog({ kind: 'edit' })}>
              <Pencil aria-hidden /> Change details
            </Button>
            <Button variant="primary" onClick={() => setDialog({ kind: 'copies' })}>
              <Plus aria-hidden /> Add copies
            </Button>
          </div>
        ) : null}
      </header>

      <Card className="px-5 py-4">
        <div className="mb-4">
          <BookCover book={b} />
        </div>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted">{label}</dt>
              <dd className={label === 'ISBN' ? 'tabular-nums' : undefined}>{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
        {b.notes ? <p className="mt-3 whitespace-pre-line text-sm">{b.notes}</p> : null}
      </Card>

      <Card className="overflow-hidden">
        <TableScroll>
          <table className="table-cards w-full text-sm">
            <caption className="sr-only">Copies</caption>
            <thead className="border-b border-border text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Accession no.</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Shelf</th>
                <th className="px-4 py-2 font-medium sm:max-md:hidden">Price</th>
                <th className="px-4 py-2 font-medium sm:max-md:hidden">Acquired</th>
                {b.canManage ? <th className="px-4 py-2" aria-label="Actions" /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {b.copyList.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2.5 font-medium tabular-nums">{c.accessionNo}</td>
                  <td data-label="Status" className="px-4 py-2.5">
                    <Badge tone={TONE[c.status]}>{LIBRARY_COPY_STATUS_LABEL[c.status]}</Badge>
                    {c.loan ? (
                      <span
                        className={`block text-xs ${c.loan.overdue ? 'text-danger' : 'text-muted'}`}
                      >
                        {c.loan.borrower} · due {formatDate(c.loan.dueOn)}
                        {c.loan.overdue ? ' · overdue' : ''}
                      </span>
                    ) : null}
                    {c.withdrawnReason ? (
                      <span className="block text-xs text-muted">
                        {c.withdrawnOn ? `${formatDate(c.withdrawnOn)} · ` : ''}
                        {c.withdrawnReason}
                      </span>
                    ) : null}
                  </td>
                  <td data-label="Shelf" className="px-4 py-2.5">
                    {c.shelf ?? '—'}
                  </td>
                  <td data-label="Price" className="px-4 py-2.5 tabular-nums sm:max-md:hidden">
                    {c.pricePaise != null ? formatPaise(c.pricePaise) : '—'}
                  </td>
                  <td data-label="Acquired" className="px-4 py-2.5 sm:max-md:hidden">
                    {c.acquiredOn ? formatDate(c.acquiredOn) : '—'}
                    <span className="block text-xs text-muted">
                      {[
                        LIBRARY_COPY_SOURCE_LABEL[c.source],
                        c.sourceName,
                        c.billNo && `Bill ${c.billNo}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </td>
                  {b.canManage ? (
                    <td className="px-4 py-2.5">
                      <span className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Change copy ${c.accessionNo}`}
                          onClick={() => setDialog({ kind: 'copy', copy: c })}
                        >
                          <Pencil aria-hidden />
                        </Button>
                        {c.status === 'available' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Withdraw copy ${c.accessionNo}`}
                            onClick={() => setDialog({ kind: 'withdraw', copy: c })}
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        ) : c.status === 'withdrawn' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Put copy ${c.accessionNo} back in stock`}
                            loading={acts.reinstate.isPending && acts.reinstate.variables === c.id}
                            onClick={() =>
                              acts.reinstate.mutate(c.id, {
                                onSuccess: () =>
                                  toast.success(`Copy ${c.accessionNo} back in stock`),
                                onError: (e) => toast.error(e.message),
                              })
                            }
                          >
                            <RotateCcw aria-hidden />
                          </Button>
                        ) : null}
                      </span>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Card>

      {dialog?.kind === 'edit' ? <EditBookDialog book={b} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'copies' ? (
        <AddCopiesDialog book={b} nextAccessionNo={next} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'copy' ? (
        <EditCopyDialog titleId={b.id} copy={dialog.copy} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'withdraw' ? (
        <WithdrawDialog titleId={b.id} copy={dialog.copy} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}
