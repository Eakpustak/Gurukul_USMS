import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ChildHomeworkParamsSchema,
  ChildHomeworkSchema,
  HOMEWORK_PERMISSIONS,
  HomeworkIdParamsSchema,
  HomeworkInputSchema,
  HomeworkListQuerySchema,
  HomeworkListSchema,
  HomeworkOptionsSchema,
  HomeworkSchema,
  HomeworkUpdateSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { homeworkService } from '../services/homework.service.js';

const P = HOMEWORK_PERMISSIONS;
const tags = ['homework'];

export async function homeworkRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = homeworkService(ctx);
  const guard = (permission: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(permission)],
  });

  r.get(
    '/options',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Sections you may see this year, with the subjects you may set homework for',
        response: { 200: HomeworkOptionsSchema },
      },
    },
    (req) => svc.options(req.principal!),
  );

  r.get(
    '',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A section’s homework, latest due first',
        querystring: HomeworkListQuerySchema,
        response: { 200: HomeworkListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );

  r.post(
    '',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Set homework for a section and subject; the section’s parents are told',
        body: HomeworkInputSchema,
        response: { 201: HomeworkSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.create(req.principal!, req.body, auditMeta(req))),
  );

  r.patch(
    '/:id',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Change the title, details or due date (parents aren’t told again)',
        params: HomeworkIdParamsSchema,
        body: HomeworkUpdateSchema,
        response: { 200: HomeworkSchema },
      },
    },
    (req) => svc.update(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/:id',
    {
      ...guard(P.manage),
      schema: { tags, summary: 'Remove homework', params: HomeworkIdParamsSchema },
    },
    async (req, reply) => {
      await svc.remove(req.principal!, req.params.id, auditMeta(req));
      return reply.code(204).send();
    },
  );

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: 'A parent’s view of their child’s homework: due soon, then the last 14 days',
        params: ChildHomeworkParamsSchema,
        response: { 200: ChildHomeworkSchema },
      },
    },
    (req) => svc.child(req.principal!, req.params.studentId),
  );
}
