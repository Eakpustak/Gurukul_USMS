import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ChildDiaryPageParamsSchema,
  ChildDiaryParamsSchema,
  DiaryAckRequestSchema,
  DiaryAcksSchema,
  ChildDiarySchema,
  DIARY_PERMISSIONS,
  DiaryLineIdParamsSchema,
  DiaryLineInputSchema,
  DiaryLineUpdateSchema,
  DiaryNoteIdParamsSchema,
  DiaryNoteInputSchema,
  DiaryNotesSchema,
  DiaryOptionsSchema,
  DiaryPageIdParamsSchema,
  DiaryPageQuerySchema,
  DiaryPageSchema,
} from '@usms/shared';
import { z } from 'zod';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { diaryService } from '../services/diary.service.js';
import { diaryNotesService } from '../services/notes.service.js';
import { diaryPersonalData } from '../repo/personal-data.js';

const P = DIARY_PERMISSIONS;
const tags = ['diary'];

export async function diaryRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(diaryPersonalData);
  const svc = diaryService(ctx);
  const notes = diaryNotesService(ctx);
  const guard = (permission: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(permission)],
  });

  r.get(
    '/options',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Sections you may see this year, what you may write in each and where you publish',
        response: { 200: DiaryOptionsSchema },
      },
    },
    (req) => svc.options(req.principal!),
  );

  r.get(
    '/page',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A section’s diary page for one day (empty when nothing is written yet)',
        querystring: DiaryPageQuerySchema,
        response: { 200: DiaryPageSchema },
      },
    },
    (req) => svc.page(req.principal!, req.query),
  );

  r.post(
    '/lines',
    {
      ...guard(P.write),
      schema: {
        tags,
        summary: 'Add a line to a section’s page for a day (the page is made as a draft if needed)',
        body: DiaryLineInputSchema,
        response: { 201: DiaryPageSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.addLine(req.principal!, req.body, auditMeta(req))),
  );

  r.patch(
    '/lines/:id',
    {
      ...guard(P.write),
      schema: {
        tags,
        summary: 'Change a line’s text (on a published page the old text is kept)',
        params: DiaryLineIdParamsSchema,
        body: DiaryLineUpdateSchema,
        response: { 200: DiaryPageSchema },
      },
    },
    (req) => svc.updateLine(req.principal!, req.params.id, req.body.text, auditMeta(req)),
  );

  r.delete(
    '/lines/:id',
    {
      ...guard(P.write),
      schema: {
        tags,
        summary: 'Remove a line (on a published page it is kept in the history)',
        params: DiaryLineIdParamsSchema,
        response: { 200: DiaryPageSchema },
      },
    },
    (req) => svc.removeLine(req.principal!, req.params.id, auditMeta(req)),
  );

  r.post(
    '/pages/:id/publish',
    {
      ...guard(P.publish),
      schema: {
        tags,
        summary: 'Publish a day’s page; the section’s parents are told once',
        params: DiaryPageIdParamsSchema,
        response: { 200: DiaryPageSchema },
      },
    },
    (req) => svc.publish(req.principal!, req.params.id, auditMeta(req)),
  );

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: 'A parent’s view: published pages of their child’s section from the last 7 days',
        params: ChildDiaryParamsSchema,
        response: { 200: ChildDiarySchema },
      },
    },
    (req) => svc.child(req.principal!, req.params.studentId),
  );

  // ---------- Notes about chosen children ----------

  r.get(
    '/notes',
    {
      ...guard(P.write),
      schema: {
        tags,
        summary:
          'A section’s notes about single children for a day (others’ notes: class teacher, office)',
        querystring: DiaryPageQuerySchema,
        response: { 200: DiaryNotesSchema },
      },
    },
    (req) => notes.list(req.principal!, req.query),
  );

  r.post(
    '/notes',
    {
      ...guard(P.write),
      schema: {
        tags,
        summary: 'Send a note about chosen children; each child’s parents are told at once',
        body: DiaryNoteInputSchema,
        response: { 201: DiaryNotesSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await notes.send(req.principal!, req.body, auditMeta(req))),
  );

  r.delete(
    '/notes/:id',
    {
      ...guard(P.write),
      schema: {
        tags,
        summary: 'Take a note back; parents no longer see it',
        params: DiaryNoteIdParamsSchema,
        response: { 200: DiaryNotesSchema },
      },
    },
    (req) => notes.remove(req.principal!, req.params.id, auditMeta(req)),
  );

  // ---------- Slice 2: parents confirm "Seen" ----------

  r.post(
    '/pages/:id/ack',
    {
      ...guard(P.publish),
      schema: {
        tags,
        summary:
          'Ask parents to confirm they’ve seen a page, or stop asking (told once if already published)',
        params: DiaryPageIdParamsSchema,
        body: DiaryAckRequestSchema,
        response: { 200: DiaryPageSchema },
      },
    },
    (req) => svc.ask(req.principal!, req.params.id, req.body.ask, auditMeta(req)),
  );

  r.get(
    '/pages/:id/acks',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Who in the section has confirmed the page, in roll order',
        params: DiaryPageIdParamsSchema,
        response: { 200: DiaryAcksSchema },
      },
    },
    (req) => svc.acks(req.principal!, req.params.id),
  );

  r.post(
    '/children/:studentId/pages/:pageId/seen',
    {
      ...guard(P.acknowledge),
      schema: {
        tags,
        summary: 'A parent confirms they’ve seen their child’s class diary page',
        params: ChildDiaryPageParamsSchema,
        response: { 200: z.object({ at: z.string(), current: z.boolean() }) },
      },
    },
    (req) => svc.seen(req.principal!, req.params.studentId, req.params.pageId, auditMeta(req)),
  );
}
