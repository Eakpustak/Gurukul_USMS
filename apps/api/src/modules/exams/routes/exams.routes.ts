import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EXAMS_PERMISSIONS,
  ExamClassParamsSchema,
  ExamClassSheetSchema,
  ExamDetailSchema,
  ExamIdParamsSchema,
  ExamInputSchema,
  ExamListQuerySchema,
  ExamListSchema,
  ExamPapersPutSchema,
  ExamPatchSchema,
  ExamSchema,
  ExamSettingsPutSchema,
  ExamSettingsSchema,
  GradeScaleIdParamsSchema,
  GradeScaleInputSchema,
  GradeScaleSchema,
  GradingRulesSchema,
  GradingSchema,
  MarkSheetListSchema,
  MarkSheetParamsSchema,
  MarkSheetPutSchema,
  MarkSheetSchema,
  ChildResultsParamsSchema,
  ChildResultsSchema,
  ResultClassParamsSchema,
  ResultIdParamsSchema,
  ResultPublishSchema,
  ResultInputSchema,
  ResultListSchema,
  ResultPutSchema,
  ResultSchema,
  ResultSheetQuerySchema,
  ResultSheetSchema,
  SheetActionSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { examsService } from '../services/exams.service.js';
import { gradingService } from '../services/grading.service.js';
import { marksService } from '../services/marks.service.js';
import { resultsService } from '../services/results.service.js';

const P = EXAMS_PERMISSIONS;
const tags = ['exams'];

