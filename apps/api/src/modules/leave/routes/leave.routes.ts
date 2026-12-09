import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  STAFF_LEAVE_PERMISSIONS,
  StaffLeaveDayQuerySchema,
  StaffLeaveDaySchema,
  StaffLeaveMonthQuerySchema,
  StaffLeaveMonthSchema,
  StaffLeavePeriodsSchema,
  StaffLeaveBalanceQuerySchema,
  StaffLeaveBalanceSchema,
  StaffLeaveDecisionSchema,
  StaffLeaveDeclineSchema,
  StaffLeaveIdParamsSchema,
  StaffLeaveListQuerySchema,
  StaffLeaveListSchema,
  StaffLeaveOptionsSchema,
  StaffLeaveRequestInputSchema,
  StaffLeaveRequestSchema,
  StaffLeaveTypeInputSchema,
  StaffLeaveTypeListSchema,
  StaffLeaveTypeSchema,
  StaffLeaveTypeUpdateSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { leaveService } from '../services/leave.service.js';

const P = STAFF_LEAVE_PERMISSIONS;
const tags = ['leave'];

export async function leaveRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = leaveService(ctx);
  const guard = (permission: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(permission)],
  });

  r.get(
    '/options',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Your staff record, whose leave you may see, what you may do, and the leave types',
        response: { 200: StaffLeaveOptionsSchema },
      },
    },
    (req) => svc.options(req.principal!),
  );

  // ---------- types ----------

  r.get(
    '/types',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'The school’s leave types',
        response: { 200: StaffLeaveTypeListSchema },
      },
    },
    () => svc.types(),
  );

  r.post(
    '/types',
    {
      ...guard(P.typeManage),
      schema: {
        tags,
        summary: 'Add a leave type with days per academic year',
        body: StaffLeaveTypeInputSchema,
        response: { 201: StaffLeaveTypeSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.createType(req.body, auditMeta(req))),
  );

  r.post(
    '/types/starters',
    {
      ...guard(P.typeManage),
      schema: {
        tags,
        summary: 'Add Casual, Sick and Earned leave (those not there yet)',
        response: { 200: StaffLeaveTypeListSchema },
      },
    },
    (req) => svc.starters(auditMeta(req)),
  );

  r.patch(
    '/types/:id',
    {
      ...guard(P.typeManage),
      schema: {
        tags,
        summary: 'Rename a leave type, change its days, or stop / start offering it',
        params: StaffLeaveIdParamsSchema,
        body: StaffLeaveTypeUpdateSchema,
        response: { 200: StaffLeaveTypeSchema },
      },
    },
    (req) => svc.updateType(req.params.id, req.body, auditMeta(req)),
  );

  // ---------- requests ----------

  r.get(
    '/requests',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Leave, newest first (staff: their own; principal and office: everyone)',
        querystring: StaffLeaveListQuerySchema,
        response: { 200: StaffLeaveListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );

  r.get(
    '/balance',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Days allowed, taken, without pay, waiting and left per type this academic year',
        querystring: StaffLeaveBalanceQuerySchema,
        response: { 200: StaffLeaveBalanceSchema },
      },
    },
    (req) => svc.balance(req.principal!, req.query.staffId),
  );

  r.post(
    '/requests',
    {
      ...guard(P.apply),
      schema: {
        tags,
        summary: 'Ask for leave (your own, or anyone’s for the office); the principal is told',
        body: StaffLeaveRequestInputSchema,
        response: { 201: StaffLeaveRequestSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.apply(req.principal!, req.body, auditMeta(req))),
  );

  r.post(
    '/requests/:id/approve',
    {
      ...guard(P.approve),
      schema: {
        tags,
        summary: 'Approve waiting leave; days beyond the balance are marked without pay',
        params: StaffLeaveIdParamsSchema,
        body: StaffLeaveDecisionSchema,
        response: { 200: StaffLeaveRequestSchema },
      },
    },
    (req) => svc.approve(req.principal!, req.params.id, req.body.note ?? null, auditMeta(req)),
  );

  r.post(
    '/requests/:id/decline',
    {
      ...guard(P.approve),
      schema: {
        tags,
        summary: 'Decline waiting leave with a reason',
        params: StaffLeaveIdParamsSchema,
        body: StaffLeaveDeclineSchema,
        response: { 200: StaffLeaveRequestSchema },
      },
    },
    (req) => svc.decline(req.principal!, req.params.id, req.body.note, auditMeta(req)),
  );

  r.post(
    '/requests/:id/cancel',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Cancel waiting leave (the person or office) or approved leave (principal)',
        params: StaffLeaveIdParamsSchema,
        body: StaffLeaveDecisionSchema,
        response: { 200: StaffLeaveRequestSchema },
      },
    },
    (req) => svc.cancel(req.principal!, req.params.id, req.body.note ?? null, auditMeta(req)),
  );

  // ---------- Slice 2: periods to cover, day and month ----------

  r.get(
    '/requests/:id/periods',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Timetable periods each school day of a leave leaves uncovered',
        params: StaffLeaveIdParamsSchema,
        response: { 200: StaffLeavePeriodsSchema },
      },
    },
    (req) => svc.periods(req.principal!, req.params.id),
  );

  r.get(
    '/day',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Who is on leave on a day, with the periods to cover (principal, office)',
        querystring: StaffLeaveDayQuerySchema,
        response: { 200: StaffLeaveDaySchema },
      },
    },
    (req) => svc.day(req.principal!, req.query.date),
  );

  r.get(
    '/month',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Leave on each school day of a month (principal, office)',
        querystring: StaffLeaveMonthQuerySchema,
        response: { 200: StaffLeaveMonthSchema },
      },
    },
    (req) => svc.month(req.principal!, req.query.month),
  );
}
