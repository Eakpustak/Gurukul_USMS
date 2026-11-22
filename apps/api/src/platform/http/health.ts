import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { HealthSchema, ReadySchema } from '@usms/shared';
import type { Db } from '../db/index.js';

/** `/health` = process alive; `/ready` = can serve traffic (DB reachable). No `/api` prefix. */
export const healthRoutes =
  (db: Db): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/health',
      { schema: { tags: ['platform'], response: { 200: HealthSchema } } },
      async () => ({ status: 'ok' as const, uptime: process.uptime() }),
    );
    app.get(
      '/ready',
      { schema: { tags: ['platform'], response: { 200: ReadySchema, 503: ReadySchema } } },
      async (_req, reply) => {
        let dbOk = true;
        try {
          await db.$queryRaw`SELECT 1`;
        } catch {
          dbOk = false;
        }
        const body = {
          status: dbOk ? ('ready' as const) : ('degraded' as const),
          checks: { db: dbOk ? ('ok' as const) : ('fail' as const) },
        };
        return reply.status(dbOk ? 200 : 503).send(body);
      },
    );
  };
