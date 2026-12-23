import {
  EXAMS_FLAGS,
  EXAMS_PERMISSIONS,
  studentResult,
  type ChildResults,
  type ExamKind,
  type MarkCode,
  type Result,
  type ResultInputSchema,
  type ResultList,
  type ResultPublishSchema,
  type ResultPutSchema,
  type ResultSheet,
  familyLink,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import {
  isGuardianOf,
  parentsInSections,
  placements,
  rosterCounts,
  sectionRoster,
} from '../../students/index.js';
import { examsRepo } from '../repo/exams.repo.js';
import { gradingRepo } from '../repo/grading.repo.js';
import { resultsRepo, type ResultRow } from '../repo/results.repo.js';
import { gradingService } from './grading.service.js';

type CreateBody = z.output<typeof ResultInputSchema>;
type PutBody = z.output<typeof ResultPutSchema>;
type Parts = PutBody['parts'];
type PublishBody = z.output<typeof ResultPublishSchema>;
type YearClass = Awaited<ReturnType<typeof listYearClasses>>[number];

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
  publishedClasses: r.classes.filter((c) => c.status === 'published').length,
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
 * provisional until every mark sheet in it is locked. Slice 6 (§13 (8)): the principal publishes
 * it per class once every mark sheet of the class is locked (parents see it then, flag
 * `exams.parent_results`) and unpublishes with a reason; while published, its marks can't be
 * unlocked and the result can't change.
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

  /** A published result can't change: unpublish it everywhere first. */
  function notPublished(r: ResultRow) {
    const n = r.classes.filter((c) => c.status === 'published').length;
    if (n)
      throw errors.conflict(
        `${r.name} is published for ${n} ${n === 1 ? 'class' : 'classes'}. Unpublish it first.`,
      );
  }

  /** Everything needed to work a class's result out from the marks. */
  async function workOut(r: ResultRow, cls: YearClass, studentIds: string[]) {
    const parts = partsOf(r);
    const [papers, rules, scales] = await Promise.all([
      examsRepo.papers(
        ctx.db,
        parts.flatMap((p) => p.examIds),
        cls.id,
      ),
      grading.rules(),
      gradingRepo.list(ctx.db),
    ]);
    const subjects = cls.subjects
      .filter((s) => papers.some((p) => p.subjectId === s.id))
      .map((s) => ({ id: s.id, code: s.code, name: s.name }));
    const marks = await resultsRepo.marks(
      ctx.db,
      papers.map((p) => p.id),
      studentIds,
    );
    const paperBy = new Map(papers.map((p) => [`${p.examId}:${p.subjectId}`, p]));
    const markBy = new Map(marks.map((m) => [`${m.studentId}:${m.paperId}`, m]));
    const name = cls.name.toLowerCase();
    const scale =
      scales.find((s) => s.classNames.some((n) => n.toLowerCase() === name)) ??
      scales.find((s) => s.isDefault) ??
      null;
    const bands = (scale?.bands ?? []) as Array<{ minPercent: number; grade: string }>;
    const of = (studentId: string) =>
      studentResult({
        parts,
        subjectIds: subjects.map((x) => x.id),
        paper: (examId, subjectId) => paperBy.get(`${examId}:${subjectId}`),
        mark: (examId, subjectId) => {
          const p = paperBy.get(`${examId}:${subjectId}`);
          const m = p && markBy.get(`${studentId}:${p.id}`);
          return m
            ? { marks: m.marks === null ? null : Number(m.marks), code: m.code as MarkCode | null }
            : undefined;
        },
        bands,
        rules,
      });
    return {
      papers,
      subjects,
      rules,
      scale: scale ? { name: scale.name } : null,
      singleExam: parts.length === 1 && parts[0]!.examIds.length === 1,
      of,
    };
  }

  /** Mark sheets of a class in the result (sections with students) and how many are locked. */
  async function classSheets(cls: YearClass, paperIds: string[]) {
    const [counts, statuses] = await Promise.all([
      rosterCounts(
        ctx.db,
        cls.sections.map((s) => s.id),
      ),
      examsRepo.sheetStatuses(ctx.db, paperIds),
    ]);
    const sections = cls.sections.filter((s) => (counts.get(s.id) ?? 0) > 0);
    let locked = 0;
    for (const p of paperIds)
      for (const s of sections) if (statuses.get(`${p}:${s.id}`) === 'locked') locked++;
    return { total: paperIds.length * sections.length, locked, statuses, sections };
  }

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
      notPublished(before);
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
      notPublished(before);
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
      const examIds = partsOf(r).flatMap((p) => p.examIds);
      const [classes, papers, rules] = await Promise.all([
        listYearClasses(ctx.db, r.academicYearId),
        examsRepo.papers(ctx.db, examIds),
        grading.rules(),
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
      if (sectionId && !sections.some((s) => s.id === sectionId)) {
        const anywhere = classes.some((c) => c.sections.some((s) => s.id === sectionId));
        if (anywhere && own) throw errors.forbidden(P.resultsRead);
        throw errors.notFound('Section');
      }
      const picked = sections.find((s) => s.id === sectionId) ?? sections[0];
      if (!picked)
        return {
          result: result(r),
          sections,
          rules,
          singleExam: examIds.length === 1,
          section: null,
          subjects: [],
          scale: null,
          sheets: { total: 0, locked: 0 },
          publication: null,
          rows: [],
        };

      const cls = classes.find((c) => c.id === picked.classId)!;
      const roster = await sectionRoster(ctx.db, picked.id);
      const w = await workOut(
        r,
        cls,
        roster.map((s) => s.studentId),
      );
      const paperIds = w.papers.map((p) => p.id);
      const whole = await classSheets(cls, paperIds);
      const pub = r.classes.find((c) => c.classId === cls.id);
      const status = (pub?.status ?? 'draft') as 'draft' | 'published' | 'unpublished';
      const canPublish = scopeFor(who, P.resultsPublish) !== null;
      const by = pub?.publishedBy
        ? (await examsRepo.names(ctx.db, [pub.publishedBy])).get(pub.publishedBy)
        : undefined;

      return {
        result: result(r),
        sections,
        rules: w.rules,
        singleExam: w.singleExam,
        section: { id: picked.id, classLabel: picked.classLabel, sectionName: picked.sectionName },
        subjects: w.subjects,
        scale: w.scale,
        sheets: {
          total: paperIds.length,
          locked: paperIds.filter((p) => whole.statuses.get(`${p}:${picked.id}`) === 'locked')
            .length,
        },
        publication: {
          status,
          published:
            status === 'published' && pub?.publishedAt
              ? { by: by ?? 'Someone', at: pub.publishedAt.toISOString() }
              : null,
          note: pub?.note ?? null,
          classSheets: { total: whole.total, locked: whole.locked },
          canPublish:
            canPublish && status !== 'published' && whole.total > 0 && whole.locked === whole.total,
          canUnpublish: canPublish && status === 'published',
        },
        rows: roster.map((s) => ({
          studentId: s.studentId,
          name: s.name,
          admissionNo: s.admissionNo,
          rollNo: s.rollNo,
          ...w.of(s.studentId),
        })),
      };
    },

    /** Publish a result for a class (every mark sheet locked), or unpublish it with a reason. */
    async publish(
      id: string,
      classId: string,
      body: PublishBody,
      meta: AuditRequestMeta,
    ): Promise<{ ok: true }> {
      const r = await load(id);
      const cls = (await listYearClasses(ctx.db, r.academicYearId)).find((c) => c.id === classId);
      if (!cls) throw errors.notFound('Class');
      const papers = await examsRepo.papers(
        ctx.db,
        partsOf(r).flatMap((p) => p.examIds),
        classId,
      );
      if (!papers.length) throw errors.notFound('Class');
      const label = `${r.name} for ${cls.label}`;
      const tellParents = ctx.registry.flag(EXAMS_FLAGS.parentResults);
      await ctx.db.$transaction(async (tx) => {
        await resultsRepo.lockResult(tx, id);
        const pub = await resultsRepo.publication(tx, id, classId);
        const status = pub?.status ?? 'draft';
        const now = new Date();
        if (body.action === 'publish') {
          if (status === 'published') throw errors.conflict(`${label} is already published.`);
          const sheets = await classSheets(
            cls,
            papers.map((p) => p.id),
          );
          const open = sheets.total - sheets.locked;
          if (!sheets.total) throw errors.conflict(`${cls.label} has no students.`);
          if (open)
            throw errors.conflict(
              `${open} of ${sheets.total} mark sheets of ${cls.label} aren't locked yet. Lock every one first.`,
            );
          await resultsRepo.savePublication(tx, id, classId, {
            status: 'published',
            publishedBy: meta.actorId,
            publishedAt: now,
          });
          if (tellParents) {
            const parents = await parentsInSections(
              ctx.db,
              sheets.sections.map((s) => s.id),
            );
            if (parents.length)
              await notify(tx, {
                userIds: parents,
                type: 'exams.result.published',
                title:
                  status === 'unpublished'
                    ? words('{exam} results corrected', { exam: r.name })
                    : words('{exam} results are out', { exam: r.name }),
                body: words('{class}: see them in the app.', { class: cls.label }),
                link: familyLink('exams.results'),
                dedupeKey: `exams.result.published:${id}:${classId}:${now.getTime()}`,
              });
          }
        } else {
          if (status !== 'published') throw errors.conflict(`${label} isn't published.`);
          await resultsRepo.savePublication(tx, id, classId, {
            status: 'unpublished',
            unpublishedBy: meta.actorId,
            unpublishedAt: now,
            note: body.reason,
          });
        }
        await ctx.audit.record(tx, meta, {
          action: `exams.result.${body.action}`,
          entity: 'exam_result',
          entityId: id,
          before: { result: r.name, class: cls.label, classId, status },
          after: {
            result: r.name,
            class: cls.label,
            classId,
            status: body.action === 'publish' ? 'published' : 'unpublished',
            reason: body.reason,
          },
        });
      });
      changed();
      return { ok: true };
    },

    /** A parent's view: the child's results published for their class (flag on). */
    /**
     * A section's result worked out for report cards (no permission check: callers check).
     * `lastPaperOn` = the result's last paper for the class (attendance runs up to it).
     */
    async forSection(id: string, sectionId: string) {
      const r = await load(id);
      const place = await getSectionPlacement(ctx.db, sectionId);
      if (!place || place.yearId !== r.academicYearId) throw errors.notFound('Section');
      const cls = (await listYearClasses(ctx.db, r.academicYearId)).find(
        (c) => c.id === place.classId,
      )!;
      const roster = await sectionRoster(ctx.db, sectionId);
      const w = await workOut(
        r,
        cls,
        roster.map((s) => s.studentId),
      );
      const pub = r.classes.find((c) => c.classId === cls.id);
      const dates = w.papers.map((p) => p.date.toISOString().slice(0, 10)).sort();
      return {
        result: result(r),
        yearId: r.academicYearId,
        section: place,
        published: pub?.status === 'published',
        subjects: w.subjects,
        scale: w.scale,
        rules: w.rules,
        singleExam: w.singleExam,
        lastPaperOn: dates.at(-1) ?? null,
        rows: roster.map((s) => ({ ...s, ...w.of(s.studentId) })),
      };
    },

    async child(who: Principal, studentId: string): Promise<ChildResults> {
      if (!ctx.registry.flag(EXAMS_FLAGS.parentResults))
        throw new AppError('FORBIDDEN', 403, "The school hasn't shared results in the app yet.");
      if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
      const place = (await placements(ctx.db, [studentId])).get(studentId);
      if (!place) throw errors.notFound('Student');
      const student = { id: studentId, firstName: place.firstName };
      const section = place.sectionId ? await getSectionPlacement(ctx.db, place.sectionId) : null;
      if (!section) return { student, year: null, results: [] };
      const year = await getAcademicYear(ctx.db, section.yearId);
      const cls = (await listYearClasses(ctx.db, section.yearId)).find(
        (c) => c.id === section.classId,
      )!;
      const out: ChildResults['results'] = [];
      for (const pub of await resultsRepo.publishedForClass(ctx.db, cls.id)) {
        const r = await load(pub.resultId);
        const w = await workOut(r, cls, [studentId]);
        out.push({
          id: r.id,
          name: r.name,
          classLabel: cls.label,
          publishedAt: pub.publishedAt!.toISOString(),
          singleExam: w.singleExam,
          scale: w.scale,
          subjects: w.subjects,
          ...w.of(studentId),
        });
      }
      return {
        student,
        year: year ? { id: year.id, label: year.label } : null,
        results: out,
      };
    },
  };
}
