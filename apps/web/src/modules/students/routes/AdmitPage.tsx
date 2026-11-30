import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, Check, Link2, Plus, Trash2, UserRound } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  AdmissionSchema,
  BLOOD_GROUPS,
  CATEGORIES,
  CATEGORY_LABEL,
  GENDER_LABEL,
  GENDERS,
  RELATION_LABEL,
  RELATIONS,
  todayIst,
  type Admission,
  type Relation,
} from '@usms/shared';
import { Badge, Button, Card, cn, Field, Input, inputClass, toast } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useAdmit, useClassOptions, useGuardianLookup, useNextAdmissionNo } from '../api';

const LIST: string = '/students';
const profile = (id: string): string => `/students/${id}`;

const STEPS = ['Student', 'Parents & guardians', 'Class & admission'] as const;
/** Which part of the payload each step owns (for showing errors on the right step). */
const STEP_PATHS: Array<(path: string) => boolean> = [
  (p) => p.startsWith('student.'),
  (p) => p.startsWith('guardians'),
  (p) => p.startsWith('enrollment') || p === 'admissionNo' || p === 'admittedOn',
];

interface GuardianDraft {
  key: number;
  guardianId?: string;
  name: string;
  phone: string;
  email: string;
  occupation: string;
  relation: Relation;
  isPrimary: boolean;
}

type Errors = Record<string, string>;
let nextKey = 1;
const blankGuardian = (relation: Relation, isPrimary: boolean): GuardianDraft => ({
  key: nextKey++,
  name: '',
  phone: '',
  email: '',
  occupation: '',
  relation,
  isPrimary,
});

const issuePath = (path: PropertyKey[]) => path.map(String).join('.');

