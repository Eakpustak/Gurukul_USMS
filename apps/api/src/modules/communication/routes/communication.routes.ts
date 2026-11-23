import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  COMMUNICATION_PERMISSIONS,
  NoticeAudiencesSchema,
  NoticeCreateSchema,
  NoticeIdParamsSchema,
  NoticeInboxSchema,
  NoticeManageListSchema,
  NoticeManageQuerySchema,
  NoticeSchema,
  NoticeUpdateSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { communicationService } from '../services/communication.service.js';

const P = COMMUNICATION_PERMISSIONS;
const tags = ['communication'];

export async function communicationRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = communicationService(ctx);
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.noticeRead)],
  };
  const manage = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.noticeManage)],
  };

  r.get(
    '',
    {
      ...read,
      schema: {
        tags,
        summary: 'Notices for me: published, not expired, pinned first',
        response: { 200: NoticeInboxSchema },
      },
    },
    (req) => svc.inbox(req.principal!),
  );

  r.get(
    '/manage',
    {
      ...manage,
      schema: {
        tags,
        summary: 'All notices with read counts (newest first, cursor paging)',
        querystring: NoticeManageQuerySchema,
        response: { 200: NoticeManageListSchema },
      },
    },
    (req) => svc.manage(req.query),
  );

  r.get(
    '/audiences',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Roles a notice can be addressed to',
        response: { 200: NoticeAudiencesSchema },
      },
    },
    () => svc.audiences(),
  );

  r.get(
    '/:id',
    {
      ...read,
      schema: {
        tags,
        summary: 'One notice; managers also get read receipts',
        params: NoticeIdParamsSchema,
        response: { 200: NoticeSchema },
      },
    },
    (req) => svc.detail(req.principal!, req.params.id),
  );

  r.post(
    '',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Write a notice (draft, or publish now)',
        body: NoticeCreateSchema,
        response: { 201: NoticeSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return svc.create(req.principal!, req.body, auditMeta(req));
    },
  );

  r.patch(
    '/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Edit a draft, or pin / last day of a published notice',
        params: NoticeIdParamsSchema,
        body: NoticeUpdateSchema,
        response: { 200: NoticeSchema },
      },
    },
    (req) => svc.update(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/:id/publish',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Publish a draft and notify its audience',
        params: NoticeIdParamsSchema,
        response: { 200: NoticeSchema },
      },
    },
    (req) => svc.publish(req.principal!, req.params.id, auditMeta(req)),
  );

  r.post(
    '/:id/archive',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Archive a published notice (receipts kept)',
        params: NoticeIdParamsSchema,
        response: { 200: NoticeSchema },
      },
    },
    (req) => svc.archive(req.principal!, req.params.id, auditMeta(req)),
  );

  r.delete(
    '/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Delete a draft',
        params: NoticeIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => svc.remove(req.params.id, auditMeta(req)),
  );

  r.post(
    '/:id/read',
    {
      ...read,
      schema: {
        tags,
        summary: 'Record my read receipt (idempotent)',
        params: NoticeIdParamsSchema,
        response: { 200: z.object({ readAt: z.string().nullable() }) },
      },
    },
    (req) => svc.markRead(req.principal!, req.params.id),
  );
}
