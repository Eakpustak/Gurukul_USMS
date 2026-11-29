import {
  closedReason,
  eachDate,
  NATIONAL_HOLIDAYS,
  type Calendar,
  type ClosedReason,
  type HolidayCreateSchema,
  type HolidayType,
  type TermsPutSchema,
  type WorkingWeek,
  type WorkingWeekPutSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { errors } from '../../../platform/errors/index.js';
import { calendarRepo } from '../repo/calendar.repo.js';

const toDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const fmt = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

type YearRow = NonNullable<Awaited<ReturnType<typeof calendarRepo.year>>>;
type HolidayRow = NonNullable<Awaited<ReturnType<typeof calendarRepo.findHoliday>>>;

const weekOf = (y: YearRow): WorkingWeek => ({
  weeklyOff: y.weeklyOff,
  offSaturdays: y.offSaturdays,
});
const plain = (h: HolidayRow) => ({
  title: h.title,
  startDate: iso(h.startDate),
  endDate: iso(h.endDate),
});

/** Builds the year's calendar with day counts. */
async function calendarOf(db: Db, y: YearRow): Promise<Calendar> {
  const [terms, holidays] = await Promise.all([
    calendarRepo.terms(db, y.id),
    calendarRepo.holidays(db, y.id),
  ]);
  const week = weekOf(y);
  const start = iso(y.startDate);
  const end = iso(y.endDate);
  const list = holidays.map(plain);
  let schoolDays = 0;
  const offByHoliday = new Set<string>();
  for (const d of eachDate(start, end)) {
    const why = closedReason(d, week, list);
    if (!why) schoolDays++;
    else if (why.kind === 'holiday' && !closedReason(d, week, [])) offByHoliday.add(d);
  }
  return {
    year: { id: y.id, label: y.label, startDate: start, endDate: end },
    week,
    terms: terms.map((t) => ({
      id: t.id,
      name: t.name,
      startDate: iso(t.startDate),
      endDate: iso(t.endDate),
    })),
    holidays: holidays.map((h) => {
      const p = plain(h);
      return {
        id: h.id,
        ...p,
        type: h.type as HolidayType,
        // Weekly offs inside a holiday aren't "lost" school days.
        schoolDaysOff: eachDate(p.startDate, p.endDate).filter((d) => !closedReason(d, week, []))
          .length,
      };
    }),
    summary: { schoolDays, holidayDays: offByHoliday.size },
  };
}

/* ------------------------------------------------------------ public API */

/**
 * Is the school open on `date` (YYYY-MM-DD)? Uses the academic year that contains the date;
 * a date outside every year counts as closed ("outside the academic year").
 * For attendance and anything else that must skip holidays and weekly offs.
 */
export async function schoolDay(
  db: Db,
  date: string,
): Promise<{ open: true } | { open: false; reason: ClosedReason | { kind: 'no-year' } }> {
  const y = await calendarRepo.yearOn(db, toDate(date));
  if (!y) return { open: false, reason: { kind: 'no-year' } };
  const holidays = (await calendarRepo.holidaysBetween(db, toDate(date), toDate(date))).map(plain);
  const why = closedReason(date, weekOf(y), holidays);
  return why ? { open: false, reason: why } : { open: true };
}

/** The academic year that contains `date`, or null. */
export async function academicYearOn(
  db: Db,
  date: string,
): Promise<{ id: string; label: string; startDate: string; endDate: string } | null> {
  const y = await calendarRepo.yearOn(db, toDate(date));
  return y
    ? { id: y.id, label: y.label, startDate: iso(y.startDate), endDate: iso(y.endDate) }
    : null;
}

/** School days from `from` to `to` (inclusive), skipping weekly offs, holidays and days outside a year. */
export async function schoolDays(db: Db, from: string, to: string): Promise<string[]> {
  const holidays = (await calendarRepo.holidaysBetween(db, toDate(from), toDate(to))).map(plain);
  const out: string[] = [];
  let year: YearRow | null = null;
  for (const d of eachDate(from, to)) {
    if (!year || d < iso(year.startDate) || d > iso(year.endDate))
      year = await calendarRepo.yearOn(db, toDate(d));
    if (year && !closedReason(d, weekOf(year), holidays)) out.push(d);
  }
  return out;
}

/** Holidays overlapping `from`..`to` (inclusive), by start date. For calendars elsewhere (events). */
export async function holidaysBetween(
  db: Db,
  from: string,
  to: string,
): Promise<
  Array<{ id: string; title: string; startDate: string; endDate: string; type: HolidayType }>
> {
  const rows = await calendarRepo.holidaysBetween(db, toDate(from), toDate(to));
  return rows
    .map((h) => ({ id: h.id, ...plain(h), type: h.type as HolidayType }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title));
}

/* --------------------------------------------------------------- service */

export function calendarService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('settings.changed', {});

  const yearOrFail = async (id: string) => {
    const y = await calendarRepo.year(ctx.db, id);
    if (!y) throw errors.notFound('Academic year');
    return y;
  };
  const inYear = (y: YearRow, start: string, end: string, what: string) => {
    if (start < iso(y.startDate) || end > iso(y.endDate)) {
      throw errors.conflict(
        `${what} must fall within ${y.label} (${fmt(iso(y.startDate))} – ${fmt(iso(y.endDate))}).`,
      );
    }
  };

  const holidayChecks = async (
    y: YearRow,
    h: { title: string; startDate: string; endDate: string },
    exceptId?: string,
  ) => {
    inYear(y, h.startDate, h.endDate, `"${h.title}"`);
    if (await calendarRepo.sameHoliday(ctx.db, y.id, h.title, toDate(h.startDate), exceptId)) {
      throw errors.conflict(`"${h.title}" on ${fmt(h.startDate)} is already on the calendar.`);
    }
  };

  return {
    async get(yearId: string) {
      return calendarOf(ctx.db, await yearOrFail(yearId));
    },

    async setWeek(
      yearId: string,
      body: z.output<typeof WorkingWeekPutSchema>,
      meta: AuditRequestMeta,
    ) {
      const y = await yearOrFail(yearId);
      await ctx.db.$transaction(async (tx) => {
        await calendarRepo.setWeek(tx, y.id, body.weeklyOff, body.offSaturdays, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'settings.calendar.week',
          entity: 'academic_year',
          entityId: y.id,
          before: weekOf(y),
          after: { year: y.label, ...body },
        });
      });
      changed();
      return calendarOf(ctx.db, await yearOrFail(yearId));
    },

    async setTerms(yearId: string, body: z.output<typeof TermsPutSchema>, meta: AuditRequestMeta) {
      const y = await yearOrFail(yearId);
      const terms = [...body.terms].sort((a, b) => a.startDate.localeCompare(b.startDate));
      terms.forEach((t, i) => {
        inYear(y, t.startDate, t.endDate, t.name);
        const prev = terms[i - 1];
        if (prev && t.startDate <= prev.endDate)
          throw errors.conflict(`${t.name} overlaps ${prev.name}.`);
      });
      const names = terms.map((t) => t.name.toLowerCase());
      if (new Set(names).size !== names.length)
        throw errors.conflict('Two terms have the same name.');
      await ctx.db.$transaction(async (tx) => {
        await calendarRepo.replaceTerms(
          tx,
          y.id,
          terms.map((t) => ({
            name: t.name,
            startDate: toDate(t.startDate),
            endDate: toDate(t.endDate),
          })),
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'settings.calendar.terms',
          entity: 'academic_year',
          entityId: y.id,
          after: {
            year: y.label,
            terms: terms.map((t) => `${t.name} ${t.startDate}…${t.endDate}`),
          },
        });
      });
      changed();
      return calendarOf(ctx.db, y);
    },

    async addHoliday(
      yearId: string,
      body: z.output<typeof HolidayCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const y = await yearOrFail(yearId);
      await holidayChecks(y, body);
      await ctx.db.$transaction(async (tx) => {
        const h = await calendarRepo.createHoliday(
          tx,
          {
            academicYearId: y.id,
            title: body.title,
            startDate: toDate(body.startDate),
            endDate: toDate(body.endDate),
            type: body.type,
          },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'settings.holiday.create',
          entity: 'holiday',
          entityId: h.id,
          after: { year: y.label, ...body },
        });
      });
      changed();
      return calendarOf(ctx.db, y);
    },

    /** Adds the fixed-date national holidays that fall in the year and aren't there yet. */
    async addNational(yearId: string, meta: AuditRequestMeta) {
      const y = await yearOrFail(yearId);
      const existing = await calendarRepo.holidays(ctx.db, y.id);
      const have = new Set(existing.map((h) => iso(h.startDate)));
      const start = iso(y.startDate);
      const end = iso(y.endDate);
      const toAdd: Array<{ title: string; date: string }> = [];
      for (let yr = Number(start.slice(0, 4)); yr <= Number(end.slice(0, 4)); yr++) {
        for (const n of NATIONAL_HOLIDAYS) {
          const date = `${yr}-${String(n.month).padStart(2, '0')}-${String(n.day).padStart(2, '0')}`;
          if (date >= start && date <= end && !have.has(date)) toAdd.push({ title: n.title, date });
        }
      }
      if (toAdd.length) {
        await ctx.db.$transaction(async (tx) => {
          for (const n of toAdd) {
            await calendarRepo.createHoliday(
              tx,
              {
                academicYearId: y.id,
                title: n.title,
                startDate: toDate(n.date),
                endDate: toDate(n.date),
                type: 'national',
              },
              meta.actorId,
            );
          }
          await ctx.audit.record(tx, meta, {
            action: 'settings.holiday.national',
            entity: 'academic_year',
            entityId: y.id,
            after: { year: y.label, added: toAdd.map((n) => `${n.title} ${n.date}`) },
          });
        });
        changed();
      }
      return calendarOf(ctx.db, y);
    },

    async updateHoliday(
      id: string,
      body: z.output<typeof HolidayCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const h = await calendarRepo.findHoliday(ctx.db, id);
      if (!h) throw errors.notFound('Holiday');
      const y = await yearOrFail(h.academicYearId);
      await holidayChecks(y, body, id);
      await ctx.db.$transaction(async (tx) => {
        await calendarRepo.updateHoliday(
          tx,
          id,
          {
            title: body.title,
            startDate: toDate(body.startDate),
            endDate: toDate(body.endDate),
            type: body.type,
          },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'settings.holiday.update',
          entity: 'holiday',
          entityId: id,
          before: { ...plain(h), type: h.type },
          after: body,
        });
      });
      changed();
      return calendarOf(ctx.db, y);
    },

    async removeHoliday(id: string, meta: AuditRequestMeta) {
      const h = await calendarRepo.findHoliday(ctx.db, id);
      if (!h) throw errors.notFound('Holiday');
      const y = await yearOrFail(h.academicYearId);
      await ctx.db.$transaction(async (tx) => {
        await calendarRepo.deleteHoliday(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'settings.holiday.delete',
          entity: 'holiday',
          entityId: id,
          before: { ...plain(h), type: h.type },
        });
      });
      changed();
      return calendarOf(ctx.db, y);
    },
  };
}

/** For re-dating a year: refuses when terms or holidays would end up outside it. */
export async function assertCalendarFits(db: Db, yearId: string, start: Date, end: Date) {
  const out = await calendarRepo.outside(db, yearId, start, end);
  const parts = [
    out.terms ? `${out.terms} ${out.terms === 1 ? 'term' : 'terms'}` : null,
    out.holidays ? `${out.holidays} ${out.holidays === 1 ? 'holiday' : 'holidays'}` : null,
  ].filter(Boolean);
  if (parts.length) {
    throw errors.conflict(
      `${parts.join(' and ')} would fall outside these dates. Move or remove them first.`,
    );
  }
}
