import {
  EXAMS_PERMISSIONS,
  studentResult,
  type ExamKind,
  type MarkCode,
  type Result,
  type ResultInputSchema,
  type ResultList,
  type ResultPutSchema,
  type ResultSheet,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { sectionRoster } from '../../students/index.js';
import { examsRepo } from '../repo/exams.repo.js';
import { gradingRepo } from '../repo/grading.repo.js';
import { resultsRepo, type ResultRow } from '../repo/results.repo.js';
import { gradingService } from './grading.service.js';

type CreateBody = z.output<typeof ResultInputSchema>;
type PutBody = z.output<typeof ResultPutSchema>;
type Parts = PutBody['parts'];

const P = EXAMS_PERMISSIONS;
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

const result = (r: ResultRow): Result => ({
  id: r.id,
  yearId: r.academicYearId,
  name: r.name,
  parts: r.parts.map((p) => ({
    weight: p.weight,
    bestOf: p.bestOf,
    exams: [...p.exams]
      .sort((a, b) => a.exam.startsOn.getTime() - b.exam.startsOn.getTime())
      .map((x) => ({ id: x.exam.id, name: x.exam.name })),
  })),
  updatedAt: r.updatedAt.toISOString(),
});
const partsOf = (r: ResultRow) =>
  r.parts.map((p) => ({
    weight: p.weight,
    bestOf: p.bestOf,
    examIds: p.exams.map((x) => x.examId).sort(),
  }));
const auditShape = (name: string, parts: Parts) => ({
  name,
  parts: parts.map((p) => ({ weight: p.weight, bestOf: p.bestOf, examIds: [...p.examIds].sort() })),
});

/**
 * Results (exams slice 5, exams.md §13 (5)–(7)): the office defines a result as exams of a year
 * with weights adding up to 100 % (best of N per subject inside a part); staff with
 * `exams:results:read` see it worked out per section from the marks, with the class's grade
 * scale and the school's pass rule. Nothing is stored: the sheet is computed on each read and is
 * provisional until every mark sheet in it is locked. Publishing comes next (§13 (8)).
 */
export function resultsService(ctx: PlatformContext) {
  const grading = gradingService(ctx);
  const changed = () => ctx.sse.broadcast('exams.changed', { id: null });

  async function load(id: string) {
    const r = await resultsRepo.find(ctx.db, id);
    if (!r) throw errors.notFound('Result');
    return r;
  }

  /** Every exam must be of the result's year. */
  async function checkExams(yearId: string, parts: Parts) {
    const ofYear = new Set((await examsRepo.listForYear(ctx.db, yearId)).map((e) => e.id));
    parts.forEach((p, i) => {
      if (p.examIds.some((id) => !ofYear.has(id)))
        throw invalid(`parts.${i}.examIds`, 'Pick exams of this academic year.');
    });
  }

  const nameTaken = () => invalid('name', 'This year already has a result with this name.');

  return {
    async list(who: Principal, yearId?: string): Promise<ResultList> {
      const years = await listAcademicYears(ctx.db);
      const year = yearId ? years.find((y) => y.id === yearId) : years.find((y) => y.isCurrent);
      if (yearId && !year) throw errors.notFound('Academic year');
      const [rows, exams] = year
        ? await Promise.all([
            resultsRepo.listForYear(ctx.db, year.id),
            examsRepo.listForYear(ctx.db, year.id),
          ])
        : [[], []];
      return {
        year: year ? { id: year.id, label: year.label } : null,
        years,
        data: rows.map(result),
        exams: exams.map((e) => ({ id: e.id, name: e.name, kind: e.kind as ExamKind })),
        canManage: scopeFor(who, P.examManage) !== null,
        canView: scopeFor(who, P.resultsRead) !== null,
      };
    },

    async create(body: CreateBody, meta: AuditRequestMeta): Promise<Result> {
      if (!(await getAcademicYear(ctx.db, body.yearId))) throw errors.notFound('Academic year');
      await checkExams(body.yearId, body.parts);
      try {
        const id = await ctx.db.$transaction(async (tx) => {
          const id = await resultsRepo.create(
            tx,
            { academicYearId: body.yearId, name: body.name, actorId: meta.actorId },
            body.parts,
          );
          await ctx.audit.record(tx, meta, {
            action: 'exams.result.create',
            entity: 'exam_result',
            entityId: id,
            after: auditShape(body.name, body.parts),
          });
          return id;
        });
        changed();
        return result(await load(id));
      } catch (err) {
        if (isUniqueViolation(err)) throw nameTaken();
        throw err;
      }
    },

    async update(id: string, body: PutBody, meta: AuditRequestMeta): Promise<Result> {
      const before = await load(id);
      await checkExams(before.academicYearId, body.parts);
      const was = auditShape(before.name, partsOf(before));
      const next = auditShape(body.name, body.parts);
      if (JSON.stringify(was) === JSON.stringify(next)) return result(before);
      try {
        await ctx.db.$transaction(async (tx) => {
          await resultsRepo.update(tx, id, { name: body.name, actorId: meta.actorId }, body.parts);
          await ctx.audit.record(tx, meta, {
            action: 'exams.result.update',
            entity: 'exam_result',
            entityId: id,
            before: was,
            after: next,
          });
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw nameTaken();
        throw err;
      }
      changed();
      return result(await load(id));
    },

    async remove(id: string, meta: AuditRequestMeta) {
      const before = await load(id);
      await ctx.db.$transaction(async (tx) => {
        await resultsRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'exams.result.delete',
          entity: 'exam_result',
          entityId: id,
          before: auditShape(before.name, partsOf(before)),
        });
      });
      changed();
      return { ok: true as const };
    },

    /** One section's result sheet, worked out from the marks now. */
    async sheet(who: Principal, id: string, sectionId?: string): Promise<ResultSheet> {
      const r = await load(id);
      const parts = partsOf(r);
      const examIds = parts.flatMap((p) => p.examIds);
      const [classes, papers, rules, scales] = await Promise.all([
        listYearClasses(ctx.db, r.academicYearId),
        examsRepo.papers(ctx.db, examIds),
        grading.rules(),
        gradingRepo.list(ctx.db),
      ]);
      const scope = scopeFor(who, P.resultsRead);
      const own =
        scope === 'own-class'
          ? new Set(await ctx.scopes.classSections(who.userId, r.academicYearId))
          : null;
      const withPapers = new Set(papers.map((p) => p.classId));
      const sections = classes
        .filter((c) => withPapers.has(c.id))
        .flatMap((c) =>
          c.sections
            .filter((s) => !own || own.has(s.id))
            .map((s) => ({ id: s.id, classId: c.id, classLabel: c.label, sectionName: s.name })),
        );
      const base = { result: result(r), sections, rules, singleExam: examIds.length === 1 };
      if (sectionId && !sections.some((s) => s.id === sectionId)) {
        const anywhere = classes.some((c) => c.sections.some((s) => s.id === sectionId));
        if (anywhere && own) throw errors.forbidden(P.resultsRead);
        throw errors.notFound('Section');
      }
      const picked = sections.find((s) => s.id === sectionId) ?? sections[0];
      if (!picked)
        return {
          ...base,
          section: null,
          subjects: [],
          scale: null,
          sheets: { total: 0, locked: 0 },
          rows: [],
        };

      const cls = classes.find((c) => c.id === picked.classId)!;
      const mine = papers.filter((p) => p.classId === cls.id);
      const subjects = cls.subjects
        .filter((s) => mine.some((p) => p.subjectId === s.id))
        .map((s) => ({ id: s.id, code: s.code, name: s.name }));
      const roster = await sectionRoster(ctx.db, picked.id);
      const [marks, statuses] = await Promise.all([
        resultsRepo.marks(
          ctx.db,
          mine.map((p) => p.id),
          roster.map((s) => s.studentId),
        ),
        examsRepo.sheetStatuses(
          ctx.db,
          mine.map((p) => p.id),
        ),
      ]);
      const paperBy = new Map(mine.map((p) => [`${p.examId}:${p.subjectId}`, p]));
      const markBy = new Map(marks.map((m) => [`${m.studentId}:${m.paperId}`, m]));
      const name = cls.name.toLowerCase();
      const scale =
        scales.find((s) => s.classNames.some((n) => n.toLowerCase() === name)) ??
        scales.find((s) => s.isDefault) ??
        null;
      const bands = (scale?.bands ?? []) as Array<{ minPercent: number; grade: string }>;

      return {
        ...base,
        section: { id: picked.id, classLabel: picked.classLabel, sectionName: picked.sectionName },
        subjects,
        scale: scale ? { name: scale.name } : null,
        sheets: {
          total: mine.length,
          locked: mine.filter((p) => statuses.get(`${p.id}:${picked.id}`) === 'locked').length,
        },
        rows: roster.map((s) => {
          const out = studentResult({
            parts,
            subjectIds: subjects.map((x) => x.id),
            paper: (examId, subjectId) => paperBy.get(`${examId}:${subjectId}`),
            mark: (examId, subjectId) => {
              const p = paperBy.get(`${examId}:${subjectId}`);
              const m = p && markBy.get(`${s.studentId}:${p.id}`);
              return m
                ? {
                    marks: m.marks === null ? null : Number(m.marks),
                    code: m.code as MarkCode | null,
                  }
                : undefined;
            },
            bands,
            rules,
          });
          return {
            studentId: s.studentId,
            name: s.name,
            admissionNo: s.admissionNo,
            rollNo: s.rollNo,
            ...out,
          };
        }),
      };
    },
  };
}
