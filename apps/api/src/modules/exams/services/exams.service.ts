import {
  EXAMS_PERMISSIONS,
  overlappingPapers,
  type Exam,
  type ExamDetail,
  type ExamInputSchema,
  type ExamKind,
  type ExamList,
  type ExamPaper,
  type ExamPapersPutSchema,
  type ExamPatchSchema,
  type PaperPart,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getClass, listYearClasses } from '../../academics/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import {
  examsRepo,
  fromDbDate,
  toDbDate,
  type ExamRow,
  type PaperRow,
} from '../repo/exams.repo.js';
import { resultsRepo } from '../repo/results.repo.js';

type ExamBody = z.output<typeof ExamInputSchema>;
type ExamPatch = z.output<typeof ExamPatchSchema>;
type PapersBody = z.output<typeof ExamPapersPutSchema>;

const P = EXAMS_PERMISSIONS;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const showDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));

const paper = (p: PaperRow): ExamPaper => ({
  id: p.id,
  subjectId: p.subjectId,
  date: fromDbDate(p.date),
  startTime: p.startTime,
  durationMin: p.durationMin,
  maxMarks: p.maxMarks,
  passMarks: p.passMarks,
  parts: p.parts as PaperPart[],
});
/** The split of a paper that marks depend on: how many parts and their max (not names). */
const split = (parts: PaperPart[]) => parts.map((x) => x.maxMarks).join('+');
/** What the audit log and the no-op check compare: one line per paper, by subject. */
const sheetKey = (rows: Array<Omit<ExamPaper, 'id'>>) =>
  rows
    .map((p) => ({
      subjectId: p.subjectId,
      date: p.date,
      startTime: p.startTime,
      durationMin: p.durationMin,
      maxMarks: p.maxMarks,
      passMarks: p.passMarks,
      parts: p.parts,
    }))
    .sort((a, b) => a.subjectId.localeCompare(b.subjectId));
const auditShape = (e: ExamRow) => ({
  yearId: e.academicYearId,
  name: e.name,
  kind: e.kind,
  startsOn: fromDbDate(e.startsOn),
  endsOn: fromDbDate(e.endsOn),
});

/**
 * Exams (slice 1): the year's exams and, per class, the date sheet: at most one paper per subject
 * the class takes, dated inside the exam, out of whole max marks with optional pass marks; timed
 * papers of a class may not overlap. Grading, marks and results come later (exams.md §13).
 */