export async function examsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = examsService(ctx);
  const marks = marksService(ctx);
  const grading = gradingService(ctx);
  const results = resultsService(ctx);
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.examRead)],
  };
  const manage = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.examManage)],
  };

  const enter = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.marksEnter)],
  };

  r.get(
    '/settings',
    {
      ...read,
      schema: {
        tags,
        summary: "The school's exam rules (half marks allowed?)",
        response: { 200: ExamSettingsSchema },
      },
    },
    (req) => marks.settings(req.principal!),
  );

  r.put(
    '/settings',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Change the exam rules (half marks off: 409 while any mark has a half)',
        body: ExamSettingsPutSchema,
        response: { 200: ExamSettingsSchema },
      },
    },
    (req) => marks.putSettings(req.principal!, req.body, auditMeta(req)),
  );

  r.get(
    '/grading',
    {
      ...read,
      schema: {
        tags,
        summary: "The school's grade scales, pass rule and the class names to assign",
        response: { 200: GradingSchema },
      },
    },
    (req) => grading.get(req.principal!),
  );

  r.put(
    '/grading/rules',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Set the pass rule: overall % and how many failed papers are compartment',
        body: GradingRulesSchema,
        response: { 200: GradingRulesSchema },
      },
    },
    (req) => grading.putRules(req.body, auditMeta(req)),
  );

  r.post(
    '/grade-scales',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add a grade scale (the first one becomes the default)',
        body: GradeScaleInputSchema,
        response: { 201: GradeScaleSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return grading.create(req.body, auditMeta(req));
    },
  );

  r.put(
    '/grade-scales/:scaleId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Change a grade scale: name, bands, classes, default',
        params: GradeScaleIdParamsSchema,
        body: GradeScaleInputSchema,
        response: { 200: GradeScaleSchema },
      },
    },
    (req) => grading.update(req.params.scaleId, req.body, auditMeta(req)),
  );

  r.delete(
    '/grade-scales/:scaleId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove a grade scale (not the default while others exist)',
        params: GradeScaleIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => grading.remove(req.params.scaleId, auditMeta(req)),
  );

  r.get(
    '/results',
    {
      ...read,
      schema: {
        tags,
        summary: "A year's results (weighted exams) and its exams to build them from",
        querystring: ExamListQuerySchema,
        response: { 200: ResultListSchema },
      },
    },
    (req) => results.list(req.principal!, req.query.yearId),
  );

  r.post(
    '/results',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Define a result: exams of the year with weights adding up to 100 %',
        body: ResultInputSchema,
        response: { 201: ResultSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return results.create(req.body, auditMeta(req));
    },
  );

  r.put(
    '/results/:resultId',
    {
      ...manage,
      schema: {
        tags,
        summary: "Change a result's name, exams and weights",
        params: ResultIdParamsSchema,
        body: ResultPutSchema,
        response: { 200: ResultSchema },
      },
    },
    (req) => results.update(req.params.resultId, req.body, auditMeta(req)),
  );

  r.delete(
    '/results/:resultId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove a result (marks stay)',
        params: ResultIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => results.remove(req.params.resultId, auditMeta(req)),
  );

  r.get(
    '/results/:resultId/sheet',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.resultsRead)],
      schema: {
        tags,
        summary:
          "One section's result worked out from the marks: subject %, grades, pass / compartment / fail",
        params: ResultIdParamsSchema,
        querystring: ResultSheetQuerySchema,
        response: { 200: ResultSheetSchema },
      },
    },
    (req) => results.sheet(req.principal!, req.params.resultId, req.query.sectionId),
  );

  r.post(
    '/results/:resultId/classes/:classId/publish',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.resultsPublish)],
      schema: {
        tags,
        summary:
          'Publish a result for a class (every mark sheet locked) or unpublish it with a reason',
        params: ResultClassParamsSchema,
        body: ResultPublishSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => results.publish(req.params.resultId, req.params.classId, req.body, auditMeta(req)),
  );

  r.get(
    '/children/:studentId/results',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.childRead)],
      schema: {
        tags,
        summary: "A parent's view of a child's published results (flag exams.parent_results)",
        params: ChildResultsParamsSchema,
        response: { 200: ChildResultsSchema },
      },
    },
    (req) => results.child(req.principal!, req.params.studentId),
  );

  r.get(
    '/:id/mark-sheets',
    {
      ...enter,
      schema: {
        tags,
        summary: "An exam's mark sheets (paper × section) the caller may enter",
        params: ExamIdParamsSchema,
        response: { 200: MarkSheetListSchema },
      },
    },
    (req) => marks.list(req.principal!, req.params.id),
  );

  r.get(
    '/papers/:paperId/sections/:sectionId/marks',
    {
      ...enter,
      schema: {
        tags,
        summary: "One section's marks for a paper",
        params: MarkSheetParamsSchema,
        response: { 200: MarkSheetSchema },
      },
    },
    (req) => marks.get(req.principal!, req.params.paperId, req.params.sectionId),
  );

  r.put(
    '/papers/:paperId/sections/:sectionId/marks',
    {
      ...enter,
      schema: {
        tags,
        summary: 'Save changed marks of a section (marks or AB / ML / EX; both null clears)',
        params: MarkSheetParamsSchema,
        body: MarkSheetPutSchema,
        response: { 200: MarkSheetSchema },
      },
    },
    (req) =>
      marks.put(req.principal!, req.params.paperId, req.params.sectionId, req.body, auditMeta(req)),
  );

  r.post(
    '/papers/:paperId/sections/:sectionId/status',
    {
      ...enter,
      schema: {
        tags,
        summary:
          'Move a mark sheet along: submit → check (class teacher) → lock (principal); return / unlock need a reason',
        params: MarkSheetParamsSchema,
        body: SheetActionSchema,
        response: { 200: MarkSheetSchema },
      },
    },
    (req) =>
      marks.act(req.principal!, req.params.paperId, req.params.sectionId, req.body, auditMeta(req)),
  );

  r.get(
    '',
    {
      ...read,
      schema: {
        tags,
        summary: "A year's exams by first day (default: current year)",
        querystring: ExamListQuerySchema,
        response: { 200: ExamListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query.yearId),
  );

  r.post(
    '',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add an exam to an academic year',
        body: ExamInputSchema,
        response: { 201: ExamSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return svc.create(req.body, auditMeta(req));
    },
  );

  r.get(
    '/:id',
    {
      ...read,
      schema: {
        tags,
        summary: 'An exam with every class of its year: the subjects it takes and its date sheet',
        params: ExamIdParamsSchema,
        response: { 200: ExamDetailSchema },
      },
    },
    (req) => svc.get(req.principal!, req.params.id),
  );

  r.patch(
    '/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Rename an exam, change its kind or days (409 if papers would fall outside)',
        params: ExamIdParamsSchema,
        body: ExamPatchSchema,
        response: { 200: ExamSchema },
      },
    },
    (req) => svc.update(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove an exam and its date sheets',
        params: ExamIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => svc.remove(req.params.id, auditMeta(req)),
  );

  r.put(
    '/:id/classes/:classId/papers',
    {
      ...manage,
      schema: {
        tags,
        summary: "Replace one class's date sheet for an exam (empty list = none)",
        params: ExamClassParamsSchema,
        body: ExamPapersPutSchema,
        response: { 200: ExamClassSheetSchema },
      },
    },
    (req) => svc.putPapers(req.params.id, req.params.classId, req.body, auditMeta(req)),
  );
}
