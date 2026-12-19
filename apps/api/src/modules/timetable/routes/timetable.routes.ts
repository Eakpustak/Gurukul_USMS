import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  BellScheduleIdParamsSchema,
  BellScheduleInputSchema,
  BellScheduleSchema,
  BellSchedulesSchema,
  CellPutSchema,
  CoverAwaySchema,
  CoverDayQuerySchema,
  CoverDaySchema,
  CoverFreeQuerySchema,
  CoverFreeSchema,
  CoverIdParamsSchema,
  CoverPutSchema,
  CoverSchema,
  MyCoversSchema,
  CoverReportQuerySchema,
  CoverReportSchema,
  GridParamsSchema,
  GridSchema,
  TIMETABLE_PERMISSIONS,
  TeacherWeekQuerySchema,
  TeacherWeekSchema,
  TodayClassesSchema,
  TodayQuerySchema,
  TtVersionCreateSchema,
  TtVersionIdParamsSchema,
  TtVersionSchema,
  TtVersionUpdateSchema,
  TtVersionsQuerySchema,
  TtVersionsSchema,
  VersionQuerySchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { bellsService } from '../services/bells.service.js';
import { coverService } from '../services/cover.service.js';
import { gridService } from '../services/grid.service.js';
import { teachersService } from '../services/teachers.service.js';
import { versionsService } from '../services/versions.service.js';

const P = TIMETABLE_PERMISSIONS;
const tags = ['timetable'];

