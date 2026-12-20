import { useNavigate, useSearch } from '@tanstack/react-router';
import { BookCheck, BookUp, RefreshCw, Search, UserRound, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  LIBRARY_BOOKS_PERMISSIONS as P,
  formatPaise,
  readBookCode,
  type LibraryBorrowerKind,
  type LibraryBorrowerRef,
  type LibraryCopyLookup,
  type LibraryLoan,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  toast,
} from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';
import { ApiError } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { isbnCopies, useBorrower, useCodeLookup, useFindBorrowers, useLoanActions } from '../api';
import { ScanBox } from '../ScanBox';
import { LibraryTabs } from './LibraryTabs';

export const lateText = (l: LibraryLoan) =>
  l.daysLate ? `${l.daysLate} ${l.daysLate === 1 ? 'day' : 'days'} late` : null;

/** The issue desk: pick a borrower, issue by accession number; take any book back (slice 2). */
export default function DeskPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { kind?: LibraryBorrowerKind; id?: string };
  const who: LibraryBorrowerRef | null =
    search.kind && search.id ? { kind: search.kind, id: search.id } : null;
  const choose = (r: LibraryBorrowerRef | null) =>
    void navigate({
      to: '/library-books/desk' as never,
      search: (r ? { kind: r.kind, id: r.id } : {}) as never,
      replace: true,
    });

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[2rem] font-semibold leading-tight">Library books</h1>
        <p className="text-sm text-muted">
          Choose who is borrowing, then scan the book or type its accession number.
        </p>
      </header>
      <LibraryTabs />
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        {who ? (
          <BorrowerCard who={who} onClear={() => choose(null)} />
        ) : (
          <FindBorrower onPick={choose} />
        )}
        <QuickReturn />
      </div>
    </div>
  );
}

function FindBorrower({ onPick }: { onPick: (r: LibraryBorrowerRef) => void }) {
  const [q, setQ] = useState('');
  const found = useFindBorrowers(q);
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="font-medium">Who is borrowing?</h2>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
        />
        <Input
          autoFocus
          aria-label="Find a student or staff member"
          placeholder="Name, admission no. or employee code"
          className="pl-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {q.trim().length >= 2 && found.data ? (
        found.data.data.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {found.data.data.map((b) => (
              <li key={`${b.kind}:${b.id}`}>
                <button
                  type="button"
                  onClick={() => onPick(b)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                >
                  <span>
                    <span className="font-medium">{b.name}</span>
                    <span className="block text-xs text-muted">{b.detail ?? '—'}</span>
                  </span>
                  <Badge tone="outline">{b.kind === 'student' ? 'Student' : 'Staff'}</Badge>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Nobody found.</p>
        )
      ) : null}
    </Card>
  );
}

