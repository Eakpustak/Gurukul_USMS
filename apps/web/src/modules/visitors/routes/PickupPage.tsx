import { useNavigate, useSearch } from '@tanstack/react-router';
import { Camera, Plus, Search, ShieldCheck, UserMinus, Users, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  VISITOR_ID_TYPES,
  VISITOR_ID_TYPE_LABEL,
  type PickupList,
  type PickupPerson,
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
import { resizePhoto, toBase64 } from '../../../lib/files';
import { formatDate } from '../../../lib/format';
import { usePickupActions, usePickupList, usePickupStudents } from '../api';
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
const RELATION: Record<string, string> = {
  father: 'Father',
  mother: 'Mother',
  guardian: 'Guardian',
  grandparent: 'Grandparent',
  other: 'Other',
};
const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

function Avatar({
  url,
  name,
  className,
}: {
  url: string | null;
  name: string;
  className?: string;
}) {
  return url ? (
    <img
      src={url}
      alt=""
      className={cn('shrink-0 rounded-lg border border-border object-cover', className)}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-lg bg-surface-2 font-semibold text-muted',
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Who may collect a child (visitors.md slice 2). */
export default function PickupPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { student?: string };
  const studentId = search.student;
  const choose = (id: string | undefined) =>
    void navigate({
      to: '/visitors/pickup' as never,
      search: (id ? { student: id } : {}) as never,
    });

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[2rem] font-semibold leading-tight">Visitors</h1>
        <p className="text-sm text-muted">
          Who may collect each child: their guardians, and anyone else the office adds.
        </p>
      </header>
      <VisitorsTabs />
      <ChildFinder onPick={choose} />
      {studentId ? (
        <ChildList studentId={studentId} onClear={() => choose(undefined)} />
      ) : (
        <Card>
          <EmptyState icon={<ShieldCheck />} title="Find a child">
            Type a name or admission number to see who may collect them before letting a child go.
          </EmptyState>
        </Card>
      )}
    </div>
  );
}

function ChildFinder({ onPick }: { onPick: (id: string) => void }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(id);
  }, [typed]);
  const found = usePickupStudents(q);
  return (
    <div className="flex flex-col gap-2">
      <Field label="Find a child">
        {(p) => (
          <div className="relative max-w-md">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <Input
              {...p}
              type="search"
              className="pl-9"
              placeholder="Name or admission no."
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        )}
      </Field>
      {q.length >= 2 && found.data ? (
        found.data.students.length ? (
          <ul className="flex max-w-md flex-col divide-y divide-border rounded-[var(--radius-card)] border border-border bg-surface">
            {found.data.students.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2"
                  onClick={() => {
                    onPick(s.id);
                    setTyped('');
                  }}
                >
                  <Avatar url={s.photoUrl} name={s.name} className="size-9 text-xs" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.name}</span>
                    <span className="block text-xs text-muted">
                      {s.classLabel ?? 'No class'} · Adm. {s.admissionNo}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No current student matches.</p>
        )
      ) : null}
    </div>
  );
}

