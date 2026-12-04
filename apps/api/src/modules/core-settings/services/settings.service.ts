import {
  formatNumber,
  NUMBER_SERIES,
  NUMBER_SERIES_DEFAULT,
  periodOf,
  type NumberSeriesKey,
  type NumberSeriesPutSchema,
  type Reset,
  type YearContext,
} from '@usms/shared';
import type {
  AcademicYear,
  SchoolProfile,
  SchoolProfilePatchSchema,
  AcademicYearCreateSchema,
  AcademicYearPatchSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Tx } from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { settingsRepo } from '../repo/settings.repo.js';
import { assertCalendarFits } from './calendar.service.js';

type ProfileRow = NonNullable<Awaited<ReturnType<typeof settingsRepo.findProfile>>>;
type YearRow = NonNullable<Awaited<ReturnType<typeof settingsRepo.findYear>>>;

/** `YYYY-MM-DD` ↔ UTC midnight, which is how Prisma maps Postgres `date`. */
const toDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const fromDate = (d: Date) => d.toISOString().slice(0, 10);

const toProfile = (r: ProfileRow): SchoolProfile => ({
  name: r.name,
  address: r.address,
  affiliationNo: r.affiliationNo,
  udiseCode: r.udiseCode,
  phone: r.phone,
  email: r.email,
  website: r.website,
  board: r.board as SchoolProfile['board'],
  boardName: r.boardName,
  updatedAt: r.updatedAt.toISOString(),
});

const toYear = (r: YearRow): AcademicYear => ({
  id: r.id,
  label: r.label,
  startDate: fromDate(r.startDate),
  endDate: fromDate(r.endDate),
  isCurrent: r.isCurrent,
});

/** Creates the profile row from SCHOOL_NAME on first boot/seed. Never overwrites edits. */
export async function ensureSchoolProfile(db: Db, name: string) {
  await settingsRepo.createProfile(db, name);
}

/** Name and contact details for printables (ID cards, receipts). */
export async function getSchoolContact(db: Db, fallbackName: string) {
  const p = await settingsRepo.findProfile(db);
  return {
    name: p?.name ?? fallbackName,
    address: p?.address ?? null,
    phone: p?.phone ?? null,
    /** For printed documents (report cards). */
    affiliationNo: p?.affiliationNo ?? null,
    udiseCode: p?.udiseCode ?? null,
    boardName: p?.boardName ?? (p?.board ? p.board.toUpperCase() : null),
  };
}

/** What every client needs on load (API.md §4 bootstrap). */
export async function getBootstrapSettings(db: Db, fallbackName: string) {
  const [profile, year] = await Promise.all([
    settingsRepo.findProfile(db),
    settingsRepo.findCurrentYear(db),
  ]);
  return { school: { name: profile?.name ?? fallbackName }, academicYear: year ?? null };
}

/** `id` → that year; no id → the current year. Null when it doesn't exist. Public API for modules. */
export async function resolveAcademicYear(db: Db, id?: string) {
  if (!id) return settingsRepo.findCurrentYear(db);
  const y = await settingsRepo.findYear(db, id);
  return y ? { id: y.id, label: y.label } : null;
}

/** Every academic year, newest first: id, label, current or not (year pickers in other modules). */
export async function listAcademicYears(db: Db) {
  return (await settingsRepo.listYears(db)).map((y) => ({
    id: y.id,
    label: y.label,
    isCurrent: y.isCurrent,
  }));
}

/** One year with dates, for modules that need to order years (rollover, promotion). */
export async function getAcademicYear(db: Db, id: string) {
  const y = await settingsRepo.findYear(db, id);
  return y ? toYear(y) : null;
}

/* ------------------------------------------------------------- numbering */

async function seriesOf(db: Db | Tx, key: NumberSeriesKey) {
  const row = await settingsRepo.findSeries(db, key);
  return row ? { pattern: row.pattern, reset: row.reset as Reset } : NUMBER_SERIES_DEFAULT[key];
}

const yearContext = (y: { label: string; startDate: string }): YearContext => ({
  label: y.label,
  startYear: Number(y.startDate.slice(0, 4)),
});

/** The current year as a numbering context (label + start year), or null. */
export async function currentYearContext(db: Db): Promise<YearContext | null> {
  const current = await settingsRepo.findCurrentYear(db);
  const y = current ? await getAcademicYear(db, current.id) : null;
  return y ? yearContext(y) : null;
}

