import {
  DIARY_PERMISSIONS,
  todayIst,
  type DiaryNoteInputSchema,
  type DiaryNotes,
  familyLink,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { getSectionPlacement, sectionSubjects } from '../../academics/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { academicYearOn } from '../../core-settings/index.js';
import { parentLogins, sectionRoster } from '../../students/index.js';
import { diaryRepo, fromDbDate } from '../repo/diary.repo.js';

const P = DIARY_PERMISSIONS;
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

/**
 * Notes about chosen children (diary.md §13 (14)–(17)). They go to each child's own parents at
 * once, apart from the class page. Office anywhere; a class teacher in their section; a subject
 * teacher for their own subject. The text stays out of the audit log and the notification.
 */
export function diaryNotesService(ctx: PlatformContext) {
  const db = ctx.db;

  /** The section, and what the user may write there this year. */
  async function access(who: Principal, sectionId: string) {
    const place = await getSectionPlacement(db, sectionId);
    const year = await academicYearOn(db, todayIst());
    if (!place) throw errors.notFound('Section');
    const scope = scopeFor(who, P.write);
    const all = scope === 'all';
    const own = scope === 'own-class';
    const [classSecs, pairs] = await Promise.all([
      own ? ctx.scopes.classSections(who.userId, place.yearId) : Promise.resolve<string[]>([]),
      own ? ctx.scopes.subjectSections(who.userId, place.yearId) : Promise.resolve([]),
    ]);
    const subjects = new Set(
      pairs.filter((p) => p.sectionId === sectionId).map((p) => p.subjectId),
    );
    const general = all || classSecs.includes(sectionId);
    if (!general && !subjects.size) throw errors.forbidden(`${P.write} (own class)`);
    return { general, subjects, year, current: year?.id === place.yearId };
  }

  async function list(who: Principal, q: { sectionId: string; date: string }): Promise<DiaryNotes> {
    const a = await access(who, q.sectionId);
    const [roster, notes] = await Promise.all([
      sectionRoster(db, q.sectionId),
      diaryRepo.notes(db, q.sectionId, q.date),
    ]);
    return {
      students: roster.map((s) => ({ id: s.studentId, name: s.name, rollNo: s.rollNo })),
      data: notes
        .filter((n) => a.general || n.createdBy === who.userId)
        .map((n) => ({
          id: n.id,
          studentId: n.studentId,
          studentName: [n.student.firstName, n.student.lastName].filter(Boolean).join(' '),
          subjectName: n.subject?.name ?? null,
          text: n.text,
          createdAt: n.createdAt.toISOString(),
          canRemove: a.current,
        })),
    };
  }

  return {
    list,

    async send(
      who: Principal,
      body: z.output<typeof DiaryNoteInputSchema>,
      meta: AuditRequestMeta,
    ): Promise<DiaryNotes> {
      const a = await access(who, body.sectionId);
      const { year } = a;
      if (!year || !a.current) throw invalid('sectionId', 'Choose a section of this academic year');
      if (body.date > todayIst())
        throw invalid('date', 'The diary can’t be written for a day ahead');
      if (body.date < year.startDate) throw invalid('date', 'Choose a day of this academic year');
      const subjectId = body.subjectId ?? null;
      if (!a.general && !(subjectId && a.subjects.has(subjectId)))
        throw errors.forbidden(`${P.write} (own subject or own class)`);
      if (subjectId && !(await sectionSubjects(db, body.sectionId)).some((s) => s.id === subjectId))
        throw invalid('subjectId', 'This subject isn’t taught in that class');
      const roster = new Set((await sectionRoster(db, body.sectionId)).map((s) => s.studentId));
      if (body.studentIds.some((id) => !roster.has(id)))
        throw invalid('studentIds', 'Choose students of this section');
      const [logins, holders] = await Promise.all([
        parentLogins(db, body.studentIds),
        usersHolding(db, P.childRead, ['parent']),
      ]);
      const mayRead = new Set(holders.map((u) => u.id));

      await db.$transaction(async (tx) => {
        for (const studentId of body.studentIds) {
          const note = await diaryRepo.addNote(tx, {
            academicYearId: year.id,
            sectionId: body.sectionId,
            studentId,
            date: new Date(`${body.date}T00:00:00Z`),
            subjectId,
            text: body.text,
            createdBy: meta.actorId,
          });
          const child = logins.find((l) => l.studentId === studentId);
          const told = await notify(tx, {
            userIds: (child?.userIds ?? []).filter((id) => mayRead.has(id)),
            type: 'diary.note.sent',
            title: child
              ? words('A note in the diary about {name}', { name: child.firstName })
              : words('A note in the diary about your child'),
            body: words('Open the diary to read it.'),
            link: familyLink('diary.child', studentId),
            data: { noteId: note.id, studentId },
            dedupeKey: `diary.note:${note.id}`,
          });
          await ctx.audit.record(tx, meta, {
            action: 'diary.note.send',
            entity: 'diary_note',
            entityId: note.id,
            after: {
              studentId,
              sectionId: body.sectionId,
              date: body.date,
              subjectId,
              notified: told,
            },
          });
        }
      });
      return list(who, body);
    },

    /** Takes a note back: the writer, the section's class teacher or the office. */
    async remove(who: Principal, id: string, meta: AuditRequestMeta): Promise<DiaryNotes> {
      const n = await diaryRepo.note(db, id);
      if (!n || n.removedAt) throw errors.notFound('Diary note');
      const a = await access(who, n.sectionId);
      if (!a.general && n.createdBy !== who.userId) throw errors.notFound('Diary note');
      if (!a.current) throw errors.conflict('Diary pages of past years can’t be changed.');
      await db.$transaction(async (tx) => {
        const { count } = await diaryRepo.removeNote(tx, id, meta.actorId);
        if (!count) throw errors.notFound('Diary note');
        await ctx.audit.record(tx, meta, {
          action: 'diary.note.remove',
          entity: 'diary_note',
          entityId: id,
          before: { studentId: n.studentId, sectionId: n.sectionId, date: fromDbDate(n.date) },
        });
      });
      return list(who, { sectionId: n.sectionId, date: fromDbDate(n.date) });
    },
  };
}
