import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { todayIst, type HostelMark } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { useHostelActions, useHostelSetup, useRollCall } from '../api';
import { HostelTabs } from './HostelTabs';

const MARKS: Array<[HostelMark, string]> = [
  ['present', 'Here'],
  ['absent', 'Missing'],
  ['outing', 'On outing'],
];

/** Night roll-call per block: missing boarders go to the principal and parents (slice 3). */
export default function RollCallPage() {
  const search = useSearch({ strict: false }) as { blockId?: string; date?: string };
  const navigate = useNavigate();
  const setup = useHostelSetup();
  const blocks = (setup.data?.blocks ?? []).filter((b) => b.active);
  const blockId = search.blockId ?? blocks[0]?.id ?? null;
  const date = search.date ?? todayIst();
  const q = useRollCall(blockId, date);
  const a = useHostelActions();
  const [marks, setMarks] = useState<Record<string, { mark: HostelMark; note: string }>>({});
  const d = q.data;
  useEffect(() => {
    if (!d) return;
    setMarks(
      Object.fromEntries(
        d.boarders.map((b) => [
          b.studentId,
          { mark: b.mark ?? (b.outing ? 'outing' : 'present'), note: b.note ?? '' },
        ]),
      ),
    );
  }, [d]);
  const go = (s: { blockId?: string; date?: string }) =>
    void navigate({ to: '/hostel/roll-call' as never, search: { blockId, date, ...s } as never });
  const missing = Object.values(marks).filter((m) => m.mark === 'absent').length;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">Night roll-call</h1>
        <p className="text-sm text-muted">
          Mark every boarder. Anyone missing is told to the principal and their parents.
        </p>
      </header>
      <HostelTabs />
      <div className="flex flex-wrap gap-3">
        <Field label="Block">
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={blockId ?? ''}
              onChange={(e) => go({ blockId: e.target.value })}
            >
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Night of">
          {(p) => (
            <Input
              {...p}
              type="date"
              max={todayIst()}
              value={date}
              onChange={(e) => go({ date: e.target.value })}
            />
          )}
        </Field>
      </div>
      {!blocks.length && setup.data ? (
        <EmptyState title="No blocks yet">Set up the hostel's blocks on the Rooms tab.</EmptyState>
      ) : q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : (
        <Card className="flex flex-col gap-3 p-5">
          <p className="text-sm text-muted">
            {d.taken
              ? `Taken${d.takenBy ? ` by ${d.takenBy}` : ''}. You can correct it.`
              : 'Not taken yet.'}
          </p>
          {d.boarders.length ? (
            <ul className="flex flex-col divide-y divide-border">
              {d.boarders.map((b) => {
                const m = marks[b.studentId];
                return (
                  <li
                    key={b.studentId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <span className="text-sm">
                      <span className="font-medium">{b.name}</span>{' '}
                      <span className="text-muted">
                        · {b.room}-{b.bed}
                        {b.classLabel ? ` · ${b.classLabel}` : ''}
                      </span>
                      {b.outing ? <Badge tone="outline">Out on an outing</Badge> : null}
                    </span>
                    <span
                      className="flex items-center gap-1"
                      role="radiogroup"
                      aria-label={`${b.name}`}
                    >
                      {MARKS.map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          role="radio"
                          aria-checked={m?.mark === k}
                          disabled={!d.canTake}
                          onClick={() =>
                            setMarks({ ...marks, [b.studentId]: { mark: k, note: m?.note ?? '' } })
                          }
                          className={cn(
                            'rounded-[var(--radius-input)] border border-border px-2 py-1 text-xs',
                            m?.mark === k &&
                              (k === 'absent'
                                ? 'border-danger bg-danger/15 text-danger'
                                : 'border-brand bg-brand/15'),
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nobody has a bed in this block that night.</p>
          )}
          {d.canTake && d.boarders.length ? (
            <div className="flex items-center justify-end gap-3">
              {missing ? <span className="text-sm text-danger">{missing} missing</span> : null}
              <Button
                variant="primary"
                loading={a.saveRollCall.isPending}
                onClick={() =>
                  a.saveRollCall.mutate(
                    {
                      blockId: d.block.id,
                      date: d.date,
                      marks: Object.entries(marks).map(([studentId, v]) => ({
                        studentId,
                        mark: v.mark,
                        note: v.note || null,
                      })),
                    },
                    {
                      onSuccess: () => toast.success('Roll-call saved'),
                      onError: (e) => toast.error(e.message),
                    },
                  )
                }
              >
                Save roll-call
              </Button>
            </div>
          ) : null}
        </Card>
      )}
    </div>
  );
}
