import { useNavigate, useSearch } from '@tanstack/react-router';
import { Check, Inbox, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  HEALTH_FIELD_LABEL,
  type HealthSuggestionRow,
  type HealthSuggestionStatus,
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
import { ApiError } from '../../../lib/api';
import { formatIst } from '../../../lib/format';
import { useHealthSuggestion, useHealthSuggestions, useSuggestionDecision } from '../api';
import { HealthTabs } from './HealthTabs';

const STATUS: Record<
  HealthSuggestionStatus,
  { label: string; tone: 'warning' | 'success' | 'danger' | 'outline' }
> = {
  pending: { label: 'Waiting', tone: 'warning' },
  accepted: { label: 'Accepted', tone: 'success' },
  declined: { label: 'Declined', tone: 'danger' },
  withdrawn: { label: 'Withdrawn', tone: 'outline' },
};

/** Parents' suggested changes to health records (health.md slice 2). */
export default function SuggestionsPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { open?: string };
  const open = (id: string | undefined) =>
    void navigate({
      to: '/student-health/suggestions' as never,
      search: (id ? { open: id } : {}) as never,
    });
  const q = useHealthSuggestions();

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[2rem] font-semibold leading-tight">Health</h1>
        <p className="text-sm text-muted">
          Changes parents suggested from the parent app. Nothing changes on a record until you
          accept it.
        </p>
      </header>
      <HealthTabs />
      {q.isError ? (
        <Card>
          <ErrorState
            detail={q.error.message}
            requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
            onRetry={() => void q.refetch()}
          />
        </Card>
      ) : !q.data ? (
        <Skeleton className="h-48" />
      ) : (
        <>
          <section aria-labelledby="waiting" className="flex flex-col gap-3">
            <h2 id="waiting" className="font-semibold">
              Waiting ({q.data.pending.length})
            </h2>
            {q.data.pending.length ? (
              <Rows rows={q.data.pending} onOpen={open} />
            ) : (
              <Card>
                <EmptyState icon={<Inbox />} title="Nothing waiting">
                  When a parent suggests a change to their child’s health record, it appears here.
                </EmptyState>
              </Card>
            )}
          </section>
          {q.data.decided.length ? (
            <section aria-labelledby="decided" className="flex flex-col gap-3">
              <h2 id="decided" className="text-sm font-medium text-muted">
                Decided in the last 30 days
              </h2>
              <Rows rows={q.data.decided} onOpen={open} />
            </section>
          ) : null}
        </>
      )}
      {search.open ? <Review id={search.open} onClose={() => open(undefined)} /> : null}
    </div>
  );
}

function Rows({ rows, onOpen }: { rows: HealthSuggestionRow[]; onOpen: (id: string) => void }) {
  return (
    <Card>
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onOpen(r.id)}
              className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-left hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
            >
              <span className="min-w-40 font-medium">
                {r.student.name}
                <span className="block text-xs font-normal text-muted">
                  {r.student.classLabel ?? 'No class'}
                </span>
              </span>
              <span className="flex-1 text-sm">
                {r.fields.map((f) => HEALTH_FIELD_LABEL[f]).join(', ')}
              </span>
              <span className="text-xs text-muted">
                {r.askedBy ?? 'A parent'} · {formatIst(r.askedAt)}
              </span>
              <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Review({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useHealthSuggestion(id);
  const act = useSuggestionDecision();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const d = q.data;

  const accept = () =>
    act.accept.mutate(id, {
      onSuccess: () => {
        toast.success('Accepted. The health record is updated and the parents are told.');
        onClose();
      },
      onError: (e) => setError(e.message),
    });
  const decline = (e: FormEvent) => {
    e.preventDefault();
    act.decline.mutate(
      { id, reason },
      {
        onSuccess: () => {
          toast.success('Declined. The parents see your reason.');
          onClose();
        },
        onError: (er) => setError(er.message),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-2xl"
        title={d ? `Suggested changes: ${d.student.name}` : 'Suggested changes'}
        description="Opening a suggestion is logged, like opening a health record."
      >
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !d ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              From {d.askedBy ?? 'a parent'}, {formatIst(d.askedAt)} ·{' '}
              <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>
            </p>
            {d.note ? (
              <blockquote className="rounded-lg bg-surface-2 p-3 text-sm">
                <span className="mb-1 block text-xs text-muted">Note from the parent</span>
                {d.note}
              </blockquote>
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-1 pr-3 font-medium">Field</th>
                    <th className="py-1 pr-3 font-medium">Now</th>
                    <th className="py-1 font-medium">Suggested</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border align-top">
                  {d.changes.map((c) => (
                    <tr key={c.field}>
                      <th scope="row" className="py-2 pr-3 text-left font-medium">
                        {HEALTH_FIELD_LABEL[c.field]}
                      </th>
                      <td className="whitespace-pre-line py-2 pr-3 text-muted">
                        {c.now ?? <em>blank</em>}
                      </td>
                      <td className="whitespace-pre-line py-2">
                        {c.suggested ?? <em className="text-muted">remove</em>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {d.status === 'declined' && d.declineReason ? (
              <p className="text-sm">
                Declined{d.decidedBy ? ` by ${d.decidedBy}` : ''}: {d.declineReason}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
            {d.status === 'pending' ? (
              declining ? (
                <form onSubmit={decline} noValidate className="flex flex-col gap-3">
                  <Field label="Why not? The parents see this.">
                    {(p) => (
                      <Input
                        {...p}
                        autoFocus
                        maxLength={200}
                        value={reason}
                        placeholder="Please send the doctor’s letter first"
                        onChange={(e) => setReason(e.target.value)}
                      />
                    )}
                  </Field>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => setDeclining(false)}>
                      Back
                    </Button>
                    <Button type="submit" variant="destructive" loading={act.decline.isPending}>
                      <X aria-hidden /> Decline
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setDeclining(true)}>
                    <X aria-hidden /> Decline
                  </Button>
                  {d.canAccept ? (
                    <Button variant="primary" onClick={accept} loading={act.accept.isPending}>
                      <Check aria-hidden /> Accept changes
                    </Button>
                  ) : null}
                </div>
              )
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
