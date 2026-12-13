import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  VISITORS_PERMISSIONS as P,
  PickupListSchema,
  PickupPersonCreateSchema,
  PickupRemoveSchema,
  PickupStudentsQuerySchema,
  PickupStudentsSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { pickupService } from '../services/pickup.service.js';

/** Who may collect a child (visitors.md slice 2). */
export async function pickupRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = pickupService(ctx);
  const tags = ['visitors'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const bodyLimit = Math.ceil(2 * 1024 * 1024 * 1.4) + 16 * 1024;

  r.get(
    '/pickup/students',
    {
      ...guard(P.pickupRead),
      schema: {
        tags,
        summary: 'Find an active student by name or admission no.',
        querystring: PickupStudentsQuerySchema,
        response: { 200: PickupStudentsSchema },
      },
    },
    (req) => svc.students(req.query.q),
  );

  r.get(
    '/pickup/:studentId',
    {
      ...guard(P.pickupRead),
      schema: {
        tags,
        summary: 'Who may collect a child: guardians and people the office added',
        params: z.object({ studentId: z.uuid() }),
        response: { 200: PickupListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.params.studentId),
  );

  r.post(
    '/pickup',
    {
      ...guard(P.pickupManage),
      bodyLimit,
      schema: {
        tags,
        summary: 'Add someone who may collect a child (parents are told)',
        body: PickupPersonCreateSchema,
        response: { 201: PickupListSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.add(req.principal!, req.body, auditMeta(req))),
  );

  r.post(
    '/pickup/:id/remove',
    {
      ...guard(P.pickupManage),
      schema: {
        tags,
        summary: 'Remove someone from a child’s pickup list, with a reason',
        params: z.object({ id: z.uuid() }),
        body: PickupRemoveSchema,
        response: { 200: PickupListSchema },
      },
    },
    (req) => svc.remove(req.principal!, req.params.id, req.body, auditMeta(req)),
  );
}