function BorrowerCard({ who, onClear }: { who: LibraryBorrowerRef; onClear: () => void }) {
  const q = useBorrower(who);
  const acts = useLoanActions();
  const [no, setNo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<LibraryCopyLookup[] | null>(null);
  const [looking, setLooking] = useState(false);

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
  if (!q.data) return <Skeleton className="h-64" />;
  const b = q.data;
  const out = b.loans.filter((l) => !l.returnedOn);
  const past = b.loans.filter((l) => l.returnedOn);

  const issue = (accessionNo: number) => {
    setChoices(null);
    setError(null);
    acts.issue.mutate(
      { borrower: who, accessionNo },
      {
        onSuccess: (l) => {
          toast.success(`${l.book.title} issued until ${formatDate(l.dueOn)}`);
          setNo('');
          document.getElementById('issue-no')?.focus();
        },
        onError: (er) => setError(er.message),
      },
    );
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const code = readBookCode(no);
    setChoices(null);
    if (!code) return setError('Scan the book, or type its accession number');
    if ('accessionNo' in code) return issue(code.accessionNo);
    setError(null);
    setLooking(true);
    try {
      const copies = await isbnCopies(code.isbn);
      // The book's own barcode is the same on every copy: only a single one can be meant.
      if (copies.length === 1) issue(copies[0]!.copy.accessionNo);
      else setChoices(copies);
    } catch (er) {
      setError((er as Error).message);
    } finally {
      setLooking(false);
    }
  };

  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-full bg-surface-2">
            <UserRound aria-hidden className="size-5 text-muted" />
          </span>
          <div>
            <h2 className="font-semibold">{b.name}</h2>
            <p className="text-xs text-muted">
              {b.kind === 'student' ? 'Student' : 'Staff'}
              {b.detail ? ` · ${b.detail}` : ''} · up to {b.limit} books for {b.days} days
            </p>
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={onClear} aria-label="Choose someone else">
          <X aria-hidden />
        </Button>
      </div>

      <form
        onSubmit={(e) => void submit(e)}
        noValidate
        className="flex flex-col gap-2 border-b border-border px-5 py-4"
      >
        <label htmlFor="issue-no" className="text-sm font-medium">
          Issue a book
        </label>
        <div className="flex gap-2">
          <ScanBox
            id="issue-no"
            autoFocus
            placeholder="Scan, or type the accession no."
            className="tabular-nums"
            value={no}
            disabled={!!b.blocked}
            aria-describedby="issue-help"
            onValue={(v) => {
              setNo(v);
              setChoices(null);
            }}
          />
          <Button
            type="submit"
            variant="primary"
            disabled={!!b.blocked}
            loading={acts.issue.isPending || looking}
          >
            <BookUp aria-hidden /> Issue
          </Button>
        </div>
        <p
          id="issue-help"
          role={error || b.blocked ? 'alert' : undefined}
          className={error || b.blocked ? 'text-sm text-danger' : 'text-xs text-muted'}
        >
          {error ?? b.blocked ?? `${out.length} of ${b.limit} books out.`}
        </p>
        {choices ? <WhichCopy copies={choices} onPick={issue} /> : null}
      </form>

      <div className="px-5 py-4">
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Books out</h3>
        {out.length ? (
          <ul className="divide-y divide-border">
            {out.map((l) => (
              <LoanRow key={l.id} l={l} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No books out.</p>
        )}
        {past.length ? (
          <>
            <h3 className="mb-2 mt-5 text-xs font-medium uppercase tracking-wide text-muted">
              Returned lately
            </h3>
            <ul className="divide-y divide-border text-sm">
              {past.map((l) => (
                <li key={l.id} className="flex justify-between gap-2 py-1.5">
                  <span>
                    {l.book.title}{' '}
                    <span className="text-muted tabular-nums">· {l.copy.accessionNo}</span>
                  </span>
                  <span className="text-xs text-muted">
                    {formatDate(l.returnedOn!)}
                    {lateText(l) ? ` · ${lateText(l)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </Card>
  );
}

/** The book's own barcode was scanned and the school has several copies. */
function WhichCopy({
  copies,
  onPick,
}: {
  copies: LibraryCopyLookup[];
  onPick: (accessionNo: number) => void;
}) {
  const free = copies.filter((c) => c.copy.status === 'available');
  return (
    <div role="status" className="rounded-[var(--radius-input)] border border-border p-3 text-sm">
      <p className="font-medium">{copies[0]!.book.title}</p>
      {free.length ? (
        <>
          <p className="text-muted">Which copy is it? The number is written in the book.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {free.map((c) => (
              <Button
                key={c.copy.id}
                type="button"
                size="sm"
                variant="outline"
                className="tabular-nums"
                onClick={() => onPick(c.copy.accessionNo)}
              >
                {c.copy.accessionNo}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <p className="text-muted">
          All {copies.length} copies are out. Take this one back first, under “Book returned?”.
        </p>
      )}
    </div>
  );
}

/** One book out, with Return and Renew. */
export function LoanRow({ l, showBorrower = false }: { l: LibraryLoan; showBorrower?: boolean }) {
  const acts = useLoanActions();
  const [dialog, setDialog] = useState<'return' | 'lost' | null>(null);
  const late = lateText(l);
  const returned = (r: LibraryLoan) =>
    toast.success(
      `${r.book.title} back on the shelf${r.daysLate ? ` (${lateText(r)})` : ''}${
        r.fineCharged ? `; ${formatPaise(r.finePaise)} fine on the fee ledger` : ''
      }`,
    );
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="text-sm">
        <span className="font-medium">{l.book.title}</span>{' '}
        <span className="tabular-nums text-muted">· {l.copy.accessionNo}</span>
        <span className="block text-xs text-muted">
          {showBorrower
            ? `${l.borrower.name}${l.borrower.detail ? ` (${l.borrower.detail})` : ''} · `
            : ''}
          Due {formatDate(l.dueOn)}
          {l.renewals ? ` · renewed ${l.renewals === 1 ? 'once' : `${l.renewals} times`}` : ''}
          {l.finePaise ? ` · fine so far ${formatPaise(l.finePaise)}` : ''}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {late ? <Badge tone="danger">{late}</Badge> : null}
        {l.canRenew ? (
          <Button
            size="sm"
            variant="ghost"
            loading={acts.renew.isPending && acts.renew.variables === l.id}
            onClick={() =>
              acts.renew.mutate(l.id, {
                onSuccess: (r) => toast.success(`Renewed until ${formatDate(r.dueOn)}`),
                onError: (e) => toast.error(e.message),
              })
            }
          >
            <RefreshCw aria-hidden /> Renew
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => setDialog('lost')}>
          Lost / damaged
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-label={`Return ${l.book.title} (${l.copy.accessionNo})`}
          loading={acts.giveBack.isPending && acts.giveBack.variables?.id === l.id}
          onClick={() =>
            l.finePaise
              ? setDialog('return')
              : acts.giveBack.mutate(
                  { id: l.id },
                  { onSuccess: returned, onError: (e) => toast.error(e.message) },
                )
          }
        >
          <BookCheck aria-hidden /> Return
        </Button>
      </span>
      {dialog === 'return' ? (
        <ReturnWithFine l={l} onClose={() => setDialog(null)} onDone={returned} />
      ) : null}
      {dialog === 'lost' ? <LostDialog l={l} onClose={() => setDialog(null)} /> : null}
    </li>
  );
}

/** Returning a late book: the fine goes on the fee ledger, or is waived with a reason. */
function ReturnWithFine({
  l,
  onClose,
  onDone,
}: {
  l: LibraryLoan;
  onClose: () => void;
  onDone: (r: LibraryLoan) => void;
}) {
  const acts = useLoanActions();
  const canWaive = useCan(P.fineWaive);
  const [waive, setWaive] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.giveBack.mutate(
      { id: l.id, waiveFine: waive ? reason : null },
      {
        onSuccess: (r) => {
          onDone(r);
          onClose();
        },
        onError: (er) => setError(er.message),
      },
    );
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-md"
        title={`Return ${l.book.title}`}
        description={`${lateText(l)}: the late fine is ${formatPaise(l.finePaise)}.`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <p className="text-sm">
            The fine goes on {l.borrower.name}’s fee ledger as <em>Library late fine</em>, to pay at
            the fee counter.
          </p>
          {canWaive ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />
              Waive the fine
            </label>
          ) : null}
          {waive ? (
            <Field label="Why?" hint="e.g. Was in hospital">
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  maxLength={200}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.giveBack.isPending}>
              {waive ? 'Return, fine waived' : `Return and charge ${formatPaise(l.finePaise)}`}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A lent copy lost, or back damaged: a student is charged its price unless the principal waives. */
function LostDialog({ l, onClose }: { l: LibraryLoan; onClose: () => void }) {
  const acts = useLoanActions();
  const canWaive = useCan(P.chargeWaive);
  const [kind, setKind] = useState<'lost' | 'damaged'>('lost');
  const [waive, setWaive] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.lost.mutate(
      { id: l.id, body: { kind, waiveCharge: waive ? reason : null } },
      {
        onSuccess: (r) => {
          toast.success(
            r.chargeCharged
              ? `${formatPaise(r.chargePaise)} put on the fee ledger`
              : `Copy ${r.copy.accessionNo} marked ${kind}`,
          );
          onClose();
        },
        onError: (er) => setError(er.message),
      },
    );
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-md"
        title={`${l.book.title} · ${l.copy.accessionNo}`}
        description="The copy leaves the stock."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-1 font-medium">What happened?</legend>
            <label className="flex items-center gap-2">
              <input type="radio" checked={kind === 'lost'} onChange={() => setKind('lost')} />
              Lost: it won’t come back
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={kind === 'damaged'}
                onChange={() => setKind('damaged')}
              />
              Came back damaged beyond use
            </label>
          </fieldset>
          <p className="text-sm text-muted">
            {l.borrower.kind === 'student'
              ? `${l.borrower.name} is charged the copy’s price on the fee ledger.`
              : 'Staff are not charged; it is recorded.'}
          </p>
          {canWaive && l.borrower.kind === 'student' ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />
              Waive the charge
            </label>
          ) : null}
          {waive ? (
            <Field label="Why?">
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  maxLength={200}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={acts.lost.isPending}>
              Mark {kind}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Take a book back by a scan or its accession number, without looking up the borrower. */
function QuickReturn() {
  const [no, setNo] = useState('');
  const [asked, setAsked] = useState<ReturnType<typeof readBookCode>>(null);
  const look = useCodeLookup(asked);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = readBookCode(no);
    if (!code) toast.error('Scan the book, or type its accession number');
    setAsked(code);
  };
  const out = look.data?.flatMap((c) => (c.loan ? [c.loan] : []));
  const d = look.data?.[0];
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="font-medium">Book returned?</h2>
      <form onSubmit={submit} noValidate className="flex gap-2">
        <ScanBox
          aria-label="Barcode or accession number of the returned book"
          placeholder="Scan or type"
          className="tabular-nums"
          value={no}
          onValue={(v) => {
            setNo(v);
            setAsked(null);
          }}
        />
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {asked === null ? (
        <p className="text-xs text-muted">Scan the book or type its number to see who has it.</p>
      ) : look.isError ? (
        <p role="alert" className="text-sm text-danger">
          {look.error.message}
        </p>
      ) : !d ? (
        <Skeleton className="h-16" />
      ) : out?.length ? (
        <>
          {look.data!.length > 1 ? (
            <p className="text-xs text-muted">
              This barcode is on every copy. Return the one with the number written in the book.
            </p>
          ) : null}
          <ul className="divide-y divide-border">
            {out.map((l) => (
              <LoanRow key={l.id} l={l} showBorrower />
            ))}
          </ul>
        </>
      ) : (
        <EmptyState icon={<BookCheck />} title={d.book.title}>
          {look.data!.length > 1
            ? 'No copy of it is out.'
            : `Copy ${d.copy.accessionNo} isn’t out: it is ${
                d.copy.status === 'available' ? 'on the shelf' : d.copy.status
              }.`}
        </EmptyState>
      )}
    </Card>
  );
}
