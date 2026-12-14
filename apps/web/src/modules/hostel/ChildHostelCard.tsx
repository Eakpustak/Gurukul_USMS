import { BedDouble } from 'lucide-react';
import { useState } from 'react';
import {
  HOSTEL_OUTING_KIND_LABEL,
  HOSTEL_OUTING_STATUS_LABEL,
  HOSTEL_PERMISSIONS as P,
  type HostelOutingKind,
} from '@usms/shared';
import { Badge, Button, Card, ErrorState, Skeleton, toast } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useCan } from '../../lib/bootstrap';
import { formatDate } from '../../lib/format';
import { useChildHostel, useHostelActions } from './api';
import { fieldErrors } from './errors';
import { fromLocal, localIn, span } from './outings';
import { OutingFields } from './routes/OutingsPage';
import { Shell } from './routes/RoomsPage';

/** Parent home card: the child's room and bed, outings, and asking for one (slice 4). */
export default function ChildHostelCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildHostel(studentId);
  const canAsk = useCan(P.outingRequest);
  const a = useHostelActions();
  const [asking, setAsking] = useState(false);
  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-32" aria-busy />;
  const { stay, outings } = q.data;
  if (!stay && !outings.length) return null;
  const open = outings.find((o) => ['requested', 'approved', 'out'].includes(o.status));
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
        <BedDouble className="size-4" aria-hidden /> Hostel
      </h2>
      {stay ? (
        <p className="text-sm">
          {stay.block} · Room {stay.room} · Bed {stay.bed}
          <span className="block text-xs text-muted">
            Since {formatDate(stay.since)}
            {stay.endsOn ? ` · until ${formatDate(stay.endsOn)}` : ''}
          </span>
        </p>
      ) : null}
      {outings.length ? (
        <ul className="flex flex-col gap-2 text-sm">
          {outings.slice(0, 4).map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-2">
              <span>
                {HOSTEL_OUTING_KIND_LABEL[o.kind]}
                <span className="block text-xs text-muted">{span(o)}</span>
              </span>
              <span className="flex items-center gap-1">
                {o.late ? <Badge tone="danger">Late</Badge> : null}
                <Badge tone="outline">{HOSTEL_OUTING_STATUS_LABEL[o.status]}</Badge>
                {o.status === 'requested' || o.status === 'approved' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      a.cancel.mutate(o.id, {
                        onSuccess: () => toast.success('Cancelled'),
                        onError: (e) => toast.error(e.message),
                      })
                    }
                  >
                    Cancel
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {canAsk && stay && !open ? (
        <Button variant="outline" onClick={() => setAsking(true)}>
          Ask for an outing or home visit
        </Button>
      ) : null}
      {asking ? (
        <AskDialog studentId={studentId} firstName={firstName} onClose={() => setAsking(false)} />
      ) : null}
    </Card>
  );
}

function AskDialog({
  studentId,
  firstName,
  onClose,
}: {
  studentId: string;
  firstName: string;
  onClose: () => void;
}) {
  const a = useHostelActions();
  const [v, setV] = useState({
    kind: 'home' as HostelOutingKind,
    leaves: localIn(24),
    back: localIn(72),
    reason: '',
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  return (
    <Shell
      title={`Take ${firstName} out`}
      description="The warden approves it. At the gate, the child goes only with someone on their pickup list."
      onClose={onClose}
      busy={a.askOuting.isPending}
      submit="Ask the warden"
      error={error}
      onSubmit={() =>
        a.askOuting.mutate(
          {
            studentId,
            kind: v.kind,
            leavesAt: fromLocal(v.leaves),
            returnsBy: fromLocal(v.back),
            reason: v.reason,
          },
          {
            onSuccess: () => {
              toast.success('Sent to the warden');
              onClose();
            },
            onError: (e) => {
              setErr(fieldErrors(e));
              setError(e.message);
            },
          },
        )
      }
    >
      <OutingFields v={v} setV={setV} err={err} />
    </Shell>
  );
}
