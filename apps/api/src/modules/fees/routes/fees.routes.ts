import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  FEES_PERMISSIONS,
  FeeClassParamsSchema,
  FeeClassPutSchema,
  FeeClassSchema,
  FeeHeadInputSchema,
  FeeHeadListSchema,
  FeeHeadPatchSchema,
  FeeHeadSchema,
  FeeIdParamsSchema,
  FeeStructureQuerySchema,
  FeeStructureSchema,
  FeeHeadParamsSchema,
  FeeHeadPlanPutSchema,
  FeeInstallmentInputSchema,
  FeeInstallmentPatchSchema,
  FeeInstallmentQuickSchema,
  FeeInstallmentSchema,
  FeePlanSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { feesService } from '../services/fees.service.js';
import { planService } from '../services/plan.service.js';

const P = FEES_PERMISSIONS;
const tags = ['fees'];

export async function feesRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = feesService(ctx);
  const plan = planService(ctx);
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.structureRead)],
  };
  const write = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.structureWrite)],
  };

  r.get(
    '/heads',
    {
      ...read,
      schema: {
        tags,
        summary: 'Fee heads, by name, with how many classes charge each',
        response: { 200: FeeHeadListSchema },
      },
    },
    () => svc.listHeads(),
  );

  r.post(
    '/heads',
    {
      ...write,
      schema: {
        tags,
        summary: 'Add a fee head',
        body: FeeHeadInputSchema,
        response: { 201: FeeHeadSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return svc.createHead(req.body, auditMeta(req));
    },
  );

  r.patch(
    '/heads/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Rename, re-time, archive or restore a fee head',
        params: FeeIdParamsSchema,
        body: FeeHeadPatchSchema,
        response: { 200: FeeHeadSchema },
      },
    },
    (req) => svc.updateHead(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/heads/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Delete a fee head no class charges (409 otherwise: archive it)',
        params: FeeIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => svc.removeHead(req.params.id, auditMeta(req)),
  );

  r.get(
    '/structures',
    {
      ...read,
      schema: {
        tags,
        summary:
          "A year's fee structure: every class with its amount per head (default: current year)",
        querystring: FeeStructureQuerySchema,
        response: { 200: FeeStructureSchema },
      },
    },
    (req) => svc.structure(req.principal!, req.query.yearId),
  );

  r.put(
    '/structures/:classId',
    {
      ...write,
      schema: {
        tags,
        summary: "Replace one class's fee structure (empty list = none)",
        params: FeeClassParamsSchema,
        body: FeeClassPutSchema,
        response: { 200: FeeClassSchema },
      },
    },
    (req) => svc.putClass(req.params.classId, req.body, auditMeta(req)),
  );

  /* ------------------------------------------------------------ installment plans */

  r.get(
    '/plan',
    {
      ...read,
      schema: {
        tags,
        summary:
          "A year's installment plan: installments, each head's charges per installment and what every class owes per installment",
        querystring: FeeStructureQuerySchema,
        response: { 200: FeePlanSchema },
      },
    },
    (req) => plan.plan(req.principal!, req.query.yearId),
  );

  r.post(
    '/installments',
    {
      ...write,
      schema: {
        tags,
        summary: 'Add an installment (name + due date) to a year',
        body: FeeInstallmentInputSchema,
        response: { 201: FeeInstallmentSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return plan.createInstallment(req.body, auditMeta(req));
    },
  );

  r.post(
    '/installments/quick-setup',
    {
      ...write,
      schema: {
        tags,
        summary:
          "Make a year's installments in one go: monthly, quarterly, half-yearly or one for the year (409 if it has any)",
        body: FeeInstallmentQuickSchema,
        response: { 201: FeePlanSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return plan.quickSetup(req.principal!, req.body, auditMeta(req));
    },
  );

  r.patch(
    '/installments/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Rename an installment or move its due date',
        params: FeeIdParamsSchema,
        body: FeeInstallmentPatchSchema,
        response: { 200: FeeInstallmentSchema },
      },
    },
    (req) => plan.updateInstallment(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/installments/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Delete an installment and the charges planned in it',
        params: FeeIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => plan.removeInstallment(req.params.id, auditMeta(req)),
  );

  r.put(
    '/plan/:headId',
    {
      ...write,
      schema: {
        tags,
        summary:
          "Replace one head's charges per installment for a year (must add up to its charges per year; empty = off the plan)",
        params: FeeHeadParamsSchema,
        body: FeeHeadPlanPutSchema,
        response: { 200: FeePlanSchema },
      },
    },
    (req) => plan.putHeadPlan(req.principal!, req.params.headId, req.body, auditMeta(req)),
  );
}