interface NumberOptions {
  /** Skip numbers that are already in use (e.g. typed by hand or imported). */
  exists: (value: string) => Promise<boolean>;
  /** Plain "{SEQ}" pattern only: where a brand-new counter starts (the highest plain number in use). */
  startAfter?: number;
}

/** Continuing after existing plain numbers only makes sense for "{SEQ}" itself. */
const plainStart = (pattern: string, opts: NumberOptions) =>
  pattern === '{SEQ}' ? (opts.startAfter ?? 0) : 0;

/** What the next number would be, without using it up. */
export async function peekNumber(
  db: Db,
  key: NumberSeriesKey,
  year: YearContext,
  opts: NumberOptions,
) {
  const s = await seriesOf(db, key);
  let n =
    ((await settingsRepo.lastValue(db, key, periodOf(s.reset, year))) ??
      plainStart(s.pattern, opts)) + 1;
  for (let guard = 0; guard < 1000; guard++, n++) {
    const value = formatNumber(s.pattern, n, year);
    if (!(await opts.exists(value))) return value;
  }
  throw new AppError(
    'CONFLICT',
    409,
    'Could not find a free number. Check the numbering settings.',
  );
}

/** Hands out the next free number (inside the caller's transaction). */
export async function takeNumber(
  tx: Tx,
  key: NumberSeriesKey,
  year: YearContext,
  opts: NumberOptions,
) {
  const s = await seriesOf(tx, key);
  const period = periodOf(s.reset, year);
  for (let guard = 0; guard < 1000; guard++) {
    const n = await settingsRepo.increment(tx, key, period, plainStart(s.pattern, opts));
    const value = formatNumber(s.pattern, n, year);
    if (!(await opts.exists(value))) return value;
  }
  throw new AppError(
    'CONFLICT',
    409,
    'Could not find a free number. Check the numbering settings.',
  );
}

/** Years are 1–18 months long and never overlap, so "which year is this date in" has one answer. */
const MAX_DAYS = 548;

