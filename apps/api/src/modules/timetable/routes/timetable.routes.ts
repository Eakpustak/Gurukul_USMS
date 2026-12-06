import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  BellScheduleIdParamsSchema,
  BellScheduleInputSchema,
  BellScheduleSchema,
  BellSchedulesSchema,
  TIMETABLE_PERMISSIONS,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { bellsService } from '../services/bells.service.js';

const P = TIMETABLE_PERMISSIONS;
const tags = ['timetable'];

export async function timetableRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const bells = bellsService(ctx);
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.bellRead)],
  };
  const manage = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.bellManage)],
  };

  r.get(
    '/bell-schedules',
    {
      ...read,
      schema: {
        tags,
        summary: "The school's bell schedules with their day plans and periods",
        response: { 200: BellSchedulesSchema },
      },
    },
    (req) => bells.list(req.principal!),
  );

  r.post(
    '/bell-schedules',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add a bell schedule (the first one becomes the default)',
        body: BellScheduleInputSchema,
        response: { 201: BellScheduleSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return bells.create(req.body, auditMeta(req));
    },
  );

  r.put(
    '/bell-schedules/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Change a bell schedule: name, classes, default, day plans and periods',
        params: BellScheduleIdParamsSchema,
        body: BellScheduleInputSchema,
        response: { 200: BellScheduleSchema },
      },
    },
    (req) => bells.update(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/bell-schedules/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove a bell schedule (not the default while others exist)',
        params: BellScheduleIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => bells.remove(req.params.id, auditMeta(req)),
  );
}
