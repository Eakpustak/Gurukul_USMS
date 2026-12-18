import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  IncomeExpenseQuerySchema,
  IncomeExpenseSchema,
  REPORTS_PERMISSIONS as P,
  SavedReportInputSchema,
  SavedReportsSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { reportsService } from '../services/reports.service.js';

/** Reports (reports.md §6). */
export async function reportsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = reportsService(ctx);
  const tags = ['reports'];
  const guard = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.finance)],
  };

  r.get(
    '/income-expense',
    {
      ...guard,
      schema: {
        tags,
        summary: 'Income vs expense by month, cash basis',
        querystring: IncomeExpenseQuerySchema,
        response: { 200: IncomeExpenseSchema },
      },
    },
    (req) => svc.incomeExpense(req.query.from, req.query.to),
  );
  r.get(
    '/income-expense.csv',
    {
      ...guard,
      schema: { tags, summary: 'Income vs expense as CSV', querystring: IncomeExpenseQuerySchema },
    },
    async (req, reply) => {
      const f = await svc.incomeExpenseCsv(req.query.from, req.query.to);
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${f.fileName}"`)
        .send(f.csv);
    },
  );
  r.get(
    '/saved',
    {
      ...guard,
      schema: { tags, summary: 'My saved reports', response: { 200: SavedReportsSchema } },
    },
    (req) => svc.saved(req.principal!),
  );
  r.post(
    '/saved',
    {
      ...guard,
      schema: {
        tags,
        summary: 'Save a report with its filters',
        body: SavedReportInputSchema,
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.save(req.principal!, req.body, auditMeta(req))),
  );
  r.delete(
    '/saved/:id',
    {
      ...guard,
      schema: {
        tags,
        summary: 'Remove one of my saved reports',
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => svc.remove(req.principal!, req.params.id, auditMeta(req)),
  );
}
