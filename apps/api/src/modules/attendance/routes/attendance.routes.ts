import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ATTENDANCE_PERMISSIONS,
  AttendanceCorrectionCreateSchema,
  AttendanceCorrectionDecisionSchema,
  AttendanceCorrectionIdParamsSchema,
  AttendanceCorrectionListQuerySchema,
  AttendanceCorrectionListSchema,
  AttendanceCorrectionSchema,
  AttendanceDayQuerySchema,
  AttendanceDaySchema,
  AttendanceRegisterParamsSchema,
  AttendanceRegisterQuerySchema,
  AttendanceRegisterSchema,
  AttendanceStudentParamsSchema,
  AttendanceStudentQuerySchema,
  AttendanceStudentYearSchema,
  AttendanceSaveSchema,
  AttendanceSheetParamsSchema,
  AttendanceSheetSchema,
  AttendanceSummaryQuerySchema,
  AttendanceSummarySchema,
  ChildAttendanceParamsSchema,
  ChildAttendanceQuerySchema,
  ChildAttendanceSchema,
  LeaveDecisionSchema,
  LeaveIdParamsSchema,
  LeaveListSchema,
  LeaveMineQuerySchema,
  LeaveRequestCreateSchema,
  LeaveRequestSchema,
  LeaveReviewQuerySchema,
  MyClassSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { absenceAlerts } from '../services/absence-alerts.js';
import { attendanceService } from '../services/attendance.service.js';
import { correctionService } from '../services/correction.service.js';
import { leaveService } from '../services/leave.service.js';
import { myClassService } from '../services/my-class.service.js';
import { reportService } from '../services/report.service.js';
import { attendancePersonalData } from '../repo/personal-data.js';

const P = ATTENDANCE_PERMISSIONS;

