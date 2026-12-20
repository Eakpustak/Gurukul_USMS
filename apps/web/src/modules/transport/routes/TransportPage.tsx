import { ArrowDown, ArrowUp, Bus, MapPin, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  FARE_BASES,
  FARE_BASIS_LABEL,
  VEHICLE_KINDS,
  VEHICLE_KIND_LABEL,
  formatPaise,
  paiseToInput,
  parseRupees,
  type FareBasis,
  type VehicleKind,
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
import { useTransport, useTransportActions } from '../api';
import { TransportTabs } from './TransportTabs';

type Overview = NonNullable<ReturnType<typeof useTransport>['data']>;
type Route = Overview['routes'][number];
type Vehicle = Overview['vehicles'][number];

const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [String(e.path ?? '').replace(/^\/?body[./]?/, ''), e.message]),
  ) as Record<string, string>;

const FormError = ({ text }: { text?: string }) =>
  text ? (
    <p role="alert" className="text-sm text-danger">
      {text}
    </p>
  ) : null;

/** Routes with stops and times, vehicles, and the school's fare rule (transport.md slice 1). */
export default function TransportPage() {
  const q = useTransport();
  const d = q.data;
  const [route, setRoute] = useState<Route | 'new' | null>(null);
  const [stopsOf, setStopsOf] = useState<Route | null>(null);
  const [vehicle, setVehicle] = useState<Vehicle | 'new' | null>(null);
  const [rule, setRule] = useState(false);
  const [fares, setFares] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Transport</h1>
          <p className="text-sm text-muted">
            Your bus and van routes with their stops and times, the vehicles that run them, and how
            the monthly fare is decided.
          </p>
        </div>
        {d?.canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setVehicle('new')}>
              <Bus aria-hidden /> Add vehicle
            </Button>
            <Button variant="primary" onClick={() => setRoute('new')}>
              <Plus aria-hidden /> Add route
            </Button>
          </div>
        ) : null}
      </header>
      <TransportTabs />

      {q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !d ? (
        <Skeleton className="h-60" />
      ) : (
        <>
          <FareCard d={d} onChange={() => setRule(true)} onFares={() => setFares(true)} />

          <section className="flex flex-col gap-3" aria-labelledby="routes-h">
            <h2 id="routes-h" className="text-lg font-semibold">
              Routes
            </h2>
            {d.routes.length === 0 ? (
              <Card>
                <EmptyState icon={<MapPin />} title="No routes yet">
                  {d.canManage
                    ? 'Add a route, then its stops in the order the bus reaches them.'
                    : 'The transport in-charge or the office adds routes.'}
                </EmptyState>
              </Card>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {d.routes.map((r) => (
                  <RouteCard
                    key={r.id}
                    r={r}
                    basis={d.settings.fareBasis}
                    canManage={d.canManage}
                    onEdit={() => setRoute(r)}
                    onStops={() => setStopsOf(r)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="vehicles-h">
            <h2 id="vehicles-h" className="text-lg font-semibold">
              Vehicles
            </h2>
            {d.vehicles.length === 0 ? (
              <Card>
                <EmptyState icon={<Bus />} title="No vehicles yet">
                  {d.canManage
                    ? 'Add each bus or van with its seats, driver and attendant.'
                    : 'The transport in-charge or the office adds vehicles.'}
                </EmptyState>
              </Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {d.vehicles.map((v) => (
                  <VehicleCard
                    key={v.id}
                    v={v}
                    canManage={d.canManage}
                    onEdit={() => setVehicle(v)}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {d && route ? (
        <RouteDialog
          route={route}
          vehicles={d.vehicles}
          onClose={() => setRoute(null)}
          onCreated={(r) => setStopsOf(r)}
        />
      ) : null}
      {stopsOf ? <StopsDialog route={stopsOf} onClose={() => setStopsOf(null)} /> : null}
      {vehicle ? <VehicleDialog vehicle={vehicle} onClose={() => setVehicle(null)} /> : null}
      {d && rule ? <RuleDialog d={d} onClose={() => setRule(false)} /> : null}
      {d && fares ? <FaresDialog d={d} onClose={() => setFares(false)} /> : null}
    </div>
  );
}

function FareCard({
  d,
  onChange,
  onFares,
}: {
  d: Overview;
  onChange: () => void;
  onFares: () => void;
}) {
  const { fareBasis, flatFarePaise } = d.settings;
  const missing =
    fareBasis === 'stop'
      ? d.routes
          .filter((r) => r.active)
          .flatMap((r) => r.stops)
          .filter((s) => s.farePaise === null).length
      : fareBasis === 'route'
        ? d.routes.filter((r) => r.active && r.farePaise === null).length
        : 0;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex items-start gap-3">
        <Wallet aria-hidden className="mt-0.5 size-5 text-muted" />
        <div>
          <p className="font-medium">
            Monthly fare: {FARE_BASIS_LABEL[fareBasis].toLowerCase()}
            {fareBasis === 'flat' && flatFarePaise !== null
              ? `, ${formatPaise(flatFarePaise)} a month`
              : ''}
          </p>
          <p className="text-sm text-muted">
            {missing
              ? `${missing} ${fareBasis === 'stop' ? 'stop' : 'route'}${missing === 1 ? '' : 's'} without a fare yet.`
              : 'Every fare is set.'}
          </p>
        </div>
      </div>
      {d.canFares ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onChange}>
            Change rule
          </Button>
          {fareBasis !== 'flat' && d.routes.length ? (
            <Button variant="soft" onClick={onFares}>
              Set fares
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

function RouteCard({
  r,
  basis,
  canManage,
  onEdit,
  onStops,
}: {
  r: Route;
  basis: FareBasis;
  canManage: boolean;
  onEdit: () => void;
  onStops: () => void;
}) {
  return (
    <Card className={cn('flex min-w-0 flex-col gap-3 p-4', !r.active && 'opacity-70')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold">
            {r.name}
            {!r.active ? <Badge tone="neutral">Off</Badge> : null}
          </h3>
          <p className="text-sm text-muted">
            {r.vehicleNumber ?? 'No vehicle yet'} · {r.stops.length} stop
            {r.stops.length === 1 ? '' : 's'} · {r.riders} riding
            {basis === 'route'
              ? ` · ${r.farePaise !== null ? `${formatPaise(r.farePaise)} a month` : 'no fare yet'}`
              : ''}
          </p>
        </div>
        {canManage ? (
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={onStops}>
              <MapPin aria-hidden /> Stops
            </Button>
            <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Change ${r.name}`}>
              <Pencil aria-hidden />
            </Button>
          </div>
        ) : null}
      </div>
      {r.stops.length ? (
        <ol className="flex flex-col divide-y divide-border text-sm">
          {r.stops.map((s, i) => (
            <li key={s.id} className="flex items-center gap-3 py-1.5">
              <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted">
                <span className="sr-only">Pickup </span>
                {s.pickupTime} · <span className="sr-only">Drop </span>
                {s.dropTime}
              </span>
              {basis === 'stop' ? (
                <span className="w-20 shrink-0 text-right tabular-nums">
                  {s.farePaise !== null ? formatPaise(s.farePaise) : '—'}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">No stops yet.</p>
      )}
    </Card>
  );
}

function VehicleCard({
  v,
  canManage,
  onEdit,
}: {
  v: Vehicle;
  canManage: boolean;
  onEdit: () => void;
}) {
  return (
    <Card className={cn('flex flex-col gap-2 p-4 text-sm', !v.active && 'opacity-70')}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {v.number}
            {!v.active ? <Badge tone="neutral">Off</Badge> : null}
          </p>
          <p className="text-muted">
            {VEHICLE_KIND_LABEL[v.kind]} · {v.seats} seats
          </p>
        </div>
        {canManage ? (
          <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Change ${v.number}`}>
            <Pencil aria-hidden />
          </Button>
        ) : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted">Driver</dt>
        <dd>
          {v.driverName ? `${v.driverName}${v.driverPhone ? ` · ${v.driverPhone}` : ''}` : '—'}
        </dd>
        <dt className="text-muted">Attendant</dt>
        <dd>
          {v.attendantName
            ? `${v.attendantName}${v.attendantPhone ? ` · ${v.attendantPhone}` : ''}`
            : '—'}
        </dd>
        <dt className="text-muted">Runs</dt>
        <dd>{v.routes.length ? v.routes.join(', ') : '—'}</dd>
      </dl>
    </Card>
  );
}

function RouteDialog({
  route,
  vehicles,
  onClose,
  onCreated,
}: {
  route: Route | 'new';
  vehicles: Vehicle[];
  onClose: () => void;
  onCreated: (r: Route) => void;
}) {
  const acts = useTransportActions();
  const isNew = route === 'new';
  const [name, setName] = useState(isNew ? '' : route.name);
  const [vehicleId, setVehicleId] = useState(isNew ? '' : (route.vehicleId ?? ''));
  const [note, setNote] = useState(isNew ? '' : (route.note ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const choices = vehicles.filter((v) => v.active || (!isNew && v.id === route.vehicleId));

  const fail = (err: Error) => {
    const fe = fieldErrors(err);
    setErrors(Object.keys(fe).length ? fe : { form: err.message });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = { name: name.trim(), vehicleId: vehicleId || null, note: note.trim() || null };
    if (isNew)
      acts.createRoute.mutate(body, {
        onSuccess: (r) => {
          toast.success(`${r.name} added. Now add its stops.`);
          onClose();
          onCreated(r as Route);
        },
        onError: fail,
      });
    else
      acts.updateRoute.mutate(
        { id: route.id, ...body },
        {
          onSuccess: () => {
            toast.success('Route saved');
            onClose();
          },
          onError: fail,
        },
      );
  };
  const toggle = () => {
    if (isNew) return;
    acts.updateRoute.mutate(
      { id: route.id, active: !route.active },
      {
        onSuccess: () => {
          toast.success(route.active ? `${route.name} switched off` : `${route.name} switched on`);
          onClose();
        },
        onError: (err) => toast.error(err.message),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-md"
        title={isNew ? 'Add route' : `Change ${route.name}`}
        description="A route is the way one vehicle goes each morning and afternoon."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" error={errors.name}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={60}
                placeholder="e.g. Route 3 – Station side"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Vehicle" hint="Optional" error={errors.vehicleId}>
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
              >
                <option value="">Not chosen yet</option>
                {choices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.number} ({VEHICLE_KIND_LABEL[v.kind].toLowerCase()}, {v.seats} seats)
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Note" hint="Optional" error={errors.note}>
            {(p) => (
              <Input
                {...p}
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          <FormError text={errors.form} />
          <div className="flex flex-wrap justify-between gap-2">
            {!isNew ? (
              <Button
                type="button"
                variant={route.active ? 'outline' : 'soft'}
                onClick={toggle}
                loading={acts.updateRoute.isPending}
              >
                {route.active ? 'Switch off' : 'Switch on'}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={acts.createRoute.isPending || acts.updateRoute.isPending}
              >
                {isNew ? 'Add route' : 'Save'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type StopRow = { key: string; id?: string; name: string; pickupTime: string; dropTime: string };

function StopsDialog({ route, onClose }: { route: Route; onClose: () => void }) {
  const acts = useTransportActions();
  const [rows, setRows] = useState<StopRow[]>(() =>
    route.stops.length
      ? route.stops.map((s) => ({
          key: s.id,
          id: s.id,
          name: s.name,
          pickupTime: s.pickupTime,
          dropTime: s.dropTime,
        }))
      : [{ key: crypto.randomUUID(), name: '', pickupTime: '', dropTime: '' }],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (i: number, k: 'name' | 'pickupTime' | 'dropTime', v: string) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const move = (i: number, by: number) =>
    setRows((rs) => {
      const next = [...rs];
      const [r] = next.splice(i, 1);
      next.splice(i + by, 0, r!);
      return next;
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const stops = rows
      .filter((r) => r.name.trim() || r.pickupTime || r.dropTime)
      .map(({ id, name, pickupTime, dropTime }) => ({
        ...(id ? { id } : {}),
        name: name.trim(),
        pickupTime,
        dropTime,
      }));
    acts.stops.mutate(
      { id: route.id, stops },
      {
        onSuccess: () => {
          toast.success(`${route.name}: stops saved`);
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(Object.keys(fe).length ? fe : { form: err.message });
        },
      },
    );
  };
  const rowError = (i: number) =>
    errors[`stops.${i}.name`] ??
    errors[`stops.${i}.pickupTime`] ??
    errors[`stops.${i}.dropTime`] ??
    errors[`stops.${i}.id`];

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-2xl"
        title={`${route.name}: stops`}
        description="In the order the bus reaches them in the morning, with the time it reaches each stop in the morning (pickup) and the afternoon (drop)."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <div className="hidden grid-cols-[1.5rem_1fr_6.5rem_6.5rem_5.5rem] gap-2 px-1 text-xs text-muted sm:grid">
            <span />
            <span>Stop</span>
            <span>Pickup</span>
            <span>Drop</span>
            <span />
          </div>
          <ol className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={r.key} className="flex flex-col gap-1">
                <div className="grid grid-cols-[1.5rem_1fr_5.5rem] items-center gap-2 sm:grid-cols-[1.5rem_1fr_6.5rem_6.5rem_5.5rem]">
                  <span className="text-right text-xs tabular-nums text-muted">{i + 1}</span>
                  <Input
                    aria-label={`Stop ${i + 1} name`}
                    maxLength={80}
                    value={r.name}
                    onChange={(e) => set(i, 'name', e.target.value)}
                    className="col-span-2 sm:col-span-1"
                  />
                  <span className="sm:hidden" />
                  <Input
                    aria-label={`Stop ${i + 1} pickup time`}
                    type="time"
                    value={r.pickupTime}
                    onChange={(e) => set(i, 'pickupTime', e.target.value)}
                  />
                  <Input
                    aria-label={`Stop ${i + 1} drop time`}
                    type="time"
                    value={r.dropTime}
                    onChange={(e) => set(i, 'dropTime', e.target.value)}
                  />
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move stop ${i + 1} up`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move stop ${i + 1} down`}
                      disabled={i === rows.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove stop ${i + 1}`}
                      onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </div>
                {rowError(i) ? (
                  <p className="pl-8 text-xs text-danger" role="alert">
                    {rowError(i)}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={rows.length >= 60}
            onClick={() =>
              setRows((rs) => [
                ...rs,
                { key: crypto.randomUUID(), name: '', pickupTime: '', dropTime: '' },
              ])
            }
          >
            <Plus aria-hidden /> Add stop
          </Button>
          <FormError text={errors.form ?? errors.stops} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.stops.isPending}>
              Save stops
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VehicleDialog({ vehicle, onClose }: { vehicle: Vehicle | 'new'; onClose: () => void }) {
  const acts = useTransportActions();
  const v = vehicle === 'new' ? null : vehicle;
  const [f, setF] = useState({
    number: v?.number ?? '',
    kind: (v?.kind ?? 'bus') as VehicleKind,
    seats: v ? String(v.seats) : '',
    driverName: v?.driverName ?? '',
    driverPhone: v?.driverPhone ?? '',
    attendantName: v?.attendantName ?? '',
    attendantPhone: v?.attendantPhone ?? '',
    note: v?.note ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const fail = (err: Error) => {
    const fe = fieldErrors(err);
    setErrors(Object.keys(fe).length ? fe : { form: err.message });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const seats = Number(f.seats);
    if (!Number.isInteger(seats) || seats < 1) return setErrors({ seats: 'Enter the seats' });
    const body = {
      number: f.number,
      kind: f.kind,
      seats,
      driverName: f.driverName.trim() || null,
      driverPhone: f.driverPhone.trim() || null,
      attendantName: f.attendantName.trim() || null,
      attendantPhone: f.attendantPhone.trim() || null,
      note: f.note.trim() || null,
    };
    const done = {
      onSuccess: () => {
        toast.success('Vehicle saved');
        onClose();
      },
      onError: fail,
    };
    if (v) acts.updateVehicle.mutate({ id: v.id, ...body }, done);
    else acts.createVehicle.mutate(body, done);
  };
  const toggle = () =>
    v &&
    acts.updateVehicle.mutate(
      { id: v.id, active: !v.active },
      {
        onSuccess: () => {
          toast.success(v.active ? `${v.number} switched off` : `${v.number} switched on`);
          onClose();
        },
        onError: (err) => toast.error(err.message),
      },
    );

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title={v ? `Change ${v.number}` : 'Add vehicle'}
        description="Parents will see the vehicle number and the attendant’s phone, never the driver’s details."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem_6rem]">
            <Field label="Registration no." error={errors.number}>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  maxLength={20}
                  placeholder="MH12 AB 1234"
                  value={f.number}
                  onChange={set('number')}
                />
              )}
            </Field>
            <Field label="Kind">
              {(p) => (
                <select {...p} className={inputClass} value={f.kind} onChange={set('kind')}>
                  {VEHICLE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {VEHICLE_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Seats" error={errors.seats}>
              {(p) => <Input {...p} inputMode="numeric" value={f.seats} onChange={set('seats')} />}
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Driver" hint="Optional" error={errors.driverName}>
              {(p) => (
                <Input {...p} maxLength={80} value={f.driverName} onChange={set('driverName')} />
              )}
            </Field>
            <Field label="Driver’s mobile" hint="Optional" error={errors.driverPhone}>
              {(p) => (
                <Input {...p} inputMode="tel" value={f.driverPhone} onChange={set('driverPhone')} />
              )}
            </Field>
            <Field label="Attendant" hint="Optional" error={errors.attendantName}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={80}
                  value={f.attendantName}
                  onChange={set('attendantName')}
                />
              )}
            </Field>
            <Field label="Attendant’s mobile" hint="Optional" error={errors.attendantPhone}>
              {(p) => (
                <Input
                  {...p}
                  inputMode="tel"
                  value={f.attendantPhone}
                  onChange={set('attendantPhone')}
                />
              )}
            </Field>
          </div>
          <Field label="Note" hint="Optional" error={errors.note}>
            {(p) => <Input {...p} maxLength={300} value={f.note} onChange={set('note')} />}
          </Field>
          <FormError text={errors.form} />
          <div className="flex flex-wrap justify-between gap-2">
            {v ? (
              <Button
                type="button"
                variant={v.active ? 'outline' : 'soft'}
                onClick={toggle}
                loading={acts.updateVehicle.isPending}
              >
                {v.active ? 'Switch off' : 'Switch on'}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={acts.createVehicle.isPending || acts.updateVehicle.isPending}
              >
                {v ? 'Save' : 'Add vehicle'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RuleDialog({ d, onClose }: { d: Overview; onClose: () => void }) {
  const acts = useTransportActions();
  const [basis, setBasis] = useState<FareBasis>(d.settings.fareBasis);
  const [flat, setFlat] = useState(
    d.settings.flatFarePaise !== null ? paiseToInput(d.settings.flatFarePaise) : '',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    let flatFarePaise: number | null = null;
    if (basis === 'flat') {
      flatFarePaise = parseRupees(flat.trim());
      if (flatFarePaise === null || flatFarePaise < 1)
        return setErrors({ flatFarePaise: 'Enter the monthly fare in rupees' });
    }
    acts.settings.mutate(
      { fareBasis: basis, flatFarePaise },
      {
        onSuccess: () => {
          toast.success('Fare rule saved');
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(Object.keys(fe).length ? fe : { form: err.message });
        },
      },
    );
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-md"
        title="How is the monthly fare decided?"
        description="Fares you set under another rule are kept, so you can switch back."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Fare rule</legend>
            {FARE_BASES.map((b) => (
              <label
                key={b}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-[var(--radius-input)] border border-border p-3 text-sm',
                  basis === b && 'border-brand bg-brand/5',
                )}
              >
                <input
                  type="radio"
                  name="basis"
                  value={b}
                  checked={basis === b}
                  onChange={() => setBasis(b)}
                />
                {FARE_BASIS_LABEL[b]}
              </label>
            ))}
          </fieldset>
          {basis === 'flat' ? (
            <Field label="Monthly fare (₹)" error={errors.flatFarePaise}>
              {(p) => (
                <Input
                  {...p}
                  inputMode="decimal"
                  value={flat}
                  onChange={(e) => setFlat(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          <FormError text={errors.form} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.settings.isPending}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FaresDialog({ d, onClose }: { d: Overview; onClose: () => void }) {
  const acts = useTransportActions();
  const basis = d.settings.fareBasis;
  const routes = d.routes.filter((r) => r.active);
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      basis === 'route'
        ? routes.map((r) => [r.id, r.farePaise !== null ? paiseToInput(r.farePaise) : ''])
        : routes.flatMap((r) =>
            r.stops.map((s) => [s.id, s.farePaise !== null ? paiseToInput(s.farePaise) : '']),
          ),
    ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bad: Record<string, string> = {};
    const parsed = Object.entries(vals).map(([id, v]) => {
      const p = v.trim() ? parseRupees(v.trim()) : null;
      if (v.trim() && (p === null || p < 1)) bad[id] = 'Enter rupees';
      return [id, p] as const;
    });
    if (Object.keys(bad).length) return setErrors(bad);
    const body =
      basis === 'route'
        ? { routes: parsed.map(([routeId, farePaise]) => ({ routeId, farePaise })), stops: [] }
        : { routes: [], stops: parsed.map(([stopId, farePaise]) => ({ stopId, farePaise })) };
    acts.fares.mutate(body, {
      onSuccess: (r) => {
        toast.success(r.changed ? 'Fares saved' : 'No fares changed');
        onClose();
      },
      onError: (err) => setErrors({ form: err.message }),
    });
  };
  const input = (id: string, label: string) => (
    <Input
      aria-label={label}
      aria-invalid={errors[id] ? true : undefined}
      inputMode="decimal"
      placeholder="₹"
      className="w-28 text-right"
      value={vals[id] ?? ''}
      onChange={(e) => setVals((x) => ({ ...x, [id]: e.target.value }))}
    />
  );

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title={basis === 'route' ? 'Monthly fare per route' : 'Monthly fare per stop'}
        description="In rupees a month. Leave a fare empty if you haven’t decided it yet."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {basis === 'route' ? (
            <ul className="flex flex-col divide-y divide-border text-sm">
              {routes.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                  <span>{r.name}</span>
                  {input(r.id, `${r.name} monthly fare`)}
                </li>
              ))}
            </ul>
          ) : (
            routes.map((r) => (
              <section key={r.id} className="flex flex-col gap-1">
                <h3 className="text-sm font-semibold">{r.name}</h3>
                {r.stops.length ? (
                  <ul className="flex flex-col divide-y divide-border text-sm">
                    {r.stops.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-3 py-1.5">
                        <span className="min-w-0 truncate">{s.name}</span>
                        {input(s.id, `${r.name}, ${s.name} monthly fare`)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">No stops yet.</p>
                )}
              </section>
            ))
          )}
          <FormError
            text={
              errors.form ??
              (Object.keys(errors).length ? 'Check the fares marked in red' : undefined)
            }
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={acts.fares.isPending}>
              Save fares
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