export default function AdmitPage() {
  const navigate = useNavigate();
  const classes = useClassOptions();
  const nextNo = useNextAdmissionNo(true);
  const admit = useAdmit();
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const [student, setStudent] = useState({
    firstName: '',
    middleName: '',
    lastName: '',
    gender: '',
    dob: '',
    bloodGroup: '',
    category: '',
    aadhaarLast4: '',
    apaarId: '',
    udisePen: '',
    address: '',
    previousSchool: '',
  });
  const [guardians, setGuardians] = useState<GuardianDraft[]>([blankGuardian('father', true)]);
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [admissionNo, setAdmissionNo] = useState('');
  const [admittedOn, setAdmittedOn] = useState(todayIst());

  const cls = classes.data?.data.find((c) => c.id === classId);
  // One section → pick it for them.
  useEffect(() => {
    if (cls?.sections.length === 1) setSectionId(cls.sections[0]!.id);
  }, [cls]);

  const payload = (): Admission => ({
    admissionNo,
    admittedOn,
    student: {
      ...student,
      gender: student.gender as Admission['student']['gender'],
    } as Admission['student'],
    guardians: guardians.map((g) =>
      g.guardianId
        ? { guardianId: g.guardianId, relation: g.relation, isPrimary: g.isPrimary }
        : {
            name: g.name,
            phone: g.phone,
            email: g.email,
            occupation: g.occupation,
            relation: g.relation,
            isPrimary: g.isPrimary,
          },
    ),
    enrollment: { sectionId, rollNo: rollNo.trim() ? Number(rollNo) : null },
  });

  /** Validates with the same schema the server uses; returns errors for the steps up to `upTo`. */
  const validate = (upTo: number): Errors => {
    const r = AdmissionSchema.safeParse(payload());
    if (r.success) return {};
    const out: Errors = {};
    for (const i of r.error.issues) {
      const p = issuePath(i.path);
      const owner = STEP_PATHS.findIndex((f) => f(p));
      if (owner !== -1 && owner <= upTo && !out[p]) out[p] = i.message;
    }
    return out;
  };

  const next = () => {
    const e = validate(step);
    setErrors(e);
    if (Object.keys(e).length === 0) setStep((s) => s + 1);
  };

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (step < STEPS.length - 1) return next();
    const e = validate(STEPS.length - 1);
    setErrors(e);
    if (Object.keys(e).length) {
      setStep(STEP_PATHS.findIndex((f) => Object.keys(e).some(f)));
      return;
    }
    setFormError(null);
    admit.mutate(payload(), {
      onSuccess: (s) => {
        toast.success(`${s.name} admitted`, {
          description: `Admission no. ${s.admissionNo}, ${s.placements[0]?.classLabel}-${s.placements[0]?.sectionName}.`,
        });
        void navigate({ to: profile(s.id) });
      },
      onError: (err) => {
        const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
          path?: string;
          message: string;
        }>;
        const e2: Errors = {};
        for (const x of list) {
          const p = String(x.path ?? '')
            .replace(/^\/?body[./]?/, '')
            .replace(/\//g, '.');
          if (p) e2[p] = x.message;
        }
        setErrors(e2);
        setFormError(Object.keys(e2).length ? null : err.message);
        const owner = STEP_PATHS.findIndex((f) => Object.keys(e2).some(f));
        if (owner >= 0) setStep(owner);
      },
    });
  };

  const setS = (k: keyof typeof student) => (v: string) => setStudent({ ...student, [k]: v });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link
          to={LIST}
          className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
        >
          <ArrowLeft className="size-4" /> Students
        </Link>
        <h1 className="text-[2rem] font-semibold">Admit a student</h1>
      </div>

      <ol className="grid grid-cols-3 gap-2" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              disabled={i > step}
              onClick={() => setStep(i)}
              aria-current={i === step ? 'step' : undefined}
              className={cn(
                'flex w-full flex-col items-start gap-1.5 border-t-2 pt-2 text-left text-sm transition-colors',
                i === step
                  ? 'border-brand text-text'
                  : i < step
                    ? 'border-text/60 text-text hover:border-text'
                    : 'border-border text-muted',
              )}
            >
              <span className="flex items-center gap-1.5 text-xs text-muted">
                {i < step ? <Check className="size-3.5" aria-hidden /> : null}
                Step {i + 1}
              </span>
              <span className="font-medium">{label}</span>
            </button>
          </li>
        ))}
      </ol>

      <form onSubmit={submit} noValidate>
        <Card className="flex flex-col gap-5 p-5 sm:p-6">
          {step === 0 ? (
            <StudentStep student={student} set={setS} errors={errors} />
          ) : step === 1 ? (
            <GuardiansStep guardians={guardians} setGuardians={setGuardians} errors={errors} />
          ) : (
            <div className="flex flex-col gap-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Class" error={errors['enrollment.sectionId']}>
                  {(p) => (
                    <select
                      {...p}
                      autoFocus
                      value={classId}
                      onChange={(e) => {
                        setClassId(e.target.value);
                        setSectionId('');
                      }}
                      className={inputClass}
                    >
                      <option value="">Choose…</option>
                      {classes.data?.data.map((c) => (
                        <option key={c.id} value={c.id} disabled={c.sections.length === 0}>
                          {c.label}
                          {c.sections.length === 0 ? ' (no sections)' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Section">
                  {(p) => (
                    <select
                      {...p}
                      value={sectionId}
                      disabled={!cls}
                      onChange={(e) => setSectionId(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Choose…</option>
                      {cls?.sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Roll no." hint="Optional" error={errors['enrollment.rollNo']}>
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="numeric"
                      value={rollNo}
                      onChange={(e) => setRollNo(e.target.value.replace(/\D/g, ''))}
                    />
                  )}
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Admission no."
                  hint={
                    nextNo.data
                      ? `Leave blank to use the next number, ${nextNo.data.admissionNo}. The format is set in Settings → Numbering.`
                      : 'Leave blank to use the next number.'
                  }
                  error={errors.admissionNo}
                >
                  {(p) => (
                    <Input
                      {...p}
                      value={admissionNo}
                      placeholder={nextNo.data?.admissionNo ?? 'Automatic'}
                      className="uppercase placeholder:normal-case"
                      onChange={(e) => setAdmissionNo(e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Admitted on" error={errors.admittedOn}>
                  {(p) => (
                    <Input
                      {...p}
                      type="date"
                      value={admittedOn}
                      onChange={(e) => setAdmittedOn(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <Review
                student={student}
                guardians={guardians}
                placement={
                  cls && sectionId
                    ? `${cls.label}-${cls.sections.find((s) => s.id === sectionId)?.name ?? ''}`
                    : null
                }
                year={classes.data?.year?.label}
              />
            </div>
          )}

          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-between">
            {step > 0 ? (
              <Button type="button" variant="ghost" onClick={() => setStep((s) => s - 1)}>
                Back
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" variant="primary" loading={admit.isPending}>
              {step < STEPS.length - 1 ? 'Continue' : 'Admit student'}
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------- steps */

function StudentStep({
  student,
  set,
  errors,
}: {
  student: Record<string, string>;
  set: (k: never) => (v: string) => void;
  errors: Errors;
}) {
  const f = (k: string) => set(k as never);
  const e = (k: string) => errors[`student.${k}`];
  const text = (
    k: string,
    label: string,
    opts: { hint?: string; autoFocus?: boolean; inputMode?: 'numeric' } = {},
  ) => (
    <Field label={label} hint={opts.hint} error={e(k)}>
      {(p) => (
        <Input
          {...p}
          autoFocus={opts.autoFocus}
          inputMode={opts.inputMode}
          value={student[k] ?? ''}
          onChange={(ev) => f(k)(ev.target.value)}
        />
      )}
    </Field>
  );
  const select = (k: string, label: string, options: Array<[string, string]>, hint?: string) => (
    <Field label={label} hint={hint} error={e(k)}>
      {(p) => (
        <select
          {...p}
          value={student[k] ?? ''}
          onChange={(ev) => f(k)(ev.target.value)}
          className={inputClass}
        >
          <option value="">{hint ? 'Not set' : 'Choose…'}</option>
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-3">
        {text('firstName', 'First name', { autoFocus: true })}
        {text('middleName', 'Middle name', { hint: 'Optional' })}
        {text('lastName', 'Last name', { hint: 'Optional' })}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {select(
          'gender',
          'Gender',
          GENDERS.map((g) => [g, GENDER_LABEL[g]]),
        )}
        <Field label="Date of birth" error={e('dob')}>
          {(p) => (
            <Input
              {...p}
              type="date"
              max={todayIst()}
              value={student.dob}
              onChange={(ev) => f('dob')(ev.target.value)}
            />
          )}
        </Field>
        {select(
          'bloodGroup',
          'Blood group',
          BLOOD_GROUPS.map((b) => [b, b]),
          'Optional',
        )}
      </div>
      <details className="group rounded-[var(--radius-input)] border border-border">
        <summary className="flex h-11 items-center px-3 text-sm font-medium">
          Government IDs and more <span className="ml-2 font-normal text-muted">optional</span>
        </summary>
        <div className="flex flex-col gap-4 border-t border-border p-3">
          <div className="grid gap-4 sm:grid-cols-2">
            {select(
              'category',
              'Category',
              CATEGORIES.map((c) => [c, CATEGORY_LABEL[c]]),
              'Optional',
            )}
            {text('aadhaarLast4', 'Aadhaar, last 4 digits', {
              hint: 'We never store the full Aadhaar number',
              inputMode: 'numeric',
            })}
            {text('apaarId', 'APAAR ID', { hint: '12 digits', inputMode: 'numeric' })}
            {text('udisePen', 'UDISE+ PEN', { hint: '11 digits', inputMode: 'numeric' })}
          </div>
          {text('address', 'Address')}
          {text('previousSchool', 'Previous school')}
        </div>
      </details>
    </div>
  );
}

function GuardiansStep({
  guardians,
  setGuardians,
  errors,
}: {
  guardians: GuardianDraft[];
  setGuardians: (g: GuardianDraft[]) => void;
  errors: Errors;
}) {
  const patch = (key: number, p: Partial<GuardianDraft>) =>
    setGuardians(
      guardians.map((g) =>
        g.key === key ? { ...g, ...p } : p.isPrimary ? { ...g, isPrimary: false } : g,
      ),
    );
  const remove = (key: number) => {
    const rest = guardians.filter((g) => g.key !== key);
    if (rest.length && !rest.some((g) => g.isPrimary)) rest[0] = { ...rest[0]!, isPrimary: true };
    setGuardians(rest);
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        The primary contact gets calls and messages from school. If a parent is already linked to a
        brother or sister, we'll offer to link them.
      </p>
      {errors.guardians ? <p className="text-[0.929rem] text-danger">{errors.guardians}</p> : null}
      {guardians.map((g, i) => (
        <GuardianRow
          key={g.key}
          g={g}
          index={i}
          errors={errors}
          canRemove={guardians.length > 1}
          onChange={(p) => patch(g.key, p)}
          onRemove={() => remove(g.key)}
        />
      ))}
      {guardians.length < 4 ? (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() =>
            setGuardians([
              ...guardians,
              blankGuardian(
                guardians.some((g) => g.relation === 'mother') ? 'guardian' : 'mother',
                false,
              ),
            ])
          }
        >
          <Plus /> Add another
        </Button>
      ) : null}
    </div>
  );
}

function GuardianRow({
  g,
  index,
  errors,
  canRemove,
  onChange,
  onRemove,
}: {
  g: GuardianDraft;
  index: number;
  errors: Errors;
  canRemove: boolean;
  onChange: (p: Partial<GuardianDraft>) => void;
  onRemove: () => void;
}) {
  const lookup = useGuardianLookup(g.guardianId ? '' : g.phone);
  const match = useMemo(
    () =>
      lookup.data?.data.find((m) => m.name.toLowerCase() === g.name.trim().toLowerCase()) ??
      lookup.data?.data[0],
    [lookup.data, g.name],
  );
  const e = (k: string) => errors[`guardians.${index}.${k}`];

  return (
    <fieldset className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border p-4">
      <legend className="sr-only">Guardian {index + 1}</legend>
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Relation"
          value={g.relation}
          onChange={(ev) => onChange({ relation: ev.target.value as Relation })}
          className={cn(inputClass, 'h-9 w-40')}
        >
          {RELATIONS.map((r) => (
            <option key={r} value={r}>
              {RELATION_LABEL[r]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="primary"
            checked={g.isPrimary}
            onChange={() => onChange({ isPrimary: true })}
            className="size-4 accent-[var(--brand)]"
          />
          Primary contact
        </label>
        {canRemove ? (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="ml-auto hover:text-danger"
            aria-label={`Remove guardian ${index + 1}`}
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        ) : null}
      </div>

      {g.guardianId ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] bg-surface-2 p-3 text-sm">
          <span className="flex items-center gap-2">
            <Link2 className="size-4 text-muted" aria-hidden />
            <span>
              <span className="font-medium">{g.name}</span>{' '}
              <span className="text-muted">· linked as an existing guardian</span>
            </span>
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onChange({ guardianId: undefined })}
          >
            Enter someone else
          </Button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Mobile" error={e('phone')}>
              {(p) => (
                <Input
                  {...p}
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  value={g.phone}
                  placeholder="98765 43210"
                  onChange={(ev) => onChange({ phone: ev.target.value })}
                />
              )}
            </Field>
            <Field label="Full name" error={e('name')}>
              {(p) => (
                <Input
                  {...p}
                  value={g.name}
                  onChange={(ev) => onChange({ name: ev.target.value })}
                />
              )}
            </Field>
            <Field label="Email" hint="Optional" error={e('email')}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  value={g.email}
                  onChange={(ev) => onChange({ email: ev.target.value })}
                />
              )}
            </Field>
            <Field label="Occupation" hint="Optional" error={e('occupation')}>
              {(p) => (
                <Input
                  {...p}
                  value={g.occupation}
                  onChange={(ev) => onChange({ occupation: ev.target.value })}
                />
              )}
            </Field>
          </div>
          {match ? (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] border border-brand/30 bg-brand/5 p-3 text-sm"
              role="status"
            >
              <span className="flex items-start gap-2">
                <UserRound className="mt-0.5 size-4 text-brand-text" aria-hidden />
                <span>
                  <span className="font-medium">{match.name}</span> already has this number
                  {match.students.length
                    ? `, parent of ${match.students.map((s) => `${s.name} (${s.admissionNo})`).join(', ')}`
                    : ''}
                  .
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  onChange({ guardianId: match.id, name: match.name, phone: match.phone })
                }
              >
                <Link2 /> Link as sibling
              </Button>
            </div>
          ) : null}
        </>
      )}
    </fieldset>
  );
}

function Review({
  student,
  guardians,
  placement,
  year,
}: {
  student: Record<string, string>;
  guardians: GuardianDraft[];
  placement: string | null;
  year: string | undefined;
}) {
  const row = (label: string, value: ReactNode) => (
    <div className="flex justify-between gap-4 py-2">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
  const primary = guardians.find((g) => g.isPrimary);
  return (
    <dl className="divide-y divide-border rounded-[var(--radius-input)] border border-border px-3 text-sm">
      {row(
        'Student',
        [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ') || '—',
      )}
      {row(
        'Class',
        placement ? (
          <>
            {placement} <Badge tone="outline">{year}</Badge>
          </>
        ) : (
          <span className="text-muted">Choose above</span>
        ),
      )}
      {row(
        'Primary contact',
        primary ? `${primary.name || '—'} (${RELATION_LABEL[primary.relation]})` : '—',
      )}
      {row('Guardians', guardians.length)}
    </dl>
  );
}
