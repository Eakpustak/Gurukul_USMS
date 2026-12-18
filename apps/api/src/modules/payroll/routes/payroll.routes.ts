import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  PAYROLL_PERMISSIONS as P,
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

/** Pay heads, templates and salaries (payroll.md §6). */
export async function payrollRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = payrollService(ctx);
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
}
