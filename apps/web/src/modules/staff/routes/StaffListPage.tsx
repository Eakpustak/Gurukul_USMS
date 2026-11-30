import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, IdCard, KeyRound, Plus, Search, Upload, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { DESIGNATIONS, GENDER_LABEL, GENDERS, STAFF_PERMISSIONS, todayIst } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  inputClass,
  Skeleton,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { useCreateStaff, useNextEmployeeCode, useStaffList } from '../api';

const profile = (id: string): string => `/staff/${id}`;
const IMPORT: string = '/staff/import';
const PAGE_SIZE = 25;
const formatPhone = (p: string) => `${p.slice(0, 5)} ${p.slice(5)}`;

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function StaffListPage() {
  const canManage = useCan(STAFF_PERMISSIONS.staffManage);
  // Link only; the import page belongs to data-tools.
  const canImport = useCan('data-tools:import:create');
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [designation, setDesignation] = useState('');
  const [status, setStatus] = useState<'active' | 'left' | 'all'>('active');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const q = useDebounced(text.trim());
  useEffect(() => setPage(1), [q, designation, status]);

  const list = useStaffList({
    q: q || undefined,
    designation: designation || undefined,
    status,
    page,
    pageSize: PAGE_SIZE,
  });
  const d = list.data;
  const filtered = Boolean(q || designation || status !== 'active');
  const to = d ? Math.min(d.total, d.page * d.pageSize) : 0;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Staff</h1>
          <p className="text-muted">
            {d && !filtered ? `${d.total} current staff.` : 'Teachers, office and support staff.'}
          </p>
        </div>
        {canManage ? (
          <div className="flex gap-2">
            {canImport ? (
              <Button asChild variant="outline">
                <Link to={IMPORT}>
                  <Upload /> Import
                </Link>
              </Button>
            ) : null}
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus /> Add staff
            </Button>
          </div>
        ) : null}
      </header>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-border p-3 lg:flex-row lg:items-center">
          <label className="relative flex-1 lg:max-w-sm">
            <span className="sr-only">Search staff</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Name, employee code, designation or phone"
              className={cn(inputClass, 'h-9 pl-9')}
            />
          </label>
          <div className="grid grid-cols-2 gap-2 lg:flex">
            <select
              aria-label="Designation"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className={cn(inputClass, 'h-9 lg:w-44')}
            >
              <option value="">All designations</option>
              {d?.designations.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select
              aria-label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              className={cn(inputClass, 'h-9 lg:w-32')}
            >
              <option value="active">Current</option>
              <option value="left">Left</option>
              <option value="all">Everyone</option>
            </select>
          </div>
          {filtered ? (
            <Button
              size="sm"
              variant="ghost"
              className="self-start lg:self-auto"
              onClick={() => {
                setText('');
                setDesignation('');
                setStatus('active');
              }}
            >
              <X /> Clear
            </Button>
          ) : null}
        </div>

        {list.isLoading ? (
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : list.error ? (
          <ErrorState
            detail={list.error.message}
            requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
            onRetry={() => void list.refetch()}
          />
        ) : !d || d.data.length === 0 ? (
          filtered ? (
            <p className="px-4 py-12 text-center text-sm text-muted">
              No staff match these filters.
            </p>
          ) : (
            <EmptyState
              icon={<IdCard />}
              title="No staff yet"
              action={
                canManage ? (
                  <Button variant="primary" onClick={() => setAdding(true)}>
                    <Plus /> Add the first staff member
                  </Button>
                ) : undefined
              }
            >
              Add teachers and office staff, then give them a login and make them class teachers.
            </EmptyState>
          )
        ) : (
          <>
            <div className={cn('overflow-x-auto', list.isFetching && 'opacity-70')}>
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Staff</caption>
                <thead>
                  <tr className="border-b border-border text-xs text-muted">
                    <th className="h-10 px-4 font-medium">Code</th>
                    <th className="h-10 px-4 font-medium">Name</th>
                    <th className="h-10 px-4 font-medium">Designation</th>
                    <th className="hidden h-10 px-4 font-medium md:table-cell">Teaching</th>
                    <th className="hidden h-10 px-4 font-medium md:table-cell">Phone</th>
                    <th className="h-10 px-4 font-medium">
                      <span className="sr-only">Login</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.data.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => void navigate({ to: profile(s.id) })}
                      className="cursor-pointer border-b border-border/70 transition-colors last:border-0 hover:bg-surface-2"
                    >
                      <td className="h-12 px-4 font-mono text-xs text-muted">{s.employeeCode}</td>
                      <td className="px-4">
                        <Link
                          to={profile(s.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="font-medium hover:underline"
                        >
                          {s.name}
                        </Link>
                        {s.status === 'left' ? (
                          <Badge tone="outline" className="ml-2">
                            Left
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-4">
                        {s.designation}
                        {s.department ? <span className="text-muted">, {s.department}</span> : null}
                      </td>
                      <td className="hidden px-4 md:table-cell">
                        {[
                          ...s.classTeacherOf.map((c) => `${c.label} (CT)`),
                          ...s.teaches.map((t) => `${t.sectionLabel} ${t.subjectCode}`),
                        ].join(', ') || <span className="text-muted">—</span>}
                      </td>
                      <td className="hidden px-4 tabular text-muted md:table-cell">
                        {s.phone ? formatPhone(s.phone) : '—'}
                      </td>
                      <td className="px-4 text-right">
                        {s.hasLogin ? (
                          <span title="Has a login" className="inline-flex text-muted">
                            <KeyRound className="size-4" aria-label="Has a login" />
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-sm text-muted">
              <span className="tabular">
                {(d.page - 1) * d.pageSize + 1}–{to} of {d.total}
              </span>
              <div className="flex gap-1">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Next page"
                  disabled={to >= d.total}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <AddStaffDialog
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(id) => void navigate({ to: profile(id) })}
      />
    </div>
  );
}

const EMPTY = {
  firstName: '',
  lastName: '',
  gender: '',
  designation: '',
  department: '',
  phone: '',
  email: '',
  employeeCode: '',
  joinedOn: todayIst(),
};

function AddStaffDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (id: string) => void;
}) {
  const create = useCreateStaff();
  const next = useNextEmployeeCode(open);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setF(EMPTY);
    setErrors({});
    setFormError(null);
  }, [open]);
  useEffect(() => {
    if (open && next.data)
      setF((x) => (x.employeeCode ? x : { ...x, employeeCode: next.data.employeeCode }));
  }, [open, next.data]);

  const set = (k: keyof typeof EMPTY) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      { ...f, gender: f.gender as 'male' },
      {
        onSuccess: (s) => {
          toast.success(`${s.name} added`, { description: `Employee code ${s.employeeCode}.` });
          onClose();
          onAdded(s.id);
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
      <DialogContent
        variant="sheet"
        className="sm:max-w-xl"
        title="Add a staff member"
        description="You can add more details and give them a login next."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" error={errors.firstName}>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  value={f.firstName}
                  onChange={(e) => set('firstName')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Last name" hint="Optional" error={errors.lastName}>
              {(p) => (
                <Input
                  {...p}
                  value={f.lastName}
                  onChange={(e) => set('lastName')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Gender" error={errors.gender}>
              {(p) => (
                <select
                  {...p}
                  value={f.gender}
                  onChange={(e) => set('gender')(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Choose…</option>
                  {GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {GENDER_LABEL[g]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Designation" error={errors.designation}>
              {(p) => (
                <>
                  <Input
                    {...p}
                    list="designations"
                    value={f.designation}
                    placeholder="e.g. TGT"
                    onChange={(e) => set('designation')(e.target.value)}
                  />
                  <datalist id="designations">
                    {DESIGNATIONS.map((x) => (
                      <option key={x} value={x} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
            <Field
              label="Department or subject"
              hint="Optional, e.g. Mathematics"
              error={errors.department}
            >
              {(p) => (
                <Input
                  {...p}
                  value={f.department}
                  onChange={(e) => set('department')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Mobile" hint="Optional" error={errors.phone}>
              {(p) => (
                <Input
                  {...p}
                  type="tel"
                  inputMode="tel"
                  value={f.phone}
                  onChange={(e) => set('phone')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Email" hint="Needed later for a login" error={errors.email}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  value={f.email}
                  onChange={(e) => set('email')(e.target.value)}
                />
              )}
            </Field>
            <Field
              label="Employee code"
              hint="Suggested; change it to your own"
              error={errors.employeeCode}
            >
              {(p) => (
                <Input
                  {...p}
                  className="uppercase"
                  value={f.employeeCode}
                  onChange={(e) => set('employeeCode')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Joined on" error={errors.joinedOn}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.joinedOn}
                  onChange={(e) => set('joinedOn')(e.target.value)}
                />
              )}
            </Field>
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
            <Button type="submit" variant="primary" loading={create.isPending}>
              Add staff member
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
