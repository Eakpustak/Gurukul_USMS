import { useState } from 'react';
import { formatPaise, todayIst, type HostelStay } from '@usms/shared';
import {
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
import { formatDate } from '../../../lib/format';
import { useHostelActions, useHostelSetup, useStays } from '../api';
import { fieldErrors } from '../errors';
import { HostelTabs } from './HostelTabs';
import { Shell } from './RoomsPage';

/** Who has which bed: today's boarders or every stay this year; move and end (slice 2). */
export default function BoardersPage() {
  const [view, setView] = useState<'now' | 'all'>('now');
  const q = useStays(view);
  const [move, setMove] = useState<HostelStay | null>(null);
  const [end, setEnd] = useState<HostelStay | null>(null);
  const d = q.data;
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">Boarders</h1>
        <p className="text-sm text-muted">
          {d?.year ? `Academic year ${d.year.label}` : 'Who sleeps where.'}
        </p>
      </header>
      <HostelTabs />
      <div className="flex gap-2" role="group" aria-label="Show">
        {(['now', 'all'] as const).map((v) => (
          <Button
            key={v}
            size="sm"
            variant={view === v ? 'primary' : 'outline'}
            onClick={() => setView(v)}
          >
            {v === 'now' ? 'Staying tonight' : 'All this year'}
          </Button>
        ))}
      </div>
      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : d.data.length ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="p-3 font-medium">Student</th>
                <th className="p-3 font-medium">Bed</th>
                <th className="p-3 font-medium">Fee a month</th>
                <th className="p-3 font-medium">Stay</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {d.data.map((s) => (
                <tr key={s.id}>
                  <td className="p-3">
                    {s.student.name}
                    <span className="block text-xs text-muted">
                      {s.student.admissionNo}
                      {s.student.classLabel ? ` · ${s.student.classLabel}` : ''}
                    </span>
                  </td>
                  <td className="p-3">
                    {s.bed.block} · {s.bed.room}-{s.bed.label}
                    <span className="block text-xs text-muted">{s.roomType}</span>
                  </td>
                  <td className="p-3 tabular-nums">
                    {s.monthlyFeePaise ? formatPaise(s.monthlyFeePaise) : '—'}
                  </td>
                  <td className="p-3">
                    {formatDate(s.startsOn)} – {s.endsOn ? formatDate(s.endsOn) : 'now'}
                    {s.endReason ? (
                      <span className="block text-xs text-muted">{s.endReason}</span>
                    ) : null}
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    {d.canManage && !s.endsOn ? (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setMove(s)}>
                          Move
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEnd(s)}>
                          End
                        </Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <EmptyState title="Nobody yet">Give beds from the Rooms tab.</EmptyState>
      )}
      {move ? <MoveDialog s={move} onClose={() => setMove(null)} /> : null}
      {end ? <EndDialog s={end} onClose={() => setEnd(null)} /> : null}
    </div>
  );
}

function MoveDialog({ s, onClose }: { s: HostelStay; onClose: () => void }) {
  const a = useHostelActions();
  const setup = useHostelSetup();
  const [bedId, setBedId] = useState('');
  const [from, setFrom] = useState(todayIst());
  const [err, setErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const free = (setup.data?.blocks ?? []).flatMap((b) =>
    b.active
      ? b.rooms.flatMap((r) =>
          r.active
            ? r.beds
                .filter((x) => x.active && !x.occupant)
                .map((x) => ({
                  id: x.id,
                  label: `${b.name} · ${r.name}-${x.label} (${r.roomType.name})`,
                }))
            : [],
        )
      : [],
  );
  return (
    <Shell
      title={`Move ${s.student.name}`}
      description="The old bed ends the night before. A new room type's fee counts from the next month."
      onClose={onClose}
      busy={a.move.isPending}
      submit="Move"
      error={error}
      onSubmit={() =>
        a.move.mutate(
          { id: s.id, body: { bedId, from } },
          {
            onSuccess: () => {
              toast.success('Moved');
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
      <Field label="New bed" error={err.bedId}>
        {(p) => (
          <select
            {...p}
            className={inputClass}
            value={bedId}
            onChange={(e) => setBedId(e.target.value)}
          >
            <option value="">Choose a free bed</option>
            {free.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="First night on the new bed" error={err.from}>
        {(p) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}
      </Field>
    </Shell>
  );
}

function EndDialog({ s, onClose }: { s: HostelStay; onClose: () => void }) {
  const a = useHostelActions();
  const [endsOn, setEndsOn] = useState(todayIst());
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  return (
    <Shell
      title={`End ${s.student.name}'s stay`}
      description="The month of the last night is charged in full."
      onClose={onClose}
      busy={a.end.isPending}
      submit="End stay"
      error={error}
      onSubmit={() =>
        a.end.mutate(
          { id: s.id, body: { endsOn, reason } },
          {
            onSuccess: () => {
              toast.success('Stay ended');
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
      <Field label="Last night" error={err.endsOn}>
        {(p) => (
          <Input {...p} type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
        )}
      </Field>
      <Field label="Why?" hint="e.g. Became a day scholar" error={err.reason}>
        {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Shell>
  );
}
