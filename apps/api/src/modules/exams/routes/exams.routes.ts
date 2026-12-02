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
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { examsService } from '../services/exams.service.js';

const P = EXAMS_PERMISSIONS;
const tags = ['exams'];

export async function examsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = examsService(ctx);
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.examRead)],
  };
  const manage = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.examManage)],
  };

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
