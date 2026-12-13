import { useNavigate, useSearch } from '@tanstack/react-router';
import { Camera, DoorOpen, LogOut, Pencil, Plus, Search, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  VISIT_PURPOSES,
  VISIT_PURPOSE_LABEL,
  VISITORS_PERMISSIONS,
  VISITOR_ID_TYPES,
  VISITOR_ID_TYPE_LABEL,
  todayIst,
  type Visit,
  type VisitPurpose,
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
import { useCan } from '../../../lib/bootstrap';
import { resizePhoto, toBase64 } from '../../../lib/files';
import { formatDate } from '../../../lib/format';
import { useVisitActions, useVisits } from '../api';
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
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });

/** The gate register (visitors.md slice 1). */
export default function VisitorsPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { checkin?: string | number };
  const today = todayIst();
  const [date, setDate] = useState(today);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(id);
  }, [typed]);
  const visits = useVisits(date, q);
  const d = visits.data;
  const canRecord = useCan(VISITORS_PERMISSIONS.record);
  const [checkingIn, setCheckingIn] = useState(false);
  const [editing, setEditing] = useState<Visit | null>(null);
  const acts = useVisitActions();
  const isToday = date === today;

  useEffect(() => {
    if (search.checkin && canRecord) {
      setCheckingIn(true);
      void navigate({ to: '/visitors' as never, search: {} as never, replace: true });
    }
  }, [search.checkin, canRecord, navigate]);

  const checkOut = (v: Visit) =>
    acts.checkOut.mutate(v.id, {
      onSuccess: () => toast.success(`#${v.number} ${v.name ?? ''} checked out`),
      onError: (e) => toast.error(e.message),
    });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Visitors</h1>
          <p className="text-sm text-muted">
            Who came in at the gate, whom they met, and when they left.
          </p>
        </div>
        {canRecord && isToday ? (
          <Button variant="primary" onClick={() => setCheckingIn(true)}>
            <Plus aria-hidden /> Check in
          </Button>
        ) : null}
      </header>
      <VisitorsTabs />

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Day">
          {(p) => (
            <Input
              {...p}
              type="date"
              className="w-44"
              max={today}
              value={date}
              onChange={(e) => setDate(e.target.value || today)}
            />
          )}
        </Field>
        <Field label="Search">
          {(p) => (
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              />
              <Input
                {...p}
                type="search"
                className="w-64 max-w-full pl-9"
                placeholder="Name, mobile or #number"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </div>
          )}
        </Field>
        {d ? (
          <p className="pb-2 text-sm text-muted" aria-live="polite">
            <span className="font-semibold tabular-nums text-text">{d.inside}</span> inside ·{' '}
            <span className="tabular-nums">{d.left}</span> left
          </p>
        ) : null}
      </div>

      {visits.isError ? (
        <Card>
          <ErrorState
            detail={visits.error.message}
            requestId={visits.error instanceof ApiError ? visits.error.requestId : undefined}
            onRetry={() => void visits.refetch()}
          />
        </Card>
      ) : !d ? (
        <Skeleton className="h-48" />
      ) : d.visits.length === 0 ? (
        <Card>
          <EmptyState icon={<DoorOpen />} title={q ? 'No visitor matches' : 'No visitors'}>
            {q
              ? 'Try part of the name, the mobile number or the visit number.'
              : isToday
                ? canRecord
                  ? 'Check each visitor in at the gate; check them out when they leave.'
                  : 'Visitors checked in at the gate today appear here.'
                : `Nobody was checked in on ${formatDate(date)}.`}
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {d.visits.map((v) => (
            <li key={v.id}>
              <Card className="flex h-full gap-3 p-4">
                {v.photoUrl ? (
                  <img
                    src={v.photoUrl}
                    alt=""
                    className="size-14 shrink-0 rounded-lg border border-border object-cover"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="grid size-14 shrink-0 place-items-center rounded-lg bg-surface-2 text-lg font-semibold text-muted"
                  >
                    {v.name ? v.name.slice(0, 1).toUpperCase() : '–'}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums text-muted">
                      #{v.number}
                    </span>
                    {v.erased ? (
                      <span className="text-muted">Details erased</span>
                    ) : (
                      <span className="truncate font-semibold">{v.name}</span>
                    )}
                    {v.people > 1 ? <Badge>{v.people} people</Badge> : null}
                    {v.outAt || v.erased ? null : <Badge tone="success">Inside</Badge>}
                  </div>
                  <p className="text-sm">
                    {VISIT_PURPOSE_LABEL[v.purpose]}
                    {v.toMeet ? ` · meets ${v.toMeet}` : ''}
                  </p>
                  {v.purposeNote ? <p className="text-sm text-muted">{v.purposeNote}</p> : null}
                  {v.erased ? (
                    <p className="mt-1 text-xs text-muted">
                      Name, mobile and ID were erased a year after the visit.
                    </p>
                  ) : (
                    <p className="mt-1 text-xs tabular-nums text-muted">
                      <a href={`tel:${v.phone}`} className="hover:text-text">
                        {v.phone}
                      </a>
                      {v.idType ? ` · ${VISITOR_ID_TYPE_LABEL[v.idType]} ••${v.idLast4}` : ''}
                    </p>
                  )}
                  <p className="text-xs tabular-nums text-muted">
                    In {time(v.inAt)}
                    {v.outAt ? ` · Out ${time(v.outAt)}` : ''}
                    {v.recordedBy ? ` · by ${v.recordedBy}` : ''}
                  </p>
                  {canRecord && !v.outAt && !v.erased ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        loading={acts.checkOut.isPending && acts.checkOut.variables === v.id}
                        onClick={() => checkOut(v)}
                      >
                        <LogOut aria-hidden /> Check out
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(v)}>
                        <Pencil aria-hidden /> Correct
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {checkingIn ? <VisitDialog onClose={() => setCheckingIn(false)} /> : null}
      {editing ? <VisitDialog visit={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function VisitDialog({ visit, onClose }: { visit?: Visit; onClose: () => void }) {
  const acts = useVisitActions();
  const [name, setName] = useState(visit?.name ?? '');
  const [phone, setPhone] = useState(visit?.phone ?? '');
  const [purpose, setPurpose] = useState<VisitPurpose>(visit?.purpose ?? 'meeting');
  const [purposeNote, setPurposeNote] = useState(visit?.purposeNote ?? '');
  const [toMeet, setToMeet] = useState(visit?.toMeet ?? '');
  const [people, setPeople] = useState(String(visit?.people ?? 1));
  const [idType, setIdType] = useState<VisitorIdType | ''>(visit?.idType ?? '');
  const [idLast4, setIdLast4] = useState(visit?.idLast4 ?? '');
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => () => (photo ? URL.revokeObjectURL(photo.url) : undefined), [photo]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const blob = await resizePhoto(file);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
      setErrors((e) => ({ ...e, photo: '' }));
    } catch (e) {
      setErrors((x) => ({ ...x, photo: (e as Error).message }));
    }
  };

  const fail = (er: Error) => {
    const fe = fieldErrors(er);
    setErrors(Object.keys(fe).length ? fe : { form: er.message });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = {
      name,
      phone,
      purpose,
      purposeNote: purposeNote.trim() || null,
      toMeet,
      people: Number(people) || 0,
      idType: idType || null,
      idLast4: idType ? idLast4 : null,
    };
    if (visit) {
      acts.update.mutate(
        { id: visit.id, ...body },
        {
          onSuccess: () => {
            toast.success(`#${visit.number} corrected`);
            onClose();
          },
          onError: fail,
        },
      );
      return;
    }
    const withPhoto = photo
      ? { ...body, photo: { fileName: 'visitor.jpg', file: await toBase64(photo.blob) } }
      : body;
    acts.checkIn.mutate(withPhoto, {
      onSuccess: (v) => {
        toast.success(`#${v.number} ${v.name ?? ''} checked in`);
        onClose();
      },
      onError: fail,
    });
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-lg"
        title={visit ? `Correct visit #${visit.number}` : 'Check in a visitor'}
        description={
          visit
            ? 'Fix the details while the visitor is still inside.'
            : 'Write the number on their badge. Only the last 4 of an ID are kept.'
        }
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errors.name}>
              {(p) => (
                <Input
                  {...p}
                  autoComplete="off"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field label="Mobile" error={errors.phone}>
              {(p) => (
                <Input
                  {...p}
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              )}
            </Field>
            <Field label="Purpose" error={errors.purpose}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value as VisitPurpose)}
                >
                  {VISIT_PURPOSES.map((k) => (
                    <option key={k} value={k}>
                      {VISIT_PURPOSE_LABEL[k]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Meets" hint="Person or office" error={errors.toMeet}>
              {(p) => <Input {...p} value={toMeet} onChange={(e) => setToMeet(e.target.value)} />}
            </Field>
          </div>
          <Field label="Note (optional)" error={errors.purposeNote}>
            {(p) => (
              <Input {...p} value={purposeNote} onChange={(e) => setPurposeNote(e.target.value)} />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Field label="People" error={errors.people}>
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={1}
                  max={50}
                  inputMode="numeric"
                  value={people}
                  onChange={(e) => setPeople(e.target.value)}
                />
              )}
            </Field>
            <Field label="ID shown" error={errors.idType}>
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
              <Field label="Last 4 of ID" error={errors.idLast4}>
                {(p) => (
                  <Input
                    {...p}
                    maxLength={4}
                    autoComplete="off"
                    className="uppercase tabular-nums"
                    value={idLast4}
                    onChange={(e) => setIdLast4(e.target.value)}
                  />
                )}
              </Field>
            ) : null}
          </div>
          {visit ? null : (
            <div className="flex items-center gap-3">
              {photo ? (
                <>
                  <img
                    src={photo.url}
                    alt="Visitor's photo"
                    className="size-16 rounded-lg border border-border object-cover"
                  />
                  <Button type="button" size="sm" variant="ghost" onClick={() => setPhoto(null)}>
                    <X aria-hidden /> Remove photo
                  </Button>
                </>
              ) : (
                <label
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted hover:text-text',
                    'focus-within:ring-2 focus-within:ring-brand',
                  )}
                >
                  <Camera aria-hidden className="size-4" /> Take a photo (optional)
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
          )}
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={acts.checkIn.isPending || acts.update.isPending}
            >
              {visit ? 'Save' : 'Check in'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
