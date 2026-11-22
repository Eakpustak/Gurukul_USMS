import { Link, useParams } from '@tanstack/react-router';
import {
  ArrowLeft,
  ArrowRightLeft,
  Mail,
  Pencil,
  Phone,
  Plus,
  Star,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  BLOOD_GROUPS,
  CATEGORIES,
  CATEGORY_LABEL,
  GENDER_LABEL,
  GENDERS,
  RELATION_LABEL,
  RELATIONS,
  STUDENT_STATUS_LABEL,
  STUDENTS_PERMISSIONS,
  type Guardian,
  type Relation,
  type StudentDetail,
} from '@usms/shared';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  ErrorState,
  Field,
  Input,
  inputClass,
  Skeleton,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { formatDate } from '../../../lib/format';
import {
  useAddGuardian,
  useClassOptions,
  useRemoveGuardian,
  useSetEnrollment,
  useStudent,
  useUpdateGuardian,
  useUpdateStudent,
} from '../api';

const LIST: string = '/students';
const profile = (id: string): string => `/students/${id}`;

type Errors = Record<string, string>;
const serverErrors = (err: unknown): Errors => {
  if (!(err instanceof ApiError)) return {};
  const list = (err.problem.errors ?? []) as Array<{ path?: string; message: string }>;
  return Object.fromEntries(
    list.map((x) => [
      String(x.path ?? '')
        .replace(/^\/?body[./]?/, '')
        .replace(/\//g, '.'),
      x.message,
    ]),
  );
};
const age = (dob: string) => {
  const d = new Date(`${dob}T00:00:00Z`);
  const now = new Date();
  let a = now.getUTCFullYear() - d.getUTCFullYear();
  if (
    now.getUTCMonth() < d.getUTCMonth() ||
    (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())
  )
    a--;
  return a;
};
const formatPhone = (p: string) => `${p.slice(0, 5)} ${p.slice(5)}`;

type Dlg =
  | { kind: 'edit' }
  | { kind: 'move' }
  | { kind: 'status' }
  | { kind: 'guardian'; guardian: Guardian | null }
  | null;

export default function StudentPage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  const q = useStudent(id);
  const canManage = useCan(STUDENTS_PERMISSIONS.studentManage);
  const [dlg, setDlg] = useState<Dlg>(null);

  if (q.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-16 w-80" />
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }
  if (q.error || !q.data) {
    return (
      <ErrorState
        title={
          q.error instanceof ApiError && q.error.status === 404 ? 'Student not found' : undefined
        }
        detail={q.error?.message ?? 'This student could not be loaded.'}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  }
  const s = q.data;
  const current = s.placements[0];

  return (
    <div className="flex flex-col gap-6">
      <Link
        to={LIST}
        className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" /> Students
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar name={s.name} className="size-14 text-lg" />
          <div className="flex flex-col gap-1">
            <h1 className="flex flex-wrap items-center gap-2 text-[26px] font-semibold">
              {s.name}
              {s.status !== 'active' ? (
                <Badge tone="warning">{STUDENT_STATUS_LABEL[s.status]}</Badge>
              ) : null}
            </h1>
            <p className="text-sm text-muted">
              Adm. no. <span className="font-mono text-text">{s.admissionNo}</span>
              {current ? (
                <>
                  {' · '}
                  {current.classLabel}-{current.sectionName}
                  {current.rollNo ? `, roll ${current.rollNo}` : ''} ({current.yearLabel})
                </>
              ) : (
                ' · not placed this year'
              )}
            </p>
          </div>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setDlg({ kind: 'edit' })}>
              <Pencil /> Edit
            </Button>
            {s.status === 'active' ? (
              <>
                <Button variant="outline" onClick={() => setDlg({ kind: 'move' })}>
                  <ArrowRightLeft /> {current ? 'Change section' : 'Place in a section'}
                </Button>
                <Button variant="ghost" onClick={() => setDlg({ kind: 'status' })}>
                  <UserMinus /> Mark as left
                </Button>
              </>
            ) : (
              <Button variant="outline" onClick={() => setDlg({ kind: 'status' })}>
                <UserPlus /> Re-admit
              </Button>
            )}
          </div>
        ) : null}
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_400px]">
        <div className="flex flex-col gap-4">
          <Card>
            <h2 className="border-b border-border px-5 py-3 text-sm font-medium">Details</h2>
            <dl className="grid gap-x-6 gap-y-4 p-5 sm:grid-cols-2">
              <Item label="Date of birth">
                {formatDate(s.dob)} <span className="text-muted">({age(s.dob)} years)</span>
              </Item>
              <Item label="Gender">{GENDER_LABEL[s.gender]}</Item>
              <Item label="Blood group">{s.bloodGroup}</Item>
              <Item label="Category">{s.category ? CATEGORY_LABEL[s.category] : null}</Item>
              <Item label="Aadhaar">{s.aadhaarLast4 ? `XXXX XXXX ${s.aadhaarLast4}` : null}</Item>
              <Item label="APAAR ID">{s.apaarId}</Item>
              <Item label="UDISE+ PEN">{s.udisePen}</Item>
              <Item label="Admitted on">{formatDate(s.admittedOn)}</Item>
              <Item label="Previous school">{s.previousSchool}</Item>
              <Item label="Address" wide>
                {s.address}
              </Item>
            </dl>
          </Card>
          <Card>
            <h2 className="border-b border-border px-5 py-3 text-sm font-medium">Class history</h2>
            {s.placements.length ? (
              <ul className="divide-y divide-border">
                {s.placements.map((p) => (
                  <li
                    key={p.enrollmentId}
                    className="flex items-center justify-between gap-3 px-5 py-3 text-sm"
                  >
                    <span className="tabular">{p.yearLabel}</span>
                    <span>
                      {p.classLabel}-{p.sectionName}
                      {p.rollNo ? <span className="text-muted">, roll {p.rollNo}</span> : null}
                    </span>
                    <Badge tone={p.status === 'active' ? 'success' : 'outline'}>{p.status}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-muted">Not placed in any class yet.</p>
            )}
          </Card>
        </div>

        <Card>
          <div className="flex items-center justify-between border-b border-border px-5 py-2">
            <h2 className="text-sm font-medium">Parents &amp; guardians</h2>
            {canManage && s.guardians.length < 4 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setDlg({ kind: 'guardian', guardian: null })}
              >
                <Plus /> Add
              </Button>
            ) : null}
          </div>
          <ul className="divide-y divide-border">
            {s.guardians.map((g) => (
              <GuardianItem
                key={g.id}
                s={s}
                g={g}
                canManage={canManage}
                onEdit={() => setDlg({ kind: 'guardian', guardian: g })}
              />
            ))}
          </ul>
        </Card>
      </div>

      <EditDialog s={s} open={dlg?.kind === 'edit'} onClose={() => setDlg(null)} />
      <MoveDialog s={s} open={dlg?.kind === 'move'} onClose={() => setDlg(null)} />
      <StatusDialog s={s} open={dlg?.kind === 'status'} onClose={() => setDlg(null)} />
      <GuardianDialog
        s={s}
        guardian={dlg?.kind === 'guardian' ? dlg.guardian : null}
        open={dlg?.kind === 'guardian'}
        onClose={() => setDlg(null)}
      />
    </div>
  );
}

