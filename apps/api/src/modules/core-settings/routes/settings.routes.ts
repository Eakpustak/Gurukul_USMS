import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AcademicYearCreateSchema,
  AcademicYearListSchema,
  AcademicYearPatchSchema,
  AcademicYearSchema,
  CORE_PERMISSIONS,
  SchoolProfilePatchSchema,
  SchoolProfileSchema,
  NumberingSchema,
  NumberSeriesPutSchema,
  NUMBER_SERIES,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { createSettingsService } from '../services/settings.service.js';

export async function settingsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = createSettingsService(ctx);
  const { authenticate, requirePermission } = ctx.guards;
  const P = CORE_PERMISSIONS;
  const tags = ['settings'];

  r.get(
    '/settings/school',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.profileRead)],
      schema: { tags, summary: 'School profile', response: { 200: SchoolProfileSchema } },
    },
    () => svc.getProfile(),
  );

  r.patch(
    '/settings/school',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.profileManage)],
      schema: {
        tags,
        summary: 'Update the school profile',
        body: SchoolProfilePatchSchema,
        response: { 200: SchoolProfileSchema },
      },
    },
    (req) => svc.updateProfile(req.body, auditMeta(req)),
  );

  r.get(
    '/academic-years',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.yearRead)],
      schema: {
        tags,
        summary: 'List academic years, newest first',
        response: { 200: AcademicYearListSchema },
      },
    },
    async () => ({ data: await svc.listYears() }),
  );

  r.post(
    '/academic-years',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.yearManage)],
      schema: {
        tags,
        summary: 'Add an academic year (the first one becomes current)',
        body: AcademicYearCreateSchema,
        response: { 201: AcademicYearSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.createYear(req.body, auditMeta(req))),
  );

  r.patch(
    '/academic-years/:id',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.yearManage)],
      schema: {
        tags,
        summary: 'Rename or re-date an academic year',
        params: z.object({ id: z.uuid() }),
        body: AcademicYearPatchSchema,
        response: { 200: AcademicYearSchema },
      },
    },
    (req) => svc.updateYear(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/academic-years/:id/current',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.yearManage)],
      schema: {
        tags,
        summary: 'Make this the current academic year',
        params: z.object({ id: z.uuid() }),
        response: { 200: AcademicYearSchema },
      },
    },
    (req) => svc.makeCurrent(req.params.id, auditMeta(req)),
  );

  r.get(
    '/settings/numbering',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.profileRead)],
      schema: {
        tags,
        summary: 'Numbering formats (admission no.) and what comes next',
        response: { 200: NumberingSchema },
      },
    },
    () => svc.getNumbering(),
  );

  r.put(
    '/settings/numbering/:key',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.profileManage)],
      schema: {
        tags,
        summary: 'Change a numbering format, optionally continuing from a given number',
        params: z.object({ key: z.enum(NUMBER_SERIES) }),
        body: NumberSeriesPutSchema,
        response: { 200: NumberingSchema },
      },
    },
    (req) => svc.putSeries(req.params.key, req.body, auditMeta(req)),
  );
}
