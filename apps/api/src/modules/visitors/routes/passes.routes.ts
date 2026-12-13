import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  VISITORS_PERMISSIONS as P,
  GatePassApproveSchema,
  GatePassCancelSchema,
  GatePassCreateSchema,
  GatePassNoteSchema,
  GatePassSchema,
  GatePassesListSchema,
  GatePassesQuerySchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { passesService } from '../services/passes.service.js';

/** Gate passes for children leaving early (visitors.md slice 3). */
export async function passesRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = passesService(ctx);
  const tags = ['visitors'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const params = z.object({ id: z.uuid() });

  r.get(
    '/passes',
    {
      ...guard(P.passRead),
      schema: {
        tags,
        summary: "A day's gate passes, waiting ones first",
        querystring: GatePassesQuerySchema,
        response: { 200: GatePassesListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query.date),
  );

  r.post(
    '/passes',
    {
      ...guard(P.passRequest),
      schema: {
        tags,
        summary: 'Ask for a gate pass (issued at once when the caller can approve)',
        body: GatePassCreateSchema,
        response: { 201: GatePassSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.create(req.principal!, req.body, auditMeta(req))),
  );

  r.post(
    '/passes/:id/approve',
    {
      ...guard(P.passApprove),
      schema: {
        tags,
        summary: 'Approve a gate pass (parents are told)',
        params,
        body: GatePassApproveSchema,
        response: { 200: GatePassSchema },
      },
    },
    (req) => svc.approve(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/passes/:id/refuse',
    {
      ...guard(P.passApprove),
      schema: {
        tags,
        summary: 'Refuse a gate pass with a note',
        params,
        body: GatePassNoteSchema,
        response: { 200: GatePassSchema },
      },
    },
    (req) => svc.refuse(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/passes/:id/handover',
    {
      ...guard(P.passRequest),
      schema: {
        tags,
        summary: 'The child left with the collector now',
        params,
        response: { 200: GatePassSchema },
      },
    },
    (req) => svc.handover(req.params.id, auditMeta(req)),
  );

  r.post(
    '/passes/:id/cancel',
    {
      ...guard(P.passRequest),
      schema: {
        tags,
        summary: 'Cancel a gate pass before the child leaves',
        params,
        body: GatePassCancelSchema,
        response: { 200: GatePassSchema },
      },
    },
    (req) => svc.cancel(req.params.id, req.body, auditMeta(req)),
  );
}
