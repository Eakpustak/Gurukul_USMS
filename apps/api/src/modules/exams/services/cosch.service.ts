import {
  COSCH_STARTERS,
  EXAMS_PERMISSIONS,
  type CoschArea,
  type CoschAreaInputSchema,
  type CoschAreaList,
  type CoschSheet,
  type CoschSheetPutSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { coschRepo } from '../repo/cosch.repo.js';
import { resultsService } from './results.service.js';

type AreaBody = z.output<typeof CoschAreaInputSchema>;
type SheetPut = z.output<typeof CoschSheetPutSchema>;
type AreaRow = Awaited<ReturnType<typeof coschRepo.list>>[number];
type Grade = { grade: string; meaning: string | null };

const P = EXAMS_PERMISSIONS;
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';
const gradesOf = (a: AreaRow) => a.grades as Grade[];
/** Areas of a class, by class name (case-insensitive). */
export const areasFor = (areas: AreaRow[], className: string) =>
  areas.filter((a) => a.classNames.some((n) => n.toLowerCase() === className.toLowerCase()));

/**
 * Co-scholastic grading (exams slice 8, exams.md §13 (18)–(20)): the school keeps areas (Art,
 * Discipline…), each with **its own grades** and the classes it applies to (by class name).
 * The class teacher (`exams:remarks:write`, own sections) grades each student per result while
 * the class isn't published; the grades print on the report card.
 */
export function coschService(ctx: PlatformContext) {
  const results = resultsService(ctx);
  const changed = () => ctx.sse.broadcast('exams.changed', { id: null });

  const view = (a: AreaRow, graded: number): CoschArea => ({
    id: a.id,
    name: a.name,
    grades: gradesOf(a),
    classNames: a.classNames,
    graded,
  });
  const nameTaken = () => invalid('name', 'An area with this name exists.');

  async function own(who: Principal, perm: string, yearId: string) {
    const scope = scopeFor(who, perm);
    if (!scope) return null;
    return scope === 'own-class'
      ? new Set(await ctx.scopes.classSections(who.userId, yearId))
      : 'all';
  }
  const allows = (x: Set<string> | 'all' | null, sectionId: string) =>
    x === 'all' || Boolean(x?.has(sectionId));

  return {
    async list(who: Principal): Promise<CoschAreaList> {
      const [rows, counts] = await Promise.all([
        coschRepo.list(ctx.db),
        coschRepo.gradedCounts(ctx.db),
      ]);
      return {
        data: rows.map((a) => view(a, counts.get(a.id) ?? 0)),
        canManage: scopeFor(who, P.examManage) !== null,
      };
    },

    async create(body: AreaBody, meta: AuditRequestMeta): Promise<CoschArea> {
      try {
        const a = await ctx.db.$transaction(async (tx) => {
          const row = await coschRepo.create(tx, {
            ...body,
            sortOrder: await coschRepo.nextSort(tx),
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'exams.cosch.create',
            entity: 'exam_cosch_area',
            entityId: row.id,
            after: body,
          });
          return row;
        });
        changed();
        return view(a, 0);
      } catch (e) {
        if (isUniqueViolation(e)) throw nameTaken();
        throw e;
      }
    },

    /** The starter areas the school doesn't have yet (by name). */
    async starters(meta: AuditRequestMeta): Promise<CoschAreaList['data']> {
      const have = new Set((await coschRepo.list(ctx.db)).map((a) => a.name.toLowerCase()));
      const add = COSCH_STARTERS.filter((s) => !have.has(s.name.toLowerCase()));
      await ctx.db.$transaction(async (tx) => {
        let sort = await coschRepo.nextSort(tx);
        for (const s of add) {
          const row = await coschRepo.create(tx, {
            name: s.name,
            grades: s.grades,
            classNames: [],
            sortOrder: sort++,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'exams.cosch.create',
            entity: 'exam_cosch_area',
            entityId: row.id,
            after: { name: s.name, grades: s.grades, classNames: [] },
          });
        }
      });
      if (add.length) changed();
      const counts = await coschRepo.gradedCounts(ctx.db);
      return (await coschRepo.list(ctx.db)).map((a) => view(a, counts.get(a.id) ?? 0));
    },

    async update(id: string, body: AreaBody, meta: AuditRequestMeta): Promise<CoschArea> {
      const before = await coschRepo.find(ctx.db, id);
      if (!before) throw errors.notFound('Area');
      // A grade students already have can't disappear (it would leave them with a stray grade).
      const keep = new Set(body.grades.map((g) => g.grade));
      const lost = (await coschRepo.usedGrades(ctx.db, id)).filter((g) => !keep.has(g));
      if (lost.length)
        throw errors.conflict(
          `Students have ${lost.join(', ')} in ${before.name}. Keep ${lost.length === 1 ? 'that grade' : 'those grades'}, or change their grades first.`,
        );
      try {
        const a = await ctx.db.$transaction(async (tx) => {
          const row = await coschRepo.update(tx, id, { ...body, updatedBy: meta.actorId });
          await ctx.audit.record(tx, meta, {
            action: 'exams.cosch.update',
            entity: 'exam_cosch_area',
            entityId: id,
            before: {
              name: before.name,
              grades: before.grades,
              classNames: before.classNames,
            },
            after: body,
          });
          return row;
        });
        changed();
        return view(a, (await coschRepo.gradedCounts(ctx.db)).get(id) ?? 0);
      } catch (e) {
        if (isUniqueViolation(e)) throw nameTaken();
        throw e;
      }
    },

    async remove(id: string, meta: AuditRequestMeta) {
      const a = await coschRepo.find(ctx.db, id);
      if (!a) throw errors.notFound('Area');
      const n = (await coschRepo.gradedCounts(ctx.db)).get(id) ?? 0;
      if (n)
        throw errors.conflict(
          `${n} ${n === 1 ? 'student is' : 'students are'} graded in ${a.name}. Take its classes off instead, so it stops applying.`,
        );
      await ctx.db.$transaction(async (tx) => {
        await coschRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'exams.cosch.remove',
          entity: 'exam_cosch_area',
          entityId: id,
          before: { name: a.name },
        });
      });
      changed();
      return { ok: true as const };
    },

    /** A section's grades for a result (class teacher writes; card printers read). */
    async sheet(who: Principal, resultId: string, sectionId: string): Promise<CoschSheet> {
      const s = await results.forSection(resultId, sectionId);
      const write = await own(who, P.remarksWrite, s.yearId);
      const print = await own(who, P.reportCardPrint, s.yearId);
      if (!allows(write, sectionId) && !allows(print, sectionId))
        throw errors.forbidden(P.remarksWrite);
      const areas = areasFor(await coschRepo.list(ctx.db), s.section.className);
      const rows = await coschRepo.grades(
        ctx.db,
        resultId,
        s.rows.map((r) => r.studentId),
      );
      const ids = new Set(areas.map((a) => a.id));
      const by = new Map<string, Record<string, string>>();
      for (const g of rows) {
        if (!ids.has(g.areaId)) continue;
        if (!by.has(g.studentId)) by.set(g.studentId, {});
        by.get(g.studentId)![g.areaId] = g.grade;
      }
      return {
        section: {
          id: sectionId,
          classLabel: s.section.classLabel,
          sectionName: s.section.sectionName,
        },
        canWrite: allows(write, sectionId) && !s.published,
        areas: areas.map((a) => ({ id: a.id, name: a.name, grades: gradesOf(a) })),
        rows: s.rows.map((r) => ({
          studentId: r.studentId,
          name: r.name,
          rollNo: r.rollNo,
          grades: by.get(r.studentId) ?? {},
        })),
      };
    },

    async put(
      who: Principal,
      resultId: string,
      sectionId: string,
      body: SheetPut,
      meta: AuditRequestMeta,
    ): Promise<CoschSheet> {
      const s = await results.forSection(resultId, sectionId);
      if (!allows(await own(who, P.remarksWrite, s.yearId), sectionId))
        throw errors.forbidden(P.remarksWrite);
      if (s.published)
        throw errors.conflict(
          `${s.result.name} is published for Class ${s.section.classLabel}. Unpublish it to change grades.`,
        );
      const areas = new Map(
        areasFor(await coschRepo.list(ctx.db), s.section.className).map((a) => [a.id, a]),
      );
      const inSection = new Set(s.rows.map((r) => r.studentId));
      const writes = body.grades.map((g, i) => {
        if (!inSection.has(g.studentId))
          throw invalid(`grades.${i}.studentId`, 'Not in this section');
        const a = areas.get(g.areaId);
        if (!a) throw invalid(`grades.${i}.areaId`, "This area isn't graded in this class");
        if (g.grade === null) return { ...g, grade: null };
        const match = gradesOf(a).find((x) => x.grade.toUpperCase() === g.grade!.toUpperCase());
        if (!match)
          throw invalid(
            `grades.${i}.grade`,
            `${a.name}: use ${gradesOf(a)
              .map((x) => x.grade)
              .join(', ')}`,
          );
        return { ...g, grade: match.grade };
      });
      let written = 0;
      let cleared = 0;
      await ctx.db.$transaction(async (tx) => {
        for (const w of writes) {
          const k = { resultId, studentId: w.studentId, areaId: w.areaId };
          if (w.grade) {
            await coschRepo.save(tx, k, w.grade, meta.actorId);
            written++;
          } else if (await coschRepo.clear(tx, k)) cleared++;
        }
        await ctx.audit.record(tx, meta, {
          action: 'exams.cosch.grades',
          entity: 'exam_result',
          entityId: resultId,
          after: { sectionId, written, cleared },
        });
      });
      changed();
      return this.sheet(who, resultId, sectionId);
    },

    /** For report cards: the class's areas and each student's grades. */
    async forCards(resultId: string, className: string, studentIds: string[]) {
      const areas = areasFor(await coschRepo.list(ctx.db), className);
      if (!areas.length) return null;
      const rows = await coschRepo.grades(ctx.db, resultId, studentIds);
      const by = new Map<string, Map<string, string>>();
      for (const g of rows) {
        if (!by.has(g.studentId)) by.set(g.studentId, new Map());
        by.get(g.studentId)!.set(g.areaId, g.grade);
      }
      return (studentId: string) =>
        areas.map((a) => ({ area: a.name, grade: by.get(studentId)?.get(a.id) ?? null }));
    },
  };
}
