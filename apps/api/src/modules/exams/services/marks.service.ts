import {
  EXAMS_PERMISSIONS,
  todayIst,
  type ExamSettings,
  type MarkCode,
  type MarkSheet,
  type MarkSheetList,
  type MarkSheetPutSchema,
  type MarkSheetSummary,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { rosterCounts, sectionRoster, studentsInYear } from '../../students/index.js';
import { examsRepo, fromDbDate, type MarkRow } from '../repo/exams.repo.js';
import { examsService } from './exams.service.js';

type PutBody = z.output<typeof MarkSheetPutSchema>;

const P = EXAMS_PERMISSIONS;
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const showDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));
const cell = (m: Pick<MarkRow, 'marks' | 'code'> | undefined) => ({
  marks: m?.marks == null ? null : Number(m.marks),
  code: (m?.code ?? null) as MarkCode | null,
});

/**
 * Marks entry (exams slice 2, rules in exams.md §13): one mark sheet = one paper × one section of
 * its class. A student gets marks (0 … max, halves when the school allows) or a code AB / ML / EX.
 * Who may enter: `exams:marks:enter` with scope all, or own-class = subject teacher of that
 * subject in that section, or class teacher of the section. Submit / check / lock come next.
 */
export function marksService(ctx: PlatformContext) {
  const exams = examsService(ctx);

  async function halfMarks() {
    return (await examsRepo.settings(ctx.db))?.halfMarks ?? false;
  }

  /** May this user enter marks of `subjectId` in `sectionId`? Null = every sheet. */
  async function allowedFor(who: Principal, yearId: string) {
    const scope = scopeFor(who, P.marksEnter);
    if (scope === 'all') return null;
    if (scope !== 'own-class') return () => false;
    const [classSecs, subj] = await Promise.all([
      ctx.scopes.classSections(who.userId, yearId),
      ctx.scopes.subjectSections(who.userId, yearId),
    ]);
    const cls = new Set(classSecs);
    const pairs = new Set(subj.map((x) => `${x.sectionId}:${x.subjectId}`));
    return (sectionId: string, subjectId: string) =>
      cls.has(sectionId) || pairs.has(`${sectionId}:${subjectId}`);
  }

  /** The paper, its exam and the section, checked to belong together and to the caller. */
  async function sheetOf(who: Principal, paperId: string, sectionId: string) {
    const paper = await examsRepo.findPaper(ctx.db, paperId);
    const place = paper ? await getSectionPlacement(ctx.db, sectionId) : null;
    if (!paper || !place || place.classId !== paper.classId) throw errors.notFound('Mark sheet');
    const exam = await examsRepo.find(ctx.db, paper.examId);
    if (!exam) throw errors.notFound('Mark sheet');
    const allowed = await allowedFor(who, exam.academicYearId);
    if (allowed && !allowed(sectionId, paper.subjectId)) throw errors.forbidden(P.marksEnter);
    return { paper, place, exam };
  }

  async function build(who: Principal, paperId: string, sectionId: string): Promise<MarkSheet> {
    const { paper, place, exam } = await sheetOf(who, paperId, sectionId);
    const roster = await sectionRoster(ctx.db, sectionId);
    const marks = await examsRepo.marks(
      ctx.db,
      paperId,
      sectionId,
      roster.map((r) => r.studentId),
    );
    const byStudent = new Map(marks.map((m) => [m.studentId, m]));
    const onRoster = new Set(roster.map((r) => r.studentId));
    const leftIds = marks.filter((m) => !onRoster.has(m.studentId)).map((m) => m.studentId);
    const left = await studentsInYear(ctx.db, leftIds, exam.academicYearId);
    const date = fromDbDate(paper.date);
    const rows: MarkSheet['rows'] = [
      ...roster.map((r) => ({
        studentId: r.studentId,
        name: r.name,
        admissionNo: r.admissionNo,
        rollNo: r.rollNo,
        inSection: true,
        ...cell(byStudent.get(r.studentId)),
      })),
      ...leftIds
        .map((id) => left.get(id))
        .filter((s) => s !== undefined)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((s) => ({
          studentId: s.studentId,
          name: s.name,
          admissionNo: s.admissionNo,
          rollNo: null,
          inSection: false,
          ...cell(byStudent.get(s.studentId)),
        })),
    ];
    return {
      exam: await exams.summary(exam.id),
      sheet: {
        paperId,
        subject: paper.subject,
        classId: place.classId,
        classLabel: place.classLabel,
        sectionId,
        sectionName: place.sectionName,
        date,
        maxMarks: paper.maxMarks,
        students: roster.length,
        entered: roster.filter((r) => byStudent.has(r.studentId)).length,
      },
      passMarks: paper.passMarks,
      halfMarks: await halfMarks(),
      open: todayIst() >= date,
      rows,
    };
  }

  return {
    /** Mark sheets of an exam the caller may enter. */
    async list(who: Principal, examId: string): Promise<MarkSheetList> {
      const detail = await exams.get(who, examId);
      const allowed = await allowedFor(who, detail.year.id);
      const classes = await listYearClasses(ctx.db, detail.year.id);
      const sheets: Array<Omit<MarkSheetSummary, 'students' | 'entered'> & { order: number }> = [];
      classes.forEach((c, order) => {
        const papers = detail.classes.find((x) => x.id === c.id)?.papers ?? [];
        for (const s of c.sections)
          for (const p of papers) {
            if (allowed && !allowed(s.id, p.subjectId)) continue;
            const subject = c.subjects.find((x) => x.id === p.subjectId)!;
            sheets.push({
              order,
              paperId: p.id,
              subject: { id: subject.id, code: subject.code, name: subject.name },
              classId: c.id,
              classLabel: c.label,
              sectionId: s.id,
              sectionName: s.name,
              date: p.date,
              maxMarks: p.maxMarks,
            });
          }
      });
      const [roster, entered] = await Promise.all([
        rosterCounts(ctx.db, [...new Set(sheets.map((s) => s.sectionId))]),
        examsRepo.enteredCounts(ctx.db, [...new Set(sheets.map((s) => s.paperId))]),
      ]);
      return {
        exam: detail.exam,
        data: sheets
          .sort(
            (a, b) =>
              a.order - b.order ||
              a.sectionName.localeCompare(b.sectionName) ||
              a.date.localeCompare(b.date) ||
              a.subject.code.localeCompare(b.subject.code),
          )
          .map(({ order: _o, ...s }) => ({
            ...s,
            students: roster.get(s.sectionId) ?? 0,
            entered: entered.get(`${s.paperId}:${s.sectionId}`) ?? 0,
          })),
      };
    },

    get: build,

    /** Save changed rows of a sheet; marks and code both null clears a mark. */
    async put(
      who: Principal,
      paperId: string,
      sectionId: string,
      body: PutBody,
      meta: AuditRequestMeta,
    ): Promise<MarkSheet> {
      const { paper, place, exam } = await sheetOf(who, paperId, sectionId);
      const date = fromDbDate(paper.date);
      if (todayIst() < date)
        throw errors.conflict(`Marks open on ${showDay(date)}, the day of the paper.`);
      const half = await halfMarks();
      const roster = new Set((await sectionRoster(ctx.db, sectionId)).map((r) => r.studentId));
      const seen = new Set<string>();
      body.marks.forEach((m, i) => {
        if (!roster.has(m.studentId))
          throw invalid(`marks.${i}.studentId`, `Not in ${place.classLabel} ${place.sectionName}.`);
        if (seen.has(m.studentId))
          throw invalid(`marks.${i}.studentId`, 'This student is in the list twice.');
        seen.add(m.studentId);
        if (m.marks === null) return;
        if (m.marks > paper.maxMarks)
          throw invalid(`marks.${i}.marks`, `More than ${paper.maxMarks}`);
        if (!half && !Number.isInteger(m.marks))
          throw invalid(`marks.${i}.marks`, 'Whole marks only');
      });

      const changed = await ctx.db.$transaction(async (tx) => {
        await examsRepo.lockPaper(tx, paperId);
        const before = new Map(
          (await examsRepo.marks(tx, paperId, sectionId, [...seen])).map((m) => [m.studentId, m]),
        );
        const diff = body.marks.filter((m) => {
          const b = before.get(m.studentId);
          const was = cell(b);
          return (
            was.marks !== m.marks ||
            was.code !== m.code ||
            // Marked in another section before moving here: the sheet it belongs to changes.
            (b !== undefined && b.sectionId !== sectionId && (m.marks !== null || m.code !== null))
          );
        });
        if (!diff.length) return false;
        const clear = diff.filter((m) => m.marks === null && m.code === null);
        if (clear.length)
          await examsRepo.deleteMarks(
            tx,
            paperId,
            clear.map((m) => m.studentId),
          );
        for (const m of diff)
          if (m.marks !== null || m.code !== null)
            await examsRepo.upsertMark(tx, paperId, m.studentId, {
              sectionId,
              marks: m.marks,
              code: m.code,
              actorId: meta.actorId,
            });
        await ctx.audit.record(tx, meta, {
          action: 'exams.marks.update',
          entity: 'exam_paper',
          entityId: paperId,
          before: {
            exam: exam.name,
            sheet: `${place.classLabel} ${place.sectionName} · ${paper.subject.code}`,
            marks: diff.map((m) => ({ studentId: m.studentId, ...cell(before.get(m.studentId)) })),
          },
          after: {
            exam: exam.name,
            sheet: `${place.classLabel} ${place.sectionName} · ${paper.subject.code}`,
            marks: diff.map((m) => ({ studentId: m.studentId, marks: m.marks, code: m.code })),
          },
        });
        return true;
      });
      if (changed) ctx.sse.broadcast('exams.changed', { id: exam.id });
      return build(who, paperId, sectionId);
    },

    async settings(who: Principal): Promise<ExamSettings> {
      return {
        halfMarks: await halfMarks(),
        canManage: scopeFor(who, P.examManage) !== null,
      };
    },

    async putSettings(
      who: Principal,
      body: { halfMarks: boolean },
      meta: AuditRequestMeta,
    ): Promise<ExamSettings> {
      const was = await halfMarks();
      if (was !== body.halfMarks) {
        if (!body.halfMarks) {
          const n = await examsRepo.countHalfMarks(ctx.db);
          if (n)
            throw errors.conflict(
              `${n} ${n === 1 ? 'mark has' : 'marks have'} a half. Change ${n === 1 ? 'it' : 'them'} first.`,
            );
        }
        await ctx.db.$transaction(async (tx) => {
          await examsRepo.saveSettings(tx, tenant.requireSchoolId(), {
            halfMarks: body.halfMarks,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'exams.settings.update',
            entity: 'exam_settings',
            entityId: null,
            before: { halfMarks: was },
            after: { halfMarks: body.halfMarks },
          });
        });
        ctx.sse.broadcast('exams.changed', { id: null });
      }
      return this.settings(who);
    },
  };
}
