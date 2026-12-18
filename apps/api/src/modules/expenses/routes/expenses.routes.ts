import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EXPENSES_PERMISSIONS as P,
  ExpenseCancelSchema,
  ExpenseCategoryInputSchema,
  ExpenseDecisionSchema,
  ExpenseDeclineSchema,
  ExpenseInputSchema,
  ExpenseSchema,
  ExpenseSettingsSchema,
  ExpenseSetupSchema,
  ExpensesListSchema,
  ExpensesQuerySchema,
  MonthSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { expensesService } from '../services/expenses.service.js';

/** Expenses (expenses.md §6). */
export async function expensesRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = expensesService(ctx);
  const tags = ['expenses'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });
  const created = z.object({ id: z.uuid() });

  r.get(
    '/setup',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Categories and the approval limit',
        response: { 200: ExpenseSetupSchema },
      },
    },
    (req) => svc.setup(req.principal!),
  );
  r.post(
    '/categories/starters',
    {
      ...guard(P.categoryManage),
      schema: {
        tags,
        summary: 'Add the starter categories',
        response: { 200: ExpenseSetupSchema },
      },
    },
    (req) => svc.addStarters(req.principal!, auditMeta(req)),
  );
  r.post(
    '/categories',
    {
      ...guard(P.categoryManage),
      schema: {
        tags,
        summary: 'Add a category',
        body: ExpenseCategoryInputSchema,
        response: { 201: created },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.saveCategory(null, req.body, auditMeta(req))),
  );
  r.put(
    '/categories/:id',
    {
      ...guard(P.categoryManage),
      schema: {
        tags,
        summary: 'Rename or stop using a category',
        params: id,
        body: ExpenseCategoryInputSchema,
        response: { 200: created },
      },
    },
    (req) => svc.saveCategory(req.params.id, req.body, auditMeta(req)),
  );
  r.put(
    '/settings',
    {
      ...guard(P.settingsManage),
      schema: {
        tags,
        summary: 'The approval limit',
        body: ExpenseSettingsSchema,
        response: { 200: ExpenseSettingsSchema },
      },
    },
    (req) => svc.saveSettings(req.body.approvalLimitPaise, auditMeta(req)),
  );

  r.get(
    '/',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A month’s expenses with totals',
        querystring: ExpensesQuerySchema,
        response: { 200: ExpensesListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );
  r.get(
    '/export.csv',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A month’s expenses as CSV',
        querystring: z.object({ month: MonthSchema }),
      },
    },
    async (req, reply) => {
      const f = await svc.csv(req.query.month);
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${f.fileName}"`)
        .send(f.csv);
    },
  );
  r.post(
    '/',
    {
      ...guard(P.record),
      bodyLimit: 8 * 1024 * 1024,
      schema: {
        tags,
        summary: 'Record an expense',
        body: ExpenseInputSchema,
        response: { 201: ExpenseSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.record(req.principal!, req.body, auditMeta(req))),
  );
  r.post(
    '/:id/approve',
    {
      ...guard(P.approve),
      schema: {
        tags,
        summary: 'Approve a pending expense',
        params: id,
        body: ExpenseDecisionSchema,
        response: { 200: ExpenseSchema },
      },
    },
    (req) =>
      svc.decide(req.principal!, req.params.id, true, req.body?.note ?? null, auditMeta(req)),
  );
  r.post(
    '/:id/decline',
    {
      ...guard(P.approve),
      schema: {
        tags,
        summary: 'Decline a pending expense',
        params: id,
        body: ExpenseDeclineSchema,
        response: { 200: ExpenseSchema },
      },
    },
    (req) => svc.decide(req.principal!, req.params.id, false, req.body.note, auditMeta(req)),
  );
  r.post(
    '/:id/cancel',
    {
      ...guard(P.record),
      schema: {
        tags,
        summary: 'Cancel an expense with a reason',
        params: id,
        body: ExpenseCancelSchema,
        response: { 200: ExpenseSchema },
      },
    },
    (req) => svc.cancel(req.params.id, req.body.reason, auditMeta(req)),
  );
}
