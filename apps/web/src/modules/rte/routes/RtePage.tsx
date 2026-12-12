import { HeartHandshake, Plus, Settings2, Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  RTE_CONCESSION_LABEL,
  RTE_SKIP_LABEL,
  todayIst,
  type RteConcessionState,
  type RteList,
  type RteStudent,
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
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { useRte, useRteActions, useStudentSearch } from '../api';
import { RteTabs } from './RteTabs';

const TONE: Record<RteConcessionState, 'neutral' | 'warning' | 'success' | 'danger'> = {
  off: 'neutral',
  none: 'danger',
  pending: 'warning',
  approved: 'success',
};

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [e.path ?? '', e.message]),
  ) as Record<string, string>;

export default function RtePage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const [ended, setEnded] = useState(false);
  const list = useRte({ yearId, ended });
  const acts = useRteActions();
  const [marking, setMarking] = useState(false);
  const [ending, setEnding] = useState<RteStudent | null>(null);
  const [editing, setEditing] = useState(false);
  const d = list.data;
  const missing = d && !ended ? d.data.filter((s) => s.concession === 'none').length : 0;

  const apply = () =>
    acts.apply.mutate(d!.year!.id, {
      onSuccess: (r) => {
        toast.success(
          r.requested
            ? `RTE concession asked for ${r.requested} student${r.requested === 1 ? '' : 's'}`
            : 'Nobody needed one',
        );
        for (const s of r.skipped) toast.info(`${s.name}: ${RTE_SKIP_LABEL[s.reason]}`);
      },
      onError: (e) => toast.error(e.message),
    });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">RTE students</h1>
          <p className="text-sm text-muted">
            Students on free seats under the RTE Act, and their RTE concession each year.
          </p>
        </div>
        {d?.canManage ? (
          <div className="flex flex-wrap gap-2">
            {d.feesOn && !ended ? (
              <Button
                variant="outline"
                loading={acts.apply.isPending}
                disabled={!d.settings.headIds.length || !d.year}
                onClick={apply}
              >
                <Sparkles aria-hidden /> Apply RTE concession
              </Button>
            ) : null}
            <Button variant="primary" onClick={() => setMarking(true)}>
              <Plus aria-hidden /> Mark as RTE
            </Button>
          </div>
        ) : null}
      </header>
      <RteTabs />

      {d?.feesOn ? <CoveredHeads list={d} onEdit={() => setEditing(true)} /> : null}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div role="tablist" aria-label="Records" className="flex flex-wrap gap-1.5">
          {(
            [
              [false, 'Current'],
              [true, 'Ended'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={ended === k}
              onClick={() => setEnded(k)}
              className={cn(
                'rounded-full border px-3 py-1 text-sm transition-colors',
                ended === k
                  ? 'border-brand bg-brand/10 text-text'
                  : 'border-border text-muted hover:text-text',
              )}
            >
              {label}
              {d ? (
                <span className="ml-1.5 tabular-nums">{k ? d.counts.ended : d.counts.current}</span>
              ) : null}
            </button>
          ))}
        </div>
        {d?.year ? (
          <Field label="Year">
            {(p) => (
              <select
                {...p}
                className={cn(inputClass, 'w-40')}
                value={d.year?.id}
                onChange={(e) => setYearId(e.target.value)}
              >
                {d.years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
      </div>

      {missing > 0 && d?.canManage && d.settings.headIds.length ? (
        <p className="rounded-[var(--radius-input)] border border-warning/40 bg-warning/10 p-3 text-sm">
          {missing} RTE student{missing === 1 ? ' has' : 's have'} no RTE concession for{' '}
          {d.year?.label} yet. Use <strong>Apply RTE concession</strong> before raising dues.
        </p>
      ) : null}

      <Card className="overflow-hidden p-0">
        {list.isError ? (
          <ErrorState
            detail={list.error.message}
            requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
            onRetry={() => void list.refetch()}
          />
        ) : !d ? (
          <Skeleton className="m-4 h-40" />
        ) : d.data.length === 0 ? (
          <EmptyState
            icon={<HeartHandshake />}
            title={ended ? 'No ended records' : 'No RTE students yet'}
          >
            {ended
              ? 'Students whose RTE seat ended appear here.'
              : 'Mark the students the state allotted to your school under the RTE Act.'}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-border text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Student</th>
                  <th className="px-3 py-2.5 font-medium">
                    Class{d.year ? ` (${d.year.label})` : ''}
                  </th>
                  <th className="px-3 py-2.5 font-medium">RTE since</th>
                  <th className="px-3 py-2.5 font-medium">Allotment ref.</th>
                  {ended ? (
                    <th className="px-3 py-2.5 font-medium">Ended</th>
                  ) : (
                    <th className="px-3 py-2.5 font-medium">RTE concession</th>
                  )}
                  <th className="px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.data.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-2/50">
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{s.name}</span>
                      <span className="block text-xs text-muted">{s.admissionNo}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      {s.classLabel ?? <span className="text-muted">—</span>}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{formatDate(s.allottedOn)}</td>
                    <td className="px-3 py-2.5 text-muted">{s.allotmentRef ?? '—'}</td>
                    {ended ? (
                      <td className="px-3 py-2.5">
                        {s.endedOn ? formatDate(s.endedOn) : ''}
                        <span className="block text-xs text-muted">{s.endReason}</span>
                      </td>
                    ) : (
                      <td className="px-3 py-2.5">
                        {s.concession === 'off' ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <Badge tone={TONE[s.concession]}>
                            {RTE_CONCESSION_LABEL[s.concession]}
                          </Badge>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-2.5 text-right">
                      {d.canManage && !ended ? (
                        <Button variant="ghost" size="sm" onClick={() => setEnding(s)}>
                          End RTE
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {d ? (
        <>
          <MarkRte open={marking} onClose={() => setMarking(false)} />
          <EndRte student={ending} onClose={() => setEnding(null)} />
          <HeadsDialog list={d} open={editing} onClose={() => setEditing(false)} />
        </>
      ) : null}
    </div>
  );
}

function CoveredHeads({ list, onEdit }: { list: RteList; onEdit: () => void }) {
  const names = list.heads.filter((h) => list.settings.headIds.includes(h.id)).map((h) => h.name);
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">Fees RTE covers</p>
        {names.length ? (
          <div className="flex flex-wrap gap-1.5">
            {names.map((n) => (
              <Badge key={n} tone="neutral">
                {n}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">
            None chosen yet, so no RTE concession can be asked for.
            {list.canSettings ? '' : ' Ask the principal to choose them.'}
          </p>
        )}
        <p className="text-xs text-muted">
          RTE students get 100 % off these, every year. Other fees stay payable.
        </p>
      </div>
      {list.canSettings ? (
        <Button variant="outline" size="sm" onClick={onEdit}>
          <Settings2 aria-hidden /> Choose
        </Button>
      ) : null}
    </Card>
  );
}

function HeadsDialog({
  list,
  open,
  onClose,
}: {
  list: RteList;
  open: boolean;
  onClose: () => void;
}) {
  const acts = useRteActions();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (open)
      setPicked(
        new Set(
          list.settings.headIds.length
            ? list.settings.headIds
            : list.heads.filter((h) => /tuition/i.test(h.name)).map((h) => h.id),
        ),
      );
  }, [open, list]);
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title="Fees RTE covers"
        description="RTE students get a 100 % concession on these. Usually tuition fees."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={acts.settings.isPending}
              onClick={() =>
                acts.settings.mutate([...picked], {
                  onSuccess: () => {
                    toast.success('Saved');
                    onClose();
                  },
                  onError: (e) => toast.error(e.message),
                })
              }
            >
              Save
            </Button>
          </>
        }
      >
        {list.heads.length ? (
          <ul className="flex flex-col gap-1.5">
            {list.heads.map((h) => (
              <li key={h.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-[var(--color-brand)]"
                    checked={picked.has(h.id)}
                    onChange={() => {
                      const next = new Set(picked);
                      if (next.has(h.id)) next.delete(h.id);
                      else next.add(h.id);
                      setPicked(next);
                    }}
                  />
                  {h.name}
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Add fee heads under Fees first.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface Picked {
  id: string;
  name: string;
  admissionNo: string;
  placement: string | null;
}

function MarkRte({ open, onClose }: { open: boolean; onClose: () => void }) {
  const acts = useRteActions();
  const [student, setStudent] = useState<Picked | null>(null);
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const results = useStudentSearch(q);
  const [allottedOn, setAllottedOn] = useState(todayIst());
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) {
      setStudent(null);
      setText('');
      setAllottedOn(todayIst());
      setRef('');
      setNote('');
      setErrors({});
    }
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!student) return setErrors({ studentId: 'Choose the student' });
    acts.mark.mutate(
      {
        studentId: student.id,
        allottedOn,
        ...(ref.trim() ? { allotmentRef: ref } : {}),
        ...(note.trim() ? { note } : {}),
      },
      {
        onSuccess: (r) => {
          const c = r.concession;
          toast.success(
            `${student.name} is on the RTE register. ` +
              (c.ok
                ? c.status === 'approved'
                  ? 'RTE concession applied.'
                  : 'RTE concession sent to the principal.'
                : c.reason === 'no_settings'
                  ? 'Choose the fees RTE covers to give the concession.'
                  : c.reason === 'off'
                    ? ''
                    : `No concession: ${RTE_SKIP_LABEL[c.reason]}.`),
          );
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(Object.keys(fe).length ? fe : { form: err.message });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title="Mark as RTE"
        description="For a student the state allotted to your school under the RTE Act. Concessions come off dues raised after they're approved; for dues already raised, ask for a reduction under Fees."
      >
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          {student ? (
            <div className="flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border p-3 text-sm">
              <div>
                <p className="font-medium">{student.name}</p>
                <p className="text-xs text-muted">
                  {student.admissionNo}
                  {student.placement ? ` · ${student.placement}` : ''}
                </p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setStudent(null)}>
                Change
              </Button>
            </div>
          ) : (
            <Field label="Student" hint="Name or admission no." error={errors.studentId}>
              {(p) => (
                <div className="flex flex-col gap-2">
                  <Input
                    {...p}
                    autoFocus
                    autoComplete="off"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  {q.length >= 2 ? (
                    <ul className="flex max-h-56 flex-col overflow-y-auto rounded-[var(--radius-input)] border border-border">
                      {results.isLoading ? (
                        <li className="p-3 text-sm text-muted">Searching…</li>
                      ) : results.data?.data.length ? (
                        results.data.data.map((s) => (
                          <li key={s.id}>
                            <button
                              type="button"
                              className="flex w-full flex-col items-start border-b border-border/70 px-3 py-2 text-left last:border-0 hover:bg-surface-2"
                              onClick={() =>
                                setStudent({
                                  id: s.id,
                                  name: s.name,
                                  admissionNo: s.admissionNo,
                                  placement: s.placement
                                    ? `${s.placement.classLabel} ${s.placement.sectionName}`
                                    : null,
                                })
                              }
                            >
                              <span className="text-sm font-medium">{s.name}</span>
                              <span className="text-xs text-muted">
                                {s.admissionNo}
                                {s.placement
                                  ? ` · ${s.placement.classLabel} ${s.placement.sectionName}`
                                  : ''}
                              </span>
                            </button>
                          </li>
                        ))
                      ) : (
                        <li className="p-3 text-sm text-muted">No student matches “{q}”.</li>
                      )}
                    </ul>
                  ) : null}
                </div>
              )}
            </Field>
          )}
          <Field label="Seat allotted on" error={errors.allottedOn}>
            {(p) => (
              <Input
                {...p}
                type="date"
                max={todayIst()}
                value={allottedOn}
                onChange={(e) => setAllottedOn(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Allotment reference"
            hint="Optional: the lottery or allotment number from the state portal"
            error={errors.allotmentRef}
          >
            {(p) => (
              <Input {...p} maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} />
            )}
          </Field>
          <Field label="Note" hint="Optional" error={errors.note}>
            {(p) => (
              <Input
                {...p}
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          {errors.form ? <p className="text-sm text-danger">{errors.form}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.mark.isPending}>
              Mark as RTE
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EndRte({ student, onClose }: { student: RteStudent | null; onClose: () => void }) {
  const acts = useRteActions();
  const [endedOn, setEndedOn] = useState(todayIst());
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    setEndedOn(todayIst());
    setReason('');
    setErrors({});
  }, [student]);
  return (
    <Dialog open={!!student} onOpenChange={(o) => (o ? undefined : onClose())}>
      {student ? (
        <DialogContent
          title={`End RTE for ${student.name}?`}
          description="The record stays on the register as ended. An RTE concession already given stays; the principal cancels it under Fees → Concessions if the student must pay from now."
          footer={
            <>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                loading={acts.end.isPending}
                onClick={() => {
                  if (reason.trim().length < 3) return setErrors({ reason: 'Give the reason' });
                  acts.end.mutate(
                    { id: student.id, endedOn, reason },
                    {
                      onSuccess: () => {
                        toast.success(`RTE ended for ${student.name}`);
                        onClose();
                      },
                      onError: (err) => {
                        const fe = fieldErrors(err);
                        setErrors(Object.keys(fe).length ? fe : { form: err.message });
                      },
                    },
                  );
                }}
              >
                End RTE
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <Field label="Ended on" error={errors.endedOn}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={student.allottedOn}
                  max={todayIst()}
                  value={endedOn}
                  onChange={(e) => setEndedOn(e.target.value)}
                />
              )}
            </Field>
            <Field label="Reason" error={errors.reason}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={200}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
            </Field>
            {errors.form ? <p className="text-sm text-danger">{errors.form}</p> : null}
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
