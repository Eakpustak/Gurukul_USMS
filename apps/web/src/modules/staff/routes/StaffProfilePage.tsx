import { DEPARTMENTS } from '../suggestions';
import { Link, useParams } from '@tanstack/react-router';
import {
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Mail,
  Pencil,
  Phone,
  Plus,
  Trash2,
  ShieldOff,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { GENDER_LABEL, STAFF_PERMISSIONS, type StaffDetail, DESIGNATIONS } from '@usms/shared';
import {
  cn,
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
  SuggestInput,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useBootstrap, useCan } from '../../../lib/bootstrap';
import { formatDate, formatIst, timeAgo } from '../../../lib/format';
import {
  useAssignableRoles,
  useGrantAccess,
  useResetAccess,
  useRevokeAccess,
  useResetTwoStep,
  useSectionOptions,
  useSetClassTeacher,
  useSetTeaching,
  useSetRoles,
  useStaff,
  useUpdateStaff,
} from '../api';

const LIST: string = '/staff';
const formatPhone = (p: string) => `${p.slice(0, 5)} ${p.slice(5)}`;

export default function StaffProfilePage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  const q = useStaff(id);
  const canManage = useCan(STAFF_PERMISSIONS.staffManage);
  const canAccess = useCan(STAFF_PERMISSIONS.accessManage);
  const update = useUpdateStaff();
  const [editing, setEditing] = useState(false);
  const [leaving, setLeaving] = useState(false);

  if (q.isLoading) return <Skeleton className="h-96 w-full" />;
  if (q.error || !q.data) {
    return (
      <ErrorState
        detail={q.error?.message ?? 'This staff member could not be loaded.'}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  }
  const s = q.data;
  const active = s.status === 'active';

  return (
    <div className="flex flex-col gap-6">
      <Link
        to={LIST}
        className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" /> Staff
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar name={s.name} className="size-14 text-lg" />
          <div className="flex flex-col gap-1">
            <h1 className="flex flex-wrap items-center gap-2 text-[2rem] font-semibold leading-tight">
              {s.name}
              {!active ? <Badge tone="warning">Left</Badge> : null}
            </h1>
            <p className="text-sm text-muted">
              <span className="font-mono text-text">{s.employeeCode}</span> · {s.designation}
              {s.department ? `, ${s.department}` : ''}
            </p>
          </div>
        </div>
        {canManage ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
            {active ? (
              <Button variant="ghost" onClick={() => setLeaving(true)}>
                <UserMinus /> Mark as left
              </Button>
            ) : (
              <Button
                variant="outline"
                loading={update.isPending}
                onClick={() =>
                  update.mutate(
                    { id: s.id, body: { status: 'active' } },
                    { onSuccess: () => toast.success(`${s.name} is back on staff`) },
                  )
                }
              >
                <UserPlus /> Rejoin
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
              <Item label="Phone">
                {s.phone ? (
                  <a href={`tel:+91${s.phone}`} className="flex items-center gap-2 hover:underline">
                    <Phone className="size-3.5 text-muted" aria-hidden /> {formatPhone(s.phone)}
                  </a>
                ) : null}
              </Item>
              <Item label="Email">
                {s.email ? (
                  <a href={`mailto:${s.email}`} className="flex items-center gap-2 hover:underline">
                    <Mail className="size-3.5 text-muted" aria-hidden /> {s.email}
                  </a>
                ) : null}
              </Item>
              <Item label="Gender">{GENDER_LABEL[s.gender]}</Item>
              <Item label="Date of birth">{s.dob ? formatDate(s.dob) : null}</Item>
              <Item label="Joined on">{formatDate(s.joinedOn)}</Item>
              <Item label="Qualification">{s.qualification}</Item>
              <Item label="Address" wide>
                {s.address}
              </Item>
            </dl>
          </Card>
          <ClassTeacherCard s={s} canManage={canManage && active} />
          <TeachingCard s={s} canManage={canManage && active} />
        </div>
        <AccessCard s={s} canAccess={canAccess} />
      </div>

      <EditDialog s={s} open={editing} onClose={() => setEditing(false)} />
      <Dialog open={leaving} onOpenChange={setLeaving}>
        <DialogContent
          title={`${s.name} is leaving?`}
          description={`They move to the "Left" list${s.login?.status === 'active' ? ', and their login is switched off right away (they are signed out everywhere)' : ''}. Their record stays.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setLeaving(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                loading={update.isPending}
                onClick={() =>
                  update.mutate(
                    { id: s.id, body: { status: 'left' } },
                    {
                      onSuccess: () => {
                        setLeaving(false);
                        toast.success(`${s.name} marked as left`);
                      },
                    },
                  )
                }
              >
                Mark as left
              </Button>
            </>
          }
        />
      </Dialog>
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

/* ------------------------------------------------------------ class teacher */

function ClassTeacherCard({ s, canManage }: { s: StaffDetail; canManage: boolean }) {
  const classes = useSectionOptions();
  const save = useSetClassTeacher();
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const year = classes.data?.year;
  const current = s.classTeacherOf.filter((c) => c.yearLabel === year?.label);
  useEffect(() => setPicked(new Set(current.map((c) => c.sectionId))), [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-border px-5 py-2">
        <h2 className="text-sm font-medium">Class teacher{year ? ` (${year.label})` : ''}</h2>
        {canManage && !editing ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil /> Change
          </Button>
        ) : null}
      </div>
      {!editing ? (
        <p className="px-5 py-4 text-sm">
          {current.length ? (
            current.map((c) => c.label).join(', ')
          ) : (
            <span className="text-muted">Not a class teacher this year.</span>
          )}
        </p>
      ) : (
        <div className="flex flex-col gap-3 p-5">
          <div className="flex max-h-64 flex-wrap gap-1.5 overflow-y-auto">
            {classes.data?.data.flatMap((c) =>
              c.sections.map((sec) => {
                const on = picked.has(sec.id);
                return (
                  <label
                    key={sec.id}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--radius-input)] border px-2.5 text-sm ${on ? 'border-brand bg-brand/10' : 'border-border hover:border-border-strong'}`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      onChange={(e) =>
                        setPicked((p) => {
                          const n = new Set(p);
                          if (e.target.checked) n.add(sec.id);
                          else n.delete(sec.id);
                          return n;
                        })
                      }
                    />
                    {on ? <Check className="size-3.5" aria-hidden /> : null}
                    {c.label}-{sec.name}
                  </label>
                );
              }),
            )}
          </div>
          <p className="text-xs text-muted">A section can have one class teacher.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={save.isPending}
              onClick={() =>
                save.mutate(
                  { id: s.id, body: { sectionIds: [...picked] } },
                  {
                    onSuccess: () => {
                      setEditing(false);
                      toast.success('Class teacher saved');
                    },
                    onError: (err) => toast.error("That didn't save", { description: err.message }),
                  },
                )
              }
            >
              Save
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- app access */

/** Takes off a colleague's authenticator app after the Super Admin confirms who they are. */
function LostPhoneDialog({
  s,
  open,
  onClose,
}: {
  s: StaffDetail;
  open: boolean;
  onClose: () => void;
}) {
  const reset = useResetTwoStep();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const close = () => {
    setPassword('');
    setCode('');
    reset.reset();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        title={`Reset two-step sign-in for ${s.firstName}?`}
        description="Do this only when you are sure it is them asking. Their authenticator app and recovery codes stop working and they are signed out everywhere. If their role needs it, they set it up again at their next sign-in."
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="lost-phone"
              loading={reset.isPending}
              disabled={!password && !code}
            >
              Reset
            </Button>
          </>
        }
      >
        <form
          id="lost-phone"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            reset.mutate(
              { id: s.id, ...(password ? { password } : {}), ...(code ? { code } : {}) },
              {
                onSuccess: () => {
                  close();
                  toast.success('Two-step sign-in reset');
                },
              },
            );
          }}
        >
          <Field label="Your password">
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <Field label="Or your own authenticator code" hint="Only if you sign in with Google.">
            {(p) => (
              <Input
                {...p}
                autoComplete="one-time-code"
                maxLength={20}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          {reset.error ? (
            <p role="alert" className="text-sm text-danger">
              {reset.error.message}
            </p>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AccessCard({ s, canAccess }: { s: StaffDetail; canAccess: boolean }) {
  const roles = useAssignableRoles(canAccess);
  const grant = useGrantAccess();
  const setRoles = useSetRoles();
  const reset = useResetAccess();
  const revoke = useRevokeAccess();
  const boot = useBootstrap();
  const [lostPhone, setLostPhone] = useState(false);
  const [email, setEmail] = useState(s.email ?? '');
  const [picked, setPicked] = useState<string[]>(s.login?.roles.map((r) => r.key) ?? ['teacher']);
  const [issued, setIssued] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const login = s.login;
  const active = s.status === 'active';

  useEffect(() => setPicked(s.login?.roles.map((r) => r.key) ?? ['teacher']), [s.login]);

  const toggle = (key: string) =>
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
  const roleList = (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-[0.929rem] font-medium">Roles</legend>
      {roles.data?.data.map((r) => (
        <label key={r.key} className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={picked.includes(r.key)}
            onChange={() => toggle(r.key)}
            className="mt-0.5 size-4 accent-[var(--brand)]"
          />
          <span>
            {r.name}
            {r.description ? (
              <span className="block text-xs text-muted">{r.description}</span>
            ) : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
  const onIssued = (r: { temporaryPassword: string }) => {
    setIssued(r.temporaryPassword);
    setError(null);
  };
  const fail = (err: Error) => setError(err.message);

  return (
    <Card>
      <LostPhoneDialog s={s} open={lostPhone} onClose={() => setLostPhone(false)} />
      <h2 className="flex items-center gap-2 border-b border-border px-5 py-3 text-sm font-medium">
        <KeyRound className="size-4 text-muted" aria-hidden /> App access
      </h2>
      <div className="flex flex-col gap-4 p-5">
        {login ? (
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Signs in as</dt>
              <dd className="truncate">{login.email}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Status</dt>
              <dd>
                {login.status === 'disabled' ? (
                  <Badge tone="danger">Switched off</Badge>
                ) : login.mustChangePassword ? (
                  <Badge tone="warning">Waiting for first sign-in</Badge>
                ) : (
                  <Badge tone="success">Active</Badge>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Two-step sign-in</dt>
              <dd className="flex items-center gap-2">
                {login.twoStep ? 'On' : 'Off'}
                {login.twoStep &&
                boot.data?.user.roles.includes('super_admin') &&
                !login.roles.some((r) => r.key === 'super_admin') ? (
                  <Button size="sm" variant="ghost" onClick={() => setLostPhone(true)}>
                    Lost phone
                  </Button>
                ) : null}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Last sign-in</dt>
              <dd title={login.lastLoginAt ? formatIst(login.lastLoginAt) : undefined}>
                {login.lastLoginAt ? timeAgo(login.lastLoginAt) : 'Never'}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-muted">
            {active
              ? 'No login yet. Give them one so they can take attendance and see their classes.'
              : 'Former staff cannot be given a login.'}
          </p>
        )}

        {issued ? (
          <div
            className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-brand/30 bg-brand/5 p-3"
            role="status"
          >
            <p className="text-sm font-medium">Temporary password, shown once</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-[var(--radius-input)] bg-surface-1 px-3 py-2 font-mono text-base tracking-wide">
                {issued}
              </code>
              <Button
                size="icon"
                variant="outline"
                aria-label="Copy password"
                onClick={() =>
                  void navigator.clipboard.writeText(issued).then(() => toast.success('Copied'))
                }
              >
                <Copy />
              </Button>
            </div>
            <p className="text-xs text-muted">
              Give it to {s.firstName} in person or by phone. They'll choose their own password at
              first sign-in. We don't keep a copy.
            </p>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
          >
            {error}
          </p>
        ) : null}

        {canAccess && active ? (
          !login ? (
            <form
              noValidate
              className="flex flex-col gap-4 border-t border-border pt-4"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                grant.mutate(
                  { id: s.id, body: { email, roles: picked } },
                  { onSuccess: onIssued, onError: fail },
                );
              }}
            >
              <Field label="Sign-in email">
                {(p) => (
                  <Input
                    {...p}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                )}
              </Field>
              {roleList}
              <Button
                type="submit"
                variant="primary"
                loading={grant.isPending}
                disabled={!email || !picked.length}
              >
                Give access
              </Button>
            </form>
          ) : (
            <div className="flex flex-col gap-4 border-t border-border pt-4">
              {roleList}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  loading={setRoles.isPending}
                  disabled={
                    !picked.length ||
                    picked.slice().sort().join() ===
                      login.roles
                        .map((r) => r.key)
                        .sort()
                        .join()
                  }
                  onClick={() =>
                    setRoles.mutate(
                      { id: s.id, roles: picked },
                      { onSuccess: () => toast.success('Roles saved'), onError: fail },
                    )
                  }
                >
                  Save roles
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={reset.isPending}
                  onClick={() => reset.mutate(s.id, { onSuccess: onIssued, onError: fail })}
                >
                  <KeyRound />{' '}
                  {login.status === 'disabled' ? 'Switch on with new password' : 'Reset password'}
                </Button>
                {login.status === 'active' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger hover:bg-danger/10 hover:text-danger"
                    loading={revoke.isPending}
                    onClick={() =>
                      revoke.mutate(s.id, {
                        onSuccess: () => {
                          setIssued(null);
                          toast.success('Login switched off', {
                            description: 'They were signed out everywhere.',
                          });
                        },
                        onError: fail,
                      })
                    }
                  >
                    <ShieldOff /> Switch off
                  </Button>
                ) : null}
              </div>
            </div>
          )
        ) : null}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------- edit */

function EditDialog({ s, open, onClose }: { s: StaffDetail; open: boolean; onClose: () => void }) {
  const save = useUpdateStaff();
  const initial = () => ({
    firstName: s.firstName,
    middleName: s.middleName ?? '',
    lastName: s.lastName ?? '',
    employeeCode: s.employeeCode,
    designation: s.designation,
    department: s.department ?? '',
    phone: s.phone ?? '',
    email: s.email ?? '',
    dob: s.dob ?? '',
    qualification: s.qualification ?? '',
    address: s.address ?? '',
    joinedOn: s.joinedOn,
  });
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setF(initial());
    setErrors({});
    setFormError(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const fields: Array<[keyof ReturnType<typeof initial>, string, string?]> = [
    ['firstName', 'First name'],
    ['middleName', 'Middle name', 'Optional'],
    ['lastName', 'Last name', 'Optional'],
    ['employeeCode', 'Employee code'],
    ['designation', 'Designation'],
    ['department', 'Department or subject', 'Optional'],
    ['phone', 'Mobile', 'Optional'],
    ['email', 'Email', 'Optional'],
    ['dob', 'Date of birth', 'Optional'],
    ['joinedOn', 'Joined on'],
    ['qualification', 'Qualification', 'e.g. M.Sc., B.Ed.'],
    ['address', 'Address', 'Optional'],
  ];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const start = initial();
    const changed = Object.fromEntries(
      Object.entries(f).filter(([k, v]) => v !== start[k as keyof typeof start]),
    );
    if (!Object.keys(changed).length) return onClose();
    save.mutate(
      { id: s.id, body: changed },
      {
        onSuccess: () => {
          toast.success('Details saved');
          onClose();
        },
        onError: (err) => {
          const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
            path?: string;
            message: string;
          }>;
          const fe = Object.fromEntries(
            list.map((x) => [String(x.path ?? '').replace(/^\/?body[./]?/, ''), x.message]),
          );
          setErrors(fe);
          setFormError(Object.keys(fe).length ? null : err.message);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent variant="sheet" className="sm:max-w-2xl" title={`Edit ${s.name}`}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {fields.map(([k, label, hint]) => (
              <div key={k} className={k === 'address' ? 'sm:col-span-3' : undefined}>
                <Field label={label} hint={hint} error={errors[k]}>
                  {(p) =>
                    k === 'designation' || k === 'department' ? (
                      <SuggestInput
                        {...p}
                        options={k === 'designation' ? DESIGNATIONS : DEPARTMENTS}
                        value={f[k]}
                        onChange={(v) => setF((x) => ({ ...x, [k]: v }))}
                      />
                    ) : (
                      <Input
                        {...p}
                        type={
                          k === 'dob' || k === 'joinedOn'
                            ? 'date'
                            : k === 'email'
                              ? 'email'
                              : 'text'
                        }
                        value={f[k]}
                        onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))}
                      />
                    )
                  }
                </Field>
              </div>
            ))}
          </div>
          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save details
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------- subjects */

type Pair = { sectionId: string; subjectId: string };

function TeachingCard({ s, canManage }: { s: StaffDetail; canManage: boolean }) {
  const classes = useSectionOptions();
  const save = useSetTeaching();
  const year = classes.data?.year;
  const current = s.teaches.filter((t) => t.yearLabel === year?.label);
  const [editing, setEditing] = useState(false);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  useEffect(() => {
    if (!editing) return;
    setPairs(current.map((t) => ({ sectionId: t.sectionId, subjectId: t.subjectId })));
    setClassId('');
    setSectionId('');
    setSubjectId('');
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = classes.data?.data ?? [];
  const cls = all.find((c) => c.id === classId);
  const labelOf = (p: Pair) => {
    const c = all.find((x) => x.sections.some((y) => y.id === p.sectionId));
    const sec = c?.sections.find((y) => y.id === p.sectionId);
    const sub = c?.subjects.find((y) => y.id === p.subjectId);
    return { place: c && sec ? `${c.label}-${sec.name}` : '—', subject: sub?.name ?? '—' };
  };
  const add = () => {
    if (!sectionId || !subjectId) return;
    if (!pairs.some((p) => p.sectionId === sectionId && p.subjectId === subjectId)) {
      setPairs([...pairs, { sectionId, subjectId }]);
    }
    setSubjectId('');
  };

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-border px-5 py-2">
        <h2 className="text-sm font-medium">Teaches{year ? ` (${year.label})` : ''}</h2>
        {canManage && !editing ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil /> Change
          </Button>
        ) : null}
      </div>
      {!editing ? (
        current.length ? (
          <ul className="flex flex-wrap gap-1.5 px-5 py-4">
            {current.map((t) => (
              <li
                key={`${t.sectionId}:${t.subjectId}`}
                className="rounded-[var(--radius-input)] border border-border px-2.5 py-1 text-sm"
              >
                {t.sectionLabel} <span className="text-muted">· {t.subjectName}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-muted">
            No subjects this year. Teachers see the students of the sections they teach.
          </p>
        )
      ) : (
        <div className="flex flex-col gap-3 p-5">
          {pairs.length ? (
            <ul className="flex flex-col divide-y divide-border rounded-[var(--radius-input)] border border-border">
              {pairs.map((p) => {
                const l = labelOf(p);
                return (
                  <li
                    key={`${p.sectionId}:${p.subjectId}`}
                    className="flex items-center gap-3 px-3 py-2 text-sm"
                  >
                    <span className="w-28 shrink-0">{l.place}</span>
                    <span className="flex-1">{l.subject}</span>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove ${l.subject} in ${l.place}`}
                      onClick={() => setPairs(pairs.filter((x) => x !== p))}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              Nothing yet. Add a class, section and subject below.
            </p>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <select
              aria-label="Class"
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                setSectionId('');
                setSubjectId('');
              }}
              className={cn(inputClass, 'h-9 w-40')}
            >
              <option value="">Class…</option>
              {all.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Section"
              value={sectionId}
              disabled={!cls}
              onChange={(e) => setSectionId(e.target.value)}
              className={cn(inputClass, 'h-9 w-24')}
            >
              <option value="">Sec…</option>
              {cls?.sections.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Subject"
              value={subjectId}
              disabled={!cls}
              onChange={(e) => setSubjectId(e.target.value)}
              className={cn(inputClass, 'h-9 w-48')}
            >
              <option value="">
                {cls && !cls.subjects.length ? 'No subjects in this class' : 'Subject…'}
              </option>
              {cls?.subjects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" disabled={!sectionId || !subjectId} onClick={add}>
              <Plus /> Add
            </Button>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={save.isPending}
              onClick={() =>
                save.mutate(
                  { id: s.id, body: { assignments: pairs } },
                  {
                    onSuccess: () => {
                      setEditing(false);
                      toast.success('Subjects saved');
                    },
                    onError: (err) => toast.error("That didn't save", { description: err.message }),
                  },
                )
              }
            >
              Save
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
