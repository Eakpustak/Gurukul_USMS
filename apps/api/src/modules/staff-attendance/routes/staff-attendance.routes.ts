import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  MonthSchema,
  STAFF_ATTENDANCE_PERMISSIONS as P,
  StaffMonthQuerySchema,
  StaffMonthSchema,
  StaffRegisterQuerySchema,
  StaffRegisterSaveSchema,
  StaffRegisterSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { staffAttendanceService } from '../services/staff-attendance.service.js';

/** Staff attendance (staff-attendance.md §6). */
export async function staffAttendanceRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = staffAttendanceService(ctx);
  const tags = ['staff-attendance'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });

  r.get(
    '/day',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'The staff register for a day',
        querystring: StaffRegisterQuerySchema,
        response: { 200: StaffRegisterSchema },
      },
    },
    (req) => svc.day(req.principal!, req.query.date),
  );
  r.put(
    '/day',
    {
      ...guard(P.mark),
      schema: {
        tags,
        summary: 'Mark staff for a school day',
        body: StaffRegisterSaveSchema,
        response: { 200: StaffRegisterSchema },
      },
    },
    (req) => svc.save(req.principal!, req.body, auditMeta(req)),
  );
  r.get(
    '/month',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A month per person',
        querystring: StaffMonthQuerySchema,
        response: { 200: StaffMonthSchema },
      },
    },
    (req) => svc.month(req.query.month),
  );
  r.get(
    '/month.csv',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A month per person as CSV',
        querystring: z.object({ month: MonthSchema }),
      },
    },
    async (req, reply) => {
      const f = await svc.monthCsv(req.query.month);
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${f.fileName}"`)
        .send(f.csv);
    },
  );
}
