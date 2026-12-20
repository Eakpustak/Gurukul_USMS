import { Landmark, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatPaise, type BankLineStatus, type BankView } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  toast,
} from '@usms/ui';
import { formatDate } from '../../../lib/format';
import { toBase64 } from '../../../lib/files';
import {
  useExplainItem,
  useExplainLine,
  useMatchLine,
  useReconciliation,
  useRematch,
  useReopenLine,
  useUploadStatement,
} from '../api';

type Line = BankView['lines'][number];
type Item = BankView['expected'][number];
type Tab = BankLineStatus | 'all';
const TABS: Array<[Tab, string]> = [
  ['unmatched', 'Unmatched'],
  ['matched', 'Matched'],
  ['explained', 'Explained'],
  ['all', 'All'],
];
const TONE: Record<BankLineStatus, 'warning' | 'success' | 'outline'> = {
  unmatched: 'warning',
  matched: 'success',
  explained: 'outline',
};

/**
 * Fees → Bank reconciliation (slice 17): upload the school's bank statement; receipts and cash
 * deposits are found on it by reference and amount; the accountant matches the rest or explains
 * them. The principal can read everything here.
 */
export default function ReconciliationPage() {
  const [tab, setTab] = useState<Tab>('unmatched');
  const q = useReconciliation(tab);
  const upload = useUploadStatement();
  const rematch = useRematch();
  const input = useRef<HTMLInputElement>(null);
  const [matching, setMatching] = useState<Line | null>(null);
  const [explaining, setExplaining] = useState<{ line?: Line; item?: Item } | null>(null);
  const v = q.data;

  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.(xlsx|csv)$/i.test(f.name)) return toast.error('Choose the .csv or .xlsx export');
    if (f.size > 2 * 1024 * 1024) return toast.error('The file is larger than 2 MB');
    upload.mutate(
      { fileName: f.name, file: await toBase64(f) },
      {
        onSuccess: (r) =>
          toast.success(`${r.added} credit${r.added === 1 ? '' : 's'} added`, {
            description: `${r.autoMatched} matched automatically${r.duplicates ? `, ${r.duplicates} already uploaded` : ''}.`,
          }),
        onError: (err) => toast.error('Not uploaded', { description: err.message }),
      },
    );
    if (input.current) input.current.value = '';
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Bank reconciliation</h1>
          <p className="text-muted">
            Upload the school bank's statement to check that every UPI, card, transfer, cheque and
            online receipt, and every cash deposit, reached the bank. Matching never changes what
            students owe.
          </p>
        </div>
        {v?.canResolve ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={rematch.isPending}
              onClick={() =>
                rematch.mutate(undefined, {
                  onSuccess: (r) => toast.success(`${r.autoMatched} more matched`),
                  onError: (err) => toast.error('Not matched', { description: err.message }),
                })
              }
            >
              Match again
            </Button>
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx"
              className="sr-only"
              aria-label="Bank statement file"
              onChange={(e) => void pick(e.target.files?.[0])}
            />
            <Button size="sm" loading={upload.isPending} onClick={() => input.current?.click()}>
              <Upload /> Upload statement
            </Button>
          </div>
        ) : null}
      </header>

      {q.isError ? (
        <Card className="p-5">
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        </Card>
      ) : !v ? (
        <Skeleton className="h-64" />
      ) : !v.period ? (
        <Card>
          <EmptyState icon={<Landmark aria-hidden />} title="No statements yet">
            Download the account statement as CSV or Excel from your bank's net banking and upload
            it here.
          </EmptyState>
        </Card>
      ) : (
        <>
          <p className="text-sm text-muted">
            Statements cover {formatDate(v.period.from)} – {formatDate(v.period.to)} ·{' '}
            {v.counts.matched} matched · {v.counts.explained} explained ·{' '}
            <span className={v.counts.unmatched ? 'text-warning' : ''}>
              {v.counts.unmatched} credit{v.counts.unmatched === 1 ? '' : 's'} unmatched
            </span>{' '}
            ·{' '}
            <span className={v.counts.missing ? 'text-warning' : ''}>
              {v.counts.missing} receipt{v.counts.missing === 1 ? '' : 's'} / deposit
              {v.counts.missing === 1 ? '' : 's'} not found
            </span>
          </p>

          <div role="tablist" aria-label="Statement lines" className="flex flex-wrap gap-1.5">
            {TABS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cn(
                  'h-9 rounded-full border touch:min-h-11 px-4 text-sm',
                  tab === key
                    ? 'border-accent bg-accent/10 font-medium'
                    : 'border-border text-muted',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <Card className="p-0">
            {v.lines.length === 0 ? (
              <EmptyState icon={<Landmark aria-hidden />} title="Nothing here">
                {tab === 'unmatched' ? 'Every credit is matched or explained.' : null}
              </EmptyState>
            ) : (
              <ul className="divide-y divide-border/70">
                {v.lines.map((l) => (
                  <LineRow
                    key={l.id}
                    l={l}
                    canResolve={v.canResolve}
                    onMatch={() => setMatching(l)}
                    onExplain={() => setExplaining({ line: l })}
                  />
                ))}
              </ul>
            )}
          </Card>

          <Missing v={v} onExplain={(item) => setExplaining({ item })} />
        </>
      )}
      {v ? <MatchDialog line={matching} v={v} onClose={() => setMatching(null)} /> : null}
      <ExplainDialog target={explaining} onClose={() => setExplaining(null)} />
    </div>
  );
}

