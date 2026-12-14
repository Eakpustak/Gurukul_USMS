import {
  HOSTEL_PERMISSIONS as P,
  todayIst,
  type HostelStay,
  type HostelStays,
  type HostelStayCreateSchema,
  type HostelStayEndSchema,
  type HostelStayMoveSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { Db } from '../../../platform/db/index.js';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { errors } from '../../../platform/errors/index.js';
import { academicYearOn, getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { studentsInYear } from '../../students/index.js';
import { hostelRepo as repo } from '../repo/hostel.repo.js';
import { invalid } from './setup.service.js';

type Row = NonNullable<Awaited<ReturnType<typeof repo.stay>>>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => ymd(new Date(day(s).getTime() + n * 86_400_000));

/** The year's 12 charging months (YYYY-MM) from the month it starts in. */
export function yearMonths(startDate: string): string[] {
  const y = Number(startDate.slice(0, 4));
  const m = Number(startDate.slice(5, 7)) - 1;
  return Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(y, m + i, 1)).toISOString().slice(0, 7),
  );
}
const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

export interface StayMonth {
  /** YYYY-MM */
  month: string;
  /** The room type's monthly fee; null when it isn't set. */
  feePaise: number | null;
}

/**
 * Months each boarder stays in a year and the fee for each (hostel.md §13 (2)): a month is
 * charged in full if they stay any night of it, at the room type of the bed they have on its
 * first day, or else the first bed they get in it (a move counts from the next month).
 */
export async function stayMonths(
  db: Db,
  year: { id: string; startDate: string; endDate: string },
  studentIds?: string[],
): Promise<Map<string, StayMonth[]>> {
  const rows = await repo.forFees(db, year.id, studentIds);
  const byStudent = new Map<string, typeof rows>();
  for (const r of rows) byStudent.set(r.studentId, [...(byStudent.get(r.studentId) ?? []), r]);
  const out = new Map<string, StayMonth[]>();
  for (const [studentId, spans] of byStudent) {
    const list: StayMonth[] = [];
    for (const month of yearMonths(year.startDate)) {
      const first = `${month}-01` < year.startDate ? year.startDate : `${month}-01`;
      const last = lastDay(month) > year.endDate ? year.endDate : lastDay(month);
      if (first > last) continue;
      const s =
        spans.find(
          (x) => ymd(x.startsOn) <= first && (x.endsOn === null || ymd(x.endsOn) >= first),
        ) ??
        spans
          .filter((x) => ymd(x.startsOn) > first && ymd(x.startsOn) <= last)
          .sort((a, b) => a.startsOn.getTime() - b.startsOn.getTime())[0];
      if (s) list.push({ month, feePaise: s.bed.room.roomType.monthlyFeePaise });
    }
    if (list.length) out.set(studentId, list);
  }
  return out;
}

