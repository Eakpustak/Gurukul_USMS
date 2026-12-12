import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  RTE_PERMISSIONS as P,
  RteClaimCreateSchema,
  RteClaimLinePatchSchema,
  RteClaimPaymentCreateSchema,
  RteClaimSchema,
  RteClaimSubmitSchema,
  RteClaimsQuerySchema,
  RteClaimsSchema,
  RteRatesPutSchema,
  RteRatesSchema,
  RteReasonSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { claimsService } from '../services/claims.service.js';

/** Reimbursement claims to the state (rte.md §6, slice 3). */
export async function rteClaimRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = claimsService(ctx);
  const tags = ['rte'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });

  r.get(
    '/claims',
    {
      ...guard(P.claimRead),
      schema: {
        tags,
        summary: 'A year’s RTE reimbursement claims, totals and the state’s rate per child',
        querystring: RteClaimsQuerySchema,
        response: { 200: RteClaimsSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query.yearId),
  );

  r.put(
    '/rates',
    {
      ...guard(P.settings),
      schema: {
        tags,
        summary: 'Set the state’s rate per child for a year, and any class’s own',
        body: RteRatesPutSchema,
        response: { 200: RteRatesSchema },
      },
    },
    (req) => svc.putRates(req.body, auditMeta(req)),
  );

  r.post(
    '/claims',
    {
      ...guard(P.claimManage),
      schema: {
        tags,
        summary: 'Start a draft claim of the year’s RTE children at the state’s rate',
        body: RteClaimCreateSchema,
        response: { 201: RteClaimSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.create(req.principal!, req.body, auditMeta(req))),
  );

  r.get(
    '/claims/:id',
    {
      ...guard(P.claimRead),
      schema: { tags, summary: 'One claim', params: id, response: { 200: RteClaimSchema } },
    },
    (req) => svc.get(req.params.id, req.principal!),
  );

  r.patch(
    '/claims/:id/lines/:lineId',
    {
      ...guard(P.claimManage),
      schema: {
        tags,
        summary: 'Leave a child out, put them back or change their amount (drafts)',
        params: z.object({ id: z.uuid(), lineId: z.uuid() }),
        body: RteClaimLinePatchSchema,
        response: { 200: RteClaimSchema },
      },
    },
    (req) =>
      svc.patchLine(req.principal!, req.params.id, req.params.lineId, req.body, auditMeta(req)),
  );

  r.post(
    '/claims/:id/submit',
    {
      ...guard(P.claimManage),
      schema: {
        tags,
        summary: 'Mark a draft claim as sent to the state',
        params: id,
        body: RteClaimSubmitSchema,
        response: { 200: RteClaimSchema },
      },
    },
    (req) => svc.submit(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/claims/:id/payments',
    {
      ...guard(P.claimManage),
      schema: {
        tags,
        summary: 'Record money the state paid on a claim',
        params: id,
        body: RteClaimPaymentCreateSchema,
        response: { 200: RteClaimSchema },
      },
    },
    (req) => svc.addPayment(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/claims/:id/payments/:paymentId/void',
    {
      ...guard(P.claimManage),
      schema: {
        tags,
        summary: 'Void a payment recorded by mistake',
        params: z.object({ id: z.uuid(), paymentId: z.uuid() }),
        body: RteReasonSchema,
        response: { 200: RteClaimSchema },
      },
    },
    (req) =>
      svc.voidPayment(
        req.principal!,
        req.params.id,
        req.params.paymentId,
        req.body.reason,
        auditMeta(req),
      ),
  );

  r.post(
    '/claims/:id/close',
    {
      ...guard(P.claimClose),
      schema: {
        tags,
        summary: 'Close a claim short of what was claimed (principal)',
        params: id,
        body: RteReasonSchema,
        response: { 200: RteClaimSchema },
      },
    },
    (req) => svc.close(req.principal!, req.params.id, req.body.reason, auditMeta(req)),
  );

  r.post(
    '/claims/:id/cancel',
    {
      ...guard(P.claimManage),
      schema: {
        tags,
        summary: 'Cancel a draft, or a sent claim with nothing received',
        params: id,
        body: RteReasonSchema,
        response: { 200: RteClaimSchema },
      },
    },
    (req) => svc.cancel(req.principal!, req.params.id, req.body.reason, auditMeta(req)),
  );
}
