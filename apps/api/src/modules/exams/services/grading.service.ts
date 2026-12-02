import {
  EXAMS_PERMISSIONS,
  type GradeScale,
  type GradeScaleInputSchema,
  type Grading,
  type GradingRules,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { listYearClasses } from '../../academics/index.js';
import { listAcademicYears } from '../../core-settings/index.js';
import { gradingRepo, type ScaleRow } from '../repo/grading.repo.js';

type ScaleBody = z.output<typeof GradeScaleInputSchema>;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

const DEFAULT_RULES: GradingRules = { overallPassPercent: 33, compartmentMaxPapers: 2 };

const scale = (s: ScaleRow): GradeScale => ({
  id: s.id,
  name: s.name,
  bands: s.bands as GradeScale['bands'],
  classNames: s.classNames,
  isDefault: s.isDefault,
  updatedAt: s.updatedAt.toISOString(),
});
const auditShape = (s: ScaleRow) => ({
  name: s.name,
  bands: s.bands,
  classNames: s.classNames,
  isDefault: s.isDefault,
});

/**
 * Grading (exams slice 4, exams.md §13 (5)–(6)): the school's grade scales (bands from x % →
 * grade, used by named classes, one default) and the pass rule (overall %, compartment papers).
 */
export function gradingService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('exams.changed', { id: null });

  async function rules(): Promise<GradingRules> {
    const s = await gradingRepo.settings(ctx.db);
    return s
      ? { overallPassPercent: s.overallPassPercent, compartmentMaxPapers: s.compartmentMaxPapers }
      : DEFAULT_RULES;
  }

  /** A class name may sit in one scale only; returns the clashing scale's name. */
  function clash(all: ScaleRow[], names: string[], selfId?: string) {
    const want = new Set(names.map((n) => n.toLowerCase()));
    for (const s of all) {
      if (s.id === selfId) continue;
      const hit = s.classNames.find((n) => want.has(n.toLowerCase()));
      if (hit) return { scale: s.name, className: hit };
    }
    return null;
  }

  async function save(body: ScaleBody, meta: AuditRequestMeta, id?: string) {
    const bands = [...body.bands].sort((a, b) => b.minPercent - a.minPercent);
    try {
      const row = await ctx.db.$transaction(async (tx) => {
        await gradingRepo.lock(tx);
        const all = await gradingRepo.list(tx);
        const before = id ? all.find((s) => s.id === id) : undefined;
        if (id && !before) throw errors.notFound('Grade scale');
        const hit = clash(all, body.classNames, id);
        if (hit)
          throw invalid(
            'classNames',
            `Class ${hit.className} already uses ${hit.scale}. Take it off there first.`,
          );
        // The first scale is the default; the default can't be switched off, only moved.
        const others = all.filter((s) => s.id !== id);
        const isDefault = body.isDefault || !others.some((s) => s.isDefault);
        if (before?.isDefault && !body.isDefault)
          throw invalid('isDefault', 'Make another scale the default instead.');
        if (isDefault) await gradingRepo.clearDefault(tx, id);
        const data = {
          name: body.name,
          bands,
          classNames: body.classNames,
          isDefault,
          updatedBy: meta.actorId,
        };
        const after = before
          ? await gradingRepo.update(tx, before.id, data)
          : await gradingRepo.create(tx, { ...data, createdBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: before ? 'exams.grade_scale.update' : 'exams.grade_scale.create',
          entity: 'exam_grade_scale',
          entityId: after.id,
          ...(before ? { before: auditShape(before) } : {}),
          after: auditShape(after),
        });
        return after;
      });
      changed();
      return scale(row);
    } catch (err) {
      if (isUniqueViolation(err)) throw invalid('name', 'Another scale has this name.');
      throw err;
    }
  }

  return {
    rules,

    async get(who: Principal): Promise<Grading> {
      const years = await listAcademicYears(ctx.db);
      const current = years.find((y) => y.isCurrent);
      const classes = current ? await listYearClasses(ctx.db, current.id) : [];
      return {
        scales: (await gradingRepo.list(ctx.db)).map(scale),
        classNames: [...new Set(classes.map((c) => c.name))],
        rules: await rules(),
        canManage: scopeFor(who, EXAMS_PERMISSIONS.examManage) !== null,
      };
    },

    create: (body: ScaleBody, meta: AuditRequestMeta) => save(body, meta),
    update: (id: string, body: ScaleBody, meta: AuditRequestMeta) => save(body, meta, id),

    async remove(id: string, meta: AuditRequestMeta) {
      await ctx.db.$transaction(async (tx) => {
        await gradingRepo.lock(tx);
        const all = await gradingRepo.list(tx);
        const before = all.find((s) => s.id === id);
        if (!before) throw errors.notFound('Grade scale');
        if (before.isDefault && all.length > 1)
          throw errors.conflict('This is the default scale. Make another scale the default first.');
        await gradingRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'exams.grade_scale.delete',
          entity: 'exam_grade_scale',
          entityId: id,
          before: auditShape(before),
        });
      });
      changed();
      return { ok: true as const };
    },

    async putRules(body: GradingRules, meta: AuditRequestMeta): Promise<GradingRules> {
      const was = await rules();
      if (
        was.overallPassPercent === body.overallPassPercent &&
        was.compartmentMaxPapers === body.compartmentMaxPapers
      )
        return was;
      await ctx.db.$transaction(async (tx) => {
        await gradingRepo.saveRules(tx, tenant.requireSchoolId(), {
          ...body,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'exams.grading_rules.update',
          entity: 'exam_settings',
          entityId: null,
          before: was,
          after: body,
        });
      });
      changed();
      return rules();
    },
  };
}
