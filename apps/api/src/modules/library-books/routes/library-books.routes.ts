import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  LIBRARY_BOOKS_PERMISSIONS as P,
  LibraryCopiesInputSchema,
  LibraryCopyUpdateSchema,
  LibraryLabelsQuerySchema,
  LibraryLabelsSchema,
  LibraryReasonSchema,
  LibraryTitleCreateSchema,
  LibraryTitleDetailSchema,
  LibraryTitleInputSchema,
  LibraryTitlesQuerySchema,
  LibraryTitlesSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { libraryBooksPersonalData } from '../repo/personal-data.js';
import { catalogService } from '../services/catalog.service.js';
import { loansRoutes } from './loans.routes.js';

export async function libraryBooksRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(libraryBooksPersonalData);
  const svc = catalogService(ctx);
  const tags = ['library-books'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });

  r.get(
    '/titles',
    {
      ...guard(P.catalogRead),
      schema: {
        tags,
        summary: 'Search the catalogue (title, author, ISBN, subject, accession number)',
        querystring: LibraryTitlesQuerySchema,
        response: { 200: LibraryTitlesSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );

  r.post(
    '/titles',
    {
      ...guard(P.catalogManage),
      schema: {
        tags,
        summary: 'Add a book with its first copies (consecutive accession numbers)',
        body: LibraryTitleCreateSchema,
        response: { 201: LibraryTitleDetailSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.create(req.principal!, req.body, auditMeta(req))),
  );

  r.get(
    '/titles/:id',
    {
      ...guard(P.catalogRead),
      schema: {
        tags,
        summary: 'A book with every copy',
        params: id,
        response: { 200: LibraryTitleDetailSchema },
      },
    },
    (req) => svc.get(req.principal!, req.params.id),
  );

  r.put(
    '/titles/:id',
    {
      ...guard(P.catalogManage),
      schema: {
        tags,
        summary: 'Change a book’s details',
        params: id,
        body: LibraryTitleInputSchema,
        response: { 200: LibraryTitleDetailSchema },
      },
    },
    (req) => svc.update(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/titles/:id/copies',
    {
      ...guard(P.catalogManage),
      schema: {
        tags,
        summary: 'Add more copies of a book',
        params: id,
        body: LibraryCopiesInputSchema,
        response: { 201: LibraryTitleDetailSchema },
      },
    },
    async (req, reply) =>
      reply
        .code(201)
        .send(await svc.addMore(req.principal!, req.params.id, req.body, auditMeta(req))),
  );

  r.get(
    '/copies/labels',
    {
      ...guard(P.catalogManage),
      schema: {
        tags,
        summary: 'Copies in stock to print barcode labels for (by number, book, or no ISBN)',
        querystring: LibraryLabelsQuerySchema,
        response: { 200: LibraryLabelsSchema },
      },
    },
    (req) => svc.labels(req.query),
  );

  r.put(
    '/copies/:id',
    {
      ...guard(P.catalogManage),
      schema: {
        tags,
        summary: 'Change a copy’s shelf, price or source',
        params: id,
        body: LibraryCopyUpdateSchema,
        response: { 200: LibraryTitleDetailSchema },
      },
    },
    (req) => svc.updateCopy(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/copies/:id/withdraw',
    {
      ...guard(P.catalogManage),
      schema: {
        tags,
        summary: 'Withdraw a copy from stock, with a reason (kept)',
        params: id,
        body: LibraryReasonSchema,
        response: { 200: LibraryTitleDetailSchema },
      },
    },
    (req) => svc.withdraw(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/copies/:id/reinstate',
    {
      ...guard(P.catalogManage),
      schema: {
        tags,
        summary: 'Put a withdrawn copy back in stock',
        params: id,
        response: { 200: LibraryTitleDetailSchema },
      },
    },
    (req) => svc.reinstate(req.principal!, req.params.id, auditMeta(req)),
  );

  await loansRoutes(app, ctx);
}
