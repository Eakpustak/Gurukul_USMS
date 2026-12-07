import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ChildLibraryParamsSchema,
  ChildLibrarySchema,
  LIBRARY_MAX_BYTES,
  LIBRARY_PERMISSIONS,
  LibraryFileUploadSchema,
  LibraryOptionsSchema,
  LibraryResourceCreateSchema,
  LibraryResourceIdParamsSchema,
  LibraryResourceListQuerySchema,
  LibraryResourceListSchema,
  LibraryResourceSchema,
  LibraryResourceUpdateSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { libraryService } from '../services/library.service.js';

const P = LIBRARY_PERMISSIONS;
const tags = ['library'];
/** Base64 JSON of a 20 MB file, plus room for the other fields. */
const uploadLimit = Math.ceil(LIBRARY_MAX_BYTES * 1.4) + 64 * 1024;

export async function libraryRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = libraryService(ctx);
  const guard = (permission: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(permission)],
  });
  const Id = LibraryResourceIdParamsSchema;

  r.get(
    '/options',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'This year’s classes, sections and subjects, and where you may add material',
        response: { 200: LibraryOptionsSchema },
      },
    },
    (req) => svc.options(req.principal!),
  );

  r.get(
    '/resources',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Library material this year (drafts and archived only where you may manage)',
        querystring: LibraryResourceListQuerySchema,
        response: { 200: LibraryResourceListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );

  r.post(
    '/resources',
    {
      ...guard(P.manage),
      bodyLimit: uploadLimit,
      schema: {
        tags,
        summary: 'Add material as a draft: a file (PDF / JPG / PNG ≤ 20 MB) or an https link',
        body: LibraryResourceCreateSchema,
        response: { 201: LibraryResourceSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.create(req.principal!, req.body, auditMeta(req))),
  );

  r.get(
    '/resources/:id',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'One resource',
        params: Id,
        response: { 200: LibraryResourceSchema },
      },
    },
    (req) => svc.get(req.principal!, req.params.id),
  );

  r.patch(
    '/resources/:id',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Change details, who it’s for, the link or view only',
        params: Id,
        body: LibraryResourceUpdateSchema,
        response: { 200: LibraryResourceSchema },
      },
    },
    (req) => svc.update(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.put(
    '/resources/:id/file',
    {
      ...guard(P.manage),
      bodyLimit: uploadLimit,
      schema: {
        tags,
        summary: 'Replace the file (the old one’s links stop working)',
        params: Id,
        body: LibraryFileUploadSchema,
        response: { 200: LibraryResourceSchema },
      },
    },
    (req) => svc.replaceFile(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  for (const [path, to, summary] of [
    ['publish', 'published', 'Publish (from draft or archived)'],
    ['archive', 'archived', 'Archive (parents stop seeing it)'],
  ] as const)
    r.post(
      `/resources/:id/${path}`,
      {
        ...guard(P.manage),
        schema: { tags, summary, params: Id, response: { 200: LibraryResourceSchema } },
      },
      (req) => svc.setStatus(req.principal!, req.params.id, to, auditMeta(req)),
    );

  r.delete(
    '/resources/:id',
    { ...guard(P.manage), schema: { tags, summary: 'Delete a draft', params: Id } },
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
        summary:
          'Published material for a parent’s child: their class, section and the whole school',
        params: ChildLibraryParamsSchema,
        response: { 200: ChildLibrarySchema },
      },
    },
    (req) => svc.child(req.principal!, req.params.studentId),
  );
}
