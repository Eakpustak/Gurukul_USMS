import {
  TIMETABLE_PERMISSIONS,
  WEEKDAY_SHORT,
  bellFor,
  fromMinutes,
  toMinutes,
  type BellSchedule,
  type BellScheduleInputSchema,
  type BellSchedules,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import type { Tx } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { listAcademicYears } from '../../core-settings/index.js';
import { bellRepo, type ScheduleRow } from '../repo/timetable.repo.js';
import { gridRepo } from '../repo/grid.repo.js';
import { versionRepo } from '../repo/version.repo.js';
import { assertEditable, pickVersion, versionForNewBell } from './versions.service.js';

type Body = z.output<typeof BellScheduleInputSchema>;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

export const bellView = (s: ScheduleRow): BellSchedule => ({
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
  const v = bellView(s);
  return shape({ ...v, plans: v.plans });
};

/**
 * Bell schedules (timetable slice 1, timetable.md §13 (1)): periods and breaks per day plan,
 * used by named classes, one default; each version has its own (slice 3).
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

  /**
   * Lessons on the grid pin their bell (slice 2): a period with lessons can't go or become a
   * break, a weekday with lessons can't leave its plan, and no class with lessons may move to
   * another bell.
   */
  async function guardLessons(
    tx: Tx,
    all: ScheduleRow[],
    before: ScheduleRow | undefined,
    body: Body,
    isDefault: boolean,
  ) {
    const allPeriods = all.flatMap((s) =>
      s.plans.flatMap((p) => p.periods.map((x) => ({ ...x, scheduleId: s.id, plan: p }))),
    );
    const lessons = await gridRepo.onPeriods(
      tx,
      allPeriods.map((x) => x.id),
    );
    if (!lessons.length) return;
    if (before) {
      const sent = new Map<string, { kind: string; weekdays: number[] }>();
      for (const p of body.plans)
        for (const x of p.periods) if (x.id) sent.set(x.id, { kind: x.kind, weekdays: p.weekdays });
      for (const x of allPeriods.filter((y) => y.scheduleId === before.id)) {
        const used = lessons.filter((l) => l.periodId === x.id);
        if (!used.length) continue;
        const now = sent.get(x.id);
        const where = `${x.name} (${x.plan.weekdays.map((d) => WEEKDAY_SHORT[d - 1]).join(', ')})`;
        if (!now) throw errors.conflict(`${where} has lessons on the timetable. Clear them first.`);
        if (now.kind !== 'period')
          throw errors.conflict(`${where} has lessons, so it can't become a break.`);
        const lost = used.find((l) => !now.weekdays.includes(l.weekday));
        if (lost)
          throw errors.conflict(
            `${x.name} has lessons on ${WEEKDAY_SHORT[lost.weekday - 1]}. Clear them before taking the day off.`,
          );
      }
    }
    // Which bell each class is on after the save.
    const after = all
      .filter((s) => s.id !== before?.id)
      .map((s) => ({
        id: s.id,
        classNames: s.classNames,
        isDefault: isDefault ? false : s.isDefault,
      }));
    after.push({ id: before?.id ?? 'new', classNames: body.classNames, isDefault });
    const scheduleOf = new Map(allPeriods.map((x) => [x.id, x.scheduleId]));
    const seen = new Set<string>();
    for (const l of lessons)
      for (const { sectionId } of l.sections) {
        if (seen.has(sectionId)) continue;
        seen.add(sectionId);
        const place = await getSectionPlacement(tx as never, sectionId);
        if (!place) continue;
        const now = scheduleOf.get(l.periodId);
        const next = bellFor(after, place.className)?.id;
        if (now !== next) {
          const from = all.find((s) => s.id === now)?.name ?? 'its bell';
          throw errors.conflict(
            `${place.classLabel} has lessons on ${from}, so it can't move to another bell. Clear its timetable first.`,
          );
        }
      }
  }

  /** The schedule's version (or the one a new schedule goes to), if it may still change. */
  async function versionOf(
    tx: Tx,
    meta: AuditRequestMeta,
    opts: { id?: string; versionId?: string },
  ) {
    let versionId = opts.versionId;
    if (opts.id) {
      const row = await bellRepo.find(tx, opts.id);
      if (!row) throw errors.notFound('Bell schedule');
      versionId = row.versionId;
    }
    const version = opts.id
      ? await pickVersion(tx, null, {
          versionId,
          yearId: (await versionRepo.find(tx, versionId!))!.academicYearId,
        })
      : await versionForNewBell(ctx, tx, versionId, meta);
    assertEditable(version!);
    return version!;
  }

  async function save(body: Body, meta: AuditRequestMeta, id?: string, versionId?: string) {
    try {
      const row = await ctx.db.$transaction(async (tx) => {
        await bellRepo.lock(tx);
        await gridRepo.lock(tx);
        const version = await versionOf(tx, meta, { id, versionId });
        const all = await bellRepo.list(tx, version.id);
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
        await guardLessons(tx, all, before, body, isDefault);

        if (isDefault) await bellRepo.clearDefault(tx, version.id, id);
        const head = {
          name: body.name,
          classNames: body.classNames,
          isDefault,
          updatedBy: meta.actorId,
        };
        const sched = before
          ? await bellRepo.update(tx, before.id, head)
          : await bellRepo.create(tx, { ...head, versionId: version.id, createdBy: meta.actorId });

        // Plans and periods: keep the ones sent back by id, add new ones, drop the rest.
        const keptPlans = new Set(body.plans.flatMap((p) => (p.id ? [p.id] : [])));
        const keptPeriods = new Set(
          body.plans.flatMap((p) => p.periods.flatMap((x) => (x.id ? [x.id] : []))),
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
        // Removed last, so a period moved to a new day plan isn't lost with its old plan.
        await bellRepo.removePeriods(
          tx,
          [...periodIds].filter((x) => !keptPeriods.has(x)),
        );
        await bellRepo.removePlans(
          tx,
          [...planIds].filter((x) => !keptPlans.has(x)),
        );
        await ctx.audit.record(tx, meta, {
          action: before ? 'timetable.bell.update' : 'timetable.bell.create',
          entity: 'tt_bell_schedule',
          entityId: sched.id,
          ...(before ? { before: { ...asBody(before), version: version.name } } : {}),
          after: { ...next, version: version.name },
        });
        return (await bellRepo.find(tx, sched.id))!;
      });
      if (!row) return bellView((await bellRepo.find(ctx.db, id!))!);
      changed();
      return bellView(row);
    } catch (err) {
      if (isUniqueViolation(err)) throw invalid('name', 'Another bell schedule has this name.');
      throw err;
    }
  }

  return {
    async list(who: Principal, versionId?: string): Promise<BellSchedules> {
      let yearId = (await listAcademicYears(ctx.db)).find((y) => y.isCurrent)?.id;
      if (versionId) yearId = (await versionRepo.find(ctx.db, versionId))?.academicYearId;
      if (versionId && !yearId) throw errors.notFound('Timetable version');
      const version = yearId ? await pickVersion(ctx.db, who, { versionId, yearId }) : null;
      const classes = yearId ? await listYearClasses(ctx.db, yearId) : [];
      return {
        version,
        data: version ? (await bellRepo.list(ctx.db, version.id)).map(bellView) : [],
        classNames: [...new Set(classes.map((c) => c.name))],
        // An ended version stays as it was (slice 3).
        canManage:
          scopeFor(who, TIMETABLE_PERMISSIONS.bellManage) !== null && version?.state !== 'past',
      };
    },

    create: (body: Body, meta: AuditRequestMeta, versionId?: string) =>
      save(body, meta, undefined, versionId),
    update: (id: string, body: Body, meta: AuditRequestMeta) => save(body, meta, id),

    async remove(id: string, meta: AuditRequestMeta) {
      await ctx.db.$transaction(async (tx) => {
        await bellRepo.lock(tx);
        await gridRepo.lock(tx);
        const version = await versionOf(tx, meta, { id });
        const all = await bellRepo.list(tx, version.id);
        const before = all.find((s) => s.id === id)!;
        if (
          (
            await gridRepo.onPeriods(
              tx,
              before.plans.flatMap((p) => p.periods.map((x) => x.id)),
            )
          ).length
        )
          throw errors.conflict(`${before.name} has lessons on the timetable. Clear them first.`);
        if (before.isDefault && all.length > 1)
          throw errors.conflict(
            'This is the default bell schedule. Make another schedule the default first.',
          );
        await bellRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'timetable.bell.delete',
          entity: 'tt_bell_schedule',
          entityId: id,
          before: { ...asBody(before), version: version.name },
        });
      });
      changed();
      return { ok: true as const };
    },
  };
}
