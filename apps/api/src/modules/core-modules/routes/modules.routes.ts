import type { OutgoingHttpHeaders } from 'node:http';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  BootstrapSchema,
  CORE_PERMISSIONS,
  FlagToggleBodySchema,
  ModuleListSchema,
  ModuleSummarySchema,
  ModuleToggleBodySchema,
  ModuleToggleResponseSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { createModulesService } from '../services/modules.service.js';
import { modulesRepo } from '../repo/modules.repo.js';

export async function modulesRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  ctx.setup.step({
    key: 'modules',
    moduleKey: 'core.modules',
    order: 80,
    title: 'Turn on what you use',
    body: 'Attendance, fees, exams, timetable… switch on the modules your school needs.',
    path: '/modules',
    permission: CORE_PERMISSIONS.moduleManage,
    done: (db) => modulesRepo.anyTurnedOn(db),
  });
  const svc = createModulesService(ctx, ctx.instanceId);
  const { authenticate, requirePermission } = ctx.guards;

  r.get(
    '/system/bootstrap',
    {
      onRequest: [authenticate],
      schema: {
        tags: ['system'],
        summary: 'Everything the shell needs on load: user, modules, flags, permissions',
        response: { 200: BootstrapSchema },
      },
    },
    async (req) => svc.bootstrap(req.principal!),
  );

  r.get(
    '/system/modules',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(CORE_PERMISSIONS.moduleRead)],
      schema: { tags: ['system'], response: { 200: ModuleListSchema } },
    },
    async () => ({ data: ctx.registry.list() }),
  );

  r.get(
    '/system/modules/:key',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(CORE_PERMISSIONS.moduleRead)],
      schema: {
        tags: ['system'],
        params: z.object({ key: z.string().max(64) }),
        response: { 200: ModuleSummarySchema },
      },
    },
    async (req) => svc.get(req.params.key),
  );

  r.patch(
    '/system/modules/:key',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(CORE_PERMISSIONS.moduleManage)],
      schema: {
        tags: ['system'],
        summary: 'Turn a module on/off (dependency-checked, audited)',
        params: z.object({ key: z.string().max(64) }),
        body: ModuleToggleBodySchema,
        response: { 200: ModuleToggleResponseSchema },
      },
    },
    async (req) => svc.setEnabled(req.params.key, req.body.enabled, auditMeta(req)),
  );

  r.patch(
    '/system/flags/:key',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(CORE_PERMISSIONS.flagManage)],
      schema: {
        tags: ['system'],
        params: z.object({ key: z.string().max(128) }),
        body: FlagToggleBodySchema,
        response: { 200: ModuleSummarySchema },
      },
    },
    async (req) => svc.setFlag(req.params.key, req.body.enabled, auditMeta(req)),
  );

  // SSE. EventSource can't send headers, so the web client streams via fetch() with the bearer token.
  r.get(
    '/stream',
    {
      onRequest: [authenticate],
      schema: { tags: ['system'], summary: 'Server-sent events (modules.changed, …)' },
    },
    async (req, reply) => {
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        // Written by hand, so the CORS and security headers set so far have to be passed on.
        ...(reply.getHeaders() as OutgoingHttpHeaders),
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 3000\n\n');
      const remove = ctx.sse.add(req.principal!.userId, req.principal!.schoolId, res);
      req.raw.on('close', remove);
    },
  );
}