export function examsService(ctx: PlatformContext) {
  const changed = (id: string) => ctx.sse.broadcast('exams.changed', { id });
  const canManage = (who: Principal) => scopeFor(who, P.examManage) !== null;

  async function load(id: string) {
    const e = await examsRepo.find(ctx.db, id);
    if (!e) throw errors.notFound('Exam');
    return e;
  }

  async function yearOf(id: string) {
    const y = await getAcademicYear(ctx.db, id);
    if (!y) throw errors.notFound('Academic year');
    return y;
  }

  function insideYear(y: { startDate: string; endDate: string; label: string }, d: string) {
    return d >= y.startDate && d <= y.endDate;
  }

  async function summarise(rows: ExamRow[]): Promise<Exam[]> {
    const papers = rows.length
      ? await examsRepo.papers(
          ctx.db,
          rows.map((r) => r.id),
        )
      : [];
    return rows.map((e) => {
      const mine = papers.filter((p) => p.examId === e.id);
      return {
        id: e.id,
        yearId: e.academicYearId,
        name: e.name,
        kind: e.kind as ExamKind,
        startsOn: fromDbDate(e.startsOn),
        endsOn: fromDbDate(e.endsOn),
        classes: new Set(mine.map((p) => p.classId)).size,
        papers: mine.length,
        updatedAt: e.updatedAt.toISOString(),
      };
    });
  }
  const one = async (e: ExamRow) => (await summarise([e]))[0]!;

  const nameTaken = () => invalid('name', 'This year already has an exam with this name.');

  return {
    /** One exam's summary (no date sheets). */
    async summary(id: string): Promise<Exam> {
      return one(await load(id));
    },

    async list(who: Principal, yearId?: string): Promise<ExamList> {
      const years = await listAcademicYears(ctx.db);
      const year = yearId ? years.find((y) => y.id === yearId) : years.find((y) => y.isCurrent);
      if (yearId && !year) throw errors.notFound('Academic year');
      return {
        year: year ? { id: year.id, label: year.label } : null,
        years,
        data: year ? await summarise(await examsRepo.listForYear(ctx.db, year.id)) : [],
        canManage: canManage(who),
      };
    },

    async get(who: Principal, id: string): Promise<ExamDetail> {
      const e = await load(id);
      const year = await yearOf(e.academicYearId);
      const [classes, papers] = await Promise.all([
        listYearClasses(ctx.db, e.academicYearId),
        examsRepo.papers(ctx.db, [id]),
      ]);
      return {
        exam: await one(e),
        year: { id: year.id, label: year.label },
        classes: classes.map((c) => ({
          id: c.id,
          label: c.label,
          sections: c.sections,
          subjects: c.subjects,
          papers: papers.filter((p) => p.classId === c.id).map(paper),
        })),
        canManage: canManage(who),
      };
    },

    async create(body: ExamBody, meta: AuditRequestMeta): Promise<Exam> {
      const year = await yearOf(body.yearId);
      for (const k of ['startsOn', 'endsOn'] as const)
        if (!insideYear(year, body[k]))
          throw invalid(
            k,
            `Pick a day in ${year.label} (${showDay(year.startDate)} – ${showDay(year.endDate)}).`,
          );
      try {
        const e = await ctx.db.$transaction(async (tx) => {
          const created = await examsRepo.create(tx, {
            academicYearId: body.yearId,
            name: body.name,
            kind: body.kind,
            startsOn: toDbDate(body.startsOn),
            endsOn: toDbDate(body.endsOn),
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'exams.exam.create',
            entity: 'exam',
            entityId: created.id,
            after: auditShape(created),
          });
          return created;
        });
        changed(e.id);
        return one(e);
      } catch (err) {
        if (isUniqueViolation(err)) throw nameTaken();
        throw err;
      }
    },

    async update(id: string, body: ExamPatch, meta: AuditRequestMeta): Promise<Exam> {
      const before = await load(id);
      const startsOn = body.startsOn ?? fromDbDate(before.startsOn);
      const endsOn = body.endsOn ?? fromDbDate(before.endsOn);
      // One side changed: check the whole window again (the schema only sees both sides).
      if (endsOn < startsOn) throw invalid('endsOn', 'Ends before it starts');
      const year = await yearOf(before.academicYearId);
      for (const [k, v] of [
        ['startsOn', startsOn],
        ['endsOn', endsOn],
      ] as const)
        if (!insideYear(year, v)) throw invalid(k, `Pick a day in ${year.label}.`);
      try {
        const e = await ctx.db.$transaction(async (tx) => {
          await examsRepo.lockExam(tx, id);
          const outside = await examsRepo.countOutside(tx, id, startsOn, endsOn);
          if (outside)
            throw errors.conflict(
              `${outside} ${outside === 1 ? 'paper falls' : 'papers fall'} outside these days. Move ${outside === 1 ? 'it' : 'them'} first.`,
            );
          const after = await examsRepo.update(tx, id, {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.kind !== undefined ? { kind: body.kind } : {}),
            startsOn: toDbDate(startsOn),
            endsOn: toDbDate(endsOn),
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'exams.exam.update',
            entity: 'exam',
            entityId: id,
            before: auditShape(before),
            after: auditShape(after),
          });
          return after;
        });
        changed(id);
        return one(e);
      } catch (err) {
        if (isUniqueViolation(err)) throw nameTaken();
        throw err;
      }
    },

    async remove(id: string, meta: AuditRequestMeta) {
      const before = await load(id);
      const inResults = await resultsRepo.namesWithExam(ctx.db, id);
      if (inResults.length)
        throw errors.conflict(
          `${before.name} is part of ${inResults.join(', ')}. Take it out of ${inResults.length === 1 ? 'that result' : 'those results'} first.`,
        );
      const papers = await examsRepo.papers(ctx.db, [id]);
      const marks = await examsRepo.countExamMarks(ctx.db, id);
      if (marks)
        throw errors.conflict(
          `${before.name} has ${marks} ${marks === 1 ? 'mark' : 'marks'} entered. Clear them before removing it.`,
        );
      await ctx.db.$transaction(async (tx) => {
        await examsRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'exams.exam.delete',
          entity: 'exam',
          entityId: id,
          before: { ...auditShape(before), papers: papers.length },
        });
      });
      changed(id);
      return { ok: true as const };
    },

    /** Replace one class's date sheet. */
    async putPapers(id: string, classId: string, body: PapersBody, meta: AuditRequestMeta) {
      const e = await load(id);
      const cls = await getClass(ctx.db, classId);
      if (!cls || cls.yearId !== e.academicYearId) throw errors.notFound('Class');
      const subjects = new Set(
        (await listYearClasses(ctx.db, e.academicYearId))
          .find((c) => c.id === classId)!
          .subjects.map((s) => s.id),
      );
      const startsOn = fromDbDate(e.startsOn);
      const endsOn = fromDbDate(e.endsOn);
      const seen = new Set<string>();
      body.papers.forEach((p, i) => {
        if (!subjects.has(p.subjectId))
          throw invalid(`papers.${i}.subjectId`, `${cls.label} doesn't take this subject.`);
        if (seen.has(p.subjectId))
          throw invalid(`papers.${i}.subjectId`, 'This subject is in the date sheet twice.');
        seen.add(p.subjectId);
        if (p.date < startsOn || p.date > endsOn)
          throw invalid(
            `papers.${i}.date`,
            `Pick a day of ${e.name} (${showDay(startsOn)} – ${showDay(endsOn)}).`,
          );
      });
      const clash = overlappingPapers(body.papers);
      if (clash.length)
        throw invalid(
          `papers.${clash[0]}.startTime`,
          'Overlaps another paper of this class on the same day.',
        );

      const next = sheetKey(body.papers);
      const result = await ctx.db.$transaction(async (tx) => {
        await examsRepo.lockExam(tx, id);
        const current = await examsRepo.papers(tx, [id], classId);
        const before = sheetKey(current.map(paper));
        if (JSON.stringify(before) === JSON.stringify(next)) return false;
        // Marks entered on a paper keep it: it can't go, and its max can't drop below them.
        const stats = await examsRepo.markStats(tx, id, classId);
        const sheets = await examsRepo.sheetStatuses(
          tx,
          current.map((p) => p.id),
        );
        for (const p of current) {
          const s = stats.get(p.id);
          if (!s) continue;
          const i = body.papers.findIndex((x) => x.subjectId === p.subjectId);
          const next = body.papers[i];
          const handedIn = [...sheets].some(
            ([k, status]) => k.startsWith(`${p.id}:`) && status !== 'draft',
          );
          if (handedIn && next && (next.maxMarks !== p.maxMarks || next.passMarks !== p.passMarks))
            throw invalid(
              `papers.${i}.maxMarks`,
              'Marks of this paper are submitted. Send them back before changing max or pass marks.',
            );
          if (next && split(next.parts) !== split(p.parts as PaperPart[]))
            throw invalid(
              `papers.${i}.parts`,
              'Marks are entered for this paper, so its parts can’t change (renaming is fine). Clear the marks first.',
            );
          if (i < 0)
            throw errors.conflict(
              `${s.count} ${s.count === 1 ? 'mark is' : 'marks are'} entered for a paper you left out. Clear them first.`,
            );
          if (s.max !== null && body.papers[i]!.maxMarks < s.max)
            throw invalid(
              `papers.${i}.maxMarks`,
              `A student already has ${s.max}; max marks can't be less.`,
            );
        }
        await examsRepo.replacePapers(
          tx,
          id,
          classId,
          body.papers.map((p) => ({
            subjectId: p.subjectId,
            date: toDbDate(p.date),
            startTime: p.startTime,
            durationMin: p.durationMin,
            maxMarks: p.maxMarks,
            passMarks: p.passMarks,
            parts: p.parts,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          })),
        );
        await ctx.audit.record(tx, meta, {
          action: 'exams.datesheet.update',
          entity: 'exam',
          entityId: id,
          before: { class: cls.label, classId, papers: before },
          after: { class: cls.label, classId, papers: next },
        });
        return true;
      });
      if (result) changed(id);
      const yc = (await listYearClasses(ctx.db, e.academicYearId)).find((c) => c.id === classId)!;
      return {
        id: cls.id,
        label: cls.label,
        sections: yc.sections,
        subjects: yc.subjects,
        papers: (await examsRepo.papers(ctx.db, [id], classId)).map(paper),
      };
    },
  };
}