function Item({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm">{children ?? <span className="text-muted">—</span>}</dd>
    </div>
  );
}

function GuardianItem({
  s,
  g,
  canManage,
  onEdit,
}: {
  s: StudentDetail;
  g: Guardian;
  canManage: boolean;
  onEdit: () => void;
}) {
  const update = useUpdateGuardian();
  const remove = useRemoveGuardian();
  return (
    <li className="flex flex-col gap-2 px-5 py-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 font-medium">
            {g.name}
            {g.isPrimary ? <Badge tone="brand">Primary</Badge> : null}
          </p>
          <p className="text-xs text-muted">
            {RELATION_LABEL[g.relation]}
            {g.occupation ? `, ${g.occupation}` : ''}
          </p>
        </div>
        {canManage ? (
          <div className="flex">
            {!g.isPrimary ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Make ${g.name} the primary contact`}
                title="Make primary contact"
                loading={update.isPending}
                onClick={() =>
                  update.mutate(
                    { id: s.id, guardianId: g.id, body: { isPrimary: true } },
                    {
                      onSuccess: () => toast.success(`${g.name} is now the primary contact`),
                      onError: (err) =>
                        toast.error("That didn't save", { description: err.message }),
                    },
                  )
                }
              >
                <Star />
              </Button>
            ) : null}
            <Button size="icon-sm" variant="ghost" aria-label={`Edit ${g.name}`} onClick={onEdit}>
              <Pencil />
            </Button>
            {s.guardians.length > 1 ? (
              <Button
                size="icon-sm"
                variant="ghost"
                className="hover:text-danger"
                aria-label={`Remove ${g.name} from ${s.name}`}
                loading={remove.isPending}
                onClick={() =>
                  remove.mutate(
                    { id: s.id, guardianId: g.id },
                    {
                      onSuccess: () => toast.success(`${g.name} removed from ${s.name}`),
                      onError: (err) =>
                        toast.error("That didn't save", { description: err.message }),
                    },
                  )
                }
              >
                <Trash2 />
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <a href={`tel:+91${g.phone}`} className="flex w-fit items-center gap-2 hover:underline">
          <Phone className="size-3.5 text-muted" aria-hidden />{' '}
          <span className="tabular">{formatPhone(g.phone)}</span>
        </a>
        {g.email ? (
          <a href={`mailto:${g.email}`} className="flex w-fit items-center gap-2 hover:underline">
            <Mail className="size-3.5 text-muted" aria-hidden /> {g.email}
          </a>
        ) : null}
      </div>
      {g.siblings.length ? (
        <p className="text-xs text-muted">
          Also parent of{' '}
          {g.siblings.map((sib, i) => (
            <span key={sib.id}>
              {i ? ', ' : ''}
              <Link to={profile(sib.id)} className="text-brand-text hover:underline">
                {sib.name}
              </Link>
            </span>
          ))}
        </p>
      ) : null}
    </li>
  );
}

/* ---------------------------------------------------------------- dialogs */

function FormError({ message }: { message: string | null }) {
  return message ? (
    <p
      role="alert"
      className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
    >
      {message}
    </p>
  ) : null;
}

function Footer({ onClose, busy, label }: { onClose: () => void; busy: boolean; label: string }) {
  return (
    <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" variant="primary" loading={busy}>
        {label}
      </Button>
    </div>
  );
}

const EDIT_TEXT: Array<[keyof StudentDetail, string, string?]> = [
  ['firstName', 'First name'],
  ['middleName', 'Middle name', 'Optional'],
  ['lastName', 'Last name', 'Optional'],
  ['admissionNo', 'Admission no.'],
  ['aadhaarLast4', 'Aadhaar, last 4 digits', 'Never the full number'],
  ['apaarId', 'APAAR ID', '12 digits'],
  ['udisePen', 'UDISE+ PEN', '11 digits'],
  ['previousSchool', 'Previous school'],
];

function EditDialog({
  s,
  open,
  onClose,
}: {
  s: StudentDetail;
  open: boolean;
  onClose: () => void;
}) {
  const save = useUpdateStudent();
  const [form, setForm] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const initial = (): Record<string, string> => ({
    firstName: s.firstName,
    middleName: s.middleName ?? '',
    lastName: s.lastName ?? '',
    admissionNo: s.admissionNo,
    gender: s.gender,
    dob: s.dob,
    bloodGroup: s.bloodGroup ?? '',
    category: s.category ?? '',
    aadhaarLast4: s.aadhaarLast4 ?? '',
    apaarId: s.apaarId ?? '',
    udisePen: s.udisePen ?? '',
    address: s.address ?? '',
    previousSchool: s.previousSchool ?? '',
    admittedOn: s.admittedOn,
  });
  useEffect(() => {
    if (!open) return;
    setForm(initial());
    setErrors({});
    setFormError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when opened
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const start = initial();
    const changed = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== start[k]));
    if (!Object.keys(changed).length) return onClose();
    save.mutate(
      { id: s.id, body: changed },
      {
        onSuccess: () => {
          toast.success('Details saved');
          onClose();
        },
        onError: (err) => {
          const fe = serverErrors(err);
          setErrors(fe);
          setFormError(Object.keys(fe).length ? null : err.message);
        },
      },
    );
  };
  const set = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent variant="sheet" className="sm:max-w-2xl" title={`Edit ${s.name}`}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {EDIT_TEXT.slice(0, 3).map(([k, label, hint]) => (
              <Field key={k} label={label} hint={hint} error={errors[k]}>
                {(p) => (
                  <Input {...p} value={form[k] ?? ''} onChange={(e) => set(k)(e.target.value)} />
                )}
              </Field>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Gender" error={errors.gender}>
              {(p) => (
                <select
                  {...p}
                  value={form.gender}
                  onChange={(e) => set('gender')(e.target.value)}
                  className={inputClass}
                >
                  {GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {GENDER_LABEL[g]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Date of birth" error={errors.dob}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={form.dob ?? ''}
                  onChange={(e) => set('dob')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Blood group" error={errors.bloodGroup}>
              {(p) => (
                <select
                  {...p}
                  value={form.bloodGroup}
                  onChange={(e) => set('bloodGroup')(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Not set</option>
                  {BLOOD_GROUPS.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Category" error={errors.category}>
              {(p) => (
                <select
                  {...p}
                  value={form.category}
                  onChange={(e) => set('category')(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Not set</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {EDIT_TEXT.slice(3).map(([k, label, hint]) => (
              <Field key={k} label={label} hint={hint} error={errors[k]}>
                {(p) => (
                  <Input {...p} value={form[k] ?? ''} onChange={(e) => set(k)(e.target.value)} />
                )}
              </Field>
            ))}
            <Field label="Admitted on" error={errors.admittedOn}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={form.admittedOn ?? ''}
                  onChange={(e) => set('admittedOn')(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label="Address" error={errors.address}>
            {(p) => (
              <Input
                {...p}
                value={form.address ?? ''}
                onChange={(e) => set('address')(e.target.value)}
              />
            )}
          </Field>
          <FormError message={formError} />
          <Footer onClose={onClose} busy={save.isPending} label="Save details" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveDialog({
  s,
  open,
  onClose,
}: {
  s: StudentDetail;
  open: boolean;
  onClose: () => void;
}) {
  const classes = useClassOptions();
  const save = useSetEnrollment();
  const current = s.placements.find((p) => p.yearId === classes.data?.year?.id);
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setClassId(current?.classId ?? '');
    setSectionId(current?.sectionId ?? '');
    setRollNo(current?.rollNo ? String(current.rollNo) : '');
    setError(null);
  }, [open, current]);
  const cls = classes.data?.data.find((c) => c.id === classId);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!sectionId) return setError('Choose a class and section.');
    save.mutate(
      { id: s.id, body: { sectionId, rollNo: rollNo ? Number(rollNo) : null } },
      {
        onSuccess: (d) => {
          const p = d.placements[0];
          toast.success(`${s.name} is now in ${p?.classLabel}-${p?.sectionName}`);
          onClose();
        },
        onError: (err) => setError(err.message),
      },
    );
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        title={current ? 'Change section' : 'Place in a section'}
        description={`For ${classes.data?.year?.label ?? 'the current year'}. The change is recorded in the audit log.`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Class">
              {(p) => (
                <select
                  {...p}
                  value={classId}
                  onChange={(e) => {
                    setClassId(e.target.value);
                    setSectionId('');
                  }}
                  className={inputClass}
                >
                  <option value="">Choose…</option>
                  {classes.data?.data.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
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
                  {cls?.sections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {sec.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Roll no." hint="Optional">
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
          <FormError message={error} />
          <Footer onClose={onClose} busy={save.isPending} label="Save" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StatusDialog({
  s,
  open,
  onClose,
}: {
  s: StudentDetail;
  open: boolean;
  onClose: () => void;
}) {
  const save = useUpdateStudent();
  const leaving = s.status === 'active';
  const [to, setTo] = useState<'left' | 'graduated'>('left');
  const go = () =>
    save.mutate(
      { id: s.id, body: { status: leaving ? to : 'active' } },
      {
        onSuccess: () => {
          toast.success(leaving ? `${s.name} marked as ${to}` : `${s.name} re-admitted`);
          onClose();
        },
        onError: (err) => toast.error("That didn't save", { description: err.message }),
      },
    );
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={leaving ? `${s.name} is leaving?` : `Re-admit ${s.name}?`}
        description={
          leaving
            ? 'They move out of the active list. Their record, guardians and history stay. You can re-admit them later.'
            : 'They return to the active list in their last section. Check their section afterwards.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant={leaving ? 'destructive' : 'primary'}
              loading={save.isPending}
              onClick={go}
            >
              {leaving ? (to === 'left' ? 'Mark as left' : 'Mark as graduated') : 'Re-admit'}
            </Button>
          </>
        }
      >
        {leaving ? (
          <div role="radiogroup" aria-label="Reason" className="flex gap-2">
            {(['left', 'graduated'] as const).map((v) => (
              <label
                key={v}
                className="flex flex-1 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-border p-3 text-sm has-[:checked]:border-border-strong has-[:checked]:bg-surface-2"
              >
                <input
                  type="radio"
                  name="reason"
                  checked={to === v}
                  onChange={() => setTo(v)}
                  className="accent-[var(--brand)]"
                />
                {v === 'left' ? 'Left the school' : 'Graduated (passed out)'}
              </label>
            ))}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function GuardianDialog({
  s,
  guardian,
  open,
  onClose,
}: {
  s: StudentDetail;
  guardian: Guardian | null;
  open: boolean;
  onClose: () => void;
}) {
  const add = useAddGuardian();
  const update = useUpdateGuardian();
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    occupation: '',
    relation: 'mother' as Relation,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setForm(
      guardian
        ? {
            name: guardian.name,
            phone: guardian.phone,
            email: guardian.email ?? '',
            occupation: guardian.occupation ?? '',
            relation: guardian.relation,
          }
        : {
            name: '',
            phone: '',
            email: '',
            occupation: '',
            relation: s.guardians.some((g) => g.relation === 'mother') ? 'father' : 'mother',
          },
    );
    setErrors({});
    setFormError(null);
  }, [open, guardian, s.guardians]);

  const fail = (err: Error) => {
    const fe = serverErrors(err);
    setErrors(fe);
    setFormError(Object.keys(fe).length ? null : err.message);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const done = () => {
      toast.success(guardian ? `${form.name} saved` : `${form.name} added`);
      onClose();
    };
    if (guardian)
      update.mutate(
        { id: s.id, guardianId: guardian.id, body: form },
        { onSuccess: done, onError: fail },
      );
    else add.mutate({ id: s.id, body: form }, { onSuccess: done, onError: fail });
  };
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        title={guardian ? `Edit ${guardian.name}` : `Add a guardian for ${s.name}`}
        description={
          guardian?.siblings.length
            ? `Changes apply to ${guardian.siblings.map((x) => x.name).join(', ')} too — they share this guardian.`
            : 'Same name and mobile as an existing guardian links them as siblings.'
        }
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" error={errors.name}>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  value={form.name}
                  onChange={(e) => set('name')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Relation">
              {(p) => (
                <select
                  {...p}
                  value={form.relation}
                  onChange={(e) => set('relation')(e.target.value)}
                  className={inputClass}
                >
                  {RELATIONS.map((r) => (
                    <option key={r} value={r}>
                      {RELATION_LABEL[r]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Mobile" error={errors.phone}>
              {(p) => (
                <Input
                  {...p}
                  type="tel"
                  inputMode="tel"
                  value={form.phone}
                  onChange={(e) => set('phone')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Email" hint="Optional" error={errors.email}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  value={form.email}
                  onChange={(e) => set('email')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Occupation" hint="Optional" error={errors.occupation}>
              {(p) => (
                <Input
                  {...p}
                  value={form.occupation}
                  onChange={(e) => set('occupation')(e.target.value)}
                />
              )}
            </Field>
          </div>
          <FormError message={formError} />
          <Footer
            onClose={onClose}
            busy={add.isPending || update.isPending}
            label={guardian ? 'Save guardian' : 'Add guardian'}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
