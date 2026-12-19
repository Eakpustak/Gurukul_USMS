import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  HEALTH_PERMISSIONS as P,
  HealthCheckupCreateSchema,
  HealthCheckupSchema,
  HealthRemoveSchema,
  HealthVaccinationCreateSchema,
  HealthVaccinationSchema,
  HealthVisitCreateSchema,
  HealthVisitSchema,
  HealthVisitsListSchema,
  HealthVisitsQuerySchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { erasureService, ERASE_JOB } from '../services/erasure.service.js';
import { recordsService } from '../services/records.service.js';
import { visitsService } from '../services/visits.service.js';

/** Sick-room visits, vaccinations and check-ups (health.md slices 3 and 5); erasure (slice 4). */
export async function recordsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const visits = visitsService(ctx);
  const records = recordsService(ctx);
  const erasure = erasureService(ctx);
  const tags = ['health'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const child = z.object({ studentId: z.uuid() });
  const lists = z.object({
    vaccinations: z.array(HealthVaccinationSchema),
    checkups: z.array(HealthCheckupSchema),
  });

  // Once a day at 03:00 IST, like the other erasure jobs.
  ctx.scheduler.daily(ERASE_JOB, 'health', (log) => erasure.daily(log).then(() => {}), 3, {
    evenReadOnly: true,
  });

  r.get(
    '/visits',
    {
      ...guard(P.visitRead),
      schema: {
        tags,
        summary: 'A day’s sick-room register, newest first (logged as a view)',
        querystring: HealthVisitsQuerySchema,
        response: { 200: HealthVisitsListSchema },
      },
    },
    (req) => visits.day(req.query.date, auditMeta(req)),
  );

  r.post(
    '/visits',
    {
      ...guard(P.visitRecord),
      schema: {
        tags,
        summary: 'Record a sick-room visit today; parents told when ticked or sent home',
        body: HealthVisitCreateSchema,
        response: { 201: HealthVisitSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await visits.record(req.body, auditMeta(req))),
  );

  r.post(
    '/students/:studentId/vaccinations',
    {
      ...guard(P.profileManage),
      schema: {
        tags,
        summary: 'Add a vaccination',
        params: child,
        body: HealthVaccinationCreateSchema,
        response: { 201: lists },
      },
    },
    async (req, reply) =>
      reply
        .code(201)
        .send(
          await records.addVaccination(
            req.principal!,
            req.params.studentId,
            req.body,
            auditMeta(req),
          ),
        ),
  );

  r.post(
    '/students/:studentId/checkups',
    {
      ...guard(P.profileManage),
      schema: {
        tags,
        summary: 'Add a check-up (height, weight, eyes, teeth, hearing)',
        params: child,
        body: HealthCheckupCreateSchema,
        response: { 201: lists },
      },
    },
    async (req, reply) =>
      reply
        .code(201)
        .send(
          await records.addCheckup(req.principal!, req.params.studentId, req.body, auditMeta(req)),
        ),
  );

  r.post(
    '/students/:studentId/records/:id/remove',
    {
      ...guard(P.profileManage),
      schema: {
        tags,
        summary: 'Remove a vaccination or check-up entered by mistake (kept, with the reason)',
        params: child.extend({ id: z.uuid() }),
        body: HealthRemoveSchema,
        response: { 200: lists },
      },
    },
    (req) =>
      records.remove(req.principal!, req.params.studentId, req.params.id, req.body, auditMeta(req)),
  );
}
