import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  NotificationListQuerySchema,
  NotificationListSchema,
  NotificationReadAllSchema,
  OkSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { inbox } from '../services/notifications.service.js';

/**
 * The caller's own inbox. No permission: every query is filtered to the signed-in user
 * (own-record by construction), and RLS keeps it inside their school.
 */
export async function notificationsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const box = inbox(ctx.db);

  r.get(
    '/notifications',
    {
      onRequest: [ctx.guards.authenticate],
      schema: {
        tags: ['notifications'],
        summary: 'My notifications, newest first, with the unread count',
        querystring: NotificationListQuerySchema,
        response: { 200: NotificationListSchema },
      },
    },
    (req) => box.list(req.principal!.userId, req.query.limit, req.query.cursor),
  );

  r.post(
    '/notifications/:id/read',
    {
      onRequest: [ctx.guards.authenticate],
      schema: {
        tags: ['notifications'],
        summary: 'Mark one of my notifications read',
        params: z.object({ id: z.uuid() }),
        response: { 200: OkSchema },
      },
    },
    (req) => box.markRead(req.principal!.userId, req.params.id),
  );

  r.post(
    '/notifications/read-all',
    {
      onRequest: [ctx.guards.authenticate],
      schema: {
        tags: ['notifications'],
        summary: 'Mark all my notifications read',
        response: { 200: NotificationReadAllSchema },
      },
    },
    (req) => box.markAllRead(req.principal!.userId),
  );
}
