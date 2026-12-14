import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Bed, Plus, Search, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  HEALTH_PERMISSIONS,
  HEALTH_VISIT_ALWAYS_TELL,
  HEALTH_VISIT_OUTCOMES,
  HEALTH_VISIT_OUTCOME_LABEL,
  todayIst,
  type HealthVisit,
  type HealthVisitOutcome,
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
import { useCan } from '../../../lib/bootstrap';
import { formatDate } from '../../../lib/format';
import { useFindChild, useHealthVisits, useRecordVisit } from '../api';
import { HealthTabs } from './HealthTabs';

const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const OUTCOME_TONE: Record<HealthVisitOutcome, 'outline' | 'success' | 'warning' | 'danger'> = {
  class: 'success',
  rested: 'outline',
  home: 'warning',
  hospital: 'danger',
};
const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [String(e.path ?? '').replace(/^\/?body[./]?/, ''), e.message]),
  ) as Record<string, string>;

/** The sick-room register (health.md slice 3). */
export default function VisitsPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { date?: string; record?: string };
  const date = search.date ?? todayIst();
  const go = (next: { date?: string; record?: string }) =>
    void navigate({ to: '/student-health/visits' as never, search: next as never });
  const q = useHealthVisits(date);
  const canRecord = useCan(HEALTH_PERMISSIONS.visitRecord);
  const today = date === todayIst();

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Health</h1>
          <p className="text-sm text-muted">
            Children who came to the sick room, what was wrong and what was done. Opening the
            register is logged.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span>Day</span>
            <input
              type="date"
              max={todayIst()}
              value={date}
              onChange={(e) => e.target.value && go({ date: e.target.value })}
              className={cn(inputClass, 'h-9 w-auto')}
            />
          </label>
          {canRecord && today ? (
            <Button variant="primary" onClick={() => go({ record: '1' })}>
              <Plus aria-hidden /> Record a visit
            </Button>
          ) : null}
        </div>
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
      ) : q.data.visits.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {q.data.visits.map((v) => (
            <li key={v.id}>
              <VisitCard v={v} />
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <EmptyState icon={<Bed />} title={today ? 'No visits yet today' : 'No visits that day'}>
            {today
              ? 'When a child comes to the sick room, record it here.'
              : `Nobody came to the sick room on ${formatDate(date)}.`}
          </EmptyState>
        </Card>
      )}
      {search.record && canRecord ? <RecordVisit onClose={() => go({})} /> : null}
    </div>
  );
}

function VisitCard({ v }: { v: HealthVisit }) {
  return (
    <Card className="flex h-full flex-col gap-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link
            to={`/students/${v.student.id}` as string}
            className="font-semibold hover:underline focus-visible:underline"
          >
            {v.student.name}
          </Link>
          <p className="text-xs text-muted">
            {v.student.classLabel ?? 'No class'} · {time.format(new Date(v.seenAt))}
            {v.recordedBy ? ` · ${v.recordedBy}` : ''}
          </p>
        </div>
        <Badge tone={OUTCOME_TONE[v.outcome]}>{HEALTH_VISIT_OUTCOME_LABEL[v.outcome]}</Badge>
      </div>
      {v.erased ? (
        <p className="text-sm text-muted">Details erased</p>
      ) : (
        <>
          <p className="text-sm font-medium">{v.complaint}</p>
          {v.treatment ? <p className="whitespace-pre-line text-sm">{v.treatment}</p> : null}
        </>
      )}
      <p className="text-xs text-muted">
        {v.parentsTold ? 'Parents told in the app' : 'Parents not told'}
      </p>
    </Card>
  );
}

function RecordVisit({ onClose }: { onClose: () => void }) {
  const save = useRecordVisit();
  const [q, setQ] = useState('');
  const found = useFindChild(q);
  const [child, setChild] = useState<{ id: string; name: string; label: string } | null>(null);
  const [at, setAt] = useState('');
  const [complaint, setComplaint] = useState('');
  const [treatment, setTreatment] = useState('');
  const [outcome, setOutcome] = useState<HealthVisitOutcome>('class');
  const [tell, setTell] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const always = HEALTH_VISIT_ALWAYS_TELL.includes(outcome);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!child) return setErrors({ studentId: 'Choose the child' });
    save.mutate(
      {
        studentId: child.id,
        time: at || null,
        complaint,
        treatment,
        outcome,
        tellParents: tell || always,
      },
      {
        onSuccess: (v) => {
          toast.success(v.parentsTold ? 'Visit recorded. The parents are told.' : 'Visit recorded');
          onClose();
        },
        onError: (er) => {
          const fe = fieldErrors(er);
          setErrors(Object.keys(fe).length ? fe : { form: er.message });
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-lg"
        title="Record a sick-room visit"
        description="The complaint and what was done are kept encrypted."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {child ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
              <span>
                <span className="font-medium">{child.name}</span>{' '}
                <span className="text-sm text-muted">{child.label}</span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Choose another child"
                onClick={() => setChild(null)}
              >
                <X aria-hidden />
              </Button>
            </div>
          ) : (
            <Field label="Child" hint="Name or admission number" error={errors.studentId}>
              {(p) => (
                <div className="flex flex-col gap-2">
                  <div className="relative">
                    <Search
                      aria-hidden
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <Input
                      {...p}
                      autoFocus
                      className="pl-9"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                    />
                  </div>
                  {found.data?.data.length ? (
                    <ul className="max-h-48 overflow-y-auto rounded-lg border border-border">
                      {found.data.data.map((s) => {
                        const label = s.placement
                          ? `${s.placement.classLabel} ${s.placement.sectionName}`
                          : 'No class';
                        return (
                          <li key={s.id}>
                            <button
                              type="button"
                              className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                              onClick={() => setChild({ id: s.id, name: s.name, label })}
                            >
                              <span>{s.name}</span>
                              <span className="text-muted">{label}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : q.trim().length >= 2 && found.data ? (
                    <p className="text-sm text-muted">No child found.</p>
                  ) : null}
                </div>
              )}
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <Field label="Time" hint="Blank = now" error={errors.time}>
              {(p) => (
                <Input {...p} type="time" value={at} onChange={(e) => setAt(e.target.value)} />
              )}
            </Field>
            <Field label="Complaint" error={errors.complaint}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={300}
                  value={complaint}
                  placeholder="Headache, fever, scraped knee…"
                  onChange={(e) => setComplaint(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label="What was done (optional)" error={errors.treatment}>
            {(p) => (
              <textarea
                {...p}
                rows={2}
                maxLength={500}
                className={inputClass}
                value={treatment}
                onChange={(e) => setTreatment(e.target.value)}
              />
            )}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[0.929rem] font-medium">Then</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {HEALTH_VISIT_OUTCOMES.map((o) => (
                <label
                  key={o}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm',
                    outcome === o && 'border-brand bg-brand/5',
                  )}
                >
                  <input
                    type="radio"
                    name="outcome"
                    value={o}
                    checked={outcome === o}
                    onChange={() => setOutcome(o)}
                  />
                  {HEALTH_VISIT_OUTCOME_LABEL[o]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={tell || always}
              disabled={always}
              onChange={(e) => setTell(e.target.checked)}
            />
            <span>
              Tell parents in the app
              <span className="block text-xs text-muted">
                {always
                  ? 'Parents are always told when a child is sent home or taken to hospital.'
                  : 'They see the complaint and what was done.'}
              </span>
            </span>
          </label>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Record visit
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
