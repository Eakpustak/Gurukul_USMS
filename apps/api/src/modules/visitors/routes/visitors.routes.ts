import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  VISITORS_PERMISSIONS as P,
  VisitCreateSchema,
  VisitPatchSchema,
  VisitSchema,
  VisitsListSchema,
  VisitsQuerySchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { ERASE_JOB, erasureService } from '../services/erasure.service.js';
import { visitorsPersonalData } from '../repo/personal-data.js';
import { visitorsService } from '../services/visitors.service.js';
import { passesRoutes } from './passes.routes.js';
import { pickupRoutes } from './pickup.routes.js';

export async function visitorsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(visitorsPersonalData);
  const svc = visitorsService(ctx);
  const tags = ['visitors'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });
  /** A 2 MB photo as base64 plus the visitor's details. */
  const bodyLimit = Math.ceil(2 * 1024 * 1024 * 1.4) + 16 * 1024;
  // Daily housekeeping (03:00 IST), once per school and day: erase year-old visitor details.
  const erasure = erasureService(ctx);
  ctx.scheduler.daily(ERASE_JOB, 'visitors', (log) => erasure.daily(log).then(() => {}), 3, {
    evenReadOnly: true,
  });
  await pickupRoutes(app, ctx);
  await passesRoutes(app, ctx);

  r.get(
    '',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: "A day's visitors: inside now first, then those who left",
        querystring: VisitsQuerySchema,
        response: { 200: VisitsListSchema },
      },
    },
    (req) => svc.list(req.query),
  );

  r.post(
    '',
    {
      ...guard(P.record),
      bodyLimit,
      schema: {
        tags,
        summary: 'Check a visitor in (optional photo, last 4 of the ID only)',
        body: VisitCreateSchema,
        response: { 201: VisitSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.checkIn(req.body, auditMeta(req))),
  );

  r.patch(
    '/:id',
    {
      ...guard(P.record),
      schema: {
        tags,
        summary: "Correct a visitor's details while they are inside",
        params: id,
        body: VisitPatchSchema,
        response: { 200: VisitSchema },
      },
    },
    (req) => svc.update(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/:id/out',
    {
      ...guard(P.record),
      schema: {
        tags,
        summary: 'Check a visitor out',
        params: id,
        response: { 200: VisitSchema },
      },
    },
    (req) => svc.checkOut(req.params.id, auditMeta(req)),
  );
}