export async function timetableRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const bells = bellsService(ctx);
  const grid = gridService(ctx);
  const versions = versionsService(ctx);
  const teachers = teachersService(ctx);
  const cover = coverService(ctx);
  const manageCover = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.coverManage)],
  };
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.bellRead)],
  };
  const manage = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.bellManage)],
  };
  /** Versions hold the bells and the grid: building the grid is what manages them. */
  const manageVersions = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.gridManage)],
  };

  r.get(
    '/versions',
    {
      ...read,
      schema: {
        tags,
        summary: "A year's timetable versions with the days each is in effect",
        querystring: TtVersionsQuerySchema,
        response: { 200: TtVersionsSchema },
      },
    },
    (req) => versions.list(req.principal!, req.query.yearId),
  );

  r.post(
    '/versions',
    {
      ...manageVersions,
      schema: {
        tags,
        summary: 'Draft a new timetable version, copied from another or empty',
        body: TtVersionCreateSchema,
        response: { 201: TtVersionSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return versions.create(req.body, auditMeta(req));
    },
  );

  r.put(
    '/versions/:id',
    {
      ...manageVersions,
      schema: {
        tags,
        summary: "Rename a version or change its start (only while it hasn't started)",
        params: TtVersionIdParamsSchema,
        body: TtVersionUpdateSchema,
        response: { 200: TtVersionSchema },
      },
    },
    (req) => versions.update(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/versions/:id/publish',
    {
      ...manageVersions,
      schema: {
        tags,
        summary: 'Publish a draft version from its start date',
        params: TtVersionIdParamsSchema,
        response: { 200: TtVersionSchema },
      },
    },
    (req) => versions.publish(req.params.id, auditMeta(req)),
  );

  r.delete(
    '/versions/:id',
    {
      ...manageVersions,
      schema: {
        tags,
        summary: 'Remove a draft, or a published version that has not started',
        params: TtVersionIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => versions.remove(req.params.id, auditMeta(req)),
  );

  r.get(
    '/bell-schedules',
    {
      ...read,
      schema: {
        tags,
        summary: "A version's bell schedules with their day plans and periods",
        querystring: VersionQuerySchema,
        response: { 200: BellSchedulesSchema },
      },
    },
    (req) => bells.list(req.principal!, req.query.versionId),
  );

  r.post(
    '/bell-schedules',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add a bell schedule to a version (the first one becomes the default)',
        querystring: VersionQuerySchema,
        body: BellScheduleInputSchema,
        response: { 201: BellScheduleSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return bells.create(req.body, auditMeta(req), req.query.versionId);
    },
  );

  r.put(
    '/bell-schedules/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Change a bell schedule: name, classes, default, day plans and periods',
        params: BellScheduleIdParamsSchema,
        body: BellScheduleInputSchema,
        response: { 200: BellScheduleSchema },
      },
    },
    (req) => bells.update(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/bell-schedules/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove a bell schedule (not the default while others exist)',
        params: BellScheduleIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => bells.remove(req.params.id, auditMeta(req)),
  );

  r.get(
    '/sections/:sectionId/grid',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.gridRead)],
      schema: {
        tags,
        summary: "A section's weekly grid in a version: its bell, subjects, teachers and lessons",
        params: GridParamsSchema,
        querystring: VersionQuerySchema,
        response: { 200: GridSchema },
      },
    },
    (req) => grid.grid(req.principal!, req.params.sectionId, req.query.versionId),
  );

  const gridRead = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.gridRead)],
  };

  r.get(
    '/teacher-week',
    {
      ...gridRead,
      schema: {
        tags,
        summary: "A teacher's week in a version (default: the caller's own)",
        querystring: TeacherWeekQuerySchema,
        response: { 200: TeacherWeekSchema },
      },
    },
    (req) => teachers.week(req.principal!, req.query.staffId, req.query.versionId),
  );

  r.get(
    '/today',
    {
      ...gridRead,
      schema: {
        tags,
        summary: "The caller's classes on a day (default today) from the version in effect",
        querystring: TodayQuerySchema,
        response: { 200: TodayClassesSchema },
      },
    },
    (req) => teachers.today(req.principal!, req.query.date),
  );

  r.put(
    '/sections/:sectionId/cells',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.gridManage)],
      schema: {
        tags,
        summary: "Set one period of a section's week (combined and split lessons, clash checks)",
        params: GridParamsSchema,
        body: CellPutSchema,
        response: { 200: GridSchema },
      },
    },
    (req) => grid.putCell(req.principal!, req.params.sectionId, req.body, auditMeta(req)),
  );

  // ---------- Slice 5: substitutes ----------

  r.get(
    '/cover',
    {
      ...manageCover,
      schema: {
        tags,
        summary: "A day's substitution board: away teachers' periods and their substitutes",
        querystring: CoverDayQuerySchema,
        response: { 200: CoverDaySchema },
      },
    },
    (req) => cover.day(req.query.date),
  );

  r.get(
    '/cover/mine',
    {
      ...read,
      schema: {
        tags,
        summary: "The caller's substitutions from today for two weeks",
        response: { 200: MyCoversSchema },
      },
    },
    (req) => teachers.myCovers(req.principal!),
  );

  r.get(
    '/cover/free',
    {
      ...manageCover,
      schema: {
        tags,
        summary: 'Teachers free in a period on a date, fewest substitutions this week first',
        querystring: CoverFreeQuerySchema,
        response: { 200: CoverFreeSchema },
      },
    },
    (req) => cover.free(req.query.date, req.query.lessonId),
  );

  r.post(
    '/cover/away',
    {
      ...manageCover,
      schema: {
        tags,
        summary: 'Mark a teacher away for a day; periods they were to take are open again',
        body: CoverAwaySchema,
        response: { 200: z.object({ freed: z.number().int() }) },
      },
    },
    (req) => cover.markAway(req.body, auditMeta(req)),
  );

  r.delete(
    '/cover/away/:date/:staffId',
    {
      ...manageCover,
      schema: {
        tags,
        summary: 'Take a teacher marked away by hand off the day',
        params: CoverAwaySchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      await cover.unmarkAway(req.params, auditMeta(req));
      return { ok: true as const };
    },
  );

  r.put(
    '/cover',
    {
      ...manageCover,
      schema: {
        tags,
        summary: 'Assign or change the substitute for a lesson on a date (they are told)',
        body: CoverPutSchema,
        response: { 200: CoverSchema },
      },
    },
    (req) => cover.assign(req.body, auditMeta(req)),
  );

  r.delete(
    '/cover/:id',
    {
      ...manageCover,
      schema: {
        tags,
        summary: 'Remove a substitute (they are told)',
        params: CoverIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      await cover.remove(req.params.id, auditMeta(req));
      return { ok: true as const };
    },
  );

  r.get(
    '/cover/report',
    {
      ...manageCover,
      schema: {
        tags,
        summary: 'Substitutions per teacher in a month',
        querystring: CoverReportQuerySchema,
        response: { 200: CoverReportSchema },
      },
    },
    (req) => cover.report(req.query.month),
  );
}
