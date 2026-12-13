import { ArrowRightLeft, Plus, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { todayIst, type TransportRider, type TransportRidersList } from '@usms/shared';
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
import { formatDate } from '../../../lib/format';
import { useRiderActions, useRiders } from '../api';
import { StudentPicker, type PickedStudent } from './StudentPicker';
import { TransportTabs } from './TransportTabs';

type Show = 'now' | 'ended';
type RouteInfo = TransportRidersList['routes'][number];

const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [String(e.path ?? '').replace(/^\/?body[./]?/, ''), e.message]),
  ) as Record<string, string>;
const seatsFull = (err: unknown) => err instanceof ApiError && err.problem.reason === 'seats_full';

const FormError = ({ text }: { text?: string }) =>
  text ? (
    <p role="alert" className="text-sm text-danger">
      {text}
    </p>
  ) : null;

/** Students on each route and stop in a year (transport.md slice 2). */
export default function RidersPage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const [routeId, setRouteId] = useState<string | undefined>();
  const [show, setShow] = useState<Show>('now');
  const q = useRiders({ yearId, routeId, show });
  const d = q.data;
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<TransportRider | null>(null);
  const [ending, setEnding] = useState<TransportRider | null>(null);
  const today = todayIst();
  const routes = d?.routes.filter((r) => r.active || r.riders > 0) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Transport</h1>
          <p className="text-sm text-muted">
            Who rides which route, from which stop, and from when.
          </p>
        </div>
        {d?.canManage && d.year ? (
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> Add rider
          </Button>
        ) : null}
      </header>
      <TransportTabs />

      {routes.length ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Route">
          <RouteChip active={!routeId} onClick={() => setRouteId(undefined)}>
            All routes
          </RouteChip>
          {routes.map((r) => (
            <RouteChip key={r.id} active={routeId === r.id} onClick={() => setRouteId(r.id)}>
              {r.name}
              <span
                className={cn(
                  'ml-1.5 tabular-nums',
                  r.seats !== null && r.riders >= r.seats ? 'text-warning' : 'text-muted',
                )}
              >
                {r.riders}
                {r.seats !== null ? ` / ${r.seats}` : ''}
              </span>
            </RouteChip>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div role="tablist" aria-label="Riders" className="flex flex-wrap gap-1.5">
          {(
            [
              ['now', 'Riding now or later'],
              ['ended', 'Ended'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={show === k}
              onClick={() => setShow(k)}
              className={cn(
                'rounded-full border px-3 py-1 text-sm transition-colors',
                show === k
                  ? 'border-brand bg-brand/10 text-text'
                  : 'border-border text-muted hover:text-text',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {d?.year ? (
          <Field label="Year">
            {(p) => (
              <select
                {...p}
                className={cn(inputClass, 'w-40')}
                value={d.year?.id}
                onChange={(e) => setYearId(e.target.value)}
              >
                {d.years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
      </div>

      <Card className="overflow-hidden p-0">
        {q.isError ? (
          <ErrorState
            detail={q.error.message}
            requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
            onRetry={() => void q.refetch()}
          />
        ) : !d ? (
          <Skeleton className="m-4 h-40" />
        ) : !d.year ? (
          <EmptyState icon={<Users />} title="No academic year yet">
            Set up the academic year in Settings first.
          </EmptyState>
        ) : d.data.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={show === 'ended' ? 'Nothing ended yet' : 'No riders yet'}
          >
            {show === 'ended'
              ? 'Students who stopped or moved route appear here.'
              : d.canManage
                ? 'Add each student who takes the school bus, with their stop.'
                : 'The transport in-charge or the office adds riders.'}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-border text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Student</th>
                  <th className="px-3 py-2.5 font-medium">Class</th>
                  <th className="px-3 py-2.5 font-medium">Route and stop</th>
                  <th className="px-3 py-2.5 font-medium">From</th>
                  <th className="px-3 py-2.5 font-medium">Until</th>
                  <th className="px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.data.map((r) => {
                  const open = r.endsOn === null || r.endsOn >= today;
                  return (
                    <tr key={r.id} className="hover:bg-surface-2/50">
                      <td className="px-4 py-2.5">
                        <span className="font-medium">{r.name}</span>
                        <span className="block text-xs text-muted">{r.admissionNo}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        {r.classLabel ?? <span className="text-muted">—</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="flex flex-wrap items-center gap-2">
                          {r.routeName} · {r.stopName}
                          {r.overSeats ? <Badge tone="warning">Over seats</Badge> : null}
                        </span>
                        <span className="block text-xs tabular-nums text-muted">
                          Pickup {r.pickupTime} · Drop {r.dropTime}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">{formatDate(r.startsOn)}</td>
                      <td className="px-3 py-2.5">
                        {r.endsOn ? (
                          <span className="tabular-nums">{formatDate(r.endsOn)}</span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                        {r.endReason ? (
                          <span className="block text-xs text-muted">{r.endReason}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {d.canManage && open ? (
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" onClick={() => setChanging(r)}>
                              <ArrowRightLeft aria-hidden /> Change
                            </Button>
                            {r.endsOn === null ? (
                              <Button variant="ghost" size="sm" onClick={() => setEnding(r)}>
                                Stop
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {d?.year ? (
        <>
          {adding ? <AddRider d={d} onClose={() => setAdding(false)} /> : null}
          {changing ? <ChangeRider d={d} r={changing} onClose={() => setChanging(null)} /> : null}
          {ending ? <EndRider r={ending} onClose={() => setEnding(null)} /> : null}
        </>
      ) : null}
    </div>
  );
}

function RouteChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-[var(--radius-input)] border px-3 py-1.5 text-sm transition-colors',
        active ? 'border-brand bg-brand/10' : 'border-border hover:bg-surface-2',
      )}
    >
      {children}
    </button>
  );
}

/** Route, then one of its stops; shows seats left. */
function RouteStop({
  routes,
  routeId,
  stopId,
  onRoute,
  onStop,
  errors,
}: {
  routes: RouteInfo[];
  routeId: string;
  stopId: string;
  onRoute: (id: string) => void;
  onStop: (id: string) => void;
  errors: Record<string, string>;
}) {
  const route = routes.find((r) => r.id === routeId);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field
        label="Route"
        error={errors.routeId}
        hint={
          route
            ? route.seats === null
              ? 'No vehicle, so no seat limit'
              : `${route.riders} of ${route.seats} seats taken today`
            : undefined
        }
      >
        {(p) => (
          <select
            {...p}
            className={inputClass}
            value={routeId}
            onChange={(e) => {
              onRoute(e.target.value);
              onStop('');
            }}
          >
            <option value="">Choose…</option>
            {routes
              .filter((r) => r.active)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        )}
      </Field>
      <Field label="Stop" error={errors.stopId}>
        {(p) => (
          <select
            {...p}
            className={inputClass}
            value={stopId}
            disabled={!route}
            onChange={(e) => onStop(e.target.value)}
          >
            <option value="">Choose…</option>
            {route?.stops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </Field>
    </div>
  );
}

/** Shown after a "seats full" reply: the principal adds beyond them with a reason. */
function OverSeats({
  canOverride,
  reason,
  setReason,
  error,
}: {
  canOverride: boolean;
  reason: string;
  setReason: (v: string) => void;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-[var(--radius-input)] border border-warning/40 bg-warning/10 p-3 text-sm">
      <p>
        Every seat on this route’s vehicle is taken.{' '}
        {canOverride
          ? 'You can still add the student. Say why; it is kept with the record.'
          : 'Choose another route, or ask the principal to add the student beyond the seats.'}
      </p>
      {canOverride ? (
        <Field label="Reason for going over the seats" error={error}>
          {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      ) : null}
    </div>
  );
}

function AddRider({ d, onClose }: { d: TransportRidersList; onClose: () => void }) {
  const acts = useRiderActions();
  const year = d.year!;
  const today = todayIst();
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [routeId, setRouteId] = useState('');
  const [stopId, setStopId] = useState('');
  const [startsOn, setStartsOn] = useState(
    today < year.startDate ? year.startDate : today > year.endDate ? year.endDate : today,
  );
  const [full, setFull] = useState(false);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => setFull(false), [routeId, startsOn]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!student) err.studentId = 'Choose the student';
    if (!routeId) err.routeId = 'Choose the route';
    if (!stopId) err.stopId = 'Choose the stop';
    if (full && reason.trim().length < 3) err.overSeatsReason = 'Say why, in a few words';
    setErrors(err);
    if (Object.keys(err).length) return;
    acts.add.mutate(
      {
        studentId: student!.id,
        routeId,
        stopId,
        startsOn,
        ...(full && reason.trim() ? { overSeatsReason: reason.trim() } : {}),
      },
      {
        onSuccess: (r) => {
          toast.success(`${r.name} rides ${r.routeName} from ${r.stopName}`);
          onClose();
        },
        onError: (er) => {
          if (seatsFull(er)) return setFull(true);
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
        title="Add rider"
        description="The month they start is charged in full when transport fees come in."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <StudentPicker value={student} onChange={setStudent} error={errors.studentId} />
          <RouteStop
            routes={d.routes}
            routeId={routeId}
            stopId={stopId}
            onRoute={setRouteId}
            onStop={setStopId}
            errors={errors}
          />
          <Field label="First day riding" error={errors.startsOn}>
            {(p) => (
              <Input
                {...p}
                type="date"
                min={year.startDate}
                max={year.endDate}
                value={startsOn}
                onChange={(e) => setStartsOn(e.target.value)}
              />
            )}
          </Field>
          {full ? (
            <OverSeats
              canOverride={d.canOverride}
              reason={reason}
              setReason={setReason}
              error={errors.overSeatsReason}
            />
          ) : null}
          <FormError text={errors.form} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={acts.add.isPending}
              disabled={full && !d.canOverride}
            >
              {full ? 'Add beyond the seats' : 'Add'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ChangeRider({
  d,
  r,
  onClose,
}: {
  d: TransportRidersList;
  r: TransportRider;
  onClose: () => void;
}) {
  const acts = useRiderActions();
  const today = todayIst();
  const [routeId, setRouteId] = useState(r.routeId);
  const [stopId, setStopId] = useState('');
  const [on, setOn] = useState(today < r.startsOn ? r.startsOn : today);
  const [full, setFull] = useState(false);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => setFull(false), [routeId, on]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!routeId) err.routeId = 'Choose the route';
    if (!stopId) err.stopId = 'Choose the stop';
    if (full && reason.trim().length < 3) err.overSeatsReason = 'Say why, in a few words';
    setErrors(err);
    if (Object.keys(err).length) return;
    acts.change.mutate(
      {
        id: r.id,
        on,
        routeId,
        stopId,
        ...(full && reason.trim() ? { overSeatsReason: reason.trim() } : {}),
      },
      {
        onSuccess: (n) => {
          toast.success(`${r.name} rides ${n.routeName} from ${n.stopName}`);
          onClose();
        },
        onError: (er) => {
          if (seatsFull(er)) return setFull(true);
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
        title={`Change ${r.name}’s route or stop`}
        description={`Now ${r.routeName} · ${r.stopName}. The old fare stays for the month of the change; the new one starts the month after.`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <RouteStop
            routes={d.routes}
            routeId={routeId}
            stopId={stopId}
            onRoute={setRouteId}
            onStop={setStopId}
            errors={errors}
          />
          <Field
            label="First day on the new route or stop"
            hint={
              on === r.startsOn ? 'Same as the first day: this corrects the record.' : undefined
            }
            error={errors.on}
          >
            {(p) => (
              <Input
                {...p}
                type="date"
                min={r.startsOn}
                max={r.endsOn ?? d.year?.endDate}
                value={on}
                onChange={(e) => setOn(e.target.value)}
              />
            )}
          </Field>
          {full ? (
            <OverSeats
              canOverride={d.canOverride}
              reason={reason}
              setReason={setReason}
              error={errors.overSeatsReason}
            />
          ) : null}
          <FormError text={errors.form} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={acts.change.isPending}
              disabled={full && !d.canOverride}
            >
              {full ? 'Change beyond the seats' : 'Change'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EndRider({ r, onClose }: { r: TransportRider; onClose: () => void }) {
  const acts = useRiderActions();
  const today = todayIst();
  const [on, setOn] = useState(today < r.startsOn ? r.startsOn : today);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    acts.end.mutate(
      { id: r.id, on, ...(reason.trim() ? { reason: reason.trim() } : {}) },
      {
        onSuccess: () => {
          toast.success(`${r.name} stops after ${formatDate(on)}`);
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
        title={`Stop ${r.name}’s transport`}
        description="The month of the last day is still charged in full. The record stays in Ended."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Last day riding" error={errors.on}>
            {(p) => (
              <Input
                {...p}
                type="date"
                min={r.startsOn}
                value={on}
                onChange={(e) => setOn(e.target.value)}
              />
            )}
          </Field>
          <Field label="Reason (optional)" error={errors.reason}>
            {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <FormError text={errors.form} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={acts.end.isPending}>
              Stop transport
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
