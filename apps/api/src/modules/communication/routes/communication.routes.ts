import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  DeliveryReportBodySchema,
  COMMUNICATION_PERMISSIONS,
  MessageChannelsSchema,
  MessageCreateSchema,
  MessageIdParamsSchema,
  MessageListQuerySchema,
  MessageListSchema,
  MessagePreviewSchema,
  MessageSchema,
  SmsTemplateCreateSchema,
  SmsTemplateListSchema,
  SmsTemplateSchema,
  SmsTemplateUpdateSchema,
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
import { tenant } from '../../../platform/tenant.js';
import { communicationService } from '../services/communication.service.js';
import { messagesService } from '../services/messages.service.js';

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
  const send = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.messageSend)],
  };
  const messages = messagesService(ctx, app.log);
  const TemplateParams = z.object({ id: z.uuid() });

  /* ---------------------------------------- messages by SMS / email (slice 3) */

  r.get(
    '/messages/channels',
    {
      ...send,
      schema: {
        tags,
        summary: 'Which channels the school can send on, and why not',
        response: { 200: MessageChannelsSchema },
      },
    },
    () => messages.channels(),
  );

  r.get(
    '/messages/templates',
    {
      ...send,
      schema: {
        tags,
        summary: "The school's DLT SMS templates",
        response: { 200: SmsTemplateListSchema },
      },
    },
    () => messages.templates(),
  );

  r.post(
    '/messages/templates',
    {
      ...send,
      schema: {
        tags,
        summary: 'Add a DLT-approved SMS template',
        body: SmsTemplateCreateSchema,
        response: { 201: SmsTemplateSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return messages.createTemplate(req.body, auditMeta(req));
    },
  );

  r.patch(
    '/messages/templates/:id',
    {
      ...send,
      schema: {
        tags,
        summary: 'Change a template (once used: name and on / off only)',
        params: TemplateParams,
        body: SmsTemplateUpdateSchema,
        response: { 200: SmsTemplateSchema },
      },
    },
    (req) => messages.updateTemplate(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/messages/templates/:id',
    {
      ...send,
      schema: {
        tags,
        summary: 'Delete a template that was never used',
        params: TemplateParams,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => messages.removeTemplate(req.params.id, auditMeta(req)),
  );

  r.get(
    '/messages',
    {
      ...send,
      schema: {
        tags,
        summary: 'Messages sent, newest first, with delivery counts',
        querystring: MessageListQuerySchema,
        response: { 200: MessageListSchema },
      },
    },
    (req) => messages.list(req.query),
  );

  r.post(
    '/messages',
    {
      ...send,
      schema: {
        tags,
        summary: 'Preview, or send an SMS / email to parents',
        body: MessageCreateSchema,
        response: {
          200: z.object({ preview: MessagePreviewSchema, message: MessageSchema.nullable() }),
        },
      },
    },
    (req) => messages.send(req.body, auditMeta(req)),
  );

  r.get(
    '/messages/:id',
    {
      ...send,
      schema: {
        tags,
        summary: 'One message with its delivery log',
        params: MessageIdParamsSchema,
        response: { 200: MessageSchema },
      },
    },
    (req) => messages.detail(req.params.id),
  );

  r.post(
    '/messages/:id/retry',
    {
      ...send,
      schema: {
        tags,
        summary: 'Send the failed ones again',
        params: MessageIdParamsSchema,
        response: { 200: MessageSchema },
      },
    },
    (req) => messages.retry(req.params.id, auditMeta(req)),
  );

  // SMS delivery reports (slice 6): no session; the signed link names the school and the
  // delivery, so the gateway reports on that message only.
  r.post(
    '/messages/reports/:school/:delivery/:sig',
    {
      config: { worksReadOnly: true }, // reports on messages already sent
      onRequest: [
        async (req: FastifyRequest) => {
          const { school } = req.params as { school: string };
          const s = await ctx.schools.bySlug(school);
          tenant.store()!.schoolId = s?.status === 'active' ? s.id : null;
        },
      ],
      bodyLimit: 4 * 1024,
      schema: {
        tags,
        summary: 'SMS delivery report from the gateway (signed link sent with each SMS)',
        security: [],
        params: z.object({
          school: z.string().max(40),
          delivery: z.uuid(),
          sig: z.string().max(64),
        }),
        body: DeliveryReportBodySchema,
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    },
    (req) => messages.report(req.params.school, req.params.delivery, req.params.sig, req.body),
  );

  /* ------------------------------------------------------------- notices */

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
      config: { worksReadOnly: true }, // reading a notice isn't a change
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
