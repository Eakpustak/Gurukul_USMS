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
  CalendarSchema,
  HolidayCreateSchema,
  TermsPutSchema,
  WorkingWeekPutSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { createSettingsService } from '../services/settings.service.js';
import { calendarService } from '../services/calendar.service.js';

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

  /* ------------------------------------------------------------ calendar */

  const cal = calendarService(ctx);
  const calTags = ['calendar'];
  const year = z.object({ id: z.uuid() });
  const read = { onRequest: [authenticate], preValidation: [requirePermission(P.calendarRead)] };
  const manage = {
    onRequest: [authenticate],
    preValidation: [requirePermission(P.calendarManage)],
  };

  r.get(
    '/academic-years/:id/calendar',
    {
      ...read,
      schema: {
        tags: calTags,
        summary: 'Terms, working week and holidays of a year, with school-day counts',
        params: year,
        response: { 200: CalendarSchema },
      },
    },
    (req) => cal.get(req.params.id),
  );

  r.put(
    '/academic-years/:id/week',
    {
      ...manage,
      schema: {
        tags: calTags,
        summary: 'Set weekly offs (e.g. Sunday, 2nd and 4th Saturday)',
        params: year,
        body: WorkingWeekPutSchema,
        response: { 200: CalendarSchema },
      },
    },
    (req) => cal.setWeek(req.params.id, req.body, auditMeta(req)),
  );

  r.put(
    '/academic-years/:id/terms',
    {
      ...manage,
      schema: {
        tags: calTags,
        summary: "Replace the year's terms (inside the year, not overlapping)",
        params: year,
        body: TermsPutSchema,
        response: { 200: CalendarSchema },
      },
    },
    (req) => cal.setTerms(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/academic-years/:id/holidays',
    {
      ...manage,
      schema: {
        tags: calTags,
        summary: 'Add a holiday (one day or a range)',
        params: year,
        body: HolidayCreateSchema,
        response: { 201: CalendarSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await cal.addHoliday(req.params.id, req.body, auditMeta(req))),
  );

  r.post(
    '/academic-years/:id/holidays/national',
    {
      ...manage,
      schema: {
        tags: calTags,
        summary:
          'Add Republic Day, Independence Day and Gandhi Jayanti (those in the year, not already there)',
        params: year,
        response: { 200: CalendarSchema },
      },
    },
    (req) => cal.addNational(req.params.id, auditMeta(req)),
  );

  r.patch(
    '/holidays/:id',
    {
      ...manage,
      schema: {
        tags: calTags,
        summary: 'Change a holiday',
        params: year,
        body: HolidayCreateSchema,
        response: { 200: CalendarSchema },
      },
    },
    (req) => cal.updateHoliday(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/holidays/:id',
    {
      ...manage,
      schema: {
        tags: calTags,
        summary: 'Remove a holiday',
        params: year,
        response: { 200: CalendarSchema },
      },
    },
    (req) => cal.removeHoliday(req.params.id, auditMeta(req)),
  );
}
