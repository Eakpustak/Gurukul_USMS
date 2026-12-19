import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  HEALTH_PERMISSIONS as P,
  HealthAlertsQuerySchema,
  HealthAlertsSchema,
  HealthProfileInputSchema,
  HealthStudentSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { healthService } from '../services/health.service.js';
import { recordsRoutes } from './records.routes.js';
import { suggestionsRoutes } from './suggestions.routes.js';
import { healthPersonalData } from '../repo/personal-data.js';

/** Children's health profiles and alerts (health.md slice 1). */
export async function healthRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(healthPersonalData(ctx));
  const svc = healthService(ctx);
  const tags = ['health'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });

  r.get(
    '/alerts',
    {
      ...guard(P.alertRead),
      schema: {
        tags,
        summary: 'A section’s children with their health alerts and emergency steps',
        querystring: HealthAlertsQuerySchema,
        response: { 200: HealthAlertsSchema },
      },
    },
    (req) => svc.alerts(req.principal!, req.query.sectionId),
  );

  r.get(
    '/students/:studentId',
    {
      ...guard(P.alertRead),
      schema: {
        tags,
        summary:
          'A child’s health profile (whole for the nurse and principal, audited; else alerts)',
        params: z.object({ studentId: z.uuid() }),
        response: { 200: HealthStudentSchema },
      },
    },
    (req) => svc.get(req.principal!, req.params.studentId, auditMeta(req)),
  );

  r.put(
    '/students/:studentId',
    {
      ...guard(P.profileManage),
      schema: {
        tags,
        summary: 'Save a child’s health profile (blank fields are cleared)',
        params: z.object({ studentId: z.uuid() }),
        body: HealthProfileInputSchema,
        response: { 200: HealthStudentSchema },
      },
    },
    (req) => svc.put(req.principal!, req.params.studentId, req.body, auditMeta(req)),
  );

  await suggestionsRoutes(app, ctx);
  await recordsRoutes(app, ctx);
}