function LineRow({
  l,
  canResolve,
  onMatch,
  onExplain,
}: {
  l: Line;
  canResolve: boolean;
  onMatch: () => void;
  onExplain: () => void;
}) {
  const match = useMatchLine();
  const reopen = useReopenLine();
  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="font-medium">{l.narration || l.reference || 'Credit'}</span>
          <span className="text-xs text-muted">
            {formatDate(l.date)}
            {l.reference ? ` · Ref ${l.reference}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-semibold tabular">{formatPaise(l.amountPaise)}</span>
          <Badge tone={TONE[l.status]}>
            {l.status === 'matched' && l.autoMatched
              ? 'Matched (auto)'
              : l.status[0]!.toUpperCase() + l.status.slice(1)}
          </Badge>
        </div>
      </div>
      {l.matches.length ? (
        <ul className="flex flex-col gap-0.5 text-xs text-muted">
          {l.matches.map((m) => (
            <li key={m.id}>
              {m.label} · {formatPaise(m.amountPaise)}
            </li>
          ))}
          {l.chargesPaise ? (
            <li>Charges kept by the bank / gateway: {formatPaise(l.chargesPaise)}</li>
          ) : null}
        </ul>
      ) : null}
      {l.note ? <p className="text-xs text-muted">“{l.note}”</p> : null}
      {canResolve ? (
        <div className="flex flex-wrap items-center gap-2">
          {l.status === 'unmatched' ? (
            <>
              {l.suggestions.map((s) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant="outline"
                  loading={match.isPending && match.variables?.body.items[0]?.id === s.id}
                  onClick={() =>
                    match.mutate(
                      { id: l.id, body: { items: [{ kind: s.kind, id: s.id }] } },
                      {
                        onSuccess: () => toast.success('Matched'),
                        onError: (err) => toast.error('Not matched', { description: err.message }),
                      },
                    )
                  }
                >
                  Is it {s.label}?
                </Button>
              ))}
              <Button size="sm" variant="ghost" onClick={onMatch}>
                Match…
              </Button>
              <Button size="sm" variant="ghost" onClick={onExplain}>
                Not fees: explain
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              loading={reopen.isPending}
              onClick={() =>
                reopen.mutate(l.id, {
                  onSuccess: () => toast.success('Unmatched again'),
                  onError: (err) => toast.error('Not changed', { description: err.message }),
                })
              }
            >
              Undo
            </Button>
          )}
        </div>
      ) : null}
    </li>
  );
}

function Missing({ v, onExplain }: { v: BankView; onExplain: (i: Item) => void }) {
  if (!v.expected.length) return null;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div>
        <h2 className="text-lg font-semibold">Not on the statement</h2>
        <p className="text-sm text-muted">
          Receipts and cash deposits in this period that no credit has matched yet.
        </p>
      </div>
      <ul className="divide-y divide-border/70 text-sm">
        {v.expected.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <span className="flex min-w-0 flex-col">
              <span>{i.label}</span>
              <span className="text-xs text-muted">
                {formatDate(i.date)}
                {i.note ? ` · “${i.note}”` : ''}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="tabular">{formatPaise(i.amountPaise)}</span>
              {i.status === 'explained' ? (
                <Badge tone="outline">Explained</Badge>
              ) : v.canResolve ? (
                <Button size="sm" variant="ghost" onClick={() => onExplain(i)}>
                  Explain
                </Button>
              ) : (
                <Badge tone="warning">Not found</Badge>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function MatchDialog({
  line,
  v,
  onClose,
}: {
  line: Line | null;
  v: BankView;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const match = useMatchLine();
  useEffect(() => {
    setChosen(new Set());
    setError(null);
  }, [line]);
  const open = v.expected.filter((i) => i.status === 'unmatched');
  const total = useMemo(
    () => open.filter((i) => chosen.has(i.id)).reduce((t, i) => t + i.amountPaise, 0),
    [open, chosen],
  );
  return (
    <Dialog open={line !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={
          line ? `Match ${formatPaise(line.amountPaise)} on ${formatDate(line.date)}` : 'Match'
        }
        description="Choose what this credit paid. A card or online batch may be a little short (bank or gateway charges)."
        footer={
          <>
            <span className="mr-auto text-sm tabular text-muted">Chosen: {formatPaise(total)}</span>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={!chosen.size}
              loading={match.isPending}
              onClick={() =>
                line &&
                match.mutate(
                  {
                    id: line.id,
                    body: {
                      items: open
                        .filter((i) => chosen.has(i.id))
                        .map((i) => ({ kind: i.kind, id: i.id })),
                    },
                  },
                  {
                    onSuccess: () => {
                      toast.success('Matched');
                      onClose();
                    },
                    onError: (err) => setError(err.message),
                  },
                )
              }
            >
              Match
            </Button>
          </>
        }
      >
        {open.length === 0 ? (
          <p className="text-sm text-muted">Nothing left to match in this period.</p>
        ) : (
          <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm">
            {open.map((i) => (
              <li key={i.id}>
                <label className="flex items-center gap-3 rounded-[var(--radius-input)] px-2 py-1.5 hover:bg-surface-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-accent)]"
                    checked={chosen.has(i.id)}
                    onChange={(e) =>
                      setChosen((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(i.id);
                        else n.delete(i.id);
                        return n;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1">
                    {i.label}
                    <span className="block text-xs text-muted">{formatDate(i.date)}</span>
                  </span>
                  <span className="tabular">{formatPaise(i.amountPaise)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ExplainDialog({
  target,
  onClose,
}: {
  target: { line?: Line; item?: Item } | null;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const line = useExplainLine();
  const item = useExplainItem();
  useEffect(() => {
    setNote('');
    setError(null);
  }, [target]);
  const busy = line.isPending || item.isPending;
  const done = {
    onSuccess: () => {
      toast.success('Explained');
      onClose();
    },
    onError: (err: Error) => setError(err.message),
  };
  return (
    <Dialog open={target !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={target?.line ? 'What is this credit?' : 'Why isn’t it on the statement?'}
        description={
          target?.line
            ? `${formatPaise(target.line.amountPaise)}: e.g. bank interest, a donation, money that isn't fees.`
            : target?.item
              ? `${target.item.label}: e.g. paid into another account. This can't be undone.`
              : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              loading={busy}
              onClick={() => {
                if (note.trim().length < 3) return setError('Say what it is, in a few words');
                if (target?.line) line.mutate({ id: target.line.id, note }, done);
                else if (target?.item)
                  item.mutate({ kind: target.item.kind, id: target.item.id, note }, done);
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <Field label="Note" error={error ?? undefined}>
          {(f) => (
            <Input {...f} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
