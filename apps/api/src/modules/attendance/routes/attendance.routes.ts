import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ATTENDANCE_PERMISSIONS,
  AttendanceDayQuerySchema,
  AttendanceDaySchema,
  AttendanceSaveSchema,
  AttendanceSheetParamsSchema,
  AttendanceSheetSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { attendanceService } from '../services/attendance.service.js';

const P = ATTENDANCE_PERMISSIONS;

export async function attendanceRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = attendanceService(ctx);

  r.get(
    '/day',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.read)],
      schema: {
        tags: ['attendance'],
        summary: "A day's sections and whether each is marked",
        querystring: AttendanceDayQuerySchema,
        response: { 200: AttendanceDaySchema },
      },
    },
    (req) => svc.day(req.principal!, req.query.date),
  );

  r.get(
    '/sections/:sectionId/:date',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.read)],
      schema: {
        tags: ['attendance'],
        summary: "One section's roster and marks for a day",
        params: AttendanceSheetParamsSchema,
        response: { 200: AttendanceSheetSchema },
      },
    },
    (req) => svc.sheet(req.principal!, req.params.sectionId, req.params.date),
  );

  r.put(
    '/sections/:sectionId/:date',
    {
      onRequest: [ctx.guards.authenticate],
      // Mark vs amend is decided by the date in the service; reading is the floor.
      preValidation: [ctx.guards.requirePermission(P.read)],
      schema: {
        tags: ['attendance'],
        summary: "Save a section's attendance for a day (past days need amend + reason)",
        params: AttendanceSheetParamsSchema,
        body: AttendanceSaveSchema,
        response: { 200: AttendanceSheetSchema },
      },
    },
    (req) =>
      svc.save(req.principal!, req.params.sectionId, req.params.date, req.body, auditMeta(req)),
  );
}
