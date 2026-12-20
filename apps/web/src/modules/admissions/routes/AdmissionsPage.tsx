import { Link } from '@tanstack/react-router';
import { Armchair, Copy, Globe, GraduationCap, Plus, Search, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, useId } from 'react';
import {
  ADMISSIONS_PERMISSIONS,
  FEES_PERMISSIONS,
  FORM_FEE_MODES,
  PAYMENT_MODE_LABEL,
  STUDENTS_PERMISSIONS,
  formatPaise,
  paiseToInput,
  parseRupees,
  todayIst,
  ADMISSION_SOURCE_LABEL,
  ADMISSION_STAGES,
  ADMISSION_STAGE_LABEL,
  GENDER_LABEL,
  RELATIONS,
  RELATION_LABEL,
  type AdmissionOptions,
  type AdmissionStage,
  type Application,
  DEFAULT_ADMISSION_CONSENT,
  type FormSettings,
  type Seats,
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
  Switch,
  cn,
  inputClass,
  toast,
  Select,
  DateInput,
  FormActions,
  Segmented,
  TableScroll,
  PageHeader,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan, useModuleEnabled } from '../../../lib/bootstrap';
import { formatDate, formatIst, timeAgo } from '../../../lib/format';
import {
  useAdmissionOptions,
  useApplicationAction,
  useApplications,
  useFormSettings,
  useSaveFormSettings,
  useSaveSeats,
  useSeats,
} from '../api';
import { openPage } from '../../../lib/documents';
import { publicUrl } from '../../../lib/address';

/**
 * Admissions register (admissions.md §4): enquiries and applications of a year by stage, with
 * counts; a new enquiry, and one application's details and moves in a sheet.
 */

type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';
const STAGE_TONE: Record<AdmissionStage, Tone> = {
  enquiry: 'neutral',
  applied: 'brand',
  test: 'brand',
  offered: 'success',
  admitted: 'success',
  waitlisted: 'warning',
  rejected: 'danger',
  withdrawn: 'neutral',
};
/** Button wording for a move to each stage. */
const MOVE_LABEL: Record<AdmissionStage, string> = {
  enquiry: 'Enquiry',
  applied: 'Mark applied',
  test: 'Test / interview',
  offered: 'Offer a seat',
  admitted: 'Admit',
  waitlisted: 'Waitlist',
  rejected: 'Reject',
  withdrawn: 'Withdrawn',
};

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const STUDENT_PROFILE = (id: string): string => `/students/${id}`;

/** Erased applications (§13 (19)) keep no names. */
const fullName = (a: { firstName: string | null; lastName: string | null }) =>
  [a.firstName, a.lastName].filter(Boolean).join(' ') || 'Details erased';

/** Next year's admissions by default: the first year after the current one, if there is one. */
const defaultYear = (o: AdmissionOptions) => {
  const i = o.years.findIndex((y) => y.isCurrent);
  return (o.years[i + 1] ?? o.years[i] ?? o.years[0])?.id ?? '';
};

