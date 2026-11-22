import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  DATA_TOOLS_PERMISSIONS as P,
  ImportCommitSchema,
  ImportCreateSchema,
  ImportJobDetailSchema,
  ImportJobListSchema,
  IMPORT_LIMITS,
  STUDENTS_PERMISSIONS,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { importsService } from '../services/imports.service.js';

const Id = z.object({ id: z.uuid() });

/** Mounted at /api/v1/data. Student imports also need the students "manage" permission. */
export async function dataRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = importsService(ctx);
  const { authenticate, requirePermission } = ctx.guards;
  const tags = ['data-tools'];
  const can = (...perms: string[]) => ({
    onRequest: [authenticate],
    preValidation: perms.map((p) => requirePermission(p)),
  });
  const manageStudents = STUDENTS_PERMISSIONS.studentManage;

  r.get(
    '/imports/templates/students',
    {
      ...can(P.importCreate, manageStudents),
      schema: {
        tags,
        summary: 'Download the student import template (xlsx lists your classes)',
        querystring: z.object({ format: z.enum(['xlsx', 'csv']).default('xlsx') }),
      },
    },
    async (req, reply) => {
      const buf = await svc.template(req.query.format);
      const xlsx = req.query.format === 'xlsx';
      return reply
        .header(
          'content-type',
          xlsx
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'text/csv; charset=utf-8',
        )
        .header(
          'content-disposition',
          `attachment; filename="students-template.${req.query.format}"`,
        )
        .header('cache-control', 'no-store')
        .send(buf);
    },
  );

  r.get(
    '/imports',
    {
      ...can(P.jobRead),
      schema: { tags, summary: 'Recent imports', response: { 200: ImportJobListSchema } },
    },
    () => svc.list(),
  );

  r.post(
    '/imports',
    {
      ...can(P.importCreate, manageStudents),
      // base64 of a 2 MB file plus JSON overhead.
      bodyLimit: Math.ceil(IMPORT_LIMITS.maxBytes * 1.4) + 64 * 1024,
      schema: {
        tags,
        summary: 'Upload a file and check it (dry run — nothing is saved to the register)',
        body: ImportCreateSchema,
        response: { 201: ImportJobDetailSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.create(req.body, auditMeta(req))),
  );

  r.get(
    '/imports/:id',
    {
      ...can(P.jobRead),
      schema: {
        tags,
        summary: 'An import and its row-by-row result',
        params: Id,
        response: { 200: ImportJobDetailSchema },
      },
    },
    (req) => svc.get(req.params.id),
  );

  r.post(
    '/imports/:id/commit',
    {
      ...can(P.importCommit, manageStudents),
      schema: {
        tags,
        summary: 'Add the valid rows to the register (re-checked first; idempotent)',
        params: Id,
        body: ImportCommitSchema,
        response: { 200: ImportJobDetailSchema },
      },
    },
    (req) => svc.commit(req.params.id, req.body.idempotencyKey, auditMeta(req)),
  );

  r.post(
    '/imports/:id/cancel',
    {
      ...can(P.importCreate),
      schema: {
        tags,
        summary: 'Discard a checked file',
        params: Id,
        response: { 200: ImportJobDetailSchema },
      },
    },
    (req) => svc.cancel(req.params.id),
  );

  r.get(
    '/imports/:id/errors.csv',
    {
      ...can(P.jobRead),
      schema: { tags, summary: 'Error report: row, column, problem (no cell values)', params: Id },
    },
    async (req, reply) => {
      const f = await svc.errorsCsv(req.params.id);
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header(
          'content-disposition',
          `attachment; filename="${f.fileName.replace(/[^\w.-]/g, '_')}"`,
        )
        .header('cache-control', 'no-store')
        .send(f.body);
    },
  );
}
