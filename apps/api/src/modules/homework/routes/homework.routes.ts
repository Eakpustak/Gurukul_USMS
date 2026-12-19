import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ChildHandInFileParamsSchema,
  ChildHandInParamsSchema,
  ChildHandInViewSchema,
  ChildHomeworkParamsSchema,
  HOMEWORK_HAND_IN_MAX_BYTES,
  HandInFileUploadSchema,
  HandInReviewSchema,
  HandInSendBackSchema,
  HandInStudentParamsSchema,
  HomeworkFileParamsSchema,
  HomeworkResourceLinkSchema,
  HomeworkResourceParamsSchema,
  HandInTextSchema,
  HomeworkHandInsSchema,
  ChildHomeworkSchema,
  HOMEWORK_PERMISSIONS,
  HomeworkIdParamsSchema,
  HomeworkInputSchema,
  HomeworkListQuerySchema,
  HomeworkListSchema,
  HomeworkOptionsSchema,
  HomeworkSchema,
  HomeworkUpdateSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { handInsService } from '../services/handins.service.js';
import { homeworkPersonalData } from '../repo/personal-data.js';
import { homeworkService } from '../services/homework.service.js';

const P = HOMEWORK_PERMISSIONS;
const tags = ['homework'];

export async function homeworkRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(homeworkPersonalData);
  const svc = homeworkService(ctx);
  const handIns = handInsService(ctx);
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
        summary: 'Sections you may see this year, with the subjects you may set homework for',
        response: { 200: HomeworkOptionsSchema },
      },
    },
    (req) => svc.options(req.principal!),
  );

  r.get(
    '',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A section’s homework, latest due first',
        querystring: HomeworkListQuerySchema,
        response: { 200: HomeworkListSchema },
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
        summary: 'Set homework for a section and subject; the section’s parents are told',
        body: HomeworkInputSchema,
        response: { 201: HomeworkSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.create(req.principal!, req.body, auditMeta(req))),
  );

  r.patch(
    '/:id',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Change the title, details or due date (parents aren’t told again)',
        params: HomeworkIdParamsSchema,
        body: HomeworkUpdateSchema,
        response: { 200: HomeworkSchema },
      },
    },
    (req) => svc.update(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/:id',
    {
      ...guard(P.manage),
      schema: { tags, summary: 'Remove homework', params: HomeworkIdParamsSchema },
    },
    async (req, reply) => {
      await svc.remove(req.principal!, req.params.id, auditMeta(req));
      return reply.code(204).send();
    },
  );

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: 'A parent’s view of their child’s homework: due soon, then the last 14 days',
        params: ChildHomeworkParamsSchema,
        response: { 200: ChildHomeworkSchema },
      },
    },
    (req) => svc.child(req.principal!, req.params.studentId),
  );

  // ---------- Slice 2: hand-ins ----------

  r.get(
    '/:id/hand-ins',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Who in the section has handed in this homework (drafts count as not yet)',
        params: HomeworkIdParamsSchema,
        response: { 200: HomeworkHandInsSchema },
      },
    },
    (req) => handIns.forHomework(req.principal!, req.params.id),
  );

  const child = '/children/:studentId/:homeworkId';
  r.get(
    child,
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: 'One homework of a parent’s child, with the hand-in so far',
        params: ChildHandInParamsSchema,
        response: { 200: ChildHandInViewSchema },
      },
    },
    (req) => handIns.child(req.principal!, req.params.studentId, req.params.homeworkId),
  );

  r.put(
    `${child}/hand-in`,
    {
      ...guard(P.handIn),
      schema: {
        tags,
        summary: 'Save the written answer of a draft hand-in',
        params: ChildHandInParamsSchema,
        body: HandInTextSchema,
        response: { 200: ChildHandInViewSchema },
      },
    },
    (req) =>
      handIns.saveText(
        req.principal!,
        req.params.studentId,
        req.params.homeworkId,
        req.body.text,
        auditMeta(req),
      ),
  );

  r.post(
    `${child}/hand-in/files`,
    {
      ...guard(P.handIn),
      bodyLimit: Math.ceil(HOMEWORK_HAND_IN_MAX_BYTES * 1.4) + 16 * 1024,
      schema: {
        tags,
        summary: 'Add a photo or PDF to a draft hand-in (JPG/PNG/PDF ≤ 10 MB, up to 5)',
        params: ChildHandInParamsSchema,
        body: HandInFileUploadSchema,
        response: { 200: ChildHandInViewSchema },
      },
    },
    (req) =>
      handIns.addFile(
        req.principal!,
        req.params.studentId,
        req.params.homeworkId,
        req.body,
        auditMeta(req),
      ),
  );

  r.delete(
    `${child}/hand-in/files/:fileId`,
    {
      ...guard(P.handIn),
      schema: {
        tags,
        summary: 'Remove a file from a draft hand-in',
        params: ChildHandInFileParamsSchema,
        response: { 200: ChildHandInViewSchema },
      },
    },
    (req) =>
      handIns.removeFile(
        req.principal!,
        req.params.studentId,
        req.params.homeworkId,
        req.params.fileId,
        auditMeta(req),
      ),
  );

  r.post(
    `${child}/hand-in/submit`,
    {
      ...guard(P.handIn),
      schema: {
        tags,
        summary: 'Hand in (final; Late after the due date)',
        params: ChildHandInParamsSchema,
        response: { 200: ChildHandInViewSchema },
      },
    },
    (req) =>
      handIns.submit(req.principal!, req.params.studentId, req.params.homeworkId, auditMeta(req)),
  );

  // ---------- Slice 3: review, send back, close, attachments ----------

  r.put(
    '/:id/hand-ins/:studentId/review',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Review handed-in work: a mark and a remark; the child’s parents are told',
        params: HandInStudentParamsSchema,
        body: HandInReviewSchema,
        response: { 200: HomeworkHandInsSchema },
      },
    },
    (req) =>
      handIns.review(req.principal!, req.params.id, req.params.studentId, req.body, auditMeta(req)),
  );

  r.post(
    '/:id/hand-ins/:studentId/send-back',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Send handed-in work back to redo, with a note; the child’s parents are told',
        params: HandInStudentParamsSchema,
        body: HandInSendBackSchema,
        response: { 200: HomeworkHandInsSchema },
      },
    },
    (req) =>
      handIns.sendBack(
        req.principal!,
        req.params.id,
        req.params.studentId,
        req.body.note,
        auditMeta(req),
      ),
  );

  for (const [path, summary, fn] of [
    ['close', 'Close to new hand-ins and redos', svc.close],
    ['reopen', 'Reopen to hand-ins', svc.reopen],
  ] as const)
    r.post(
      `/:id/${path}`,
      {
        ...guard(P.manage),
        schema: {
          tags,
          summary,
          params: HomeworkIdParamsSchema,
          response: { 200: HomeworkSchema },
        },
      },
      (req) => fn(req.principal!, req.params.id, auditMeta(req)),
    );

  r.post(
    '/:id/files',
    {
      ...guard(P.manage),
      bodyLimit: Math.ceil(HOMEWORK_HAND_IN_MAX_BYTES * 1.4) + 16 * 1024,
      schema: {
        tags,
        summary: 'Attach a worksheet or photo (JPG/PNG/PDF ≤ 10 MB, up to 5)',
        params: HomeworkIdParamsSchema,
        body: HandInFileUploadSchema,
        response: { 200: HomeworkSchema },
      },
    },
    (req) => svc.addFile(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/:id/files/:fileId',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Remove an attachment',
        params: HomeworkFileParamsSchema,
        response: { 200: HomeworkSchema },
      },
    },
    (req) => svc.removeFile(req.principal!, req.params.id, req.params.fileId, auditMeta(req)),
  );

  // ---------- Library links (homework.md §13 (15)–(19)) ----------

  r.post(
    '/:id/resources',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Link published library material of the same year (up to 5; Library module on)',
        params: HomeworkIdParamsSchema,
        body: HomeworkResourceLinkSchema,
        response: { 200: HomeworkSchema },
      },
    },
    (req) => svc.linkResource(req.principal!, req.params.id, req.body.resourceId, auditMeta(req)),
  );

  r.delete(
    '/:id/resources/:resourceId',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Unlink library material (the library keeps it)',
        params: HomeworkResourceParamsSchema,
        response: { 200: HomeworkSchema },
      },
    },
    (req) =>
      svc.unlinkResource(req.principal!, req.params.id, req.params.resourceId, auditMeta(req)),
  );
}