function ChildList({ studentId, onClear }: { studentId: string; onClear: () => void }) {
  const q = usePickupList(studentId);
  const d = q.data;
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<PickupPerson | null>(null);

  if (q.isError)
    return (
      <Card>
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      </Card>
    );
  if (!d) return <Skeleton className="h-64" />;

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-center gap-4 p-4">
        <Avatar url={d.student.photoUrl} name={d.student.name} className="size-16 text-lg" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold">{d.student.name}</p>
          <p className="text-sm text-muted">
            {d.student.classLabel ?? 'No class'} · Adm. {d.student.admissionNo}
          </p>
        </div>
        <div className="flex gap-2">
          {d.canManage ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden /> Add person
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClear} aria-label="Choose another child">
            <X aria-hidden />
          </Button>
        </div>
      </Card>

      <section aria-labelledby="may-collect" className="flex flex-col gap-3">
        <h2 id="may-collect" className="flex items-center gap-2 font-semibold">
          <ShieldCheck aria-hidden className="size-4 text-success" /> May collect{' '}
          {d.student.name.split(' ')[0]}
        </h2>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {d.guardians.map((g) => (
            <li key={`${g.name}-${g.phone}`}>
              <Card className="flex h-full gap-3 p-4">
                <Avatar url={null} name={g.name} className="size-14 text-base" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {g.name}
                    <Badge>{g.isPrimary ? 'Primary guardian' : 'Guardian'}</Badge>
                  </p>
                  <p className="text-sm">{RELATION[g.relation] ?? g.relation}</p>
                  {g.phone ? (
                    <a
                      href={`tel:${g.phone}`}
                      className="text-xs tabular-nums text-muted hover:text-text"
                    >
                      {g.phone}
                    </a>
                  ) : null}
                </div>
              </Card>
            </li>
          ))}
          {d.people.map((p) => (
            <li key={p.id}>
              <PersonCard p={p} onRemove={d.canManage ? () => setRemoving(p) : undefined} />
            </li>
          ))}
        </ul>
        {d.people.length === 0 ? (
          <p className="text-sm text-muted">
            Only the guardians on the student record.
            {d.canManage ? ' Add anyone else the family allows, such as a driver or relative.' : ''}
          </p>
        ) : null}
      </section>

      {d.removed.length ? (
        <section aria-labelledby="removed" className="flex flex-col gap-3">
          <h2 id="removed" className="font-semibold text-muted">
            Removed
          </h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {d.removed.map((p) => (
              <li key={p.id}>
                <PersonCard p={p} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {adding ? <AddPerson list={d} onClose={() => setAdding(false)} /> : null}
      {removing ? (
        <RemovePerson p={removing} child={d.student.name} onClose={() => setRemoving(null)} />
      ) : null}
    </div>
  );
}

function PersonCard({ p, onRemove }: { p: PickupPerson; onRemove?: () => void }) {
  return (
    <Card className={cn('flex h-full gap-3 p-4', p.removedAt && 'opacity-70')}>
      <Avatar url={p.photoUrl} name={p.name} className="size-14 text-base" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {p.name}
          {p.removedAt ? (
            <Badge tone="warning">Removed</Badge>
          ) : (
            <Badge tone="success">Added</Badge>
          )}
        </p>
        <p className="text-sm">{p.relation}</p>
        {p.note ? <p className="text-sm text-muted">{p.note}</p> : null}
        <p className="mt-1 text-xs tabular-nums text-muted">
          <a href={`tel:${p.phone}`} className="hover:text-text">
            {p.phone}
          </a>
          {p.idType ? ` · ${VISITOR_ID_TYPE_LABEL[p.idType]} ••${p.idLast4}` : ''}
        </p>
        <p className="text-xs text-muted">
          {p.removedAt
            ? `Removed ${formatDate(p.removedAt.slice(0, 10))}${p.removedBy ? ` by ${p.removedBy}` : ''}: ${p.removeReason}`
            : `Added ${formatDate(p.addedAt.slice(0, 10))}${p.addedBy ? ` by ${p.addedBy}` : ''}`}
        </p>
        {onRemove ? (
          <Button size="sm" variant="ghost" className="mt-2" onClick={onRemove}>
            <UserMinus aria-hidden /> Remove
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

function AddPerson({ list, onClose }: { list: PickupList; onClose: () => void }) {
  const acts = usePickupActions();
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [phone, setPhone] = useState('');
  const [idType, setIdType] = useState<VisitorIdType | ''>('');
  const [idLast4, setIdLast4] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => () => (photo ? URL.revokeObjectURL(photo.url) : undefined), [photo]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const blob = await resizePhoto(file);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      setErrors((x) => ({ ...x, photo: (e as Error).message }));
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    acts.add.mutate(
      {
        studentId: list.student.id,
        name,
        relation,
        phone,
        idType: idType || null,
        idLast4: idType ? idLast4 : null,
        note: note.trim() || null,
        photo: photo ? { fileName: 'pickup.jpg', file: await toBase64(photo.blob) } : null,
      },
      {
        onSuccess: () => {
          toast.success(`${name.trim()} can now collect ${list.student.name.split(' ')[0]}`);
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
        title={`Who else may collect ${list.student.name.split(' ')[0]}?`}
        description="Guardians are already on the list. The child's parents are told in the app. Only the last 4 of an ID are kept."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errors.name}>
              {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <Field label="Relation" hint="Uncle, driver, neighbour…" error={errors.relation}>
              {(p) => (
                <Input {...p} value={relation} onChange={(e) => setRelation(e.target.value)} />
              )}
            </Field>
            <Field label="Mobile" error={errors.phone}>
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
              <Field label="ID" error={errors.idType}>
                {(p) => (
                  <select
                    {...p}
                    className={inputClass}
                    value={idType}
                    onChange={(e) => setIdType(e.target.value as VisitorIdType | '')}
                  >
                    <option value="">None</option>
                    {VISITOR_ID_TYPES.map((k) => (
                      <option key={k} value={k}>
                        {VISITOR_ID_TYPE_LABEL[k]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              {idType ? (
                <Field label="Last 4" error={errors.idLast4}>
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
              ) : null}
            </div>
          </div>
          <Field label="Note (optional)" error={errors.note}>
            {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <div className="flex items-center gap-3">
            {photo ? (
              <>
                <img
                  src={photo.url}
                  alt="Their photo"
                  className="size-16 rounded-lg border border-border object-cover"
                />
                <Button type="button" size="sm" variant="ghost" onClick={() => setPhoto(null)}>
                  <X aria-hidden /> Remove photo
                </Button>
              </>
            ) : (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted focus-within:ring-2 focus-within:ring-brand hover:text-text">
                <Camera aria-hidden className="size-4" /> Add a photo (optional)
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => void pick(e.target.files?.[0])}
                />
              </label>
            )}
            {errors.photo ? (
              <p role="alert" className="text-sm text-danger">
                {errors.photo}
              </p>
            ) : null}
          </div>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.add.isPending}>
              <Users aria-hidden /> Add to list
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemovePerson({
  p,
  child,
  onClose,
}: {
  p: PickupPerson;
  child: string;
  onClose: () => void;
}) {
  const acts = usePickupActions();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.remove.mutate(
      { id: p.id, reason },
      {
        onSuccess: () => {
          toast.success(`${p.name} removed`);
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
        className="sm:max-w-md"
        title={`Remove ${p.name}?`}
        description={`They will no longer be allowed to collect ${child.split(' ')[0]}. The parents are told, and the record stays under Removed.`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Reason" error={errors.reason}>
            {(f) => <Input {...f} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={acts.remove.isPending}>
              Remove
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