export async function attendanceRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(attendancePersonalData);
  const svc = attendanceService(ctx);
  const leave = leaveService(ctx);
  const report = reportService(ctx);
  const corrections = correctionService(ctx);
  const myClass = myClassService(ctx);
  // Registered once at boot with the routes; the bus only delivers while the module is on.
  ctx.events.subscribe('attendance', 'attendance.marked', absenceAlerts(ctx));

  r.get(
    '/children/:studentId',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.childRead)],
      schema: {
        tags: ['attendance'],
        summary: "A parent's view of their child's attendance for a month",
        params: ChildAttendanceParamsSchema,
        querystring: ChildAttendanceQuerySchema,
        response: { 200: ChildAttendanceSchema },
      },
    },
    (req) => svc.child(req.principal!, req.params.studentId, req.query.month),
  );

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

  r.get(
    '/my-class',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.read)],
      schema: {
        tags: ['attendance'],
        summary: 'Class-teacher view: today, leave and the year so far for my sections',
        response: { 200: MyClassSchema },
      },
    },
    (req) => myClass.myClass(req.principal!),
  );

  r.get(
    '/summary',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.read)],
      schema: {
        tags: ['attendance'],
        summary: "The school's month: % per section and students below the low mark",
        querystring: AttendanceSummaryQuerySchema,
        response: { 200: AttendanceSummarySchema },
      },
    },
    (req) => report.summary(req.principal!, req.query.month),
  );

  r.get(
    '/register/:sectionId',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.read)],
      schema: {
        tags: ['attendance'],
        summary: "A section's monthly register: each student's marks, counts and %",
        params: AttendanceRegisterParamsSchema,
        querystring: AttendanceRegisterQuerySchema,
        response: { 200: AttendanceRegisterSchema },
      },
    },
    (req) => report.register(req.principal!, req.params.sectionId, req.query.month),
  );

  r.get(
    '/students/:studentId/year',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.read)],
      schema: {
        tags: ['attendance'],
        summary: "One student's academic year: % by month, totals and days away",
        params: AttendanceStudentParamsSchema,
        querystring: AttendanceStudentQuerySchema,
        response: { 200: AttendanceStudentYearSchema },
      },
    },
    (req) => report.studentYear(req.principal!, req.params.studentId, req.query.yearId),
  );

  /* --------------------------------------------------------- leave requests */

  const can = (permission: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(permission)],
  });
  const tags = ['attendance'];

  r.get(
    '/leave-requests/mine',
    {
      ...can(P.leaveRequest),
      schema: {
        tags,
        summary: "A parent's leave requests for one child",
        querystring: LeaveMineQuerySchema.required({ studentId: true }),
        response: { 200: LeaveListSchema },
      },
    },
    (req) => leave.mine(req.principal!, req.query.studentId),
  );

  r.post(
    '/leave-requests',
    {
      ...can(P.leaveRequest),
      schema: {
        tags,
        summary: 'Ask for leave for your child',
        body: LeaveRequestCreateSchema,
        response: { 201: LeaveRequestSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await leave.create(req.principal!, req.body, auditMeta(req))),
  );

  r.post(
    '/leave-requests/:id/withdraw',
    {
      ...can(P.leaveRequest),
      schema: {
        tags,
        summary: 'Withdraw a leave request that is still waiting',
        params: LeaveIdParamsSchema,
        response: { 200: LeaveRequestSchema },
      },
    },
    (req) => leave.withdraw(req.principal!, req.params.id, auditMeta(req)),
  );

  r.get(
    '/leave-requests',
    {
      ...can(P.leaveReview),
      schema: {
        tags,
        summary: 'Leave requests in your sections, by status (default waiting)',
        querystring: LeaveReviewQuerySchema,
        response: { 200: LeaveListSchema },
      },
    },
    (req) => leave.review(req.principal!, req.query.status),
  );

  for (const action of ['approve', 'reject'] as const) {
    r.post(
      `/leave-requests/:id/${action}`,
      {
        ...can(P.leaveReview),
        schema: {
          tags,
          summary: action === 'approve' ? 'Approve a leave request' : 'Reject a leave request',
          params: LeaveIdParamsSchema,
          body: LeaveDecisionSchema.nullish(),
          response: { 200: LeaveRequestSchema },
        },
      },
      (req) => leave[action](req.principal!, req.params.id, req.body?.note, auditMeta(req)),
    );
  }

  /* ---------------------------------------------------- correction requests */

  const signedIn = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.read)],
  };

  r.get(
    '/corrections',
    {
      // Reviewers see their sections; requesters their own. Reading attendance is the floor.
      ...signedIn,
      schema: {
        tags,
        summary: 'Attendance correction requests, by status (default waiting)',
        querystring: AttendanceCorrectionListQuerySchema,
        response: { 200: AttendanceCorrectionListSchema },
      },
    },
    (req) => corrections.list(req.principal!, req.query.status),
  );

  r.post(
    '/corrections',
    {
      ...can(P.correctionRequest),
      schema: {
        tags,
        summary: 'Ask the office to change marks of a past day',
        body: AttendanceCorrectionCreateSchema,
        response: { 201: AttendanceCorrectionSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await corrections.create(req.principal!, req.body, auditMeta(req))),
  );

  for (const action of ['approve', 'reject'] as const) {
    r.post(
      `/corrections/:id/${action}`,
      {
        ...can(P.amend),
        schema: {
          tags,
          summary:
            action === 'approve'
              ? 'Approve a correction (applies it as an amendment)'
              : 'Decline a correction (note required)',
          params: AttendanceCorrectionIdParamsSchema,
          body: AttendanceCorrectionDecisionSchema.nullish(),
          response: { 200: AttendanceCorrectionSchema },
        },
      },
      (req) => corrections[action](req.principal!, req.params.id, req.body?.note, auditMeta(req)),
    );
  }

  r.post(
    '/corrections/:id/withdraw',
    {
      ...can(P.correctionRequest),
      schema: {
        tags,
        summary: 'Withdraw your correction request while it is waiting',
        params: AttendanceCorrectionIdParamsSchema,
        response: { 200: AttendanceCorrectionSchema },
      },
    },
    (req) => corrections.withdraw(req.principal!, req.params.id, auditMeta(req)),
  );
}