export function createSettingsService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('settings.changed', {});

  const checkYear = async (
    label: string | undefined,
    start: Date,
    end: Date,
    exceptId?: string,
  ) => {
    if ((end.getTime() - start.getTime()) / 86_400_000 > MAX_DAYS) {
      throw errors.conflict('An academic year can be at most 18 months long.');
    }
    if (label) {
      const same = await settingsRepo.findYearByLabel(ctx.db, label);
      if (same && same.id !== exceptId) throw errors.conflict(`${label} already exists.`);
    }
    const overlap = await settingsRepo.findOverlap(ctx.db, start, end, exceptId);
    if (overlap) throw errors.conflict(`These dates overlap ${overlap.label}.`);
  };

  const getNumbering = async () => {
    const year = await currentYearContext(ctx.db);
    const data = [];
    for (const key of NUMBER_SERIES) {
      const s = await seriesOf(ctx.db, key);
      const last = year ? await settingsRepo.lastValue(ctx.db, key, periodOf(s.reset, year)) : null;
      const nextValue = (last ?? 0) + 1;
      data.push({
        key,
        ...s,
        nextValue,
        preview: year ? formatNumber(s.pattern, nextValue, year) : null,
      });
    }
    return { data };
  };

  return {
    async getProfile(): Promise<SchoolProfile> {
      const row =
        (await settingsRepo.findProfile(ctx.db)) ??
        (await settingsRepo.createProfile(ctx.db, ctx.config.SCHOOL_NAME));
      return toProfile(row);
    },

    async updateProfile(
      patch: z.output<typeof SchoolProfilePatchSchema>,
      meta: AuditRequestMeta,
    ): Promise<SchoolProfile> {
      await ensureSchoolProfile(ctx.db, ctx.config.SCHOOL_NAME);
      const data = Object.fromEntries(
        Object.entries(patch).filter(([, v]) => v !== undefined),
      ) as Record<string, string | null>;
      const row = await ctx.db.$transaction(async (tx) => {
        const before = toProfile((await settingsRepo.findProfile(tx))!);
        const after = toProfile(await settingsRepo.updateProfile(tx, data, meta.actorId));
        await ctx.audit.record(tx, meta, {
          action: 'settings.profile.update',
          entity: 'school_profile',
          before,
          after,
        });
        await ctx.events.publish(tx, 'settings.profile.updated', { fields: Object.keys(data) });
        return after;
      });
      changed();
      return row;
    },

    async listYears(): Promise<AcademicYear[]> {
      return (await settingsRepo.listYears(ctx.db)).map(toYear);
    },

    async createYear(
      body: z.output<typeof AcademicYearCreateSchema>,
      meta: AuditRequestMeta,
    ): Promise<AcademicYear> {
      const start = toDate(body.startDate);
      const end = toDate(body.endDate);
      await checkYear(body.label, start, end);
      const year = await ctx.db.$transaction(async (tx) => {
        let row = await settingsRepo.createYear(
          tx,
          { label: body.label, startDate: start, endDate: end },
          meta.actorId,
        );
        // The first year a school adds becomes current — there's nothing else it could be.
        const hasCurrent = await settingsRepo.findCurrentYear(tx);
        if (body.makeCurrent || !hasCurrent) {
          row = await settingsRepo.setCurrentYear(tx, row.id, meta.actorId);
        }
        const after = toYear(row);
        await ctx.audit.record(tx, meta, {
          action: 'settings.year.create',
          entity: 'academic_year',
          entityId: row.id,
          after,
        });
        if (after.isCurrent) {
          await ctx.events.publish(tx, 'settings.year.current_changed', { id: row.id });
        }
        return after;
      });
      changed();
      return year;
    },

    async updateYear(
      id: string,
      patch: z.output<typeof AcademicYearPatchSchema>,
      meta: AuditRequestMeta,
    ): Promise<AcademicYear> {
      const existing = await settingsRepo.findYear(ctx.db, id);
      if (!existing) throw errors.notFound('Academic year');
      const start = patch.startDate ? toDate(patch.startDate) : existing.startDate;
      const end = patch.endDate ? toDate(patch.endDate) : existing.endDate;
      if (end <= start) throw errors.conflict('The year must end after it starts.');
      await checkYear(patch.label, start, end, id);
      await assertCalendarFits(ctx.db, id, start, end);
      const year = await ctx.db.$transaction(async (tx) => {
        const after = toYear(
          await settingsRepo.updateYear(
            tx,
            id,
            { label: patch.label, startDate: start, endDate: end },
            meta.actorId,
          ),
        );
        await ctx.audit.record(tx, meta, {
          action: 'settings.year.update',
          entity: 'academic_year',
          entityId: id,
          before: toYear(existing),
          after,
        });
        return after;
      });
      changed();
      return year;
    },

    async makeCurrent(id: string, meta: AuditRequestMeta): Promise<AcademicYear> {
      const existing = await settingsRepo.findYear(ctx.db, id);
      if (!existing) throw errors.notFound('Academic year');
      if (existing.isCurrent) return toYear(existing);
      const year = await ctx.db.$transaction(async (tx) => {
        const previous = await settingsRepo.findCurrentYear(tx);
        const after = toYear(await settingsRepo.setCurrentYear(tx, id, meta.actorId));
        await ctx.audit.record(tx, meta, {
          action: 'settings.year.current',
          entity: 'academic_year',
          entityId: id,
          before: { current: previous?.label ?? null },
          after: { current: after.label },
        });
        await ctx.events.publish(tx, 'settings.year.current_changed', {
          id,
          previousId: previous?.id ?? null,
        });
        return after;
      });
      changed();
      return year;
    },

    /* ---------------------------------------------------------- numbering */

    getNumbering,

    async putSeries(
      key: NumberSeriesKey,
      body: z.output<typeof NumberSeriesPutSchema>,
      meta: AuditRequestMeta,
    ) {
      const year = await currentYearContext(ctx.db);
      await ctx.db.$transaction(async (tx) => {
        const before = await seriesOf(tx, key);
        await settingsRepo.upsertSeries(
          tx,
          key,
          { pattern: body.pattern, reset: body.reset },
          meta.actorId,
        );
        if (body.nextValue !== undefined && year) {
          await settingsRepo.setLastValue(tx, key, periodOf(body.reset, year), body.nextValue - 1);
        }
        await ctx.audit.record(tx, meta, {
          action: 'settings.numbering.update',
          entity: 'number_series',
          entityId: key,
          before,
          after: { pattern: body.pattern, reset: body.reset, nextValue: body.nextValue ?? null },
        });
      });
      changed();
      return getNumbering();
    },
  };
}
