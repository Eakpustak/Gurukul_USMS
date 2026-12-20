import { Check, DoorOpen, LogOut, Plus, Ticket, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  GATE_PASS_STATUS_LABEL,
  VISITOR_ID_TYPES,
  VISITOR_ID_TYPE_LABEL,
  todayIst,
  type GatePass,
  type GatePassCreate,
  type GatePassStatus,
  type VisitorIdType,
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
import { usePassActions, usePasses, usePickupList } from '../api';
import { Avatar, ChildFinder } from './parts';
import { VisitorsTabs } from './VisitorsTabs';

const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [String(e.path ?? '').replace(/^\/?body[./]?/, ''), e.message]),
  ) as Record<string, string>;
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
const TONE: Record<GatePassStatus, 'warning' | 'success' | 'neutral' | 'danger'> = {
  requested: 'warning',
  approved: 'success',
  left: 'neutral',
  refused: 'danger',
  cancelled: 'neutral',
};
const RELATION: Record<string, string> = {
  father: 'Father',
  mother: 'Mother',
  guardian: 'Guardian',
  grandparent: 'Grandparent',
  other: 'Family',
};

/** Gate passes for children leaving early (visitors.md slice 3). */
export default function PassesPage() {
  const today = todayIst();
  const [date, setDate] = useState(today);
  const q = usePasses(date);
  const d = q.data;
  const acts = usePassActions();
  const [creating, setCreating] = useState(false);
  const [refusing, setRefusing] = useState<GatePass | null>(null);
  const [cancelling, setCancelling] = useState<GatePass | null>(null);
  const isToday = date === today;
  const waiting = d?.passes.filter((p) => p.status === 'requested').length ?? 0;

  const act = (fn: () => Promise<unknown>, done: string) =>
    void fn().then(
      () => toast.success(done),
      (e: Error) => toast.error(e.message),
    );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Visitors</h1>
          <p className="text-sm text-muted">
            Children leaving before school ends: the office approves every pass.
          </p>
        </div>
        {d?.canRequest && isToday ? (
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus aria-hidden /> New gate pass
          </Button>
        ) : null}
      </header>
      <VisitorsTabs />

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Day">
          {(p) => (
            <Input
              {...p}
              type="date"
              className="w-44"
              max={today}
              value={date}
              onChange={(e) => setDate(e.target.value || today)}
            />
          )}
        </Field>
        {waiting ? (
          <p className="pb-2 text-sm" aria-live="polite">
            <span className="font-semibold tabular-nums text-warning">{waiting}</span> waiting for
            approval
          </p>
        ) : null}
      </div>

      {q.isError ? (
        <Card>
          <ErrorState
            detail={q.error.message}
            requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
            onRetry={() => void q.refetch()}
          />
        </Card>
      ) : !d ? (
        <Skeleton className="h-48" />
      ) : d.passes.length === 0 ? (
        <Card>
          <EmptyState icon={<Ticket />} title="No gate passes">
            {isToday
              ? 'When a child has to leave before school ends, ask for a gate pass here. The office approves it and the parents are told.'
              : `No child left early on ${formatDate(date)}.`}
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {d.passes.map((p) => {
            const open = isToday && (p.status === 'requested' || p.status === 'approved');
            return (
              <li key={p.id} className="min-w-0">
                <Card
                  className={cn(
                    'flex h-full flex-col gap-3 p-4',
                    (p.status === 'refused' || p.status === 'cancelled') && 'opacity-75',
                  )}
                >
                  <div className="flex flex-wrap items-start gap-3">
                    <Avatar
                      url={p.student.photoUrl}
                      name={p.student.name}
                      className="size-12 text-sm"
                    />
                    <div className="min-w-32 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold tabular-nums text-muted">
                          #{p.number}
                        </span>
                        <span className="truncate font-semibold">{p.student.name}</span>
                      </p>
                      <p className="text-sm text-muted">{p.student.classLabel ?? 'No class'}</p>
                    </div>
                    <Badge tone={TONE[p.status]}>{GATE_PASS_STATUS_LABEL[p.status]}</Badge>
                  </div>
                  <div className="flex items-start gap-3 rounded-lg bg-surface-2/60 p-3">
                    <Avatar
                      url={p.collector.photoUrl}
                      name={p.collector.name}
                      className="size-10 text-xs"
                    />
                    <div className="min-w-0 text-sm">
                      <p>
                        With <span className="font-medium">{p.collector.name}</span> (
                        {p.collector.relation})
                        {p.collector.kind === 'other' ? (
                          <Badge tone="warning" className="ml-2">
                            Not on the list
                          </Badge>
                        ) : null}
                      </p>
                      <p className="text-xs tabular-nums text-muted">
                        <a href={`tel:${p.collector.phone}`} className="hover:text-text">
                          {p.collector.phone}
                        </a>
                        {p.collector.idType
                          ? ` · ${VISITOR_ID_TYPE_LABEL[p.collector.idType]} ••${p.collector.idLast4}`
                          : ''}
                      </p>
                      <p className="mt-1">{p.reason}</p>
                    </div>
                  </div>
                  <p className="text-xs text-muted">
                    Asked {time(p.requestedAt)}
                    {p.requestedBy ? ` by ${p.requestedBy}` : ''}
                    {p.decidedAt && p.status !== 'cancelled'
                      ? ` · ${p.status === 'refused' ? 'Refused' : 'Approved'} ${time(p.decidedAt)}${p.decidedBy ? ` by ${p.decidedBy}` : ''}`
                      : ''}
                    {p.leftAt ? ` · Left ${time(p.leftAt)}` : ''}
                  </p>
                  {p.decisionNote ? <p className="text-sm">Note: {p.decisionNote}</p> : null}
                  {p.cancelReason ? <p className="text-sm">Cancelled: {p.cancelReason}</p> : null}
                  {open ? (
                    <div className="mt-auto flex flex-wrap gap-2">
                      {p.status === 'requested' && d.canApprove ? (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            loading={acts.approve.isPending && acts.approve.variables === p.id}
                            onClick={() =>
                              act(
                                () => acts.approve.mutateAsync(p.id),
                                `#${p.number} approved; parents told`,
                              )
                            }
                          >
                            <Check aria-hidden /> Approve
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setRefusing(p)}>
                            <X aria-hidden /> Refuse
                          </Button>
                        </>
                      ) : null}
                      {p.status === 'approved' && d.canRequest ? (
                        <Button
                          size="sm"
                          variant="primary"
                          loading={acts.handover.isPending && acts.handover.variables === p.id}
                          onClick={() =>
                            act(
                              () => acts.handover.mutateAsync(p.id),
                              `${p.student.name} left with ${p.collector.name}`,
                            )
                          }
                        >
                          <LogOut aria-hidden /> Handed over
                        </Button>
                      ) : null}
                      {d.canRequest ? (
                        <Button size="sm" variant="ghost" onClick={() => setCancelling(p)}>
                          Cancel pass
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                  {p.status === 'requested' && !d.canApprove ? (
                    <p className="text-sm text-warning">
                      Wait for the office before letting the child go.
                    </p>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {creating ? (
        <NewPass canApprove={Boolean(d?.canApprove)} onClose={() => setCreating(false)} />
      ) : null}
      {refusing ? (
        <NoteDialog
          title={`Refuse pass #${refusing.number}?`}
          description={`${refusing.student.name} must not leave with ${refusing.collector.name}. The gate is told.`}
          label="Why"
          confirm="Refuse"
          pending={acts.refuse.isPending}
          onSubmit={(note, fail) =>
            acts.refuse.mutate(
              { id: refusing.id, note },
              {
                onSuccess: () => {
                  toast.success(`#${refusing.number} refused`);
                  setRefusing(null);
                },
                onError: fail,
              },
            )
          }
          onClose={() => setRefusing(null)}
        />
      ) : null}
      {cancelling ? (
        <NoteDialog
          title={`Cancel pass #${cancelling.number}?`}
          description={`${cancelling.student.name} stays in school.`}
          label="Reason"
          confirm="Cancel pass"
          pending={acts.cancel.isPending}
          onSubmit={(reason, fail) =>
            acts.cancel.mutate(
              { id: cancelling.id, reason },
              {
                onSuccess: () => {
                  toast.success(`#${cancelling.number} cancelled`);
                  setCancelling(null);
                },
                onError: fail,
              },
            )
          }
          onClose={() => setCancelling(null)}
        />
      ) : null}
    </div>
  );
}

type Who = { kind: 'guardian'; id: string } | { kind: 'listed'; id: string } | { kind: 'other' };

function NewPass({ canApprove, onClose }: { canApprove: boolean; onClose: () => void }) {
  const acts = usePassActions();
  const [studentId, setStudentId] = useState<string | undefined>();
  const list = usePickupList(studentId);
  const l = list.data;
  const [who, setWho] = useState<Who | null>(null);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [phone, setPhone] = useState('');
  const [idType, setIdType] = useState<VisitorIdType | ''>('');
  const [idLast4, setIdLast4] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!studentId || !who) {
      setErrors({ form: !studentId ? 'Find the child first.' : 'Choose who collects the child.' });
      return;
    }
    const collector: GatePassCreate['collector'] =
      who.kind === 'guardian'
        ? { kind: 'guardian', guardianId: who.id }
        : who.kind === 'listed'
          ? { kind: 'listed', personId: who.id }
          : {
              kind: 'other',
              name,
              relation,
              phone,
              idType: (idType || 'other') as VisitorIdType,
              idLast4,
            };
    if (who.kind === 'other' && !idType) {
      setErrors({ 'collector.idType': 'Choose the ID they showed' });
      return;
    }
    acts.create.mutate(
      { studentId, collector, reason },
      {
        onSuccess: (p) => {
          toast.success(
            p.status === 'approved'
              ? `Pass #${p.number} issued; parents told`
              : `Pass #${p.number} sent to the office for approval`,
          );
          onClose();
        },
        onError: (er) => {
          const fe = fieldErrors(er);
          setErrors(Object.keys(fe).length ? fe : { form: er.message });
        },
      },
    );
  };

  const choice = (active: boolean) =>
    cn(
      'flex w-full items-center gap-3 rounded-lg border p-2.5 text-left text-sm transition-colors',
      active ? 'border-brand bg-brand/10' : 'border-border hover:bg-surface-2',
    );

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-lg"
        title="New gate pass"
        description={
          canApprove
            ? 'You can approve passes, so this one is issued at once and the parents are told.'
            : 'The office approves every pass. Don’t let the child go until it shows Approved.'
        }
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {l && studentId ? (
            <div className="flex items-center gap-3 rounded-lg border border-border p-3">
              <Avatar url={l.student.photoUrl} name={l.student.name} className="size-10 text-xs" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{l.student.name}</p>
                <p className="text-xs text-muted">{l.student.classLabel ?? 'No class'}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setStudentId(undefined);
                  setWho(null);
                }}
              >
                Change
              </Button>
            </div>
          ) : (
            <ChildFinder onPick={setStudentId} />
          )}

          {l ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">
                Who collects {l.student.name.split(' ')[0]}?
              </legend>
              {l.guardians.map((g) => (
                <button
                  key={g.guardianId}
                  type="button"
                  aria-pressed={who?.kind === 'guardian' && who.id === g.guardianId}
                  className={choice(who?.kind === 'guardian' && who.id === g.guardianId)}
                  onClick={() => setWho({ kind: 'guardian', id: g.guardianId })}
                >
                  <Avatar url={null} name={g.name} className="size-9 text-xs" />
                  <span>
                    <span className="block font-medium">{g.name}</span>
                    <span className="text-xs text-muted">
                      {RELATION[g.relation] ?? g.relation} · guardian
                    </span>
                  </span>
                </button>
              ))}
              {l.people.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={who?.kind === 'listed' && who.id === p.id}
                  className={choice(who?.kind === 'listed' && who.id === p.id)}
                  onClick={() => setWho({ kind: 'listed', id: p.id })}
                >
                  <Avatar url={p.photoUrl} name={p.name} className="size-9 text-xs" />
                  <span>
                    <span className="block font-medium">{p.name}</span>
                    <span className="text-xs text-muted">{p.relation} · on the pickup list</span>
                  </span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={who?.kind === 'other'}
                className={choice(who?.kind === 'other')}
                onClick={() => setWho({ kind: 'other' })}
              >
                <span
                  aria-hidden
                  className="grid size-9 place-items-center rounded-lg bg-warning/15 text-warning"
                >
                  <DoorOpen className="size-4" />
                </span>
                <span>
                  <span className="block font-medium">Someone else</span>
                  <span className="text-xs text-muted">Not on the list: the office must check</span>
                </span>
              </button>
            </fieldset>
          ) : null}

          {who?.kind === 'other' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" error={errors['collector.name']}>
                {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
              </Field>
              <Field label="Relation" error={errors['collector.relation']}>
                {(p) => (
                  <Input {...p} value={relation} onChange={(e) => setRelation(e.target.value)} />
                )}
              </Field>
              <Field label="Mobile" error={errors['collector.phone']}>
                {(p) => (
                  <Input
                    {...p}
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                )}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="ID shown" error={errors['collector.idType']}>
                  {(p) => (
                    <select
                      {...p}
                      className={inputClass}
                      value={idType}
                      onChange={(e) => setIdType(e.target.value as VisitorIdType | '')}
                    >
                      <option value="">Choose</option>
                      {VISITOR_ID_TYPES.map((k) => (
                        <option key={k} value={k}>
                          {VISITOR_ID_TYPE_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Last 4" error={errors['collector.idLast4']}>
                  {(p) => (
                    <Input
                      {...p}
                      maxLength={4}
                      className="uppercase tabular-nums"
                      value={idLast4}
                      onChange={(e) => setIdLast4(e.target.value)}
                    />
                  )}
                </Field>
              </div>
            </div>
          ) : null}

          {studentId ? (
            <Field label="Why is the child leaving?" error={errors.reason}>
              {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          ) : null}
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.create.isPending}>
              {canApprove ? 'Issue pass' : 'Ask the office'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NoteDialog({
  title,
  description,
  label,
  confirm,
  pending,
  onSubmit,
  onClose,
}: {
  title: string;
  description: string;
  label: string;
  confirm: string;
  pending: boolean;
  onSubmit: (text: string, fail: (e: Error) => void) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fail = (er: Error) => {
    const fe = fieldErrors(er);
    setErrors(Object.keys(fe).length ? fe : { form: er.message });
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md" title={title} description={description}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(text, fail);
          }}
        >
          <Field label={label} error={errors.note ?? errors.reason}>
            {(p) => <Input {...p} value={text} onChange={(e) => setText(e.target.value)} />}
          </Field>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Back
            </Button>
            <Button type="submit" variant="destructive" loading={pending}>
              {confirm}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
