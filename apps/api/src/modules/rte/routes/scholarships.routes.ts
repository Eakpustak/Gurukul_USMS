import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  RTE_PERMISSIONS as P,
  RteSchemeCreateSchema,
  RteSchemePatchSchema,
  RteSchemeSchema,
  RteScholarshipCreateSchema,
  RteScholarshipMoveSchema,
  RteScholarshipPatchSchema,
  RteScholarshipReceiveSchema,
  RteScholarshipSchema,
  RteScholarshipsQuerySchema,
  RteScholarshipsSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { scholarshipsService } from '../services/scholarships.service.js';

/** Scholarship schemes and students' scholarships (rte.md §6, slice 4). */
export async function rteScholarshipRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = scholarshipsService(ctx);
  const tags = ['rte'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });

  r.get(
    '/scholarships',
    {
      ...guard(P.scholarshipRead),
      schema: {
        tags,
        summary: 'A year’s scholarships with the school’s schemes',
        querystring: RteScholarshipsQuerySchema,
        response: { 200: RteScholarshipsSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );

  r.post(
    '/schemes',
    {
      ...guard(P.scholarshipManage),
      schema: {
        tags,
        summary: 'Add a scholarship scheme',
        body: RteSchemeCreateSchema,
        response: { 201: RteSchemeSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.createScheme(req.body, auditMeta(req))),
  );

  r.patch(
    '/schemes/:id',
    {
      ...guard(P.scholarshipManage),
      schema: {
        tags,
        summary: 'Change or switch off a scholarship scheme',
        params: id,
        body: RteSchemePatchSchema,
        response: { 200: RteSchemeSchema },
      },
    },
    (req) => svc.updateScheme(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/scholarships',
    {
      ...guard(P.scholarshipManage),
      schema: {
        tags,
        summary: 'Record a student’s scholarship application for a year',
        body: RteScholarshipCreateSchema,
        response: { 201: RteScholarshipSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.create(req.body, auditMeta(req))),
  );

  r.patch(
    '/scholarships/:id',
    {
      ...guard(P.scholarshipManage),
      schema: {
        tags,
        summary: 'Change a scholarship’s application number or note',
        params: id,
        body: RteScholarshipPatchSchema,
        response: { 200: RteScholarshipSchema },
      },
    },
    (req) => svc.update(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/scholarships/:id/move',
    {
      ...guard(P.scholarshipManage),
      schema: {
        tags,
        summary: 'Move a scholarship: verified, sanctioned, rejected or withdrawn',
        params: id,
        body: RteScholarshipMoveSchema,
        response: { 200: RteScholarshipSchema },
      },
    },
    (req) => svc.move(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/scholarships/:id/receive',
    {
      ...guard(P.scholarshipReceive),
      schema: {
        tags,
        summary: 'Record a sanctioned scholarship’s money as received',
        params: id,
        body: RteScholarshipReceiveSchema,
        response: { 200: RteScholarshipSchema },
      },
    },
    (req) => svc.receive(req.params.id, req.body, auditMeta(req)),
  );
}
