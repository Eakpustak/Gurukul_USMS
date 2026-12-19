import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  SERVICE_BOOK_PERMISSIONS as P,
  ServiceBookSchema,
  ServiceBookStaffSchema,
  ServiceEntryInputSchema,
  ServiceEntryStrikeSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { serviceBookService } from '../services/service-book.service.js';

/** Service book (service-book.md §6). */
export async function serviceBookRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = serviceBookService(ctx);
  const tags = ['service-book'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });

  r.get(
    '/staff',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Staff with their entry counts',
        response: { 200: ServiceBookStaffSchema },
      },
    },
    () => svc.staff(),
  );
  r.get(
    '/me',
    {
      ...guard(P.own),
      schema: {
        tags,
        summary: 'My service book (read only)',
        response: { 200: ServiceBookSchema },
      },
    },
    (req) => svc.mine(req.principal!),
  );
  r.get(
    '/staff/:id',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A staff member’s service book',
        params: id,
        response: { 200: ServiceBookSchema },
      },
    },
    (req) => svc.book(req.principal!, req.params.id),
  );
  r.post(
    '/staff/:id/entries',
    {
      ...guard(P.write),
      schema: {
        tags,
        summary: 'Write a line in the book',
        params: id,
        body: ServiceEntryInputSchema,
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.add(req.principal!, req.params.id, req.body, auditMeta(req))),
  );
  r.post(
    '/entries/:id/strike',
    {
      ...guard(P.write),
      schema: {
        tags,
        summary: 'Strike out a wrong line with a reason',
        params: id,
        body: ServiceEntryStrikeSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => svc.strike(req.principal!, req.params.id, req.body.reason, auditMeta(req)),
  );
}
