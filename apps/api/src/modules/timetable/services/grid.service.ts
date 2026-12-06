import {
  TIMETABLE_PERMISSIONS,
  WEEKDAY_SHORT,
  bellFor,
  fromMinutes,
  fullName,
  type CellPutSchema,
  type Grid,
  type Lesson,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import type { Db } from '../../../platform/db/index.js';
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { addSubjectTeacher, listActiveStaff, subjectTeachersOf } from '../../staff/index.js';
import { bellRepo, type ScheduleRow } from '../repo/timetable.repo.js';
import { gridRepo, type LessonRow } from '../repo/grid.repo.js';
import { bellView } from './bells.service.js';
import { assertEditable, pickVersion } from './versions.service.js';

type CellBody = z.output<typeof CellPutSchema>;
type Q = Db | Tx;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

interface SectionInfo {
  id: string;
  label: string;
  className: string;
  subjects: Map<string, { id: string; code: string; name: string }>;
  scheduleId: string | null;
}

/** A lesson as the clash check sees it, after the save. */
interface Planned {
  id: string | null;
  staffId: string | null;
  subjectCode: string;
  group: string | null;
  sections: string[];
  start: number;
  end: number;
  /** Index in the body, for lessons being saved. */
  at: number | null;
}

/**
 * The weekly grid (timetable slice 2, timetable.md §13 (2)–(3)): lessons per section, period and
 * weekday; combined lessons for several sections, split periods with groups; teacher and section
 * clashes refused by time.
 */
export function gridService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('timetable.changed', { id: null });

  /** The section's year: its sections with labels, subjects and the bell each is on. */
  async function yearContext(
    db: Q,
    place: NonNullable<Awaited<ReturnType<typeof getSectionPlacement>>>,
    versionId: string | null,
  ) {
    const sectionId = place.sectionId;
    const schedules = versionId ? await bellRepo.list(db, versionId) : [];
    const classes = await listYearClasses(db as Db, place.yearId);
    const sections = new Map<string, SectionInfo>();
    for (const c of classes)
      for (const s of c.sections)
        sections.set(s.id, {
          id: s.id,
          label: `${c.label}-${s.name}`,
          className: c.name,
          subjects: new Map(c.subjects.map((x) => [x.id, x])),
          scheduleId: bellFor(schedules, c.name)?.id ?? null,
        });
    return { place, schedules, sections, self: sections.get(sectionId)! };
  }

  const lessonView = (l: LessonRow, sections: Map<string, SectionInfo>): Lesson => ({
    id: l.id,
    weekday: l.weekday,
    periodId: l.periodId,
    subject: l.subject,
    teacher: l.staff ? { id: l.staff.id, name: fullName(l.staff) } : null,
    group: l.groupName,
    sections: l.sections
      .map((s) => sections.get(s.sectionId))
      .filter((s): s is SectionInfo => Boolean(s))
      .map((s) => ({ id: s.id, label: s.label })),
  });

  async function placement(db: Q, sectionId: string) {
    const place = await getSectionPlacement(db as Db, sectionId);
    if (!place) throw errors.notFound('Section');
    return place;
  }

  async function grid(who: Principal, sectionId: string, versionId?: string): Promise<Grid> {
    const db = ctx.db;
    const place = await placement(db, sectionId);
    const version = await pickVersion(db, who, { versionId, yearId: place.yearId });
    const { schedules, sections, self } = await yearContext(db, place, version?.id ?? null);
    const schedule = schedules.find((s) => s.id === self.scheduleId) ?? null;
    const assigned = await subjectTeachersOf(db, [sectionId]);
    return {
      version,
      section: {
        id: sectionId,
        label: self.label,
        classId: place.classId,
        className: place.className,
        yearId: place.yearId,
      },
      sections: [...sections.values()].map((s) => ({
        id: s.id,
        label: s.label,
        scheduleId: s.scheduleId,
      })),
      schedule: schedule ? bellView(schedule) : null,
      subjects: [...self.subjects.values()].map((x) => {
        const a = assigned.find((y) => y.subjectId === x.id);
        return {
          id: x.id,
          code: x.code,
          name: x.name,
          teacher: a ? { id: a.staffId, name: a.name } : null,
        };
      }),
      teachers: await listActiveStaff(db),
      lessons: version
        ? (await gridRepo.ofSection(db, version.id, sectionId)).map((l) => lessonView(l, sections))
        : [],
      canManage:
        scopeFor(who, TIMETABLE_PERMISSIONS.gridManage) !== null && version?.state !== 'past',
    };
  }

  /** The period on the section's bell, a teaching period on that weekday; else 400. */
  function findPeriod(schedule: ScheduleRow | undefined, periodId: string, weekday: number) {
    const plan = schedule?.plans.find((p) => p.periods.some((x) => x.id === periodId));
    const period = plan?.periods.find((x) => x.id === periodId);
    if (!schedule || !plan || !period)
      throw invalid('periodId', "That period isn't on this class's bell.");
    if (period.kind !== 'period') throw invalid('periodId', `${period.name} is a break.`);
    if (!plan.weekdays.includes(weekday))
      throw invalid(
        'periodId',
        `${period.name} isn't on ${WEEKDAY_SHORT[weekday - 1]} in ${schedule.name}.`,
      );
    return period;
  }

  const summary = (
    l: { subjectId: string; staffId: string | null; groupName: string | null; sections: string[] },
    self: SectionInfo,
    sections: Map<string, SectionInfo>,
    staffNames: Map<string, string>,
  ) => ({
    subject: self.subjects.get(l.subjectId)?.code ?? l.subjectId,
    teacher: l.staffId ? (staffNames.get(l.staffId) ?? l.staffId) : null,
    group: l.groupName,
    sections: l.sections.map((s) => sections.get(s)?.label ?? s).sort(),
  });

  async function putCell(
    who: Principal,
    sectionId: string,
    body: CellBody,
    meta: AuditRequestMeta,
  ) {
    let staffChanged = false;
    const saved = await ctx.db.$transaction(async (tx) => {
      // Same order as bell edits: bells, then the grid.
      await bellRepo.lock(tx);
      await gridRepo.lock(tx);
      const place = await placement(tx, sectionId);
      const version = await pickVersion(tx, null, {
        versionId: body.versionId,
        yearId: place.yearId,
      });
      if (version) assertEditable(version);
      const { schedules, sections, self } = await yearContext(tx, place, version?.id ?? null);
      const schedule = schedules.find((s) => s.id === self.scheduleId);
      if (!schedule) throw errors.conflict(`${self.label} has no bell schedule. Add one first.`);
      const period = findPeriod(schedule, body.periodId, body.weekday);
      const day = WEEKDAY_SHORT[body.weekday - 1]!;
      const when = `${day} ${fromMinutes(period.startMin)}–${fromMinutes(period.endMin)}`;

      const staff = await listActiveStaff(tx);
      const staffNames = new Map(staff.map((s) => [s.id, s.name]));
      const dayLessons = await gridRepo.onDay(tx, version!.id, body.weekday);
      const cell = dayLessons.filter(
        (l) => l.periodId === body.periodId && l.sections.some((s) => s.sectionId === sectionId),
      );

      // Each lesson: its own sections on the same bell, the subject they take, an active teacher.
      body.lessons.forEach((l, i) => {
        const at = `lessons.${i}`;
        if (l.id && !cell.some((c) => c.id === l.id))
          throw invalid(`${at}.id`, 'Not a lesson of this period.');
        if (!l.sectionIds.includes(sectionId))
          throw invalid(`${at}.sectionIds`, `The lesson must include ${self.label}.`);
        for (const sid of l.sectionIds) {
          const s = sections.get(sid);
          if (!s) throw invalid(`${at}.sectionIds`, 'That section is of another year.');
          if (s.scheduleId !== schedule.id)
            throw invalid(`${at}.sectionIds`, `${s.label} is on another bell.`);
          if (!s.subjects.has(l.subjectId))
            throw invalid(`${at}.subjectId`, `${s.label} doesn't take that subject.`);
        }
        if (l.teacherId && !staffNames.has(l.teacherId))
          throw invalid(`${at}.teacherId`, 'Pick a current staff member.');
        if (l.makeSubjectTeacher && !l.teacherId)
          throw invalid(`${at}.teacherId`, 'Pick the teacher to make subject teacher.');
      });

      // The day after the save, for the clash check.
      const sent = new Set(body.lessons.flatMap((l) => (l.id ? [l.id] : [])));
      const world: Planned[] = [];
      for (const l of dayLessons) {
        if (sent.has(l.id)) continue;
        let secs = l.sections.map((s) => s.sectionId);
        if (cell.some((c) => c.id === l.id)) secs = secs.filter((s) => s !== sectionId);
        if (!secs.length) continue;
        world.push({
          id: l.id,
          staffId: l.staffId,
          subjectCode: l.subject.code,
          group: l.groupName,
          sections: secs,
          start: l.period.startMin,
          end: l.period.endMin,
          at: null,
        });
      }
      body.lessons.forEach((l, i) =>
        world.push({
          id: l.id ?? null,
          staffId: l.teacherId,
          subjectCode: self.subjects.get(l.subjectId)!.code,
          group: l.group,
          sections: l.sectionIds,
          start: period.startMin,
          end: period.endMin,
          at: i,
        }),
      );
      const label = (m: Planned) => {
        const secs = m.sections.map((s) => sections.get(s)?.label ?? 'another section').join(' + ');
        return `${secs} ${m.subjectCode}${m.group ? ` (${m.group})` : ''}`;
      };
      const overlaps = (a: Planned, b: Planned) => a !== b && a.start < b.end && b.start < a.end;
      for (const l of world) {
        if (l.at === null) continue;
        const at = `lessons.${l.at}`;
        if (l.staffId) {
          const hit = world.find((m) => overlaps(l, m) && m.staffId === l.staffId);
          if (hit) {
            const span = `${day} ${fromMinutes(hit.start)}–${fromMinutes(hit.end)}`;
            throw invalid(
              `${at}.teacherId`,
              `${staffNames.get(l.staffId)} teaches ${label(hit)} then (${span}).`,
            );
          }
        }
        for (const sid of l.sections) {
          const others = world.filter((m) => overlaps(l, m) && m.sections.includes(sid));
          const allGroups = l.group !== null && others.every((m) => m.group !== null);
          if (others.length && !allGroups) {
            const s = sections.get(sid)!;
            const o = others[0]!;
            throw invalid(
              `${at}.sectionIds`,
              `${s.label} has ${o.subjectCode}${o.group ? ` (${o.group})` : ''} then (${when}).`,
            );
          }
        }
      }

      // Nothing changed → nothing written.
      const norm = (
        xs: Array<{
          subjectId: string;
          staffId: string | null;
          groupName: string | null;
          sections: string[];
        }>,
      ) =>
        JSON.stringify(
          xs
            .map((x) => ({ ...x, sections: [...x.sections].sort() }))
            .sort((a, b) => (a.groupName ?? '').localeCompare(b.groupName ?? '')),
        );
      const beforeCell = cell.map((c) => ({
        subjectId: c.subjectId,
        staffId: c.staffId,
        groupName: c.groupName,
        sections: c.sections.map((s) => s.sectionId),
      }));
      const afterCell = body.lessons.map((l) => ({
        subjectId: l.subjectId,
        staffId: l.teacherId,
        groupName: l.group,
        sections: l.sectionIds,
      }));
      const wantsTeacher = body.lessons.some((l) => l.makeSubjectTeacher);
      if (!wantsTeacher && norm(beforeCell) === norm(afterCell)) return false;

      for (const c of cell) {
        if (sent.has(c.id)) continue;
        if (c.sections.length > 1) await gridRepo.removeSection(tx, c.id, sectionId);
        else await gridRepo.remove(tx, c.id);
      }
      for (const l of body.lessons) {
        const data = { subjectId: l.subjectId, staffId: l.teacherId, groupName: l.group };
        if (l.id)
          await gridRepo.update(tx, l.id, { ...data, updatedBy: meta.actorId }, l.sectionIds);
        else
          await gridRepo.create(
            tx,
            {
              ...data,
              versionId: version!.id,
              weekday: body.weekday,
              periodId: body.periodId,
              createdBy: meta.actorId,
            },
            l.sectionIds,
          );
      }

      // Make the teacher the subject teacher where nobody is (this section must have none).
      for (const l of body.lessons) {
        if (!l.makeSubjectTeacher || !l.teacherId) continue;
        const assigned = await subjectTeachersOf(tx, l.sectionIds);
        const mine = assigned.find((a) => a.sectionId === sectionId && a.subjectId === l.subjectId);
        if (mine && mine.staffId !== l.teacherId)
          throw errors.conflict(
            `${self.subjects.get(l.subjectId)!.code} in ${self.label} already has a subject teacher: ${mine.name}.`,
          );
        for (const sid of l.sectionIds) {
          if (assigned.some((a) => a.sectionId === sid && a.subjectId === l.subjectId)) continue;
          await addSubjectTeacher(tx, {
            staffId: l.teacherId,
            sectionId: sid,
            subjectId: l.subjectId,
            actorId: meta.actorId,
          });
          staffChanged = true;
          await ctx.audit.record(tx, meta, {
            action: 'staff.teaching.add',
            entity: 'staff',
            entityId: l.teacherId,
            after: {
              teaches: `${sections.get(sid)!.label} ${self.subjects.get(l.subjectId)!.code}`,
              from: 'timetable',
            },
          });
        }
      }

      await ctx.audit.record(tx, meta, {
        action: 'timetable.cell.set',
        entity: 'tt_cell',
        entityId: sectionId,
        before: {
          version: version!.name,
          section: self.label,
          day,
          period: period.name,
          lessons: beforeCell.map((x) => summary(x, self, sections, staffNames)),
        },
        after: {
          version: version!.name,
          section: self.label,
          day,
          period: period.name,
          lessons: afterCell.map((x) => summary(x, self, sections, staffNames)),
        },
      });
      return true;
    });
    if (saved) {
      changed();
      if (staffChanged) ctx.sse.broadcast('staff.changed', { id: null });
    }
    return grid(who, sectionId, body.versionId);
  }

  return { grid, putCell };
}
