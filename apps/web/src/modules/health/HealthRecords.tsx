import { t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  HEALTH_DOSES,
  HEALTH_PERMISSIONS,
  HEALTH_VACCINES,
  HEALTH_VACCINE_LABEL,
  HEALTH_VISIT_OUTCOME_LABEL,
  todayIst,
  type HealthDose,
  type HealthStudent,
  type HealthVaccination,
  type HealthVaccine,
} from '@usms/shared';
import { Button, Dialog, DialogContent, Field, Input, inputClass, toast } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useCan } from '../../lib/bootstrap';
import { formatDate, formatIst } from '../../lib/format';
import { useHealthRecordActions } from './api';

const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [String(e.path ?? '').replace(/^\/?body[./]?/, ''), e.message]),
  ) as Record<string, string>;

export const vaccineName = (v: Pick<HealthVaccination, 'vaccine' | 'otherName' | 'dose'>) =>
  `${v.vaccine === 'other' ? (v.otherName ?? t('Other')) : HEALTH_VACCINE_LABEL[v.vaccine]}${
    v.dose
      ? v.dose === 'booster'
        ? ` · ${t('booster')}`
        : ` · ${t('dose {n}', { n: v.dose })}`
      : ''
  }`;

const VISITS_SHOWN = 5;

/** Sick-room visits, vaccinations and check-ups on the nurse's Health panel (slices 3, 5). */
export function HealthRecords({ data: d, studentId }: { data: HealthStudent; studentId: string }) {
  const acts = useHealthRecordActions(studentId);
  const canVisits = useCan(HEALTH_PERMISSIONS.visitRead);
  const [adding, setAdding] = useState<'vaccination' | 'checkup' | null>(null);
  const [removing, setRemoving] = useState<{ id: string; what: string } | null>(null);
  const c = d.checkups[0];

  return (
    <>
      <Section
        title="Vaccinations"
        action={
          d.canEdit ? (
            <Button size="sm" variant="ghost" onClick={() => setAdding('vaccination')}>
              <Plus aria-hidden /> Add
            </Button>
          ) : null
        }
      >
        {d.vaccinations.length ? (
          <ul className="divide-y divide-border">
            {d.vaccinations.map((v) => (
              <li key={v.id} className="flex items-start justify-between gap-2 py-1.5">
                <span>
                  {vaccineName(v)}
                  <span className="block text-xs text-muted">
                    {formatDate(v.givenOn)}
                    {v.note ? ` · ${v.note}` : ''}
                  </span>
                </span>
                {d.canEdit ? (
                  <RemoveButton onClick={() => setRemoving({ id: v.id, what: vaccineName(v) })} />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">None recorded.</p>
        )}
      </Section>

      <Section
        title="Check-ups"
        action={
          d.canEdit ? (
            <Button size="sm" variant="ghost" onClick={() => setAdding('checkup')}>
              <Plus aria-hidden /> Add
            </Button>
          ) : null
        }
      >
        {c ? (
          <ul className="divide-y divide-border">
            {d.checkups.map((x) => (
              <li key={x.id} className="flex items-start justify-between gap-2 py-1.5">
                <span>
                  <span className="font-medium">{formatDate(x.checkedOn)}</span>
                  {' · '}
                  {[
                    x.heightCm !== null ? `${x.heightCm} cm` : null,
                    x.weightKg !== null ? `${x.weightKg} kg` : null,
                    x.bmi !== null ? `BMI ${x.bmi}` : null,
                    x.visionLeft || x.visionRight
                      ? `Eyes L ${x.visionLeft ?? '—'} · R ${x.visionRight ?? '—'}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  {x.teeth || x.hearing || x.note ? (
                    <span className="block text-xs text-muted">
                      {[
                        x.teeth ? `Teeth: ${x.teeth}` : null,
                        x.hearing ? `Hearing: ${x.hearing}` : null,
                        x.note,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  ) : null}
                </span>
                {d.canEdit ? (
                  <RemoveButton
                    onClick={() =>
                      setRemoving({ id: x.id, what: `the check-up of ${formatDate(x.checkedOn)}` })
                    }
                  />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">None recorded.</p>
        )}
      </Section>

      {canVisits ? (
        <Section
          title="Sick-room visits"
          action={
            <Link
              to={'/student-health/visits' as string}
              className="text-xs text-muted hover:text-text hover:underline"
            >
              Register
            </Link>
          }
        >
          {d.visits.length ? (
            <ul className="divide-y divide-border">
              {d.visits.slice(0, VISITS_SHOWN).map((v) => (
                <li key={v.id} className="py-1.5">
                  {v.erased ? 'Details erased' : v.complaint}{' '}
                  <span className="text-xs text-muted">
                    · {formatIst(v.seenAt)} · {HEALTH_VISIT_OUTCOME_LABEL[v.outcome]}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">No visits.</p>
          )}
        </Section>
      ) : null}

      {adding === 'vaccination' ? (
        <AddVaccination acts={acts} onClose={() => setAdding(null)} />
      ) : null}
      {adding === 'checkup' ? <AddCheckup acts={acts} onClose={() => setAdding(null)} /> : null}
      {removing ? (
        <RemoveEntry
          what={removing.what}
          id={removing.id}
          acts={acts}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick} aria-label="Remove">
      <Trash2 aria-hidden />
    </Button>
  );
}

type Acts = ReturnType<typeof useHealthRecordActions>;

function FormDialog({
  title,
  onClose,
  onSubmit,
  pending,
  error,
  children,
  submit,
}: {
  title: string;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  pending: boolean;
  error?: string;
  children: ReactNode;
  submit: string;
}) {
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg" title={title}>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {children}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              {submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddVaccination({ acts, onClose }: { acts: Acts; onClose: () => void }) {
  const [givenOn, setGivenOn] = useState(todayIst());
  const [vaccine, setVaccine] = useState<HealthVaccine>('mmr');
  const [otherName, setOtherName] = useState('');
  const [dose, setDose] = useState<HealthDose | ''>('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.vaccination.mutate(
      { givenOn, vaccine, otherName, dose: dose || null, note },
      {
        onSuccess: () => {
          toast.success('Vaccination added');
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
    <FormDialog
      title="Add a vaccination"
      onClose={onClose}
      onSubmit={submit}
      pending={acts.vaccination.isPending}
      error={errors.form}
      submit="Add vaccination"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Vaccine" error={errors.vaccine}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={vaccine}
              onChange={(e) => setVaccine(e.target.value as HealthVaccine)}
            >
              {HEALTH_VACCINES.map((v) => (
                <option key={v} value={v}>
                  {HEALTH_VACCINE_LABEL[v]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {vaccine === 'other' ? (
          <Field label="Vaccine’s name" error={errors.otherName}>
            {(p) => (
              <Input
                {...p}
                maxLength={60}
                value={otherName}
                onChange={(e) => setOtherName(e.target.value)}
              />
            )}
          </Field>
        ) : null}
        <Field label="Dose" error={errors.dose}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={dose}
              onChange={(e) => setDose(e.target.value as HealthDose | '')}
            >
              <option value="">—</option>
              {HEALTH_DOSES.map((x) => (
                <option key={x} value={x}>
                  {x === 'booster' ? 'Booster' : `Dose ${x}`}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Given on" error={errors.givenOn}>
          {(p) => (
            <Input
              {...p}
              type="date"
              max={todayIst()}
              value={givenOn}
              onChange={(e) => setGivenOn(e.target.value)}
            />
          )}
        </Field>
      </div>
      <Field
        label="Note (optional)"
        hint="Only the nurse and principal see it."
        error={errors.note}
      >
        {(p) => (
          <Input {...p} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>
    </FormDialog>
  );
}

function AddCheckup({ acts, onClose }: { acts: Acts; onClose: () => void }) {
  const [f, setF] = useState({
    checkedOn: todayIst(),
    heightCm: '',
    weightKg: '',
    visionLeft: '',
    visionRight: '',
    teeth: '',
    hearing: '',
    note: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const n = (v: string) => (v.trim() === '' ? null : Number(v));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.checkup.mutate(
      { ...f, heightCm: n(f.heightCm), weightKg: n(f.weightKg) },
      {
        onSuccess: () => {
          toast.success('Check-up added');
          onClose();
        },
        onError: (er) => {
          const fe = fieldErrors(er);
          setErrors(Object.keys(fe).length ? fe : { form: er.message });
        },
      },
    );
  };
  const text = (k: keyof typeof f, label: string, max: number, hint?: string) => (
    <Field label={label} hint={hint} error={errors[k]}>
      {(p) => (
        <Input {...p} maxLength={max} value={f[k]} onChange={(e) => set(k)(e.target.value)} />
      )}
    </Field>
  );
  return (
    <FormDialog
      title="Add a check-up"
      onClose={onClose}
      onSubmit={submit}
      pending={acts.checkup.isPending}
      error={errors.form}
      submit="Add check-up"
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Date" error={errors.checkedOn}>
          {(p) => (
            <Input
              {...p}
              type="date"
              max={todayIst()}
              value={f.checkedOn}
              onChange={(e) => set('checkedOn')(e.target.value)}
            />
          )}
        </Field>
        <Field label="Height (cm)" error={errors.heightCm}>
          {(p) => (
            <Input
              {...p}
              type="number"
              inputMode="decimal"
              step="0.1"
              value={f.heightCm}
              onChange={(e) => set('heightCm')(e.target.value)}
            />
          )}
        </Field>
        <Field label="Weight (kg)" error={errors.weightKg}>
          {(p) => (
            <Input
              {...p}
              type="number"
              inputMode="decimal"
              step="0.1"
              value={f.weightKg}
              onChange={(e) => set('weightKg')(e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {text('visionLeft', 'Eyes: left', 20, 'e.g. 6/6')}
        {text('visionRight', 'Eyes: right', 20)}
        {text('teeth', 'Teeth', 200)}
        {text('hearing', 'Hearing', 200)}
      </div>
      {text('note', 'Note (optional)', 500, 'Only the nurse and principal see it.')}
    </FormDialog>
  );
}

function RemoveEntry({
  what,
  id,
  acts,
  onClose,
}: {
  what: string;
  id: string;
  acts: Acts;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.remove.mutate(
      { id, reason },
      {
        onSuccess: () => {
          toast.success('Removed');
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
    <FormDialog
      title={`Remove ${what}?`}
      onClose={onClose}
      onSubmit={submit}
      pending={acts.remove.isPending}
      error={errors.form}
      submit="Remove"
    >
      <Field label="Why?" hint="For example: entered for the wrong child." error={errors.reason}>
        {(p) => (
          <Input
            {...p}
            autoFocus
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
    </FormDialog>
  );
}
