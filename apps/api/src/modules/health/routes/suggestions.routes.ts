import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  HEALTH_PERMISSIONS as P,
  HealthChildSchema,
  HealthDeclineSchema,
  HealthSuggestionCreateSchema,
  HealthSuggestionDetailSchema,
  HealthSuggestionListSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { suggestionsService } from '../services/suggestions.service.js';

/** Parents' Health card and their suggested changes (health.md slice 2). */
export async function suggestionsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = suggestionsService(ctx);
  const tags = ['health'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const child = z.object({ studentId: z.uuid() });
  const one = z.object({ id: z.uuid() });

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: "A parent's view of their child's health record (flag health.parent_view)",
        params: child,
        response: { 200: HealthChildSchema },
      },
    },
    (req) => svc.child(req.principal!, req.params.studentId),
  );

  r.post(
    '/children/:studentId/suggestions',
    {
      ...guard(P.suggestionCreate),
      schema: {
        tags,
        summary: "Suggest changes to the child's health record for the school nurse",
        params: child,
        body: HealthSuggestionCreateSchema,
        response: { 201: HealthChildSchema },
      },
    },
    async (req, reply) =>
      reply
        .code(201)
        .send(await svc.create(req.principal!, req.params.studentId, req.body, auditMeta(req))),
  );

  r.post(
    '/children/:studentId/suggestions/:id/withdraw',
    {
      ...guard(P.suggestionCreate),
      schema: {
        tags,
        summary: 'Withdraw your waiting suggestion',
        params: child.extend({ id: z.uuid() }),
        response: { 200: HealthChildSchema },
      },
    },
    (req) => svc.withdraw(req.principal!, req.params.studentId, req.params.id, auditMeta(req)),
  );

  r.get(
    '/suggestions',
    {
      ...guard(P.suggestionReview),
      schema: {
        tags,
        summary: 'Parents’ suggestions: waiting, and decided in the last 30 days',
        response: { 200: HealthSuggestionListSchema },
      },
    },
    () => svc.list(),
  );

  r.get(
    '/suggestions/:id',
    {
      ...guard(P.suggestionReview),
      schema: {
        tags,
        summary: 'One suggestion: now and suggested for each changed field (logged as a view)',
        params: one,
        response: { 200: HealthSuggestionDetailSchema },
      },
    },
    (req) => svc.detail(req.principal!, req.params.id, auditMeta(req)),
  );

  r.post(
    '/suggestions/:id/accept',
    {
      ...guard(P.suggestionReview),
      schema: {
        tags,
        summary: 'Accept: the changed fields go into the health record; parents told',
        params: one,
        response: { 200: HealthSuggestionListSchema },
      },
    },
    (req) => svc.accept(req.principal!, req.params.id, auditMeta(req)),
  );

  r.post(
    '/suggestions/:id/decline',
    {
      ...guard(P.suggestionReview),
      schema: {
        tags,
        summary: 'Decline with a reason the parents see',
        params: one,
        body: HealthDeclineSchema,
        response: { 200: HealthSuggestionListSchema },
      },
    },
    (req) => svc.decline(req.params.id, req.body, auditMeta(req)),
  );
}
