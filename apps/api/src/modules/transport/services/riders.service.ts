import {
  TRANSPORT_PERMISSIONS as P,
  todayIst,
  type ChildRide,
  type ChildTransport,
  type TransportRider,
  type VehicleKind,
  type TransportRiderChangeSchema,
  type TransportRiderCreateSchema,
  type TransportRiderEndSchema,
  type TransportRidersList,
  type TransportRidersQuerySchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import {
  academicYearOn,
  getAcademicYear,
  listAcademicYears,
  resolveAcademicYear,
} from '../../core-settings/index.js';
import { isGuardianOf, studentsInYear } from '../../students/index.js';
import { ridersRepo } from '../repo/riders.repo.js';
import { transportRepo } from '../repo/transport.repo.js';

type Row = NonNullable<Awaited<ReturnType<typeof ridersRepo.find>>>;
type Span = { id: string; startsOn: Date; endsOn: Date | null };

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => ymd(new Date(asDate(s).getTime() + n * 86_400_000));
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const seatsFull = (seats: number, taken: number) =>
  new AppError(
    'CONFLICT',
    409,
    `All ${seats} seats on this route’s vehicle are taken${taken > seats ? ` (${taken} riding)` : ''}. The principal can add beyond the seats with a reason.`,
    { reason: 'seats_full', seats, taken },
  );

/**
 * Most students riding at once on any day from `from` to `to` (inclusive; null = open).
 * The count only rises on a day a span starts, so those days and `from` are enough.
 */
export function mostRiding(spans: Span[], from: string, to: string | null): number {
  const covers = (s: Span, d: string) =>
    ymd(s.startsOn) <= d && (s.endsOn === null || ymd(s.endsOn) >= d);
  const days = new Set([from]);
  for (const s of spans) {
    const d = ymd(s.startsOn);
    if (d > from && (to === null || d <= to)) days.add(d);
  }
  let most = 0;
  for (const d of days) most = Math.max(most, spans.filter((s) => covers(s, d)).length);
  return most;
}

/** Students on a route and stop per year (transport.md slice 2, §13 (5)–(9)). */
export function ridersService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('transport.changed', {});

  async function yearOn(day: string, path: string) {
    const y = await academicYearOn(db, day);
    if (!y) throw invalid(path, 'This day isn’t in any academic year');
    return y;
  }

  /** The route is on, the stop is one of its stops; returns the route's seats (null = none). */
  async function placeOf(routeId: string, stopId: string) {
    const route = await transportRepo.route(db, routeId);
    if (!route) throw invalid('routeId', 'Not one of the school’s routes');
    if (!route.active) throw invalid('routeId', 'This route is switched off');
    if (!route.stops.some((s) => s.id === stopId))
      throw invalid('stopId', 'Not a stop on this route');
    const v = route.vehicleId ? await transportRepo.vehicle(db, route.vehicleId) : null;
    return { route, seats: v ? v.seats : null };
  }

  /**
   * §13 (5): a full vehicle blocks; the principal may add beyond the seats with a reason.
   * Returns the reason to store (only when the seats were actually full).
   */
  async function seatCheck(
    who: Principal,
    a: { yearId: string; routeId: string; seats: number | null; from: string; to: string | null },
    reason: string | undefined,
    skipId?: string,
  ) {
    if (a.seats === null) return null;
    const spans = (await ridersRepo.onRouteFrom(db, a.yearId, a.routeId, a.from)).filter(
      (s) => s.id !== skipId,
    );
    const taken = mostRiding(spans, a.from, a.to);
    if (taken < a.seats) return null;
    if (!reason) throw seatsFull(a.seats, taken);
    if (!who.permissions.has(P.seats)) throw errors.forbidden(P.seats);
    return reason;
  }

  async function shape(rows: Row[], yearId: string): Promise<TransportRider[]> {
    const students = await studentsInYear(
      db,
      rows.map((r) => r.studentId),
      yearId,
    );
    return rows.map((r) => {
      const s = students.get(r.studentId);
      const placed = s?.placement;
      return {
        id: r.id,
        studentId: r.studentId,
        name: s?.name ?? 'Student',
        admissionNo: s?.admissionNo ?? '—',
        classLabel: placed ? `${placed.classLabel} ${placed.sectionName}` : null,
        routeId: r.routeId,
        routeName: r.route.name,
        stopId: r.stopId,
        stopName: r.stop.name,
        pickupTime: r.stop.pickupTime,
        dropTime: r.stop.dropTime,
        startsOn: ymd(r.startsOn),
        endsOn: r.endsOn ? ymd(r.endsOn) : null,
        endReason: r.endReason,
        overSeats: r.overSeatsReason !== null,
      };
    });
  }

  async function one(id: string) {
    const r = await ridersRepo.find(db, id);
    if (!r) throw errors.notFound('Rider');
    return (await shape([r], r.yearId))[0]!;
  }

  const auditOf = (r: {
    studentId: string;
    routeId: string;
    stopId: string;
    startsOn: string;
    endsOn: string | null;
  }) => r;

  return {
    /**
     * A parent's child (transport.md §13 (3)): today's ride and the next one, with the vehicle and
     * its attendant (never the driver). Open records count only within their own year.
     */
    async child(who: Principal, studentId: string): Promise<ChildTransport> {
      if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
      const today = todayIst();
      const rows = await ridersRepo.forChild(db, studentId, today);
      const ends = new Map<string, string>();
      for (const id of new Set(rows.map((r) => r.yearId))) {
        const y = await getAcademicYear(db, id);
        if (y) ends.set(id, y.endDate);
      }
      const live = rows.filter((r) => (ends.get(r.yearId) ?? '') >= today);
      const view = (r: (typeof rows)[number]): ChildRide => ({
        routeName: r.route.name,
        stopName: r.stop.name,
        pickupTime: r.stop.pickupTime,
        dropTime: r.stop.dropTime,
        startsOn: ymd(r.startsOn),
        endsOn: r.endsOn ? ymd(r.endsOn) : null,
        vehicleNumber: r.route.vehicle?.number ?? null,
        vehicleKind: (r.route.vehicle?.kind as VehicleKind | undefined) ?? null,
        attendantName: r.route.vehicle?.attendantName ?? null,
        attendantPhone: r.route.vehicle?.attendantPhone ?? null,
      });
      const now = live.find((r) => ymd(r.startsOn) <= today);
      const next = live.find((r) => ymd(r.startsOn) > today);
      return { now: now ? view(now) : null, next: next ? view(next) : null };
    },

    async list(
      who: Principal,
      q: z.output<typeof TransportRidersQuerySchema>,
    ): Promise<TransportRidersList> {
      const ref = await resolveAcademicYear(db, q.yearId);
      if (q.yearId && !ref) throw errors.notFound('Academic year');
      const year = ref ? await getAcademicYear(db, ref.id) : null;
      const today = todayIst();
      const [routes, years] = await Promise.all([transportRepo.routes(db), listAcademicYears(db)]);
      const vehicles = new Map((await transportRepo.vehicles(db)).map((v) => [v.id, v.seats]));
      // A year not started yet counts its first day; a year over counts its last.
      const day = !year
        ? today
        : today < year.startDate
          ? year.startDate
          : today > year.endDate
            ? year.endDate
            : today;
      const riding = year ? await ridersRepo.ridingOn(db, year.id, day) : new Map<string, number>();
      const rows = year
        ? await ridersRepo.list(db, { yearId: year.id, routeId: q.routeId, show: q.show, today })
        : [];
      const order = new Map(routes.map((r, i) => [r.id, i]));
      const data = (year ? await shape(rows, year.id) : []).sort(
        (a, b) =>
          order.get(a.routeId)! - order.get(b.routeId)! ||
          rows.find((r) => r.id === a.id)!.stop.position -
            rows.find((r) => r.id === b.id)!.stop.position ||
          (a.classLabel ?? '~').localeCompare(b.classLabel ?? '~', 'en', { numeric: true }) ||
          a.name.localeCompare(b.name) ||
          a.startsOn.localeCompare(b.startsOn),
      );
      return {
        year: year
          ? { id: year.id, label: year.label, startDate: year.startDate, endDate: year.endDate }
          : null,
        years,
        data,
        routes: routes.map((r) => ({
          id: r.id,
          name: r.name,
          active: r.active,
          seats: r.vehicleId ? (vehicles.get(r.vehicleId) ?? null) : null,
          riders: riding.get(r.id) ?? 0,
          stops: r.stops.map((s) => ({ id: s.id, name: s.name })),
        })),
        canManage: who.permissions.has(P.manage),
        canOverride: who.permissions.has(P.seats),
      };
    },

    /** Put a student on a route and stop from a day (the year is the one that day is in). */
    async create(
      who: Principal,
      body: z.output<typeof TransportRiderCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const year = await yearOn(body.startsOn, 'startsOn');
      const s = (await studentsInYear(db, [body.studentId], year.id)).get(body.studentId);
      if (!s) throw errors.notFound('Student');
      if (s.status !== 'active') throw errors.conflict(`${s.name} isn’t on the school’s roll.`);
      if (!s.placement) throw errors.conflict(`${s.name} isn’t in a class in ${year.label}.`);
      const { seats } = await placeOf(body.routeId, body.stopId);
      const overlap = (await ridersRepo.ofStudent(db, year.id, body.studentId)).find(
        (r) => r.endsOn === null || ymd(r.endsOn) >= body.startsOn,
      );
      if (overlap)
        throw errors.conflict(
          `${s.name} already rides from ${ymd(overlap.startsOn)}: change or end that instead.`,
        );
      const over = await seatCheck(
        who,
        { yearId: year.id, routeId: body.routeId, seats, from: body.startsOn, to: null },
        body.overSeatsReason,
      );
      const id = await db.$transaction(async (tx) => {
        const row = await ridersRepo
          .create(tx, {
            yearId: year.id,
            studentId: body.studentId,
            routeId: body.routeId,
            stopId: body.stopId,
            startsOn: asDate(body.startsOn),
            overSeatsReason: over,
            createdBy: meta.actorId,
          })
          .catch((e: { code?: string }) => {
            if (e.code === 'P2002') throw errors.conflict(`${s.name} already rides this year.`);
            throw e;
          });
        await ctx.audit.record(tx, meta, {
          action: 'transport.rider.create',
          entity: 'tra_rider',
          entityId: row.id,
          after: {
            ...auditOf({ ...body, endsOn: null }),
            ...(over ? { overSeats: true } : {}),
          },
        });
        return row.id;
      });
      changed();
      return one(id);
    },

    /**
     * Move a rider to another route or stop from a day (§13 (6)): the span ends the day before
     * and a new one starts on it. On the span's own first day it is corrected in place.
     */
    async change(
      who: Principal,
      id: string,
      body: z.output<typeof TransportRiderChangeSchema>,
      meta: AuditRequestMeta,
    ) {
      const before = await ridersRepo.find(db, id);
      if (!before) throw errors.notFound('Rider');
      const from = ymd(before.startsOn);
      const until = before.endsOn ? ymd(before.endsOn) : null;
      if (body.on < from) throw invalid('on', `Can’t be before the ride started (${from})`);
      if (until !== null && body.on > until)
        throw invalid('on', `Can’t be after the ride ends (${until})`);
      if (body.routeId === before.routeId && body.stopId === before.stopId)
        throw invalid('stopId', 'Already on this route and stop');
      const { route, seats } = await placeOf(body.routeId, body.stopId);
      const sameRoute = body.routeId === before.routeId;
      const over = sameRoute
        ? before.overSeatsReason
        : await seatCheck(
            who,
            { yearId: before.yearId, routeId: body.routeId, seats, from: body.on, to: until },
            body.overSeatsReason,
          );
      const stopName = route.stops.find((s) => s.id === body.stopId)!.name;
      const newId = await db.$transaction(async (tx) => {
        let rid = id;
        if (body.on === from) {
          await ridersRepo.replace(tx, id, {
            routeId: body.routeId,
            stopId: body.stopId,
            overSeatsReason: over,
          });
        } else {
          if (
            !(await ridersRepo.end(
              tx,
              id,
              addDays(body.on, -1),
              `Moved to ${route.name} · ${stopName}`,
              meta.actorId,
            ))
          )
            throw errors.conflict('This ride has already ended.');
          const row = await ridersRepo.create(tx, {
            yearId: before.yearId,
            studentId: before.studentId,
            routeId: body.routeId,
            stopId: body.stopId,
            startsOn: asDate(body.on),
            endsOn: until ? asDate(until) : null,
            overSeatsReason: over,
            createdBy: meta.actorId,
          });
          rid = row.id;
        }
        await ctx.audit.record(tx, meta, {
          action: 'transport.rider.change',
          entity: 'tra_rider',
          entityId: rid,
          before: { routeId: before.routeId, stopId: before.stopId },
          after: {
            routeId: body.routeId,
            stopId: body.stopId,
            on: body.on,
            ...(over && !sameRoute ? { overSeats: true } : {}),
          },
        });
        return rid;
      });
      changed();
      return one(newId);
    },

    /** Stop riding after a day (§13 (6)): the span keeps its history. */
    async end(id: string, body: z.output<typeof TransportRiderEndSchema>, meta: AuditRequestMeta) {
      const before = await ridersRepo.find(db, id);
      if (!before) throw errors.notFound('Rider');
      const from = ymd(before.startsOn);
      const until = before.endsOn ? ymd(before.endsOn) : null;
      if (body.on < from) throw invalid('on', `Can’t be before the ride started (${from})`);
      if (until !== null && body.on >= until)
        throw errors.conflict(`This ride already ends on ${until}.`);
      const year = await getAcademicYear(db, before.yearId);
      if (year && body.on > year.endDate)
        throw invalid('on', `Can’t be after ${year.label} ends (${year.endDate})`);
      await db.$transaction(async (tx) => {
        if (!(await ridersRepo.end(tx, id, body.on, body.reason || null, meta.actorId)))
          throw errors.conflict('This ride has already ended.');
        await ctx.audit.record(tx, meta, {
          action: 'transport.rider.end',
          entity: 'tra_rider',
          entityId: id,
          before: { endsOn: until },
          after: { endsOn: body.on, withReason: !!body.reason },
        });
      });
      changed();
      return one(id);
    },
  };
}
