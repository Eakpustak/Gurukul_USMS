import { t } from '../../lib/i18n';
import { HeartPulse, Pencil } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  HEALTH_FIELD_LABEL,
  HEALTH_FLAGS,
  HEALTH_PARENT_FIELDS,
  type HealthChild,
  type HealthParentField,
} from '@usms/shared';
import {
  Badge,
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
import type { ChildCardProps } from '../../app/module-kit';
import { ApiError } from '../../lib/api';
import { useFlag } from '../../lib/bootstrap';
import { formatDate, formatIst } from '../../lib/format';
import { useChildHealth, useChildHealthActions } from './api';
import { vaccineName } from './HealthRecords';

const LONG: ReadonlySet<HealthParentField> = new Set([
  'emergency',
  'allergies',
  'conditions',
  'medicines',
  'diet',
]);
const MAX: Record<HealthParentField, number> = {
  alert: 140,
  emergency: 500,
  allergies: 500,
  conditions: 500,
  medicines: 500,
  diet: 300,
  doctorName: 100,
  doctorPhone: 20,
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

/** Parent home: the child's health record (no nurse's notes) and suggesting changes. */
export default function ChildHealthCard(props: ChildCardProps) {
  // Shown only once the school shares health records with parents.
  if (!useFlag(HEALTH_FLAGS.parentView)) return null;
  return <HealthCard {...props} />;
}

function HealthCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildHealth(studentId);
  const acts = useChildHealthActions(studentId);
  const [editing, setEditing] = useState(false);
  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-40" aria-busy />;
  const d = q.data;
  const p = d.profile;
  const s = d.suggestion;
  const shown = HEALTH_PARENT_FIELDS.filter((k) => p?.[k] && k !== 'doctorPhone');

  return (
    <Card className="flex flex-col gap-4 p-5" aria-labelledby={`health-${studentId}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={`health-${studentId}`} className="flex items-center gap-2 text-lg font-semibold">
            <HeartPulse aria-hidden className="size-5 text-danger" /> {t('Health')}
          </h2>
          <p className="text-sm text-muted">
            {t('What the school knows about {name}’s health', { name: firstName })}
          </p>
        </div>
        {s?.status !== 'pending' ? (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil aria-hidden /> {t('Suggest a change')}
          </Button>
        ) : null}
      </div>

      {s ? <SuggestionStatus d={d} onWithdraw={() => acts.withdraw.mutate(s.id)} /> : null}

      {!p || !shown.length ? (
        <p className="text-sm text-muted">
          {t(
            'The school has no health details for {name} yet. Tell the nurse about any allergy, condition or medicine with “Suggest a change”.',
            { name: firstName },
          )}
        </p>
      ) : (
        <dl className="flex flex-col gap-3 text-sm">
          {shown.map((k) => (
            <div key={k}>
              <dt className="text-xs text-muted">{t(HEALTH_FIELD_LABEL[k])}</dt>
              <dd className={k === 'alert' ? 'font-medium text-danger' : 'whitespace-pre-line'}>
                {p[k]}
                {k === 'doctorName' && p.doctorPhone ? ` · ${p.doctorPhone}` : ''}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {d.vaccinations.length ? (
        <div className="text-sm">
          <p className="text-xs text-muted">{t('Vaccinations')}</p>
          <ul className="flex flex-col gap-0.5">
            {d.vaccinations.map((v) => (
              <li key={v.id}>
                {vaccineName(v)} <span className="text-muted">· {formatDate(v.givenOn)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {d.checkup ? (
        <div className="text-sm">
          <p className="text-xs text-muted">
            {t('Last check-up, {date}', { date: formatDate(d.checkup.checkedOn) })}
          </p>
          <p>
            {[
              d.checkup.heightCm !== null ? `${d.checkup.heightCm} cm` : null,
              d.checkup.weightKg !== null ? `${d.checkup.weightKg} kg` : null,
              d.checkup.bmi !== null ? `BMI ${d.checkup.bmi}` : null,
              d.checkup.visionLeft || d.checkup.visionRight
                ? t('Eyes: left {left}, right {right}', {
                    left: d.checkup.visionLeft ?? '—',
                    right: d.checkup.visionRight ?? '—',
                  })
                : null,
              d.checkup.teeth ? t('Teeth: {note}', { note: d.checkup.teeth }) : null,
              d.checkup.hearing ? t('Hearing: {note}', { note: d.checkup.hearing }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      ) : null}
      {editing ? (
        <Suggest data={d} studentId={studentId} onClose={() => setEditing(false)} />
      ) : null}
    </Card>
  );
}

function SuggestionStatus({ d, onWithdraw }: { d: HealthChild; onWithdraw: () => void }) {
  const s = d.suggestion!;
  const what = s.fields.map((f) => t(HEALTH_FIELD_LABEL[f]).toLowerCase()).join(', ');
  if (s.status === 'pending')
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm">
        <span>
          <Badge tone="warning">{t('Waiting for the nurse')}</Badge>{' '}
          {t('You suggested changes to: {what}.', { what })}
        </span>
        {s.mine ? (
          <Button size="sm" variant="ghost" onClick={onWithdraw}>
            {t('Withdraw')}
          </Button>
        ) : null}
      </div>
    );
  if (s.status === 'declined')
    return (
      <p className="rounded-lg border border-border px-3 py-2 text-sm">
        <Badge tone="danger">{t('Not changed')}</Badge>{' '}
        {t('The nurse replied: {reason}', { reason: s.declineReason ?? '' })}
        {s.decidedAt ? <span className="text-muted"> · {formatIst(s.decidedAt)}</span> : null}
      </p>
    );
  if (s.status === 'accepted')
    return (
      <p className="text-sm text-muted">
        <Badge tone="success">{t('Updated')}</Badge>{' '}
        {t('The nurse accepted your changes to: {what}.', { what })}
      </p>
    );
  return null;
}

function Suggest({
  data,
  studentId,
  onClose,
}: {
  data: HealthChild;
  studentId: string;
  onClose: () => void;
}) {
  const acts = useChildHealthActions(studentId);
  const [f, setF] = useState<Record<HealthParentField, string>>(
    () =>
      Object.fromEntries(HEALTH_PARENT_FIELDS.map((k) => [k, data.profile?.[k] ?? ''])) as Record<
        HealthParentField,
        string
      >,
  );
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.suggest.mutate(
      { ...f, note },
      {
        onSuccess: () => {
          toast.success(t('Sent to the school nurse'));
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
        title={t('{name}’s health details', { name: data.student.firstName })}
        description={t(
          'Change what is wrong or missing. The school nurse checks your changes before they go on the record.',
        )}
      >
        <form
          onSubmit={submit}
          noValidate
          className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pr-1"
        >
          {HEALTH_PARENT_FIELDS.map((k) => (
            <Field key={k} label={t(HEALTH_FIELD_LABEL[k])} error={errors[k]}>
              {(p) =>
                LONG.has(k) ? (
                  <textarea
                    {...p}
                    rows={2}
                    maxLength={MAX[k]}
                    className={inputClass}
                    value={f[k]}
                    onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))}
                  />
                ) : (
                  <Input
                    {...p}
                    type={k === 'doctorPhone' ? 'tel' : 'text'}
                    maxLength={MAX[k]}
                    value={f[k]}
                    onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))}
                  />
                )
              }
            </Field>
          ))}
          <Field label={t('Note for the nurse (optional)')} error={errors.note}>
            {(p) => (
              <Input
                {...p}
                maxLength={300}
                value={note}
                placeholder={t('For example: allergy test done last month')}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={acts.suggest.isPending}>
              {t('Send to the nurse')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
