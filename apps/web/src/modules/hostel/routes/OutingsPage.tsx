import { t } from '../../../lib/i18n';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import {
  HOSTEL_OUTING_KINDS,
  HOSTEL_OUTING_KIND_LABEL,
  HOSTEL_OUTING_STATUS_LABEL,
  type HostelOuting,
  type HostelOutingKind,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import { useHostelActions, useOutings } from '../api';
import { fieldErrors } from '../errors';
import { fromLocal, localIn, span, when } from '../outings';
import { HostelTabs } from './HostelTabs';
import { Shell } from './RoomsPage';
import { StudentPicker, type PickedStudent } from './StudentPicker';

type View = 'waiting' | 'today' | 'out' | 'all';
const VIEWS: Array<[View, string]> = [
  ['waiting', 'To approve'],
  ['today', 'Today'],
  ['out', 'Out now'],
  ['all', 'All'],
];

/** Outings and home visits: approve, hand over at the gate, note the return (slice 4). */
export default function OutingsPage() {
  const [view, setView] = useState<View>('waiting');
  const q = useOutings(view);
  const a = useHostelActions();
  const [adding, setAdding] = useState(false);
  const [handing, setHanding] = useState<HostelOuting | null>(null);
  const d = q.data;
  const act = (p: Promise<unknown>, msg: string) =>
    p.then(() => toast.success(msg)).catch((e: Error) => toast.error(e.message));
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Outings</h1>
          <p className="text-sm text-muted">
            {d
              ? `${d.counts.waiting} to approve · ${d.counts.out} out${d.counts.late ? ` · ${d.counts.late} late` : ''}`
              : 'Leaving the hostel.'}
          </p>
        </div>
        {d?.canApprove ? (
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> New outing
          </Button>
        ) : null}
      </header>
      <HostelTabs />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {VIEWS.map(([v, label]) => (
          <Button
            key={v}
            size="sm"
            variant={view === v ? 'primary' : 'outline'}
            onClick={() => setView(v)}
          >
            {label}
          </Button>
        ))}
      </div>
      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <Skeleton className="h-48" aria-busy />
      ) : d.data.length ? (
        <Card className="divide-y divide-border">
          {d.data.map((o) => (
            <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="text-sm">
                <p>
                  <span className="font-medium">{o.student.name}</span>{' '}
                  <span className="text-muted">
                    {o.student.classLabel ? `· ${o.student.classLabel} ` : ''}·{' '}
                    {HOSTEL_OUTING_KIND_LABEL[o.kind]}
                  </span>
                </p>
                <p className="text-muted">{span(o)}</p>
                <p className="text-xs text-muted">
                  {o.reason}
                  {o.askedVia === 'parent' ? ' · asked by a parent' : ''}
                  {o.handedTo ? ` · with ${o.handedTo}` : ''}
                  {o.returnedAt ? ` · back ${when(o.returnedAt)}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {o.late ? <Badge tone="danger">Late</Badge> : null}
                <Badge tone={o.status === 'requested' ? 'warning' : 'outline'}>
                  {HOSTEL_OUTING_STATUS_LABEL[o.status]}
                </Badge>
                {o.status === 'requested' && d.canApprove ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        act(a.decide.mutateAsync({ id: o.id, decision: 'reject' }), 'Not approved')
                      }
                    >
                      Refuse
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        act(
                          a.decide.mutateAsync({ id: o.id, decision: 'approve' }),
                          'Approved; parents told',
                        )
                      }
                    >
                      Approve
                    </Button>
                  </>
                ) : null}
                {o.status === 'approved' && d.canGate ? (
                  <Button size="sm" variant="primary" onClick={() => setHanding(o)}>
                    Hand over
                  </Button>
                ) : null}
                {o.status === 'out' && d.canGate ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => act(a.back.mutateAsync(o.id), `${o.student.name} is back`)}
                  >
                    Back
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </Card>
      ) : (
        <EmptyState title="Nothing here">
          Outings parents ask for wait here for the warden.
        </EmptyState>
      )}
      {adding ? <NewOutingDialog onClose={() => setAdding(false)} /> : null}
      {handing ? <HandOverDialog o={handing} onClose={() => setHanding(null)} /> : null}
    </div>
  );
}

function NewOutingDialog({ onClose }: { onClose: () => void }) {
  const a = useHostelActions();
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [v, setV] = useState({
    kind: 'outing' as HostelOutingKind,
    leaves: localIn(1),
    back: localIn(5),
    reason: '',
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  return (
    <Shell
      title="New outing"
      description="Entered by the warden: approved at once, and the parents are told."
      onClose={onClose}
      busy={a.askOuting.isPending}
      submit="Save"
      error={error}
      onSubmit={() => {
        if (!student) return setErr({ studentId: 'Choose the boarder' });
        a.askOuting.mutate(
          {
            studentId: student.id,
            kind: v.kind,
            leavesAt: fromLocal(v.leaves),
            returnsBy: fromLocal(v.back),
            reason: v.reason,
          },
          {
            onSuccess: () => {
              toast.success('Outing approved');
              onClose();
            },
            onError: (e) => {
              setErr(fieldErrors(e));
              setError(e.message);
            },
          },
        );
      }}
    >
      <StudentPicker value={student} onChange={setStudent} error={err.studentId} />
      <OutingFields v={v} setV={setV} err={err} />
    </Shell>
  );
}

export function OutingFields({
  v,
  setV,
  err,
}: {
  v: { kind: HostelOutingKind; leaves: string; back: string; reason: string };
  setV: (v: { kind: HostelOutingKind; leaves: string; back: string; reason: string }) => void;
  err: Record<string, string>;
}) {
  return (
    <>
      <Field label={t('Kind')}>
        {(p) => (
          <select
            {...p}
            className={inputClass}
            value={v.kind}
            onChange={(e) => setV({ ...v, kind: e.target.value as HostelOutingKind })}
          >
            {HOSTEL_OUTING_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(HOSTEL_OUTING_KIND_LABEL[k])}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Leaves')} error={err.leavesAt}>
          {(p) => (
            <Input
              {...p}
              type="datetime-local"
              value={v.leaves}
              onChange={(e) => setV({ ...v, leaves: e.target.value })}
            />
          )}
        </Field>
        <Field label={t('Back by')} error={err.returnsBy}>
          {(p) => (
            <Input
              {...p}
              type="datetime-local"
              value={v.back}
              onChange={(e) => setV({ ...v, back: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Field
        label={t('Reason')}
        hint={t('e.g. Dentist visit, cousin’s wedding')}
        error={err.reason}
      >
        {(p) => (
          <Input {...p} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
        )}
      </Field>
    </>
  );
}

function HandOverDialog({ o, onClose }: { o: HostelOuting; onClose: () => void }) {
  const a = useHostelActions();
  const [who, setWho] = useState(o.pickup[0] ?? '');
  const [error, setError] = useState<string | null>(null);
  return (
    <Shell
      title={`Hand over ${o.student.name}`}
      description="Only to someone on the child's pickup list. Check their face or ID."
      onClose={onClose}
      busy={a.handOver.isPending}
      submit="Hand over"
      error={error}
      onSubmit={() =>
        a.handOver.mutate(
          { id: o.id, handedTo: who },
          {
            onSuccess: () => {
              toast.success('Handed over; parents told');
              onClose();
            },
            onError: (e) => setError(e.message),
          },
        )
      }
    >
      <Field label="Taken by">
        {(p) => (
          <select
            {...p}
            className={inputClass}
            value={who}
            onChange={(e) => setWho(e.target.value)}
          >
            {o.pickup.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        )}
      </Field>
    </Shell>
  );
}
