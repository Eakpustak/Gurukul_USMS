import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AuditPageSchema, AuditQuerySchema, CORE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { listAudit } from '../services/audit.service.js';

export async function auditRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.get(
    '/audit-logs',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(CORE_PERMISSIONS.auditRead)],
      schema: {
        tags: ['audit'],
        summary: 'List audit entries (newest first)',
        querystring: AuditQuerySchema,
        response: { 200: AuditPageSchema },
      },
    },
    async (req) => listAudit(ctx.db, req.query),
  );
}
