import {
  TIMETABLE_PERMISSIONS,
  todayIst,
  type TtVersion,
  type TtVersionCreateSchema,
  type TtVersionUpdateSchema,
  type TtVersions,
  type VersionState,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import type { Db } from '../../../platform/db/index.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { bellRepo } from '../repo/timetable.repo.js';
import { gridRepo } from '../repo/grid.repo.js';
import { versionRepo, type VersionRow } from '../repo/version.repo.js';

type Q = Db | Tx;
type CreateBody = z.output<typeof TtVersionCreateSchema>;
type UpdateBody = z.output<typeof TtVersionUpdateSchema>;
type Year = { id: string; label: string; startDate: string; endDate: string };

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const dayBefore = (s: string) => {
  const d = asDate(s);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
/** "2027-01-04" → "4 Jan 2027". */
export const dayLabel = (s: string) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(asDate(s));

/** Drafts are for whoever builds the timetable; everyone else sees published versions. */
export const seesDrafts = (who: Principal) =>
  scopeFor(who, TIMETABLE_PERMISSIONS.bellManage) !== null ||
  scopeFor(who, TIMETABLE_PERMISSIONS.gridManage) !== null;

/**
 * The year's versions as shown: each published one runs from its start until the day before the
 * next one starts (the last until the year ends). Drafts first, then newest start first.
 */
export function versionViews(rows: VersionRow[], year: Year, today = todayIst()): TtVersion[] {
  const published = rows
    .filter((r) => r.status === 'published')
    .sort((a, b) => iso(a.startsOn)!.localeCompare(iso(b.startsOn)!));
  const ends = new Map<string, string>();
  published.forEach((r, i) => {
    const next = published[i + 1];
    ends.set(r.id, next ? dayBefore(iso(next.startsOn)!) : year.endDate);
  });
  const view = (r: VersionRow): TtVersion => {
    const startsOn = iso(r.startsOn);
    const endsOn = ends.get(r.id) ?? null;
    let state: VersionState = 'draft';
    if (r.status === 'published')
      state = startsOn! > today ? 'upcoming' : endsOn! < today ? 'past' : 'current';
    return {
      id: r.id,
      yearId: r.academicYearId,
      name: r.name,
      status: r.status as TtVersion['status'],
      state,
      startsOn,
      endsOn,
      publishedAt: r.publishedAt?.toISOString() ?? null,
      bells: r._count.schedules,
      lessons: r._count.lessons,
      updatedAt: r.updatedAt.toISOString(),
    };
  };
  const drafts = rows
    .filter((r) => r.status === 'draft')
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return [...drafts, ...[...published].reverse()].map(view);
}

/** In effect today, else the next to start, else the last that ran, else the newest draft. */
export function defaultVersion(views: TtVersion[]): TtVersion | null {
  const upcoming = views
    .filter((v) => v.state === 'upcoming')
    .sort((a, b) => a.startsOn!.localeCompare(b.startsOn!));
  return (
    views.find((v) => v.state === 'current') ??
    upcoming[0] ??
    views.find((v) => v.state === 'past') ??
    views.find((v) => v.state === 'draft') ??
    null
  );
}

async function yearOf(db: Q, id: string): Promise<Year> {
  const y = await getAcademicYear(db as Db, id);
  if (!y) throw errors.notFound('Academic year');
  return y;
}

async function currentYear(db: Q): Promise<Year | null> {
  const cur = (await listAcademicYears(db as Db)).find((y) => y.isCurrent);
  return cur ? yearOf(db, cur.id) : null;
}

/** A year's versions as the caller may see them. */
async function viewsFor(db: Q, who: Principal | null, year: Year) {
  const all = versionViews(await versionRepo.ofYear(db, year.id), year);
  return who && !seesDrafts(who) ? all.filter((v) => v.status === 'published') : all;
}

/**
 * The version a bells / grid call is about: the one asked for (of `yearId` when given), else the
 * year's default. `who` null = a manager writing (drafts allowed). Null when the year has none.
 */
export async function pickVersion(
  db: Q,
  who: Principal | null,
  opts: { versionId?: string; yearId: string },
): Promise<TtVersion | null> {
  const year = await yearOf(db, opts.yearId);
  const views = await viewsFor(db, who, year);
  if (!opts.versionId) return defaultVersion(views);
  const v = views.find((x) => x.id === opts.versionId);
  if (v) return v;
  const row = await versionRepo.find(db, opts.versionId);
  if (
    row &&
    row.academicYearId !== opts.yearId &&
    (!who || seesDrafts(who) || row.status === 'published')
  )
    throw invalid('versionId', 'That timetable version is of another year.');
  throw errors.notFound('Timetable version');
}

/** The published version in effect on a day of a year (null: none covers it yet). */
export async function versionOn(db: Q, yearId: string, date: string): Promise<TtVersion | null> {
  const year = await yearOf(db, yearId);
  return (
    versionViews(await versionRepo.ofYear(db, year.id), year).find(
      (v) => v.status === 'published' && v.startsOn! <= date && date <= v.endsOn!,
    ) ?? null
  );
}

/** The current year's version a bell is added to; the year's first, published from its start. */
export async function versionForNewBell(
  ctx: PlatformContext,
  tx: Tx,
  versionId: string | undefined,
  meta: AuditRequestMeta,
): Promise<TtVersion> {
  if (versionId) {
    const row = await versionRepo.find(tx, versionId);
    if (!row) throw errors.notFound('Timetable version');
    return pickVersion(tx, null, { versionId, yearId: row.academicYearId }) as Promise<TtVersion>;
  }
  const year = await currentYear(tx);
  if (!year) throw errors.conflict('Add an academic year first.');
  const found = await pickVersion(tx, null, { yearId: year.id });
  if (found) return found;
  const row = await versionRepo.create(tx, {
    academicYearId: year.id,
    name: 'Timetable',
    status: 'published',
    startsOn: asDate(year.startDate),
    publishedAt: new Date(),
    publishedBy: meta.actorId,
    createdBy: meta.actorId,
    updatedBy: meta.actorId,
  });
  await auditVersion(ctx, tx, meta, {
    action: 'timetable.version.create',
    entityId: row.id,
    after: { name: row.name, status: 'published', startsOn: year.startDate, year: year.label },
  });
  return versionViews([(await versionRepo.find(tx, row.id))!], year)[0]!;
}

/** Versions that ran and ended are history: their bells and grid stay as they were. */
export function assertEditable(v: TtVersion) {
  if (v.state === 'past')
    throw errors.conflict(
      `${v.name} ended on ${dayLabel(v.endsOn!)} and stays as it was. Change a newer version.`,
    );
}

const auditVersion = (
  ctx: PlatformContext,
  tx: Tx,
  meta: AuditRequestMeta,
  e: { action: string; entityId: string; before?: unknown; after?: unknown },
) =>
  ctx.audit.record(tx, meta, {
    action: e.action,
    entity: 'tt_version',
    entityId: e.entityId,
    ...(e.before !== undefined ? { before: e.before } : {}),
    ...(e.after !== undefined ? { after: e.after } : {}),
  });

/**
 * Timetable versions (slice 3, timetable.md §13 (4)): the whole school's bells and weekly grid
 * for a year, drafted and published from a date; earlier ones stay for history.
 */
export function versionsService(ctx: PlatformContext) {
  const record = (tx: Tx, meta: AuditRequestMeta, e: Parameters<typeof auditVersion>[3]) =>
    auditVersion(ctx, tx, meta, e);
  const changed = () => ctx.sse.broadcast('timetable.changed', { id: null });

  /** A start date: in the year, a day no other published version starts on, history untouched. */
  function checkStart(year: Year, views: TtVersion[], selfId: string, date: string) {
    const today = todayIst();
    if (date < year.startDate || date > year.endDate)
      throw invalid(
        'startsOn',
        `Pick a day in ${year.label} (${dayLabel(year.startDate)} to ${dayLabel(year.endDate)}).`,
      );
    const others = views.filter((v) => v.status === 'published' && v.id !== selfId);
    const same = others.find((v) => v.startsOn === date);
    if (same) throw invalid('startsOn', `${same.name} already starts on that day.`);
    const ran = others.find((v) => v.startsOn! < today);
    if (date < today && ran)
      throw invalid(
        'startsOn',
        `Days before today already ran on ${ran.name}. Start today or later.`,
      );
  }

  /** Bells always; lessons only within a year (they belong to its sections). */
  async function copyInto(
    tx: Tx,
    from: VersionRow,
    toId: string,
    withLessons: boolean,
    actorId: string | null,
  ) {
    const { schedules, lessons } = await versionRepo.contents(tx, from.id);
    const periodMap = new Map<string, string>();
    for (const s of schedules) {
      const n = await versionRepo.createSchedule(tx, toId, { ...s, actorId });
      for (const [i, p] of s.plans.entries()) {
        const plan = await versionRepo.createPlan(tx, n.id, p.weekdays, i);
        for (const [j, x] of p.periods.entries()) {
          const np = await versionRepo.createPeriod(tx, plan.id, {
            position: j,
            name: x.name,
            kind: x.kind,
            startMin: x.startMin,
            endMin: x.endMin,
          });
          periodMap.set(x.id, np.id);
        }
      }
    }
    let copied = 0;
    for (const l of withLessons ? lessons : []) {
      const periodId = periodMap.get(l.periodId);
      if (!periodId) continue;
      await versionRepo.createLesson(
        tx,
        toId,
        { ...l, periodId, actorId },
        l.sections.map((s) => s.sectionId),
      );
      copied++;
    }
    return { bells: schedules.length, lessons: copied };
  }

  /** Where a new version copies from when the body doesn't say. */
  async function defaultSource(tx: Tx, year: Year) {
    const own = defaultVersion(versionViews(await versionRepo.ofYear(tx, year.id), year));
    if (own) return versionRepo.find(tx, own.id);
    const earlier = (await versionRepo.all(tx))
      .filter(
        (r) =>
          r.academicYearId !== year.id &&
          r.status === 'published' &&
          iso(r.startsOn)! < year.startDate,
      )
      .sort((a, b) => iso(b.startsOn)!.localeCompare(iso(a.startsOn)!));
    return earlier[0] ?? null;
  }

  async function load(tx: Q, id: string) {
    const row = await versionRepo.find(tx, id);
    if (!row) throw errors.notFound('Timetable version');
    const year = await yearOf(tx, row.academicYearId);
    const views = versionViews(await versionRepo.ofYear(tx, year.id), year);
    return { row, year, views, view: views.find((v) => v.id === id)! };
  }

  const audited = (v: { name: string; status: string; startsOn: string | null }) => ({
    name: v.name,
    status: v.status,
    startsOn: v.startsOn,
  });

  async function guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (isUniqueViolation(err))
        throw invalid('name', 'Another timetable version of this year has this name.');
      throw err;
    }
  }

  return {
    async list(who: Principal, yearId?: string): Promise<TtVersions> {
      const years = await listAcademicYears(ctx.db);
      const year = yearId ? await yearOf(ctx.db, yearId) : await currentYear(ctx.db);
      const data = year ? await viewsFor(ctx.db, who, year) : [];
      return {
        year: year
          ? { id: year.id, label: year.label, startDate: year.startDate, endDate: year.endDate }
          : null,
        years,
        data,
        defaultId: defaultVersion(data)?.id ?? null,
        today: todayIst(),
        canManage: seesDrafts(who),
      };
    },

    create: (body: CreateBody, meta: AuditRequestMeta) =>
      guarded(async () => {
        const id = await ctx.db.$transaction(async (tx) => {
          await bellRepo.lock(tx);
          await gridRepo.lock(tx);
          const year = body.yearId ? await yearOf(tx, body.yearId) : await currentYear(tx);
          if (!year) throw errors.conflict('Add an academic year first.');
          if (body.startsOn) checkStart(year, [], '', body.startsOn);
          let source: VersionRow | null = null;
          if (body.copyFromId) {
            source = await versionRepo.find(tx, body.copyFromId);
            if (!source) throw invalid('copyFromId', 'Pick a timetable version to copy.');
          } else if (body.copyFromId === undefined) source = await defaultSource(tx, year);
          const row = await versionRepo.create(tx, {
            academicYearId: year.id,
            name: body.name,
            status: 'draft',
            startsOn: body.startsOn ? asDate(body.startsOn) : null,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
          const copied = source
            ? await copyInto(tx, source, row.id, source.academicYearId === year.id, meta.actorId)
            : { bells: 0, lessons: 0 };
          await record(tx, meta, {
            action: 'timetable.version.create',
            entityId: row.id,
            after: {
              ...audited({ name: row.name, status: 'draft', startsOn: body.startsOn }),
              year: year.label,
              copiedFrom: source?.name ?? null,
              ...copied,
            },
          });
          return row.id;
        });
        changed();
        const { view } = await load(ctx.db, id);
        return view;
      }),

    update: (id: string, body: UpdateBody, meta: AuditRequestMeta) =>
      guarded(async () => {
        const saved = await ctx.db.$transaction(async (tx) => {
          await bellRepo.lock(tx);
          const { row, year, views, view } = await load(tx, id);
          const today = todayIst();
          if (view.status === 'published') {
            if (!body.startsOn)
              throw invalid('startsOn', 'A published timetable needs the day it starts.');
            if (body.startsOn !== view.startsOn) {
              if (view.startsOn! <= today)
                throw invalid(
                  'startsOn',
                  `It has been in use since ${dayLabel(view.startsOn!)}, so its start can't move.`,
                );
              checkStart(year, views, id, body.startsOn);
            }
          } else if (body.startsOn) checkStart(year, [], id, body.startsOn);
          if (body.name === row.name && body.startsOn === view.startsOn) return false;
          await versionRepo.update(tx, id, {
            name: body.name,
            startsOn: body.startsOn ? asDate(body.startsOn) : null,
            updatedBy: meta.actorId,
          });
          await record(tx, meta, {
            action: 'timetable.version.update',
            entityId: id,
            before: audited(view),
            after: audited({ ...view, ...body }),
          });
          return true;
        });
        if (saved) changed();
        return (await load(ctx.db, id)).view;
      }),

    async publish(id: string, meta: AuditRequestMeta) {
      await ctx.db.$transaction(async (tx) => {
        await bellRepo.lock(tx);
        const { year, views, view } = await load(tx, id);
        if (view.status !== 'draft') throw errors.conflict(`${view.name} is already published.`);
        if (!view.startsOn) throw invalid('startsOn', 'Pick the day it starts.');
        if (!view.bells)
          throw errors.conflict(`${view.name} has no bell schedule yet. Add one first.`);
        checkStart(year, views, id, view.startsOn);
        await versionRepo.update(tx, id, {
          status: 'published',
          publishedAt: new Date(),
          publishedBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await record(tx, meta, {
          action: 'timetable.version.publish',
          entityId: id,
          before: audited(view),
          after: audited({ ...view, status: 'published' }),
        });
      });
      changed();
      return (await load(ctx.db, id)).view;
    },

    async remove(id: string, meta: AuditRequestMeta) {
      await ctx.db.$transaction(async (tx) => {
        await bellRepo.lock(tx);
        await gridRepo.lock(tx);
        const { view } = await load(tx, id);
        if (view.status === 'published' && view.startsOn! <= todayIst())
          throw errors.conflict(
            `${view.name} has been in use since ${dayLabel(view.startsOn!)} and stays for history.`,
          );
        await versionRepo.remove(tx, id);
        await record(tx, meta, {
          action: 'timetable.version.delete',
          entityId: id,
          before: { ...audited(view), bells: view.bells, lessons: view.lessons },
        });
      });
      changed();
      return { ok: true as const };
    },
  };
}
