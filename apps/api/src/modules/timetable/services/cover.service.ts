import {
  fromMinutes,
  fullName,
  type CoverAway,
  type CoverDay,
  type CoverFree,
  type CoverPeriod,
  type CoverPut,
  type CoverReason,
  type CoverReport,
  type MyCovers,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
import { listYearClasses } from '../../academics/index.js';
import { notify } from '../../core-notifications/index.js';
import { academicYearOn, schoolDay } from '../../core-settings/index.js';
import { approvedLeaveOn } from '../../leave/index.js';
import { getStaffCard, listActiveStaff, staffUserIds } from '../../staff/index.js';
import { coverRepo, fromDbDate, type CoverRow } from '../repo/cover.repo.js';
import { gridRepo, type LessonRow } from '../repo/grid.repo.js';
import { versionOn } from './versions.service.js';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const weekdayOf = (date: string) =>
  ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const overlaps = (
  a: { startMin: number; endMin: number },
  b: { startMin: number; endMin: number },
) => a.startMin < b.endMin && b.startMin < a.endMin;
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/**
 * Substitutes (timetable slice 5, timetable.md §13 (8)–(11)): the office or principal covers an
 * away teacher's periods on a date with a teacher who is free then; the substitute is told and
 * sees the period on Today's classes; a daily list and a monthly count per teacher.
 */
export function coverService(ctx: PlatformContext) {
  const db = ctx.db;

  /** The timetable in effect on a school day, with that weekday's lessons and section labels. */
  async function dayOf(date: string) {
    const day = await schoolDay(db, date);
    if (!day.open) return { closed: day.reason } as const;
    const year = await academicYearOn(db, date);
    const version = year ? await versionOn(db, year.id, date) : null;
    if (!year || !version) return { closed: { kind: 'no-timetable' as const } } as const;
    const labels = new Map<string, string>();
    for (const c of await listYearClasses(db, year.id))
      for (const s of c.sections) labels.set(s.id, `${c.label}-${s.name}`);
    const lessons = await gridRepo.onDay(db, version.id, weekdayOf(date));
    return { closed: null, version, labels, lessons } as const;
  }

  const leaveOn = (date: string) =>
    ctx.registry.isEnabled('leave') ? approvedLeaveOn(db, date, date) : Promise.resolve([]);

  const sectionsOf = (l: LessonRow, labels: Map<string, string>) =>
    l.sections.map((s) => labels.get(s.sectionId) ?? 'Another section').sort();

  const coverView = (c: CoverRow) => ({
    id: c.id,
    substitute: { id: c.substitute.id, name: fullName(c.substitute) },
    reason: c.reason as CoverReason,
    note: c.note,
  });

  /** Active teachers free in a lesson's period on a date, fair-share order. */
  async function freeFor(
    date: string,
    lesson: LessonRow,
    lessons: LessonRow[],
    covers: CoverRow[],
    away: string[],
  ): Promise<CoverFree['data']> {
    const busy = new Set<string>();
    if (lesson.staffId) busy.add(lesson.staffId);
    for (const l of lessons)
      if (l.staffId && overlaps(l.period, lesson.period)) busy.add(l.staffId);
    for (const c of covers) {
      // Away teachers stay away all day; a substitute is busy in an overlapping period.
      busy.add(c.absentId);
      if (c.lessonId !== lesson.id && overlaps(c, lesson.period)) busy.add(c.substituteId);
    }
    for (const l of await leaveOn(date)) busy.add(l.staffId);
    for (const id of away) busy.add(id);

    const monday = addDays(date, 1 - weekdayOf(date));
    const [staff, taken, knows] = await Promise.all([
      listActiveStaff(db),
      coverRepo.takenBetween(db, monday, addDays(monday, 6)),
      (async () => {
        const ids = new Set<string>();
        for (const s of lesson.sections)
          for (const l of await gridRepo.ofSection(db, lesson.versionId, s.sectionId))
            if (l.staffId) ids.add(l.staffId);
        return ids;
      })(),
    ]);
    return staff
      .filter((s) => !busy.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.name,
        designation: s.designation,
        thisWeek: taken.get(s.id) ?? 0,
        knowsClass: knows.has(s.id),
      }))
      .sort(
        (a, b) =>
          a.thisWeek - b.thisWeek ||
          Number(b.knowsClass) - Number(a.knowsClass) ||
          a.name.localeCompare(b.name),
      );
  }

  async function tellSubstitute(
    tx: Parameters<typeof notify>[0],
    c: CoverRow,
    kind: 'assigned' | 'removed',
  ) {
    const users = await staffUserIds(tx, [c.substituteId]);
    const userId = users.get(c.substituteId);
    if (!userId) return 0;
    const when = dayFmt.format(c.date);
    const what = [
      `${c.periodName} ${fromMinutes(c.startMin)}–${fromMinutes(c.endMin)}`,
      c.subjectName + (c.groupName ? ` (${c.groupName})` : ''),
      c.sections.join(', '),
    ].join(' · ');
    return notify(tx, {
      userIds: [userId],
      type: `timetable.cover.${kind}`,
      title:
        kind === 'assigned'
          ? `Substitute on ${when}: ${c.periodName}`
          : `No longer substituting on ${when}: ${c.periodName}`,
      body: kind === 'assigned' ? `${what} · for ${fullName(c.absent)}` : what,
      link: '/timetable/teachers',
      data: { coverId: c.id, date: fromDbDate(c.date) },
      dedupeKey: `timetable.cover.${kind}:${c.id}:${Date.now()}`,
    });
  }

  const covering = (c: CoverRow) => ({
    id: c.id,
    start: fromMinutes(c.startMin),
    end: fromMinutes(c.endMin),
    periodName: c.periodName,
    subjectName: c.subjectName,
    group: c.groupName,
    sections: c.sections,
    forName: fullName(c.absent),
  });

  const audited = (c: CoverRow) => ({
    date: fromDbDate(c.date),
    lessonId: c.lessonId,
    absentId: c.absentId,
    substituteId: c.substituteId,
    reason: c.reason,
    period: c.periodName,
  });

  return {
    /** The board for a day: every away teacher's periods with their substitutes. */
    async day(date: string): Promise<CoverDay> {
      const teachers = (await listActiveStaff(db)).map((s) => ({ id: s.id, name: s.name }));
      const d = await dayOf(date);
      const empty = { date, version: null, away: [], teachers, covered: 0, open: 0 };
      if (d.closed) return { ...empty, closed: d.closed };
      const [covers, leave, marked] = await Promise.all([
        coverRepo.onDate(db, date),
        leaveOn(date),
        coverRepo.awayOn(db, date),
      ]);
      const byLesson = new Map(covers.filter((c) => c.lessonId).map((c) => [c.lessonId!, c]));

      const names = new Map(teachers.map((t) => [t.id, t.name]));
      for (const c of covers) names.set(c.absent.id, fullName(c.absent));
      const ids: string[] = [];
      const add = (id: string) => (ids.includes(id) ? null : ids.push(id));
      for (const l of leave) add(l.staffId);
      for (const c of covers) add(c.absentId);
      for (const id of marked) add(id);
      for (const id of ids)
        if (!names.has(id)) names.set(id, (await getStaffCard(db, id))?.name ?? 'Former staff');

      const away = ids.map((id) => {
        const lv = leave.find((l) => l.staffId === id);
        const periods = d.lessons
          .filter((l) => l.staffId === id)
          .sort((a, b) => a.period.startMin - b.period.startMin)
          .map((l): CoverPeriod => {
            const c = byLesson.get(l.id);
            return {
              lessonId: l.id,
              periodName: l.period.name,
              start: fromMinutes(l.period.startMin),
              end: fromMinutes(l.period.endMin),
              subjectName: l.subject.name,
              group: l.groupName,
              sections: sectionsOf(l, d.labels),
              cover: c ? coverView(c) : null,
            };
          });
        return {
          staff: { id, name: names.get(id)! },
          leave: lv ? { typeName: lv.typeName, halfDay: lv.halfDay } : null,
          marked: marked.includes(id),
          periods,
        };
      });
      const all = away.flatMap((a) => a.periods);
      const covered = all.filter((p) => p.cover).length;
      return {
        date,
        closed: null,
        version: { id: d.version.id, name: d.version.name },
        away,
        teachers,
        covered,
        open: all.length - covered,
      };
    },

    async free(date: string, lessonId: string): Promise<CoverFree> {
      const d = await dayOf(date);
      if (d.closed) throw invalid('date', 'Not a school day with a timetable');
      const lesson = d.lessons.find((l) => l.id === lessonId);
      if (!lesson) throw errors.notFound('Lesson on that day');
      const [covers, away] = await Promise.all([
        coverRepo.onDate(db, date),
        coverRepo.awayOn(db, date),
      ]);
      return { data: await freeFor(date, lesson, d.lessons, covers, away) };
    },

    async assign(body: CoverPut, meta: AuditRequestMeta) {
      const id = await db.$transaction(async (tx) => {
        await coverRepo.lockDate(tx, body.date);
        const d = await dayOf(body.date);
        if (d.closed) throw invalid('date', 'Not a school day with a timetable');
        const lesson = d.lessons.find((l) => l.id === body.lessonId);
        if (!lesson) throw errors.notFound('Lesson on that day');
        if (!lesson.staffId) throw invalid('lessonId', 'No teacher in this period');
        if (body.substituteId === lesson.staffId)
          throw invalid('substituteId', 'That is the away teacher');
        const covers = await coverRepo.onDate(tx, body.date);
        const away = await coverRepo.awayOn(tx, body.date);
        const free = await freeFor(body.date, lesson, d.lessons, covers, away);
        if (!free.some((s) => s.id === body.substituteId)) {
          const card = await getStaffCard(tx, body.substituteId);
          if (!card) throw errors.notFound('Staff member');
          throw errors.conflict(`${card.name} isn't free then`);
        }
        const before = covers.find((c) => c.lessonId === lesson.id) ?? null;
        const saved = await coverRepo.upsert(tx, lesson.id, body.date, {
          absentId: lesson.staffId,
          substituteId: body.substituteId,
          reason: body.reason,
          note: body.note ?? null,
          periodName: lesson.period.name,
          startMin: lesson.period.startMin,
          endMin: lesson.period.endMin,
          subjectName: lesson.subject.name,
          groupName: lesson.groupName,
          sections: sectionsOf(lesson, d.labels),
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        let told = 0;
        if (before && before.substituteId !== saved.substituteId)
          told += await tellSubstitute(tx, before, 'removed');
        if (!before || before.substituteId !== saved.substituteId)
          told += await tellSubstitute(tx, saved, 'assigned');
        await ctx.audit.record(tx, meta, {
          action: before ? 'timetable.cover.change' : 'timetable.cover.assign',
          entity: 'timetable_cover',
          entityId: saved.id,
          before: before ? audited(before) : undefined,
          after: { ...audited(saved), notified: told },
        });
        return saved.id;
      });
      const row = (await coverRepo.find(db, id))!;
      return coverView(row);
    },

    /**
     * Marks a teacher away for a day. They can't substitute then, so periods they were going to
     * take are open again and they are told.
     */
    async markAway(body: CoverAway, meta: AuditRequestMeta) {
      const card = await getStaffCard(db, body.staffId);
      if (!card) throw errors.notFound('Staff member');
      const d = await dayOf(body.date);
      if (d.closed) throw invalid('date', 'Not a school day with a timetable');
      return db.$transaction(async (tx) => {
        await coverRepo.lockDate(tx, body.date);
        if ((await coverRepo.awayOn(tx, body.date)).includes(body.staffId)) return { freed: 0 };
        await coverRepo.markAway(tx, body.date, body.staffId, meta.actorId);
        const taking = (await coverRepo.onDate(tx, body.date)).filter(
          (c) => c.substituteId === body.staffId,
        );
        for (const c of taking) {
          await coverRepo.remove(tx, c.id);
          const told = await tellSubstitute(tx, c, 'removed');
          await ctx.audit.record(tx, meta, {
            action: 'timetable.cover.remove',
            entity: 'timetable_cover',
            entityId: c.id,
            before: { ...audited(c), notified: told },
          });
        }
        await ctx.audit.record(tx, meta, {
          action: 'timetable.away.mark',
          entity: 'staff',
          entityId: body.staffId,
          after: { date: body.date, freed: taking.length },
        });
        return { freed: taking.length };
      });
    },

    async unmarkAway(body: CoverAway, meta: AuditRequestMeta) {
      await db.$transaction(async (tx) => {
        await coverRepo.lockDate(tx, body.date);
        const { count } = await coverRepo.unmarkAway(tx, body.date, body.staffId);
        if (!count) throw errors.notFound('Away teacher');
        await ctx.audit.record(tx, meta, {
          action: 'timetable.away.unmark',
          entity: 'staff',
          entityId: body.staffId,
          before: { date: body.date },
        });
      });
    },

    async remove(id: string, meta: AuditRequestMeta) {
      await db.$transaction(async (tx) => {
        const c = await coverRepo.find(tx, id);
        if (!c) throw errors.notFound('Substitute');
        await coverRepo.lockDate(tx, fromDbDate(c.date));
        await coverRepo.remove(tx, id);
        const told = await tellSubstitute(tx, c, 'removed');
        await ctx.audit.record(tx, meta, {
          action: 'timetable.cover.remove',
          entity: 'timetable_cover',
          entityId: id,
          before: { ...audited(c), notified: told },
        });
      });
    },

    /** Per teacher in a month: substitutions taken and own periods covered. */
    async report(month: string): Promise<CoverReport> {
      const from = `${month}-01`;
      const end = new Date(`${from}T00:00:00Z`);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      const rows = await coverRepo.between(db, from, end.toISOString().slice(0, 10));
      const by = new Map<
        string,
        { staff: { id: string; name: string }; taken: number; coveredFor: number }
      >();
      const row = (p: CoverRow['absent']) => {
        if (!by.has(p.id))
          by.set(p.id, { staff: { id: p.id, name: fullName(p) }, taken: 0, coveredFor: 0 });
        return by.get(p.id)!;
      };
      for (const c of rows) {
        row(c.substitute).taken += 1;
        row(c.absent).coveredFor += 1;
      }
      return {
        month,
        total: rows.length,
        data: [...by.values()].sort(
          (a, b) =>
            b.taken - a.taken ||
            b.coveredFor - a.coveredFor ||
            a.staff.name.localeCompare(b.staff.name),
        ),
      };
    },

    /** The caller's substitutions from today for two weeks (teacher timetable page). */
    async mine(staffId: string | null, from: string): Promise<MyCovers> {
      if (!staffId) return { data: [] };
      const rows = await coverRepo.between(db, from, addDays(from, 13));
      return {
        data: rows
          .filter((c) => c.substituteId === staffId)
          .sort((a, b) => +a.date - +b.date || a.startMin - b.startMin)
          .map((c) => ({ date: fromDbDate(c.date), ...covering(c) })),
      };
    },

    /** For Today's classes: what the caller covers that day and which of theirs is covered. */
    async forTeacher(staffId: string, date: string) {
      const covers = await coverRepo.onDate(db, date);
      return {
        covering: covers.filter((c) => c.substituteId === staffId).map(covering),
        coveredLessonIds: covers
          .filter((c) => c.absentId === staffId && c.lessonId)
          .map((c) => c.lessonId!),
      };
    },
  };
}
