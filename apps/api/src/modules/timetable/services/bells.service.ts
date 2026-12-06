import {
  TIMETABLE_PERMISSIONS,
  fromMinutes,
  toMinutes,
  type BellSchedule,
  type BellScheduleInputSchema,
  type BellSchedules,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { listAcademicYears } from '../../core-settings/index.js';
import { bellRepo, type ScheduleRow } from '../repo/timetable.repo.js';

type Body = z.output<typeof BellScheduleInputSchema>;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

const view = (s: ScheduleRow): BellSchedule => ({
  id: s.id,
  name: s.name,
  classNames: s.classNames,
  isDefault: s.isDefault,
  days: [...new Set(s.plans.flatMap((p) => p.weekdays))].sort((a, b) => a - b),
  plans: s.plans.map((p) => ({
    id: p.id,
    weekdays: [...p.weekdays].sort((a, b) => a - b),
    periods: p.periods.map((x) => ({
      id: x.id,
      name: x.name,
      kind: x.kind as 'period' | 'break',
      start: fromMinutes(x.startMin),
      end: fromMinutes(x.endMin),
    })),
  })),
  updatedAt: s.updatedAt.toISOString(),
});

/** What a save compares and audits: everything but ids and timestamps. */
const shape = (s: {
  name: string;
  classNames: string[];
  isDefault: boolean;
  plans: Body['plans'];
}) => ({
  name: s.name,
  classNames: s.classNames,
  isDefault: s.isDefault,
  plans: s.plans.map((p) => ({
    weekdays: [...p.weekdays].sort((a, b) => a - b),
    periods: p.periods.map((x) => ({ name: x.name, kind: x.kind, start: x.start, end: x.end })),
  })),
});
const asBody = (s: ScheduleRow) => {
  const v = view(s);
  return shape({ ...v, plans: v.plans });
};

/**
 * Bell schedules (timetable slice 1, timetable.md §13 (1)): periods and breaks per day plan,
 * used by named classes, one school default.
 */
export function bellsService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('timetable.changed', { id: null });

  function clash(all: ScheduleRow[], names: string[], selfId?: string) {
    const want = new Set(names.map((n) => n.toLowerCase()));
    for (const s of all) {
      if (s.id === selfId) continue;
      const hit = s.classNames.find((n) => want.has(n.toLowerCase()));
      if (hit) return { schedule: s.name, className: hit };
    }
    return null;
  }

  async function save(body: Body, meta: AuditRequestMeta, id?: string) {
    try {
      const row = await ctx.db.$transaction(async (tx) => {
        await bellRepo.lock(tx);
        const all = await bellRepo.list(tx);
        const before = id ? all.find((s) => s.id === id) : undefined;
        if (id && !before) throw errors.notFound('Bell schedule');

        // Ids sent back must be this schedule's own plans and periods.
        const planIds = new Set(before?.plans.map((p) => p.id) ?? []);
        const periodIds = new Set(before?.plans.flatMap((p) => p.periods.map((x) => x.id)) ?? []);
        body.plans.forEach((p, i) => {
          if (p.id && !planIds.has(p.id))
            throw invalid(`plans.${i}.id`, 'Not a day plan of this schedule.');
          p.periods.forEach((x, j) => {
            if (x.id && !periodIds.has(x.id))
              throw invalid(`plans.${i}.periods.${j}.id`, 'Not a period of this schedule.');
          });
        });

        const hit = clash(all, body.classNames, id);
        if (hit)
          throw invalid(
            'classNames',
            `Class ${hit.className} already uses ${hit.schedule}. Take it off there first.`,
          );
        const others = all.filter((s) => s.id !== id);
        const isDefault = body.isDefault || !others.some((s) => s.isDefault);
        if (before?.isDefault && !body.isDefault)
          throw invalid('isDefault', 'Make another schedule the default instead.');

        const next = shape({ ...body, isDefault });
        if (before && JSON.stringify(asBody(before)) === JSON.stringify(next)) return null;

        if (isDefault) await bellRepo.clearDefault(tx, id);
        const head = {
          name: body.name,
          classNames: body.classNames,
          isDefault,
          updatedBy: meta.actorId,
        };
        const sched = before
          ? await bellRepo.update(tx, before.id, head)
          : await bellRepo.create(tx, { ...head, createdBy: meta.actorId });

        // Plans and periods: keep the ones sent back by id, add new ones, drop the rest.
        const keptPlans = new Set(body.plans.flatMap((p) => (p.id ? [p.id] : [])));
        const keptPeriods = new Set(
          body.plans.flatMap((p) => p.periods.flatMap((x) => (x.id ? [x.id] : []))),
        );
        await bellRepo.removePeriods(
          tx,
          [...periodIds].filter((x) => !keptPeriods.has(x)),
        );
        await bellRepo.removePlans(
          tx,
          [...planIds].filter((x) => !keptPlans.has(x)),
        );
        for (const [i, p] of body.plans.entries()) {
          const plan = await bellRepo.upsertPlan(tx, sched.id, p.id, p.weekdays, i);
          for (const [j, x] of p.periods.entries())
            await bellRepo.upsertPeriod(tx, plan.id, x.id, {
              position: j,
              name: x.name,
              kind: x.kind,
              startMin: toMinutes(x.start),
              endMin: toMinutes(x.end),
            });
        }
        await ctx.audit.record(tx, meta, {
          action: before ? 'timetable.bell.update' : 'timetable.bell.create',
          entity: 'tt_bell_schedule',
          entityId: sched.id,
          ...(before ? { before: asBody(before) } : {}),
          after: next,
        });
        return (await bellRepo.find(tx, sched.id))!;
      });
      if (!row) return view((await bellRepo.find(ctx.db, id!))!);
      changed();
      return view(row);
    } catch (err) {
      if (isUniqueViolation(err)) throw invalid('name', 'Another bell schedule has this name.');
      throw err;
    }
  }

  return {
    async list(who: Principal): Promise<BellSchedules> {
      const years = await listAcademicYears(ctx.db);
      const current = years.find((y) => y.isCurrent);
      const classes = current ? await listYearClasses(ctx.db, current.id) : [];
      return {
        data: (await bellRepo.list(ctx.db)).map(view),
        classNames: [...new Set(classes.map((c) => c.name))],
        canManage: scopeFor(who, TIMETABLE_PERMISSIONS.bellManage) !== null,
      };
    },

    create: (body: Body, meta: AuditRequestMeta) => save(body, meta),
    update: (id: string, body: Body, meta: AuditRequestMeta) => save(body, meta, id),

    async remove(id: string, meta: AuditRequestMeta) {
      await ctx.db.$transaction(async (tx) => {
        await bellRepo.lock(tx);
        const all = await bellRepo.list(tx);
        const before = all.find((s) => s.id === id);
        if (!before) throw errors.notFound('Bell schedule');
        if (before.isDefault && all.length > 1)
          throw errors.conflict(
            'This is the default bell schedule. Make another schedule the default first.',
          );
        await bellRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'timetable.bell.delete',
          entity: 'tt_bell_schedule',
          entityId: id,
          before: asBody(before),
        });
      });
      changed();
      return { ok: true as const };
    },
  };
}
