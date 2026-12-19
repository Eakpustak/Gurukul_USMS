import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  NotificationListQuerySchema,
  NotificationListSchema,
  NotificationReadAllSchema,
  NotificationSchema,
  OkSchema,
  PushDeviceSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { inbox } from '../services/notifications.service.js';
import { ACCOUNT_DELETED } from '../../core-auth/index.js';
import { createPushQueue, forgetAccount, registerPhone } from '../services/push.service.js';

/**
 * The caller's own inbox. No permission: every query is filtered to the signed-in user
 * (own-record by construction), and RLS keeps it inside their school.
 */
export async function notificationsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const box = inbox(ctx.db);
  // Pushes left behind by a restart or waiting for another try.
  const queue = createPushQueue(ctx);
  ctx.events.subscribe('core.notifications', ACCOUNT_DELETED, forgetAccount(ctx));
  ctx.scheduler.everyTick('core.notifications.push', (now) => queue.drain(now));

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

  r.get(
    '/notifications/:id',
    {
      onRequest: [ctx.guards.authenticate],
      schema: {
        tags: ['notifications'],
        summary: 'One of my notifications (the app asks after a push was tapped)',
        params: z.object({ id: z.uuid() }),
        response: { 200: NotificationSchema },
      },
    },
    (req) => box.get(req.principal!.userId, req.params.id),
  );

  r.put(
    '/notifications/phone',
    {
      onRequest: [ctx.guards.authenticate],
      schema: {
        tags: ['notifications'],
        summary: 'Phone app: send this sign-in’s notifications to this phone',
        body: PushDeviceSchema,
        response: { 200: OkSchema },
      },
    },
    (req) => registerPhone(ctx, req.principal!, req.body.token),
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
