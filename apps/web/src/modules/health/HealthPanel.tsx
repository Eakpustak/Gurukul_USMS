import { Link } from '@tanstack/react-router';
import { HeartPulse, Lock, Pencil } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { HealthProfile, HealthProfileField, HealthStudent } from '@usms/shared';
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  ErrorState,
  Field,
  Input,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import type { StudentPanelProps } from '../../app/module-kit';
import { ApiError } from '../../lib/api';
import { formatIst } from '../../lib/format';
import { useSaveHealth, useStudentHealth } from './api';
import { HealthRecords } from './HealthRecords';

const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [String(e.path ?? '').replace(/^\/?body[./]?/, ''), e.message]),
  ) as Record<string, string>;

/** Shown in the whole-record view, in this order. Alert and emergency come first, apart. */
const DETAILS: Array<[HealthProfileField, string]> = [
  ['allergies', 'Allergies'],
  ['conditions', 'Conditions'],
  ['medicines', 'Regular medicines'],
  ['diet', 'Food / diet'],
];

/** Student profile: health record (whole for the nurse and principal; else alerts only). */
export default function HealthPanel({ studentId }: StudentPanelProps) {
  const q = useStudentHealth(studentId);
  const [editing, setEditing] = useState(false);

  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error) {
    if (q.error instanceof ApiError && q.error.status === 404) return null;
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  }
  const d = q.data!;
  const p = d.profile;
  const nothing = !d.alert && !d.emergency && (d.level === 'alert' || !p);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <HeartPulse aria-hidden className="size-4 text-danger" /> Health
        </h2>
        {d.canEdit ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil aria-hidden /> {p ? 'Edit' : 'Add health details'}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-col gap-4 px-5 py-4 text-sm">
        {d.pendingSuggestionId ? (
          <p className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-warning">
            Parents suggested changes to this record.
            <Link
              to={'/student-health/suggestions' as string}
              search={{ open: d.pendingSuggestionId } as never}
              className="font-medium underline"
            >
              Review
            </Link>
          </p>
        ) : null}
        {d.erased ? (
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-muted">
            Health details erased: the school keeps them for 3 years after a child leaves.
          </p>
        ) : null}
        {nothing && !d.erased ? (
          <p className="text-muted">
            {d.level === 'full' ? 'No health details recorded yet.' : 'No health alert.'}
          </p>
        ) : null}
        {d.alert ? (
          <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 font-medium text-danger">
            {d.alert}
          </p>
        ) : null}
        {d.emergency ? (
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">
              In an emergency
            </p>
            <p className="whitespace-pre-line">{d.emergency}</p>
          </div>
        ) : null}

        {d.level === 'full' && p ? (
          <>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {DETAILS.filter(([k]) => p[k]).map(([k, label]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="whitespace-pre-line">{p[k]}</dd>
                </div>
              ))}
              {p.doctorName || p.doctorPhone ? (
                <div>
                  <dt className="text-xs text-muted">Family doctor</dt>
                  <dd>
                    {p.doctorName}
                    {p.doctorPhone ? (
                      <>
                        {p.doctorName ? ' · ' : ''}
                        <a href={`tel:${p.doctorPhone}`} className="tabular-nums hover:underline">
                          {p.doctorPhone}
                        </a>
                      </>
                    ) : null}
                  </dd>
                </div>
              ) : null}
            </dl>
            {p.notes ? (
              <div className="rounded-lg bg-surface-2 p-3">
                <p className="mb-1 flex items-center gap-1 text-xs text-muted">
                  <Lock aria-hidden className="size-3" /> Nurse’s notes, never shown to teachers or
                  parents
                </p>
                <p className="whitespace-pre-line">{p.notes}</p>
              </div>
            ) : null}
          </>
        ) : null}

        {d.level === 'full' ? <HealthRecords data={d} studentId={studentId} /> : null}

        <p className="text-xs text-muted">
          {d.level === 'full'
            ? `${d.updatedAt ? `Last changed ${formatIst(d.updatedAt)}${d.updatedBy ? ` by ${d.updatedBy}` : ''}. ` : ''}Opening this record is logged.`
            : 'You see the alert and emergency steps only. The school nurse keeps the full record.'}
        </p>
      </div>
      {editing ? (
        <EditHealth data={d} studentId={studentId} onClose={() => setEditing(false)} />
      ) : null}
    </Card>
  );
}

function EditHealth({
  data,
  studentId,
  onClose,
}: {
  data: HealthStudent;
  studentId: string;
  onClose: () => void;
}) {
  const save = useSaveHealth(studentId);
  const start = data.profile;
  const [f, setF] = useState<Record<keyof HealthProfile, string>>({
    alert: start?.alert ?? '',
    emergency: start?.emergency ?? '',
    allergies: start?.allergies ?? '',
    conditions: start?.conditions ?? '',
    medicines: start?.medicines ?? '',
    diet: start?.diet ?? '',
    doctorName: start?.doctorName ?? '',
    doctorPhone: start?.doctorPhone ?? '',
    notes: start?.notes ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof HealthProfile) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(f, {
      onSuccess: () => {
        toast.success('Health details saved');
        onClose();
      },
      onError: (er) => {
        const fe = fieldErrors(er);
        setErrors(Object.keys(fe).length ? fe : { form: er.message });
      },
    });
  };
  const area = (k: keyof HealthProfile, label: string, max: number, hint?: string, rows = 3) => (
    <Field label={label} hint={hint} error={errors[k]}>
      {(p) => (
        <textarea
          {...p}
          rows={rows}
          maxLength={max}
          className={inputClass}
          value={f[k]}
          onChange={(e) => set(k)(e.target.value)}
        />
      )}
    </Field>
  );

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-2xl"
        title={`Health details: ${data.student.name}`}
        description="Kept encrypted. Teachers and the office see only the alert line and the emergency steps. Leave anything blank that doesn't apply."
      >
        <form
          onSubmit={submit}
          noValidate
          className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pr-1"
        >
          <Field
            label="Alert line"
            hint="One line teachers see, e.g. “Severe peanut allergy — EpiPen in school bag”."
            error={errors.alert}
          >
            {(p) => (
              <Input
                {...p}
                maxLength={140}
                value={f.alert}
                onChange={(e) => set('alert')(e.target.value)}
              />
            )}
          </Field>
          {area(
            'emergency',
            'In an emergency',
            500,
            'What a teacher should do first. Teachers see this.',
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {area('allergies', 'Allergies', 500)}
            {area('conditions', 'Conditions', 500)}
            {area('medicines', 'Regular medicines', 500, 'Name, dose and when.')}
            {area('diet', 'Food / diet', 300)}
            <Field label="Family doctor" error={errors.doctorName}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={100}
                  value={f.doctorName}
                  onChange={(e) => set('doctorName')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Doctor’s phone" error={errors.doctorPhone}>
              {(p) => (
                <Input
                  {...p}
                  type="tel"
                  inputMode="tel"
                  maxLength={20}
                  value={f.doctorPhone}
                  onChange={(e) => set('doctorPhone')(e.target.value)}
                />
              )}
            </Field>
          </div>
          {area('notes', 'Nurse’s notes', 1000, 'Only the nurse and principal see these.', 4)}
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
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
