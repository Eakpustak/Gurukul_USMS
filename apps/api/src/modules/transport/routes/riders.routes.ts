import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  TRANSPORT_PERMISSIONS as P,
  ChildTransportSchema,
  TransportRiderChangeSchema,
  TransportRiderCreateSchema,
  TransportRiderEndSchema,
  TransportRiderSchema,
  TransportRidersListSchema,
  TransportRidersQuerySchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { ridersService } from '../services/riders.service.js';

/** Students on a route and stop (transport.md slice 2). */
export async function ridersRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = ridersService(ctx);
  const tags = ['transport'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });

  r.get(
    '/riders',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Students on each route and stop in a year',
        querystring: TransportRidersQuerySchema,
        response: { 200: TransportRidersListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: 'A parent’s child: route, stop, times, vehicle and attendant',
        params: z.object({ studentId: z.uuid() }),
        response: { 200: ChildTransportSchema },
      },
    },
    (req) => svc.child(req.principal!, req.params.studentId),
  );

  r.post(
    '/riders',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Put a student on a route and stop from a day',
        body: TransportRiderCreateSchema,
        response: { 201: TransportRiderSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.create(req.principal!, req.body, auditMeta(req))),
  );

  r.post(
    '/riders/:id/change',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Move a student to another route or stop from a day',
        params: id,
        body: TransportRiderChangeSchema,
        response: { 200: TransportRiderSchema },
      },
    },
    (req) => svc.change(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/riders/:id/end',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Stop a student’s transport after a day',
        params: id,
        body: TransportRiderEndSchema,
        response: { 200: TransportRiderSchema },
      },
    },
    (req) => svc.end(req.params.id, req.body, auditMeta(req)),
  );
}
