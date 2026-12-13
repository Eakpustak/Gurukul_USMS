import {
  TRANSPORT_PERMISSIONS as P,
  type FareBasis,
  type TransportFaresPutSchema,
  type TransportOverview,
  type TransportRoute,
  type TransportRouteCreateSchema,
  type TransportRoutePatchSchema,
  type TransportSettingsPutSchema,
  type TransportStopsPutSchema,
  type TransportVehicle,
  type TransportVehicleCreateSchema,
  type TransportVehiclePatchSchema,
  type VehicleKind,
  todayIst,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { academicYearOn, getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { ridersRepo } from '../repo/riders.repo.js';
import { transportRepo } from '../repo/transport.repo.js';

type RouteRow = NonNullable<Awaited<ReturnType<typeof transportRepo.route>>>;
type VehicleRow = NonNullable<Awaited<ReturnType<typeof transportRepo.vehicle>>>;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const duplicate = (path: string, message: string) => (e: unknown) => {
  if ((e as { code?: string }).code === 'P2002') throw invalid(path, message);
  throw e;
};

const routeView = (r: RouteRow, riders = 0): TransportRoute => ({
  id: r.id,
  name: r.name,
  vehicleId: r.vehicleId,
  vehicleNumber: r.vehicle?.number ?? null,
  farePaise: r.farePaise,
  active: r.active,
  note: r.note,
  stops: r.stops.map((s) => ({
    id: s.id,
    name: s.name,
    position: s.position,
    pickupTime: s.pickupTime,
    dropTime: s.dropTime,
    farePaise: s.farePaise,
  })),
  riders,
});

/** Audit shape of a vehicle: no driver / attendant names or phones (SECURITY: no PII in logs). */
const vehicleAudit = (v: VehicleRow) => ({
  number: v.number,
  kind: v.kind,
  seats: v.seats,
  active: v.active,
  driver: !!v.driverName,
  attendant: !!v.attendantName,
});

/** Routes, stops, vehicles and the school's fare rule (transport.md slice 1). */
export function transportService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('transport.changed', {});

  async function settings() {
    const s = await transportRepo.settings(db);
    return {
      fareBasis: (s?.fareBasis ?? 'stop') as FareBasis,
      flatFarePaise: s?.flatFarePaise ?? null,
    };
  }

  /** Students riding each route today. */
  async function ridingToday() {
    const today = todayIst();
    const y = await academicYearOn(db, today);
    return y ? ridersRepo.ridingOn(db, y.id, today) : new Map<string, number>();
  }

  async function oneRoute(id: string) {
    const r = await transportRepo.route(db, id);
    if (!r) throw errors.notFound('Route');
    return routeView(r, (await ridingToday()).get(id) ?? 0);
  }

  /** Riders today or later on a route, in years not over yet. */
  async function ridersAhead(routeId: string) {
    const today = todayIst();
    const ids: string[] = [];
    for (const y of await listAcademicYears(db)) {
      const full = await getAcademicYear(db, y.id);
      if (full && full.endDate >= today) ids.push(y.id);
    }
    return ids.length ? transportRepo.ridersFrom(db, routeId, ids, today) : 0;
  }

  async function checkVehicle(id: string | null | undefined) {
    if (!id) return;
    const v = await transportRepo.vehicle(db, id);
    if (!v) throw invalid('vehicleId', 'Not one of the school’s vehicles');
    if (!v.active) throw invalid('vehicleId', 'This vehicle is switched off');
  }

  return {
    async overview(principal: Principal): Promise<TransportOverview> {
      const [routes, vehicles, riding] = await Promise.all([
        transportRepo.routes(db),
        transportRepo.vehicles(db),
        ridingToday(),
      ]);
      return {
        settings: await settings(),
        routes: routes.map((r) => routeView(r, riding.get(r.id) ?? 0)),
        vehicles: vehicles.map((v): TransportVehicle => ({
          id: v.id,
          number: v.number,
          kind: v.kind as VehicleKind,
          seats: v.seats,
          driverName: v.driverName,
          driverPhone: v.driverPhone,
          attendantName: v.attendantName,
          attendantPhone: v.attendantPhone,
          active: v.active,
          note: v.note,
          routes: routes.filter((r) => r.active && r.vehicleId === v.id).map((r) => r.name),
        })),
        canManage: principal.permissions.has(P.manage),
        canFares: principal.permissions.has(P.fares),
      };
    },

    /** The school's fare rule (§13 (1)). */
    async putSettings(body: z.output<typeof TransportSettingsPutSchema>, meta: AuditRequestMeta) {
      const before = await settings();
      const after = {
        fareBasis: body.fareBasis,
        flatFarePaise:
          body.fareBasis === 'flat' ? (body.flatFarePaise ?? null) : before.flatFarePaise,
      };
      await db.$transaction(async (tx) => {
        await transportRepo.putSettings(tx, { ...after, updatedBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: 'transport.settings.update',
          entity: 'tra_settings',
          entityId: null,
          before,
          after,
        });
      });
      changed();
      return after;
    },

    async createVehicle(
      body: z.output<typeof TransportVehicleCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const v = await db.$transaction(async (tx) => {
        const row = await transportRepo
          .createVehicle(tx, {
            number: body.number,
            kind: body.kind,
            seats: body.seats,
            driverName: body.driverName ?? null,
            driverPhone: body.driverPhone ?? null,
            attendantName: body.attendantName ?? null,
            attendantPhone: body.attendantPhone ?? null,
            note: body.note ?? null,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          })
          .catch(duplicate('number', 'The school already has a vehicle with this number'));
        await ctx.audit.record(tx, meta, {
          action: 'transport.vehicle.create',
          entity: 'tra_vehicle',
          entityId: row.id,
          after: vehicleAudit(row),
        });
        return row;
      });
      changed();
      return v.id;
    },

    async updateVehicle(
      id: string,
      body: z.output<typeof TransportVehiclePatchSchema>,
      meta: AuditRequestMeta,
    ) {
      const before = await transportRepo.vehicle(db, id);
      if (!before) throw errors.notFound('Vehicle');
      const data: Record<string, unknown> = { updatedBy: meta.actorId };
      for (const [k, v] of Object.entries(body)) if (v !== undefined) data[k] = v;
      await db.$transaction(async (tx) => {
        const after = await transportRepo
          .updateVehicle(tx, id, data)
          .catch(duplicate('number', 'The school already has a vehicle with this number'));
        await ctx.audit.record(tx, meta, {
          action: 'transport.vehicle.update',
          entity: 'tra_vehicle',
          entityId: id,
          before: vehicleAudit(before),
          after: vehicleAudit(after),
        });
      });
      changed();
    },

    async createRoute(body: z.output<typeof TransportRouteCreateSchema>, meta: AuditRequestMeta) {
      await checkVehicle(body.vehicleId);
      const id = await db.$transaction(async (tx) => {
        const r = await transportRepo
          .createRoute(tx, {
            name: body.name,
            vehicleId: body.vehicleId ?? null,
            note: body.note ?? null,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          })
          .catch(duplicate('name', 'The school already has a route with this name'));
        await ctx.audit.record(tx, meta, {
          action: 'transport.route.create',
          entity: 'tra_route',
          entityId: r.id,
          after: { name: r.name, vehicleId: r.vehicleId },
        });
        return r.id;
      });
      changed();
      return oneRoute(id);
    },

    async updateRoute(
      id: string,
      body: z.output<typeof TransportRoutePatchSchema>,
      meta: AuditRequestMeta,
    ) {
      const before = await transportRepo.route(db, id);
      if (!before) throw errors.notFound('Route');
      if (body.vehicleId !== undefined && body.vehicleId !== before.vehicleId)
        await checkVehicle(body.vehicleId);
      if (body.active === false && before.active) {
        const n = await ridersAhead(id);
        if (n)
          throw errors.conflict(
            `${n === 1 ? '1 student rides' : `${n} students ride`} this route: end or move them first.`,
          );
      }
      const data: Record<string, unknown> = { updatedBy: meta.actorId };
      for (const [k, v] of Object.entries(body)) if (v !== undefined) data[k] = v;
      await db.$transaction(async (tx) => {
        const after = await transportRepo
          .updateRoute(tx, id, data)
          .catch(duplicate('name', 'The school already has a route with this name'));
        await ctx.audit.record(tx, meta, {
          action: 'transport.route.update',
          entity: 'tra_route',
          entityId: id,
          before: { name: before.name, vehicleId: before.vehicleId, active: before.active },
          after: { name: after.name, vehicleId: after.vehicleId, active: after.active },
        });
      });
      changed();
      return oneRoute(id);
    },

    /** A route's stops in order; listed ids keep their stop (and fare), the rest are removed. */
    async putStops(
      id: string,
      body: z.output<typeof TransportStopsPutSchema>,
      meta: AuditRequestMeta,
    ) {
      const before = await transportRepo.route(db, id);
      if (!before) throw errors.notFound('Route');
      const own = new Set(before.stops.map((s) => s.id));
      const seen = new Set<string>();
      body.stops.forEach((s, i) => {
        if (s.id && (!own.has(s.id) || seen.has(s.id)))
          throw invalid(`stops.${i}.id`, 'Not a stop of this route');
        if (s.id) seen.add(s.id);
      });
      const names = body.stops.map((s) => s.name.toLowerCase());
      names.forEach((n, i) => {
        if (names.indexOf(n) !== i) throw invalid(`stops.${i}.name`, 'This stop is listed twice');
      });
      const removed = before.stops.filter((s) => !seen.has(s.id));
      const used = await ridersRepo.stopsUsed(
        db,
        removed.map((s) => s.id),
      );
      const kept = removed.find((s) => used.has(s.id));
      if (kept)
        throw invalid(
          'stops',
          `Students have ridden from ${kept.name}, so it stays on the route: rename it instead.`,
        );
      await db.$transaction(async (tx) => {
        await transportRepo.putStops(tx, id, body.stops, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'transport.route.stops',
          entity: 'tra_route',
          entityId: id,
          before: { stops: before.stops.map((s) => s.name) },
          after: { stops: body.stops.map((s) => s.name) },
        });
      });
      changed();
      return oneRoute(id);
    },

    /** Monthly fares per route and per stop (whichever the rule uses; §13 (1)). */
    async putFares(body: z.output<typeof TransportFaresPutSchema>, meta: AuditRequestMeta) {
      const routes = new Map((await transportRepo.routes(db)).map((r) => [r.id, r]));
      body.routes.forEach((r, i) => {
        if (!routes.has(r.routeId)) throw invalid(`routes.${i}.routeId`, 'Not a route');
      });
      const stops = new Map(
        (
          await transportRepo.stopsByIds(
            db,
            body.stops.map((s) => s.stopId),
          )
        ).map((s) => [s.id, s]),
      );
      body.stops.forEach((s, i) => {
        if (!stops.has(s.stopId)) throw invalid(`stops.${i}.stopId`, 'Not a stop');
      });
      const changes: Array<{
        kind: 'route' | 'stop';
        id: string;
        from: number | null;
        to: number | null;
      }> = [];
      await db.$transaction(async (tx) => {
        for (const r of body.routes) {
          const from = routes.get(r.routeId)!.farePaise;
          if (from === r.farePaise) continue;
          await transportRepo.setRouteFare(tx, r.routeId, r.farePaise, meta.actorId);
          changes.push({ kind: 'route', id: r.routeId, from, to: r.farePaise });
        }
        for (const s of body.stops) {
          const from = stops.get(s.stopId)!.farePaise;
          if (from === s.farePaise) continue;
          await transportRepo.setStopFare(tx, s.stopId, s.farePaise, meta.actorId);
          changes.push({ kind: 'stop', id: s.stopId, from, to: s.farePaise });
        }
        if (changes.length)
          await ctx.audit.record(tx, meta, {
            action: 'transport.fares.update',
            entity: 'tra_fares',
            entityId: null,
            after: { changes },
          });
      });
      if (changes.length) changed();
      return { changed: changes.length };
    },
  };
}
