import {
  WEEKDAYS,
  fromMinutes,
  todayIst,
  type TeacherLesson,
  type TeacherWeek,
  type TodayClasses,
} from '@usms/shared';
import type { PlatformContext, Principal } from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { academicYearOn, listAcademicYears, schoolDay } from '../../core-settings/index.js';
import { getStaffCard, listActiveStaff, staffOfUser } from '../../staff/index.js';
import { bellRepo } from '../repo/timetable.repo.js';
import { gridRepo, type LessonRow } from '../repo/grid.repo.js';
import { versionRepo } from '../repo/version.repo.js';
import { coverService } from './cover.service.js';
import { pickVersion, versionOn } from './versions.service.js';

/**
 * Teacher views (timetable slice 4): any teacher's week in a version, and the caller's own
 * classes on a day from the version in effect that day.
 */
export function teachersService(ctx: PlatformContext) {
  /** Section labels of a year ("Class 8-A"). */
  async function labels(db: Db, yearId: string) {
    const map = new Map<string, string>();
    for (const c of await listYearClasses(db, yearId))
      for (const s of c.sections) map.set(s.id, `${c.label}-${s.name}`);
    return map;
  }

  const view = (l: LessonRow, names: Map<string, string>): TeacherLesson => ({
    id: l.id,
    weekday: l.weekday,
    periodId: l.periodId,
    periodName: l.period.name,
    start: fromMinutes(l.period.startMin),
    end: fromMinutes(l.period.endMin),
    subject: l.subject,
    group: l.groupName,
    sections: l.sections
      .map((s) => ({ id: s.sectionId, label: names.get(s.sectionId) ?? 'Another section' }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  });

  /** Lessons sorted by day and time (the repo sorts by start only within a period's bell). */
  const ordered = (xs: TeacherLesson[]) =>
    [...xs].sort(
      (a, b) =>
        a.weekday - b.weekday ||
        a.start.localeCompare(b.start) ||
        (a.group ?? '').localeCompare(b.group ?? ''),
    );

  return {
    async week(who: Principal, staffId?: string, versionId?: string): Promise<TeacherWeek> {
      const db = ctx.db;
      const [me, teachers] = await Promise.all([staffOfUser(db, who.userId), listActiveStaff(db)]);
      const id = staffId ?? me?.id ?? teachers[0]?.id;
      const teacher = id ? await getStaffCard(db, id) : null;
      if (staffId && !teacher) throw errors.notFound('Staff member');

      let yearId = (await listAcademicYears(db)).find((y) => y.isCurrent)?.id;
      if (versionId) {
        const row = await versionRepo.find(db, versionId);
        if (!row) throw errors.notFound('Timetable version');
        yearId = row.academicYearId;
      }
      const version = yearId ? await pickVersion(db, who, { versionId, yearId }) : null;

      let lessons: TeacherLesson[] = [];
      const days = new Set<number>();
      if (version && teacher) {
        const names = await labels(db, version.yearId);
        lessons = ordered(
          (await gridRepo.ofTeacher(db, version.id, teacher.id)).map((l) => view(l, names)),
        );
        for (const s of await bellRepo.list(db, version.id))
          for (const p of s.plans) for (const d of p.weekdays) days.add(d);
      }
      for (const l of lessons) days.add(l.weekday);
      return {
        version,
        teacher,
        meId: me?.id ?? null,
        teachers,
        days: WEEKDAYS.filter((d) => days.has(d)),
        lessons,
        periodsPerWeek: new Set(lessons.map((l) => `${l.weekday}:${l.periodId}`)).size,
      };
    },

    /** The caller's substitutions from today for two weeks. */
    async myCovers(who: Principal) {
      const me = await staffOfUser(ctx.db, who.userId);
      return coverService(ctx).mine(me?.id ?? null, todayIst());
    },

    async today(who: Principal, date = todayIst()): Promise<TodayClasses> {
      const db = ctx.db;
      const me = await staffOfUser(db, who.userId);
      const base = {
        date,
        isStaff: Boolean(me),
        version: null,
        lessons: [],
        covering: [],
        coveredLessonIds: [],
      };
      const day = await schoolDay(db, date);
      if (!day.open) return { ...base, closed: day.reason };
      const year = await academicYearOn(db, date);
      const version = year ? await versionOn(db, year.id, date) : null;
      if (!year || !version) return { ...base, closed: { kind: 'no-timetable' } };
      const weekday = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
      const names = me ? await labels(db, year.id) : new Map<string, string>();
      const lessons = me
        ? ordered(
            (await gridRepo.ofTeacher(db, version.id, me.id, weekday)).map((l) => view(l, names)),
          )
        : [];
      return {
        ...base,
        ...(me ? await coverService(ctx).forTeacher(me.id, date) : {}),
        closed: null,
        version: { id: version.id, name: version.name },
        lessons,
      };
    },
  };
}
