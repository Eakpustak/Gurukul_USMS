import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  RTE_PERMISSIONS as P,
  RteApplyResultSchema,
  RteApplySchema,
  RteCreateResultSchema,
  RteCreateSchema,
  RteEndSchema,
  RteListQuerySchema,
  RteListSchema,
  RteSettingsPutSchema,
  RteStudentSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { rtePersonalData } from '../repo/personal-data.js';
import { rteService } from '../services/rte.service.js';
import { rteClaimRoutes } from './claims.routes.js';
import { rteScholarshipRoutes } from './scholarships.routes.js';

export async function rteRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(rtePersonalData);
  const svc = rteService(ctx);
  const tags = ['rte'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });

  r.get(
    '',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'The RTE register with each student’s RTE concession for a year',
        querystring: RteListQuerySchema,
        response: { 200: RteListSchema },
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
        summary: 'Mark a student as RTE and ask for this year’s RTE concession',
        body: RteCreateSchema,
        response: { 201: RteCreateResultSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.create(req.body, auditMeta(req))),
  );

  r.post(
    '/:id/end',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'End a student’s RTE record (it stays on the register as ended)',
        params: z.object({ id: z.uuid() }),
        body: RteEndSchema,
        response: { 200: RteStudentSchema },
      },
    },
    (req) => svc.end(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/apply',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Ask for the RTE concession for every RTE student without one that year',
        body: RteApplySchema,
        response: { 200: RteApplyResultSchema },
      },
    },
    (req) => svc.apply(req.body, auditMeta(req)),
  );

  r.put(
    '/settings',
    {
      ...guard(P.settings),
      schema: {
        tags,
        summary: 'Choose the fee heads RTE covers',
        body: RteSettingsPutSchema,
        response: { 200: z.object({ headIds: z.array(z.string()) }) },
      },
    },
    (req) => svc.putSettings(req.body.headIds, auditMeta(req)),
  );

  await rteClaimRoutes(app, ctx);
  await rteScholarshipRoutes(app, ctx);
}
