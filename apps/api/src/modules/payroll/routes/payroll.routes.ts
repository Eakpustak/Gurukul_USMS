import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  PAYROLL_PERMISSIONS as P,
  MonthSchema,
  MyPayslipsSchema,
  PayBankAccountInputSchema,
  PayBankAccountsSchema,
  PayRunPaySchema,
  PayRunLineUpdateSchema,
  PayRunPrepareSchema,
  PayRunReopenSchema,
  PayRunViewSchema,
  PayRunsListSchema,
  PayHeadInputSchema,
  PaySalariesQuerySchema,
  PaySalariesSchema,
  PaySalaryHistorySchema,
  PaySalaryInputSchema,
  PaySalarySchema,
  PaySalaryUpdateSchema,
  PaySetupSchema,
  PayStatutorySchema,
  PayTemplateInputSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { payrollService } from '../services/payroll.service.js';
import { bankService } from '../services/bank.service.js';
import { runsService } from '../services/runs.service.js';

/** Pay heads, templates and salaries (payroll.md §6). */
export async function payrollRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = payrollService(ctx);
  const runs = runsService(ctx, svc);
  const bank = bankService(ctx);
  const tags = ['payroll'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });
  const ok = z.object({ ok: z.literal(true) });
  const created = z.object({ id: z.uuid() });

  r.get(
    '/setup',
    {
      ...guard(P.salaryRead),
      schema: {
        tags,
        summary: 'Pay heads and salary templates',
        response: { 200: PaySetupSchema },
      },
    },
    (req) => svc.setup(req.principal!),
  );
  r.post(
    '/heads',
    {
      ...guard(P.setupManage),
      schema: { tags, summary: 'Add a pay head', body: PayHeadInputSchema, response: { 201: ok } },
    },
    async (req, reply) => {
      await svc.saveHead(null, req.body, auditMeta(req));
      return reply.code(201).send({ ok: true as const });
    },
  );
  r.put(
    '/heads/:id',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Change a pay head',
        params: id,
        body: PayHeadInputSchema,
        response: { 200: ok },
      },
    },
    async (req) => {
      await svc.saveHead(req.params.id, req.body, auditMeta(req));
      return { ok: true as const };
    },
  );
  r.post(
    '/templates',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Add a salary template',
        body: PayTemplateInputSchema,
        response: { 201: created },
      },
    },
    async (req, reply) =>
      reply.code(201).send({ id: await svc.saveTemplate(null, req.body, auditMeta(req)) }),
  );
  r.put(
    '/templates/:id',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Change a salary template (salaries already set keep their lines)',
        params: id,
        body: PayTemplateInputSchema,
        response: { 200: created },
      },
    },
    async (req) => ({ id: await svc.saveTemplate(req.params.id, req.body, auditMeta(req)) }),
  );

  r.put(
    '/statutory',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'PF, ESI and Professional Tax settings',
        body: PayStatutorySchema,
        response: { 200: PayStatutorySchema },
      },
    },
    (req) => svc.saveStatutory(req.body, auditMeta(req)),
  );

  r.get(
    '/salaries',
    {
      ...guard(P.salaryRead),
      schema: {
        tags,
        summary: 'Staff in use with the salary in effect for a month',
        querystring: PaySalariesQuerySchema,
        response: { 200: PaySalariesSchema },
      },
    },
    (req) => svc.salaries(req.principal!, req.query),
  );
  r.get(
    '/salaries/staff/:id',
    {
      ...guard(P.salaryRead),
      schema: {
        tags,
        summary: 'A staff member’s salaries, newest first',
        params: id,
        response: { 200: PaySalaryHistorySchema },
      },
    },
    (req) => svc.history(req.params.id),
  );
  r.post(
    '/salaries',
    {
      ...guard(P.salaryManage),
      schema: {
        tags,
        summary: 'Set a salary from a month',
        body: PaySalaryInputSchema,
        response: { 201: PaySalarySchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.createSalary(req.body, auditMeta(req))),
  );
  r.put(
    '/salaries/:id',
    {
      ...guard(P.salaryManage),
      schema: {
        tags,
        summary: 'Correct a salary',
        params: id,
        body: PaySalaryUpdateSchema,
        response: { 200: PaySalarySchema },
      },
    },
    (req) => svc.updateSalary(req.params.id, req.body, auditMeta(req)),
  );

  // ---------- monthly run (slice 3) ----------
  const pdf = (reply: FastifyReply, f: { pdf: Buffer; fileName: string }) =>
    reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `inline; filename="${f.fileName.replace(/[^\w.-]/g, '_')}"`)
      .header('cache-control', 'no-store')
      .send(f.pdf);
  const runId = z.object({ id: z.uuid() });

  r.get(
    '/runs',
    {
      ...guard(P.salaryRead),
      schema: {
        tags,
        summary: 'Payroll months, newest first',
        response: { 200: PayRunsListSchema },
      },
    },
    () => runs.list(),
  );
  r.get(
    '/runs/month/:month',
    {
      ...guard(P.salaryRead),
      schema: {
        tags,
        summary: 'A month’s run and its lines (run null = not prepared)',
        params: z.object({ month: MonthSchema }),
        response: { 200: PayRunViewSchema },
      },
    },
    (req) => runs.month(req.principal!, req.params.month),
  );
  r.post(
    '/runs',
    {
      ...guard(P.runPrepare),
      schema: {
        tags,
        summary: 'Prepare a month, or work a draft out again',
        body: PayRunPrepareSchema,
        response: { 200: PayRunViewSchema },
      },
    },
    (req) => runs.prepare(req.principal!, req.body.month, auditMeta(req)),
  );
  r.put(
    '/runs/lines/:id',
    {
      ...guard(P.runPrepare),
      schema: {
        tags,
        summary: 'TDS, this month’s PT and a note for one person (draft)',
        params: runId,
        body: PayRunLineUpdateSchema,
        response: { 200: PayRunViewSchema },
      },
    },
    (req) => runs.updateLine(req.principal!, req.params.id, req.body, auditMeta(req)),
  );
  r.post(
    '/runs/:id/approve',
    {
      ...guard(P.runApprove),
      schema: {
        tags,
        summary: 'Approve and lock the month; staff are told',
        params: runId,
        response: { 200: PayRunViewSchema },
      },
    },
    (req) => runs.approve(req.principal!, req.params.id, auditMeta(req)),
  );
  r.post(
    '/runs/:id/reopen',
    {
      ...guard(P.runApprove),
      schema: {
        tags,
        summary: 'Reopen an approved month (not paid) with a reason',
        params: runId,
        body: PayRunReopenSchema,
        response: { 200: PayRunViewSchema },
      },
    },
    (req) => runs.reopen(req.principal!, req.params.id, req.body.reason, auditMeta(req)),
  );
  r.get(
    '/runs/:id/payslips.pdf',
    {
      ...guard(P.salaryRead),
      schema: {
        tags,
        summary: 'Payslips of an approved month (all, or ?staffId=)',
        params: runId,
        querystring: z.object({ staffId: z.uuid().optional() }),
      },
    },
    async (req, reply) => pdf(reply, await runs.payslipsPdf(req.params.id, req.query.staffId)),
  );
  r.get(
    '/my/payslips',
    {
      ...guard(P.payslipOwn),
      schema: { tags, summary: 'My payslips', response: { 200: MyPayslipsSchema } },
    },
    (req) => runs.mine(req.principal!),
  );
  r.get(
    '/my/payslips/:id.pdf',
    {
      ...guard(P.payslipOwn),
      schema: { tags, summary: 'One of my payslips', params: runId },
    },
    async (req, reply) => pdf(reply, await runs.myPdf(req.principal!, req.params.id)),
  );

  // ---------- paying (slice 4) ----------
  r.get(
    '/bank-accounts',
    {
      ...guard(P.salaryRead),
      schema: {
        tags,
        summary: 'Staff bank accounts (last 4 digits only)',
        response: { 200: PayBankAccountsSchema },
      },
    },
    (req) => bank.list(req.principal!),
  );
  r.put(
    '/bank-accounts/:id',
    {
      ...guard(P.salaryManage),
      schema: {
        tags,
        summary: 'Set a staff member’s bank account (sealed)',
        params: runId,
        body: PayBankAccountInputSchema,
        response: { 200: ok },
      },
    },
    (req) => bank.save(req.params.id, req.body, auditMeta(req)),
  );
  r.get(
    '/runs/:id/bank.csv',
    {
      ...guard(P.runPay),
      schema: {
        tags,
        summary: 'Bank transfer file of an approved month (unpaid people)',
        params: runId,
      },
    },
    async (req, reply) => {
      const f = await runs.bankFile(req.params.id, auditMeta(req));
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${f.fileName}"`)
        .header('cache-control', 'no-store')
        .send(f.csv);
    },
  );
  r.post(
    '/runs/:id/pay',
    {
      ...guard(P.runPay),
      schema: {
        tags,
        summary: 'Mark people of an approved month paid',
        params: runId,
        body: PayRunPaySchema,
        response: { 200: PayRunViewSchema },
      },
    },
    (req) => runs.pay(req.principal!, req.params.id, req.body, auditMeta(req)),
  );
}
