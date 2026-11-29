import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EVENTS_PERMISSIONS,
  EventAudiencesSchema,
  EventIdParamsSchema,
  EventInputSchema,
  EventListQuerySchema,
  EventListSchema,
  EventSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { eventsService } from '../services/events.service.js';

const P = EVENTS_PERMISSIONS;
const tags = ['events'];

export async function eventsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = eventsService(ctx);
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.read)],
  };
  const manage = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.manage)],
  };

  r.get(
    '',
    {
      ...read,
      schema: {
        tags,
        summary: 'Events and holidays in a date range (default: the next 30 days)',
        querystring: EventListQuerySchema,
        response: { 200: EventListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );

  r.get(
    '/audiences',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Sections of the current year, for choosing who an event is for',
        response: { 200: EventAudiencesSchema },
      },
    },
    () => svc.audiences(),
  );

  r.get(
    '/:id',
    {
      ...read,
      schema: {
        tags,
        summary: 'One event',
        params: EventIdParamsSchema,
        response: { 200: EventSchema },
      },
    },
    (req) => svc.get(req.principal!, req.params.id),
  );

  r.post(
    '',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add an event',
        body: EventInputSchema,
        response: { 201: EventSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return svc.create(req.body, auditMeta(req));
    },
  );

  r.put(
    '/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Change an event (whole event)',
        params: EventIdParamsSchema,
        body: EventInputSchema,
        response: { 200: EventSchema },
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
        summary: 'Remove an event',
        params: EventIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => svc.remove(req.params.id, auditMeta(req)),
  );
}