/** Who has which bed, per year (hostel.md slice 2, §13 (1)). */
export function staysService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('hostel.changed', {});

  async function view(rows: Row[], yearId: string | null): Promise<HostelStay[]> {
    const byYear = new Map<string, Row[]>();
    for (const r of rows) byYear.set(r.yearId, [...(byYear.get(r.yearId) ?? []), r]);
    const names = new Map<string, Awaited<ReturnType<typeof studentsInYear>>>();
    for (const [y, list] of byYear)
      names.set(
        y,
        await studentsInYear(
          db,
          list.map((r) => r.studentId),
          yearId ?? y,
        ),
      );
    return rows.map((r) => {
      const s = names.get(r.yearId)?.get(r.studentId);
      return {
        id: r.id,
        yearId: r.yearId,
        student: {
          id: r.studentId,
          name: s?.name ?? 'Student',
          admissionNo: s?.admissionNo ?? '',
          classLabel: s?.placement ? `${s.placement.classLabel} ${s.placement.sectionName}` : null,
        },
        bed: {
          id: r.bed.id,
          label: r.bed.label,
          room: r.bed.room.name,
          block: r.bed.room.block.name,
        },
        roomType: r.bed.room.roomType.name,
        monthlyFeePaise: r.bed.room.roomType.monthlyFeePaise,
        startsOn: ymd(r.startsOn),
        endsOn: r.endsOn ? ymd(r.endsOn) : null,
        endReason: r.endReason,
      };
    });
  }
  const one = async (id: string) => {
    const r = await repo.stay(db, id);
    if (!r) throw errors.notFound('Stay');
    return (await view([r], null))[0]!;
  };

  /** The bed is in use (room and block too) and nobody has it on or after `from`. */
  async function bedFree(bedId: string, from: string, exceptStayId?: string) {
    const bed = await repo.bed(db, bedId);
    if (!bed) throw invalid('bedId', 'Not one of the hostel’s beds');
    if (!bed.active || !bed.room.active || !bed.room.block.active)
      throw invalid('bedId', 'This bed isn’t in use');
    const clash = (await repo.staysOfBed(db, bedId)).find(
      (s) => s.id !== exceptStayId && (s.endsOn === null || ymd(s.endsOn) >= from),
    );
    if (clash)
      throw errors.conflict(
        `Bed ${bed.room.name}-${bed.label} is taken${clash.endsOn ? ` until ${ymd(clash.endsOn)}` : ''}.`,
      );
    return bed;
  }

  return {
    async list(who: Principal, q: { yearId?: string; view: 'now' | 'all' }): Promise<HostelStays> {
      const today = todayIst();
      const year = q.yearId
        ? await getAcademicYear(db, q.yearId)
        : ((await academicYearOn(db, today)) ??
          (await listAcademicYears(db)).find((y) => y.isCurrent) ??
          null);
      if (q.yearId && !year) throw errors.notFound('Academic year');
      const rows = year
        ? await repo.stays(db, year.id, q.view === 'now' ? day(today) : undefined)
        : [];
      return {
        year: year ? { id: year.id, label: year.label } : null,
        data: (await view(rows, year?.id ?? null)).sort(
          (a, b) =>
            a.bed.block.localeCompare(b.bed.block) ||
            a.bed.room.localeCompare(b.bed.room, undefined, { numeric: true }) ||
            a.bed.label.localeCompare(b.bed.label) ||
            a.startsOn.localeCompare(b.startsOn),
        ),
        canManage: who.permissions.has(P.stayManage),
      };
    },

    /** Gives a student a bed from a night in the year; one stay at a time. */
    async create(b: z.output<typeof HostelStayCreateSchema>, meta: AuditRequestMeta) {
      const year = await academicYearOn(db, b.startsOn);
      if (!year) throw invalid('startsOn', 'This day isn’t in any academic year');
      const s = (await studentsInYear(db, [b.studentId], year.id)).get(b.studentId);
      if (!s) throw errors.notFound('Student');
      if (s.status !== 'active')
        throw invalid('studentId', `${s.name} isn’t on the school’s roll.`);
      if (!s.placement) throw invalid('studentId', `${s.name} isn’t in a class in ${year.label}.`);
      const id = await db.$transaction(async (tx) => {
        await repo.lockStays(tx);
        const mine = await repo.staysOfStudent(tx, b.studentId, year.id);
        if (mine.some((x) => x.endsOn === null || ymd(x.endsOn) >= b.startsOn))
          throw errors.conflict(`${s.name} already has a bed then; move or end that stay.`);
        await bedFree(b.bedId, b.startsOn);
        const row = await repo.createStay(tx, {
          yearId: year.id,
          studentId: b.studentId,
          bedId: b.bedId,
          startsOn: day(b.startsOn),
          createdBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'hostel.stay.create',
          entity: 'hos_stay',
          entityId: row.id,
          after: { studentId: b.studentId, bedId: b.bedId, startsOn: b.startsOn, yearId: year.id },
        });
        return row.id;
      });
      changed();
      return one(id);
    },

    /** Another bed from a night: the stay ends the night before and a new one starts. */
    async move(id: string, b: z.output<typeof HostelStayMoveSchema>, meta: AuditRequestMeta) {
      const cur = await repo.stay(db, id);
      if (!cur) throw errors.notFound('Stay');
      if (cur.endsOn) throw errors.conflict('This stay has ended; give a new bed instead.');
      if (b.from <= ymd(cur.startsOn))
        throw invalid('from', 'Move from a night after the stay started');
      const year = await getAcademicYear(db, cur.yearId);
      if (!year || b.from > year.endDate) throw invalid('from', 'Must be in the same year');
      if (b.bedId === cur.bedId) throw invalid('bedId', 'Choose another bed');
      const newId = await db.$transaction(async (tx) => {
        await repo.lockStays(tx);
        await bedFree(b.bedId, b.from);
        const last = addDays(b.from, -1);
        if (
          !(await repo.endStay(tx, id, {
            endsOn: day(last),
            endReason: 'Moved',
            endedBy: meta.actorId,
          }))
        )
          throw errors.conflict('This stay just changed; reload.');
        const row = await repo.createStay(tx, {
          yearId: cur.yearId,
          studentId: cur.studentId,
          bedId: b.bedId,
          startsOn: day(b.from),
          createdBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'hostel.stay.move',
          entity: 'hos_stay',
          entityId: row.id,
          before: { stayId: id, bedId: cur.bedId },
          after: { bedId: b.bedId, from: b.from },
        });
        return row.id;
      });
      changed();
      return one(newId);
    },

    /** The last night in the hostel, with a reason. */
    async end(id: string, b: z.output<typeof HostelStayEndSchema>, meta: AuditRequestMeta) {
      const cur = await repo.stay(db, id);
      if (!cur) throw errors.notFound('Stay');
      if (b.endsOn < ymd(cur.startsOn))
        throw invalid('endsOn', 'Can’t end before the stay started');
      if (cur.endsOn && ymd(cur.endsOn) <= b.endsOn)
        throw errors.conflict('This stay already ends by then.');
      const year = await getAcademicYear(db, cur.yearId);
      if (year && b.endsOn > year.endDate) throw invalid('endsOn', `Must be by ${year.endDate}`);
      await db.$transaction(async (tx) => {
        if (
          !(await repo.endStay(tx, id, {
            endsOn: day(b.endsOn),
            endReason: b.reason,
            endedBy: meta.actorId,
          }))
        )
          throw errors.conflict('This stay just changed; reload.');
        await ctx.audit.record(tx, meta, {
          action: 'hostel.stay.end',
          entity: 'hos_stay',
          entityId: id,
          before: { endsOn: cur.endsOn ? ymd(cur.endsOn) : null },
          after: { endsOn: b.endsOn, reason: b.reason },
        });
      });
      changed();
      return one(id);
    },
  };
}