export default function AdmissionsPage() {
  const opts = useAdmissionOptions();
  const canWrite = useCan(ADMISSIONS_PERMISSIONS.write);
  const [yearId, setYearId] = useState('');
  const [stage, setStage] = useState<AdmissionStage | 'all'>('all');
  const [classId, setClassId] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (opts.data && !yearId) setYearId(defaultYear(opts.data));
  }, [opts.data, yearId]);
  // Search after a short pause in typing.
  useEffect(() => {
    const h = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(h);
  }, [search]);

  const year = opts.data?.years.find((y) => y.id === yearId);
  const list = useApplications({
    yearId: yearId || undefined,
    ...(stage !== 'all' ? { stage } : {}),
    ...(classId ? { classId } : {}),
    ...(q ? { q } : {}),
  });
  const open = list.data?.data.find((a) => a.id === openId) ?? null;

  if (opts.isError)
    return <ErrorState detail={opts.error.message} onRetry={() => void opts.refetch()} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Admissions"
        actions={
          canWrite && year?.classes.length ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden /> New enquiry
            </Button>
          ) : null
        }
      >
        Enquiries and applications for a year, from the first call to an offer.
      </PageHeader>

      {!opts.data ? (
        <Skeleton className="h-64" />
      ) : !opts.data.years.length ? (
        <Card>
          <EmptyState icon={<UserPlus />} title="No academic year yet">
            Add this year in Settings → Academic years, then the coming year when you start taking
            admissions for it.
          </EmptyState>
        </Card>
      ) : (
        <>
          <OnlineFormCard years={opts.data.years} />
          {yearId ? <SeatsCard yearId={yearId} classId={classId} onPickClass={setClassId} /> : null}
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Year">
              {(p) => (
                <Select
                  {...p}
                  className="w-40"
                  value={yearId}
                  onChange={(e) => {
                    setYearId(e.target.value);
                    setClassId('');
                  }}
                >
                  {opts.data.years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                      {y.isCurrent ? ' (this year)' : ''}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Class">
              {(p) => (
                <Select
                  {...p}
                  className="w-40"
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                >
                  <option value="">All classes</option>
                  {year?.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="relative min-w-56 flex-1">
              <label className="sr-only" htmlFor="adm-search">
                Search
              </label>
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              />
              <Input
                id="adm-search"
                className="pl-9"
                placeholder="Name, A-0012 or mobile"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <Segmented
            label="Stage"
            options={(['all', ...ADMISSION_STAGES] as const).map((s) => ({
              value: s,
              label: s === 'all' ? 'All' : ADMISSION_STAGE_LABEL[s],
              count: list.data?.counts[s],
            }))}
            value={stage}
            onChange={setStage}
          />

          <Card className="overflow-hidden p-0">
            {list.isError ? (
              <ErrorState detail={list.error.message} onRetry={() => void list.refetch()} />
            ) : !list.data ? (
              <Skeleton className="m-4 h-40" />
            ) : list.data.data.length === 0 ? (
              <EmptyState icon={<UserPlus />} title="Nothing here yet">
                {year && !year.classes.length
                  ? `${year.label} has no classes yet. Set up its classes first (Classes → year rollover).`
                  : q || stage !== 'all' || classId
                    ? 'No application matches. Try another stage, class or search.'
                    : 'Record each enquiry as it comes in, from a walk-in or a phone call.'}
              </EmptyState>
            ) : (
              <TableScroll>
                <table className="table-cards w-full min-w-[720px] text-sm">
                  <thead className="border-b border-border text-left text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">No.</th>
                      <th className="px-3 py-2.5 font-medium">Child</th>
                      <th className="px-3 py-2.5 font-medium">Class</th>
                      <th className="px-3 py-2.5 font-medium">Parent</th>
                      <th className="px-3 py-2.5 font-medium">Stage</th>
                      <th className="px-4 py-2.5 font-medium">Last moved</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {list.data.data.map((a) => (
                      <tr key={a.id} className="hover:bg-surface-2/50">
                        <td className="px-4 py-2.5 font-mono text-xs">{a.number}</td>
                        <td data-label="Child" className="px-3 py-2.5">
                          <button
                            type="button"
                            className="font-medium text-brand-text underline-offset-2 hover:underline"
                            onClick={() => setOpenId(a.id)}
                          >
                            {fullName(a)}
                          </button>
                        </td>
                        <td data-label="Class" className="px-3 py-2.5">
                          {a.classLabel}
                          {a.rte ? (
                            <Badge tone="neutral" className="ml-1.5">
                              RTE
                            </Badge>
                          ) : null}
                        </td>
                        <td data-label="Parent" className="px-3 py-2.5">
                          <span className="block">{a.guardianName ?? '—'}</span>
                          <span className="tabular-nums text-xs text-muted">{a.guardianPhone}</span>
                        </td>
                        <td data-label="Stage" className="px-3 py-2.5">
                          <Badge tone={STAGE_TONE[a.stage]}>{ADMISSION_STAGE_LABEL[a.stage]}</Badge>
                        </td>
                        <td data-label="Last moved" className="px-4 py-2.5 text-muted">
                          <time dateTime={a.stageChangedAt} title={formatIst(a.stageChangedAt)}>
                            {timeAgo(a.stageChangedAt)}
                          </time>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Card>
        </>
      )}

      {year ? (
        <ApplicationForm
          open={adding}
          onClose={() => setAdding(false)}
          year={year}
          defaultClassId={classId}
        />
      ) : null}
      {open && year ? (
        <ApplicationSheet
          application={open}
          year={year}
          canWrite={canWrite}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </div>
  );
}

type Year = AdmissionOptions['years'][number];

interface Form {
  classId: string;
  firstName: string;
  lastName: string;
  dob: string;
  gender: string;
  previousSchool: string;
  guardianName: string;
  guardianRelation: string;
  guardianPhone: string;
  guardianEmail: string;
  note: string;
  source: 'walk_in' | 'phone';
  stage: 'enquiry' | 'applied';
  rte: boolean;
  rteRef: string;
  rteAllottedOn: string;
}

const formOf = (a: Application | null, classId: string): Form => ({
  classId: a?.classId ?? classId,
  firstName: a?.firstName ?? '',
  lastName: a?.lastName ?? '',
  dob: a?.dob ?? '',
  gender: a?.gender ?? '',
  previousSchool: a?.previousSchool ?? '',
  guardianName: a?.guardianName ?? '',
  guardianRelation: a?.guardianRelation ?? 'mother',
  guardianPhone: a?.guardianPhone ?? '',
  guardianEmail: a?.guardianEmail ?? '',
  note: a?.note ?? '',
  source: 'walk_in',
  stage: 'enquiry',
  rte: !!a?.rte,
  rteRef: a?.rte?.ref ?? '',
  rteAllottedOn: a?.rte?.allottedOn ?? '',
});

/** Problems from the server, by field. */
const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((x) => [String(x.path ?? '').replace(/^\/?body[./]?/, ''), x.message]),
  );

/** New enquiry, or changing an application's details. */
function ApplicationForm({
  open,
  onClose,
  year,
  defaultClassId,
  application = null,
}: {
  open: boolean;
  onClose: () => void;
  year: Year;
  defaultClassId: string;
  application?: Application | null;
}) {
  const act = useApplicationAction();
  // RTE seats only while the RTE module is on (rte.md §13 (3)).
  const rteOn = !!useSeats(year.id).data?.rteOn;
  const [f, setF] = useState<Form>(() => formOf(application, defaultClassId));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setF(formOf(application, defaultClassId));
    setErrors({});
    setFormError(null);
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (k: keyof Form) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const details = {
      classId: f.classId,
      firstName: f.firstName,
      lastName: f.lastName,
      dob: f.dob,
      gender: f.gender,
      previousSchool: f.previousSchool,
      guardianName: f.guardianName,
      guardianRelation: f.guardianRelation as Application['guardianRelation'],
      guardianPhone: f.guardianPhone,
      guardianEmail: f.guardianEmail,
      note: f.note,
      ...(rteOn
        ? {
            rte: f.rte,
            rteRef: f.rte ? f.rteRef : '',
            rteAllottedOn: f.rte ? f.rteAllottedOn : '',
          }
        : {}),
    };
    const done = {
      onSuccess: (a: Application) => {
        toast.success(application ? 'Saved' : `${a.number} recorded`, {
          description: `${fullName(a)}, ${a.classLabel}`,
        });
        onClose();
      },
      onError: (err: Error) => {
        const fe = fieldErrors(err);
        setErrors(fe);
        setFormError(Object.keys(fe).length ? null : err.message);
      },
    };
    if (!f.classId) {
      setErrors({ classId: 'Choose the class' });
      return;
    }
    if (application)
      act.mutate({ kind: 'update', id: application.id, body: details as never }, done);
    else
      act.mutate(
        {
          kind: 'create',
          body: { ...details, yearId: year.id, source: f.source, stage: f.stage } as never,
        },
        done,
      );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-xl"
        title={application ? `Change ${application.number}` : 'New enquiry'}
        description={`Admissions for ${year.label}. Only the office and the principal see these details.`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Class wanted" error={errors.classId}>
            {(p) => (
              <Select {...p} value={f.classId} onChange={set('classId')}>
                <option value="">Choose…</option>
                {year.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {rteOn ? (
            <div className="flex flex-col gap-3 rounded-[var(--radius-input)] border border-border p-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="accent-[var(--color-brand)]"
                  checked={f.rte}
                  onChange={(e) => setF((x) => ({ ...x, rte: e.target.checked }))}
                />
                RTE seat (allotted by the state)
              </label>
              {f.rte ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Allotted on" hint="Optional" error={errors.rteAllottedOn}>
                    {(p) => (
                      <DateInput
                        {...p}
                        max={todayIst()}
                        value={f.rteAllottedOn}
                        onChange={(value) => set('rteAllottedOn')({ target: { value } })}
                      />
                    )}
                  </Field>
                  <Field label="Allotment reference" hint="Optional" error={errors.rteRef}>
                    {(p) => (
                      <Input {...p} maxLength={60} value={f.rteRef} onChange={set('rteRef')} />
                    )}
                  </Field>
                </div>
              ) : (
                <p className="text-xs text-muted">
                  Tick it for a child the state allotted to your school under the RTE Act: it takes
                  one of the class’s RTE seats, and admitting puts the child on the RTE register.
                </p>
              )}
            </div>
          ) : null}
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-medium">Child</legend>
            <Field label="First name" error={errors.firstName}>
              {(p) => <Input {...p} autoFocus value={f.firstName} onChange={set('firstName')} />}
            </Field>
            <Field label="Last name" hint="Optional" error={errors.lastName}>
              {(p) => <Input {...p} value={f.lastName} onChange={set('lastName')} />}
            </Field>
            <Field label="Date of birth" hint="Optional" error={errors.dob}>
              {(p) => (
                <DateInput
                  {...p}
                  value={f.dob}
                  onChange={(value) => set('dob')({ target: { value } })}
                />
              )}
            </Field>
            <Field label="Gender" hint="Optional" error={errors.gender}>
              {(p) => (
                <Select {...p} value={f.gender} onChange={set('gender')}>
                  <option value="">—</option>
                  {Object.entries(GENDER_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="sm:col-span-2">
              <Field label="Previous school" hint="Optional" error={errors.previousSchool}>
                {(p) => <Input {...p} value={f.previousSchool} onChange={set('previousSchool')} />}
              </Field>
            </div>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-medium">Parent or guardian</legend>
            <Field label="Name" error={errors.guardianName}>
              {(p) => <Input {...p} value={f.guardianName} onChange={set('guardianName')} />}
            </Field>
            <Field label="Relation" error={errors.guardianRelation}>
              {(p) => (
                <Select {...p} value={f.guardianRelation} onChange={set('guardianRelation')}>
                  {RELATIONS.map((r) => (
                    <option key={r} value={r}>
                      {RELATION_LABEL[r]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Mobile" error={errors.guardianPhone}>
              {(p) => (
                <Input
                  {...p}
                  inputMode="tel"
                  autoComplete="off"
                  value={f.guardianPhone}
                  onChange={set('guardianPhone')}
                />
              )}
            </Field>
            <Field label="Email" hint="Optional" error={errors.guardianEmail}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  value={f.guardianEmail}
                  onChange={set('guardianEmail')}
                />
              )}
            </Field>
          </fieldset>
          {!application ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Came by">
                {(p) => (
                  <Select {...p} value={f.source} onChange={set('source')}>
                    <option value="walk_in">{ADMISSION_SOURCE_LABEL.walk_in}</option>
                    <option value="phone">{ADMISSION_SOURCE_LABEL.phone}</option>
                  </Select>
                )}
              </Field>
              <Field label="Stage">
                {(p) => (
                  <Select {...p} value={f.stage} onChange={set('stage')}>
                    <option value="enquiry">Enquiry only</option>
                    <option value="applied">Applied (form filled in)</option>
                  </Select>
                )}
              </Field>
            </div>
          ) : null}
          <Field label="Note" hint="Optional" error={errors.note}>
            {(p) => (
              <textarea
                {...p}
                rows={2}
                maxLength={500}
                className={inputClass}
                value={f.note}
                onChange={set('note')}
              />
            )}
          </Field>
          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : null}
          <FormActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={act.isPending}>
              {application ? 'Save' : 'Record enquiry'}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One application: its details, where it stands, and the moves from there. */
function ApplicationSheet({
  application: a,
  year,
  canWrite,
  onClose,
}: {
  application: Application;
  year: Year;
  canWrite: boolean;
  onClose: () => void;
}) {
  const act = useApplicationAction();
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The last offer was refused because the class's seats are taken. */
  const [full, setFull] = useState(false);
  const canSeats = useCan(ADMISSIONS_PERMISSIONS.seats);
  const canAdmit = useCan(STUDENTS_PERMISSIONS.studentManage);
  const [admitting, setAdmitting] = useState(false);
  const reopening = a.stage === 'rejected' || a.stage === 'withdrawn';
  const rows = useMemo(
    () =>
      [
        ['Class wanted', a.classLabel],
        ['Date of birth', a.dob],
        ['Gender', a.gender ? GENDER_LABEL[a.gender] : null],
        ['Previous school', a.previousSchool],
        [
          'Parent',
          a.guardianName && a.guardianRelation
            ? `${a.guardianName} (${RELATION_LABEL[a.guardianRelation]})`
            : null,
        ],
        ['Mobile', a.guardianPhone],
        ['Email', a.guardianEmail],
        ['Came by', ADMISSION_SOURCE_LABEL[a.source]],
        ['Consent', a.consent ? `Agreed ${formatIst(a.consent.at)}: “${a.consent.text}”` : null],
        ['Note', a.note],
      ].filter((r): r is [string, string] => !!r[1]),
    [a],
  );

  const move = (stage: AdmissionStage, beyondSeats = false) => {
    setError(null);
    setFull(false);
    act.mutate(
      {
        kind: 'move',
        id: a.id,
        body: { stage, note: note.trim() || null, beyondSeats } as never,
      },
      {
        onSuccess: (x) => {
          toast.success(`${x.number}: ${ADMISSION_STAGE_LABEL[x.stage]}`, {
            description: beyondSeats ? 'Offered beyond the class’s seats.' : undefined,
          });
          setNote('');
        },
        onError: (err) => {
          setFull(err instanceof ApiError && err.problem.reason === 'seats_full');
          setError(fieldErrors(err).note ?? err.message);
        },
      },
    );
  };

  return (
    <>
      <Dialog open={!editing && !admitting} onOpenChange={(o) => (o ? undefined : onClose())}>
        <DialogContent
          className="sm:max-w-lg"
          title={`${a.number} · ${fullName(a)}`}
          description={`${a.classLabel}, ${year.label}`}
        >
          <div className="flex flex-col gap-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STAGE_TONE[a.stage]}>{ADMISSION_STAGE_LABEL[a.stage]}</Badge>
              <span className="text-muted">
                since{' '}
                <time dateTime={a.stageChangedAt} title={formatIst(a.stageChangedAt)}>
                  {timeAgo(a.stageChangedAt)}
                </time>
                {a.stageChangedBy ? ` · ${a.stageChangedBy}` : ''}
              </span>
            </div>
            {a.stageNote ? (
              <p className="rounded-[var(--radius-input)] bg-surface-2 p-3">{a.stageNote}</p>
            ) : null}
            <p className="text-muted">
              <Armchair aria-hidden className="mr-1.5 inline size-4 align-[-3px]" />
              {a.seats.total === null
                ? `${a.classLabel}: no seat limit set · ${a.seats.offered} offered, ${a.seats.admitted} admitted`
                : `${a.classLabel}: ${a.seats.offered + a.seats.admitted} of ${a.seats.total} seats taken (${a.seats.offered} offered, ${a.seats.admitted} admitted)`}
              {a.seats.rte
                ? ` · RTE seats: ${a.seats.rte.taken} of ${a.seats.rte.total} taken`
                : ''}
            </p>
            {a.rte ? (
              <p>
                <Badge tone="neutral">RTE seat</Badge>
                <span className="ml-2 text-muted">
                  {[a.rte.ref, a.rte.allottedOn ? `allotted ${formatDate(a.rte.allottedOn)}` : null]
                    .filter(Boolean)
                    .join(' · ') || 'No allotment details yet'}
                </span>
              </p>
            ) : null}
            {a.studentId ? (
              <p>
                <GraduationCap aria-hidden className="mr-1.5 inline size-4 align-[-3px]" />
                Admitted as a student.{' '}
                <Link
                  to={STUDENT_PROFILE(a.studentId)}
                  className="font-medium text-brand-text underline underline-offset-2"
                >
                  Open the profile
                </Link>
              </p>
            ) : null}
            {a.erasedAt ? (
              <p className="rounded-[var(--radius-input)] bg-surface-2 p-3 text-muted">
                The child’s and parent’s details were erased on {formatIst(a.erasedAt)}, a year
                after its admission year ended. Its number, class, stage and dates are kept for the
                counts.
              </p>
            ) : null}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{k}</dt>
                  <dd className="break-words">{v}</dd>
                </div>
              ))}
            </dl>
            <FormFeeSection application={a} canWrite={canWrite} />
            {canWrite && a.stage === 'offered' && canAdmit ? (
              <section className="flex flex-col items-start gap-2 border-t border-border pt-4">
                <h3 className="font-medium">Admit</h3>
                <p className="text-muted">
                  Make the student in a section of {a.classLabel} for {year.label}, with this
                  parent. Complete the rest on the student’s profile.
                </p>
                <Button variant="primary" size="sm" onClick={() => setAdmitting(true)}>
                  <GraduationCap aria-hidden /> Admit as student
                </Button>
              </section>
            ) : null}
            {canWrite && a.stage !== 'admitted' && !a.erasedAt ? (
              <section className="flex flex-col gap-3 border-t border-border pt-4">
                <h3 className="font-medium">Move it on</h3>
                <Field
                  label={reopening ? 'Why it is reopened' : 'Note'}
                  hint={reopening ? 'Needed to reopen' : 'Optional: shown with the stage'}
                >
                  {(p) => (
                    <textarea
                      {...p}
                      rows={2}
                      maxLength={500}
                      className={inputClass}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  )}
                </Field>
                <div className="flex flex-wrap gap-2">
                  {a.moves.map((s) => (
                    <Button
                      key={s}
                      variant={s === 'rejected' || s === 'withdrawn' ? 'outline' : 'primary'}
                      size="sm"
                      loading={act.isPending && act.variables?.kind === 'move'}
                      onClick={() => move(s)}
                    >
                      {reopening && s === 'applied' ? 'Reopen' : MOVE_LABEL[s]}
                    </Button>
                  ))}
                </div>
                {error ? (
                  <div role="alert" className="flex flex-col items-start gap-2 text-danger">
                    <p>{error}</p>
                    {full && canSeats ? (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={act.isPending}
                        onClick={() => move('offered', true)}
                      >
                        Offer beyond seats
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                <div>
                  <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                    Change details
                  </Button>
                </div>
              </section>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      <ApplicationForm
        open={editing}
        onClose={() => setEditing(false)}
        year={year}
        defaultClassId={a.classId}
        application={a}
      />
      <AdmitDialog
        open={admitting}
        onClose={() => setAdmitting(false)}
        application={a}
        year={year}
      />
    </>
  );
}

const RECEIPT_PAGE = (id: string): string => `/fees/receipts/${id}`;
const OPEN_STAGES: AdmissionStage[] = ['enquiry', 'applied', 'test', 'offered', 'waitlisted'];

/**
 * The class's admission form fee (§13 (28)–(29)): paid with its receipt, or **Take form fee**
 * for whoever can collect at the fee counter. Hidden when the class has no form fee.
 */
function FormFeeSection({
  application: a,
  canWrite,
}: {
  application: Application;
  canWrite: boolean;
}) {
  const feesOn = useModuleEnabled('fees');
  const canCollect = useCan(FEES_PERMISSIONS.paymentCollect);
  const act = useApplicationAction();
  const [mode, setMode] = useState<(typeof FORM_FEE_MODES)[number]>('cash');
  const [reference, setReference] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const { amountPaise, receipt } = a.formFee;
  if (amountPaise === null && !receipt) return null;
  if (receipt)
    return (
      <p>
        <span className="font-medium">Form fee paid</span> · {formatPaise(receipt.amountPaise)},{' '}
        {PAYMENT_MODE_LABEL[receipt.mode]}, {formatIst(receipt.paidAt)} ·{' '}
        <Link
          to={RECEIPT_PAGE(receipt.paymentId)}
          className="font-medium text-brand-text underline underline-offset-2"
        >
          Receipt {receipt.receiptNo}
        </Link>
      </p>
    );
  const take = canWrite && canCollect && feesOn && !a.erasedAt && OPEN_STAGES.includes(a.stage);
  if (!take)
    return <p className="text-muted">Form fee {formatPaise(amountPaise!)}: not paid yet.</p>;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    act.mutate(
      {
        kind: 'formFee',
        id: a.id,
        body: { mode, reference: reference.trim() || null, idempotencyKey: key },
      },
      {
        onSuccess: (x) => {
          setKey(crypto.randomUUID());
          setReference('');
          const r = x.formFee.receipt;
          if (r)
            toast.success(`Receipt ${r.receiptNo} · ${formatPaise(r.amountPaise)}`, {
              description: `Form fee for ${x.number}`,
              action: {
                label: 'Print',
                onClick: () => openPage(RECEIPT_PAGE(r.paymentId)),
              },
            });
        },
        onError: (err) => setError(err.message),
      },
    );
  };
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="font-medium">Form fee {formatPaise(amountPaise!)}</h3>
      <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2">
        <Field label="Paid by">
          {(p) => (
            <Select
              {...p}
              className="w-32"
              value={mode}
              onChange={(e) => setMode(e.target.value as typeof mode)}
            >
              {FORM_FEE_MODES.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_MODE_LABEL[m]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {mode !== 'cash' ? (
          <Field label="Transaction id" hint="Optional">
            {(p) => (
              <Input
                {...p}
                className="w-44"
                maxLength={60}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            )}
          </Field>
        ) : null}
        <Button type="submit" variant="primary" size="sm" loading={act.isPending}>
          Take {formatPaise(amountPaise!)}
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <p className="text-xs text-muted">
        A receipt from the school’s fee receipt series, in your day book. Not refundable.
      </p>
    </section>
  );
}

/** Seats and where each class stands for the year; the principal sets seats and tests. */
function SeatsCard({
  yearId,
  classId,
  onPickClass,
}: {
  yearId: string;
  classId: string;
  onPickClass: (id: string) => void;
}) {
  const seats = useSeats(yearId);
  const [editing, setEditing] = useState(false);
  // On phones a card per class would push the applications far down, so they open on a tap.
  const [open, setOpen] = useState(false);
  const table = useId();
  if (seats.isError)
    return <ErrorState detail={seats.error.message} onRetry={() => void seats.refetch()} />;
  if (!seats.data) return <Skeleton className="h-28" />;
  const s = seats.data;
  if (!s.classes.length) return null;
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 px-4 pt-3 max-sm:pb-3">
        <h2 className="text-sm font-medium">Seats</h2>
        <Button
          variant="ghost"
          size="sm"
          className={cn('sm:hidden', !s.canManage && 'ml-auto')}
          aria-expanded={open}
          aria-controls={table}
          onClick={() => setOpen((v) => !v)}
        >
          {open
            ? 'Hide'
            : `Show ${s.classes.length} ${s.classes.length === 1 ? 'class' : 'classes'}`}
        </Button>
        {s.canManage ? (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Set seats, tests and fees
          </Button>
        ) : null}
      </div>
      <TableScroll id={table} className={cn(!open && 'max-sm:hidden')}>
        <table className="table-cards w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Class</th>
              <th className="px-3 py-2 font-medium">Seats taken</th>
              <th className="px-3 py-2 font-medium">Admitted</th>
              <th className="px-3 py-2 font-medium">Waitlisted</th>
              <th className="px-3 py-2 font-medium">In progress</th>
              <th className="px-3 py-2 font-medium">Test / interview</th>
              <th className="px-4 py-2 font-medium">Form fee</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {s.classes.map((c) => {
              const taken = c.offered + c.admitted;
              const over = c.seats !== null && taken > c.seats;
              const left = c.seats === null ? null : Math.max(c.seats - taken, 0);
              return (
                <tr key={c.classId} className={cn(classId === c.classId && 'bg-brand/5')}>
                  <td className="px-4 py-2">
                    <button
                      type="button"
                      aria-pressed={classId === c.classId}
                      className="font-medium text-brand-text underline-offset-2 hover:underline"
                      onClick={() => onPickClass(classId === c.classId ? '' : c.classId)}
                    >
                      {c.label}
                    </button>
                  </td>
                  <td data-label="Seats taken" className="px-3 py-2 tabular-nums">
                    {c.seats === null ? (
                      <span>
                        {taken} <span className="text-muted">· no limit</span>
                      </span>
                    ) : (
                      <span className={cn(over && 'text-warning')}>
                        {taken} of {c.seats}
                        <span className="text-muted">
                          {over ? ` · ${taken - c.seats} over` : ` · ${left} left`}
                        </span>
                      </span>
                    )}
                    {s.rteOn && c.rteSeats !== null ? (
                      <span className="block text-xs text-muted">
                        RTE {c.rteTaken} of {c.rteSeats}
                      </span>
                    ) : null}
                  </td>
                  <td data-label="Admitted" className="px-3 py-2 tabular-nums">
                    {c.admitted}
                  </td>
                  <td data-label="Waitlisted" className="px-3 py-2 tabular-nums">
                    {c.waitlisted}
                  </td>
                  <td data-label="In progress" className="px-3 py-2 tabular-nums">
                    {c.inProgress}
                  </td>
                  <td data-label="Test / interview" className="px-3 py-2 text-muted">
                    {c.test ? 'Yes' : 'No'}
                  </td>
                  <td data-label="Form fee" className="px-4 py-2 tabular-nums text-muted">
                    {c.formFeePaise === null ? 'None' : formatPaise(c.formFeePaise)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      {s.canManage ? (
        <SeatsDialog open={editing} onClose={() => setEditing(false)} seats={s} />
      ) : null}
    </Card>
  );
}

function SeatsDialog({
  open,
  onClose,
  seats,
}: {
  open: boolean;
  onClose: () => void;
  seats: Seats;
}) {
  const save = useSaveSeats();
  const initial = () =>
    Object.fromEntries(
      seats.classes.map((c) => [
        c.classId,
        {
          seats: c.seats === null ? '' : String(c.seats),
          test: c.test,
          fee: c.formFeePaise === null ? '' : paiseToInput(c.formFeePaise),
          rte: c.rteSeats === null ? '' : String(c.rteSeats),
        },
      ]),
    );
  const [rows, setRows] =
    useState<Record<string, { seats: string; test: boolean; fee: string; rte: string }>>(initial);
  const [feeErrors, setFeeErrors] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setRows(initial());
    setErrors({});
    setFeeErrors({});
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bad: Record<string, string> = {};
    const badFee: Record<string, string> = {};
    const classes = seats.classes.map((c) => {
      const raw = rows[c.classId]!.seats.trim();
      const n = raw === '' ? null : Number(raw);
      if (n !== null && (!Number.isInteger(n) || n < 0 || n > 2000))
        bad[c.classId] = 'Whole seats, 0 to 2,000';
      const feeRaw = rows[c.classId]!.fee.trim();
      const fee = feeRaw === '' ? null : parseRupees(feeRaw);
      if (feeRaw !== '' && (fee === null || fee < 100 || fee > 10_000_000))
        badFee[c.classId] = '₹1 to ₹1,00,000';
      const rteRaw = rows[c.classId]!.rte.trim();
      const rte = rteRaw === '' ? null : Number(rteRaw);
      if (rte !== null && (!Number.isInteger(rte) || rte < 0 || (n !== null && rte > n)))
        bad[c.classId] = n === null ? 'Whole RTE seats' : `RTE seats: 0 to ${n}`;
      return {
        classId: c.classId,
        seats: n,
        test: rows[c.classId]!.test,
        formFeePaise: fee,
        ...(seats.rteOn ? { rteSeats: rte } : {}),
      };
    });
    setErrors(bad);
    setFeeErrors(badFee);
    if (Object.keys(bad).length || Object.keys(badFee).length) return;
    save.mutate(
      { yearId: seats.yearId, classes },
      {
        onSuccess: () => {
          toast.success('Seats saved');
          onClose();
        },
        onError: (err) => toast.error(err.message),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className={seats.rteOn ? 'sm:max-w-2xl' : 'sm:max-w-lg'}
        title="Seats, tests and form fees"
        description={`Seats for new admissions per class (blank: no limit; offers beyond the seats need the principal), the test stage, and the admission form fee (blank: none).${seats.rteOn ? ' RTE seats are kept within the seats for children the state allots under the RTE Act (usually 25 % of the entry class).' : ''}`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <table className="table-cards w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-2 font-medium">Class</th>
                <th className="py-2 font-medium">Seats</th>
                {seats.rteOn ? <th className="py-2 font-medium">RTE seats</th> : null}
                <th className="py-2 font-medium">Test / interview</th>
                <th className="py-2 font-medium">Form fee (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {seats.classes.map((c) => {
                const r = rows[c.classId]!;
                const set = (v: Partial<typeof r>) =>
                  setRows((x) => ({ ...x, [c.classId]: { ...x[c.classId]!, ...v } }));
                return (
                  <tr key={c.classId}>
                    <td className="py-2 pr-3">{c.label}</td>
                    <td data-label="Seats" className="py-2 pr-3">
                      <Input
                        aria-label={`Seats in ${c.label}`}
                        aria-invalid={!!errors[c.classId]}
                        inputMode="numeric"
                        placeholder="No limit"
                        className="w-28"
                        value={r.seats}
                        onChange={(e) => set({ seats: e.target.value })}
                      />
                      {errors[c.classId] ? (
                        <p className="mt-1 text-xs text-danger">{errors[c.classId]}</p>
                      ) : null}
                    </td>
                    {seats.rteOn ? (
                      <td data-label="RTE seats" className="py-2 pr-3">
                        <Input
                          aria-label={`RTE seats in ${c.label}`}
                          inputMode="numeric"
                          placeholder={
                            /^\d+$/.test(r.seats.trim())
                              ? `25 %: ${Math.round(Number(r.seats) / 4)}`
                              : 'None'
                          }
                          className="w-24"
                          value={r.rte}
                          onChange={(e) => set({ rte: e.target.value })}
                        />
                      </td>
                    ) : null}
                    <td data-label="Test / interview" className="py-2 pr-3">
                      <Switch
                        aria-label={`Test or interview for ${c.label}`}
                        checked={r.test}
                        onCheckedChange={(v) => set({ test: v })}
                      />
                    </td>
                    <td data-label="Form fee (₹)" className="py-2">
                      <Input
                        aria-label={`Form fee for ${c.label}, in rupees`}
                        aria-invalid={!!feeErrors[c.classId]}
                        inputMode="decimal"
                        placeholder="None"
                        className="w-24"
                        value={r.fee}
                        onChange={(e) => set({ fee: e.target.value })}
                      />
                      {feeErrors[c.classId] ? (
                        <p className="mt-1 text-xs text-danger">{feeErrors[c.classId]}</p>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <FormActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Admit an offered application: the student is made in a section of its class (slice 3). */
function AdmitDialog({
  open,
  onClose,
  application: a,
  year,
}: {
  open: boolean;
  onClose: () => void;
  application: Application;
  year: Year;
}) {
  const act = useApplicationAction();
  const sections = year.classes.find((c) => c.id === a.classId)?.sections ?? [];
  const initial = () => ({
    sectionId: sections.length === 1 ? sections[0]!.id : '',
    rollNo: '',
    admissionNo: '',
    admittedOn: todayIst(),
    gender: a.gender ?? '',
    dob: a.dob ?? '',
  });
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setF(initial());
    setErrors({});
    setFormError(null);
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (k: keyof ReturnType<typeof initial>) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const roll = f.rollNo.trim() ? Number(f.rollNo) : null;
    if (!f.sectionId) return setErrors({ sectionId: 'Choose the section' });
    act.mutate(
      {
        kind: 'admit',
        id: a.id,
        body: {
          sectionId: f.sectionId,
          rollNo: roll,
          admissionNo: f.admissionNo.trim() || null,
          admittedOn: f.admittedOn || undefined,
          gender: f.gender,
          dob: f.dob,
        } as never,
      },
      {
        onSuccess: (x) => {
          toast.success(`${fullName(x)} admitted`, {
            description: `${x.classLabel}, ${year.label}. Complete the rest on the profile.`,
          });
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(fe);
          setFormError(Object.keys(fe).length ? null : err.message);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-lg"
        title={`Admit ${fullName(a)}`}
        description={`Makes the student in ${a.classLabel} for ${year.label}, with ${a.guardianName} as the main contact. A parent already on file with the same name and mobile is linked, so brothers and sisters stay together.`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Section" error={errors.sectionId ?? errors['enrollment.sectionId']}>
              {(p) => (
                <Select {...p} value={f.sectionId} onChange={set('sectionId')}>
                  <option value="">Choose…</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {a.classLabel}-{s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Roll no." hint="Optional" error={errors.rollNo}>
              {(p) => (
                <Input {...p} inputMode="numeric" value={f.rollNo} onChange={set('rollNo')} />
              )}
            </Field>
            <Field label="Date of birth" error={errors.dob ?? errors['student.dob']}>
              {(p) => (
                <DateInput
                  {...p}
                  value={f.dob}
                  onChange={(value) => set('dob')({ target: { value } })}
                />
              )}
            </Field>
            <Field label="Gender" error={errors.gender}>
              {(p) => (
                <Select {...p} value={f.gender} onChange={set('gender')}>
                  <option value="">Choose…</option>
                  {Object.entries(GENDER_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Admission no." hint="Blank: the next number" error={errors.admissionNo}>
              {(p) => <Input {...p} value={f.admissionNo} onChange={set('admissionNo')} />}
            </Field>
            <Field label="Admitted on" error={errors.admittedOn}>
              {(p) => (
                <DateInput
                  {...p}
                  value={f.admittedOn}
                  onChange={(value) => set('admittedOn')({ target: { value } })}
                />
              )}
            </Field>
          </div>
          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : null}
          <FormActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={act.isPending}>
              Admit as student
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The public online form: open or closed, its link, and the principal's settings (slice 4). */
function OnlineFormCard({ years }: { years: AdmissionOptions['years'] }) {
  const q = useFormSettings();
  const [editing, setEditing] = useState(false);
  if (!q.data) return null;
  const s = q.data;
  const url = publicUrl(s.path);
  const year = years.find((y) => y.id === s.yearId);
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <Globe aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" />
        <div className="min-w-0 text-sm">
          <p className="font-medium">
            Online form:{' '}
            {s.enabled && year ? (
              <span className="text-success">open for {year.label}</span>
            ) : (
              <span className="text-muted">closed</span>
            )}
          </p>
          {s.enabled ? (
            <p className="truncate text-muted">
              Parents apply at <span className="font-mono text-text">{url}</span>
            </p>
          ) : (
            <p className="text-muted">Parents can apply from their phone once it is open.</p>
          )}
        </div>
      </div>
      <div className="flex gap-2">
        {s.enabled ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void navigator.clipboard.writeText(url).then(() => toast.success('Link copied'))
            }
          >
            <Copy aria-hidden /> Copy link
          </Button>
        ) : null}
        {s.canManage ? (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Set up
          </Button>
        ) : null}
      </div>
      {s.canManage ? (
        <FormSettingsDialog
          open={editing}
          onClose={() => setEditing(false)}
          settings={s}
          years={years}
        />
      ) : null}
    </Card>
  );
}

function FormSettingsDialog({
  open,
  onClose,
  settings: s,
  years,
}: {
  open: boolean;
  onClose: () => void;
  settings: FormSettings;
  years: AdmissionOptions['years'];
}) {
  const save = useSaveFormSettings();
  const initial = () => ({
    enabled: s.enabled,
    yearId: s.yearId ?? years.find((y) => !y.isCurrent)?.id ?? years[0]?.id ?? '',
    intro: s.intro ?? '',
    consentText: s.consentText ?? '',
  });
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setF(initial());
    setErrors({});
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      {
        enabled: f.enabled,
        yearId: f.yearId || null,
        intro: f.intro.trim() || null,
        consentText: f.consentText.trim() || null,
      },
      {
        onSuccess: (x) => {
          toast.success(x.enabled ? 'Online form is open' : 'Online form is closed');
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(fe);
          if (!Object.keys(fe).length) toast.error(err.message);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-lg"
        title="Online admission form"
        description="Parents fill it in from their phone. Their mobile is checked with an SMS code, and they agree to the consent below. Applications arrive here as Applied."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium">Take applications online</span>
            <Switch
              checked={f.enabled}
              onCheckedChange={(v) => setF((x) => ({ ...x, enabled: v }))}
            />
          </label>
          <Field label="For the year" error={errors.yearId}>
            {(p) => (
              <Select
                {...p}
                value={f.yearId}
                onChange={(e) => setF((x) => ({ ...x, yearId: e.target.value }))}
              >
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                    {y.isCurrent ? ' (this year)' : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Note at the top"
            hint="Optional: last date, documents to bring, office hours"
            error={errors.intro}
          >
            {(p) => (
              <textarea
                {...p}
                rows={3}
                maxLength={1000}
                className={inputClass}
                value={f.intro}
                onChange={(e) => setF((x) => ({ ...x, intro: e.target.value }))}
              />
            )}
          </Field>
          <Field
            label="Consent parents agree to"
            hint="Leave blank for the default. {school} becomes your school’s name."
            error={errors.consentText}
          >
            {(p) => (
              <textarea
                {...p}
                rows={3}
                maxLength={1000}
                placeholder={DEFAULT_ADMISSION_CONSENT}
                className={inputClass}
                value={f.consentText}
                onChange={(e) => setF((x) => ({ ...x, consentText: e.target.value }))}
              />
            )}
          </Field>
          <FormActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
