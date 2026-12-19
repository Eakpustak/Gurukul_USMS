import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  CERTIFICATES_PERMISSIONS as P,
  CertificateIssueSchema,
  CertificatePreviewSchema,
  CertificateCreateSchema,
  CertificateIdParamsSchema,
  CertificateListQuerySchema,
  CertificateListSchema,
  CertificatePreviewQuerySchema,
  CertificateReasonSchema,
  CertificateSchema,
  CertificateVerifyParamsSchema,
  CertificateVerifySchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { certificatesPersonalData } from '../repo/personal-data.js';
import { certificatesService } from '../services/certificates.service.js';

/** Certificates (certificates.md §6). */
export async function certificatesRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(certificatesPersonalData);
  const svc = certificatesService(ctx);
  const tags = ['certificates'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });

  r.get(
    '',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Certificates register with counts',
        querystring: CertificateListQuerySchema,
        response: { 200: CertificateListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query),
  );

  r.get(
    '/preview',
    {
      ...guard(P.request),
      schema: {
        tags,
        summary: 'What a certificate for a student would print now (TC: with fees owed)',
        querystring: CertificatePreviewQuerySchema,
        response: { 200: CertificatePreviewSchema },
      },
    },
    (req) => svc.preview(req.query.studentId, req.query.type, req.query),
  );

  r.post(
    '',
    {
      ...guard(P.request),
      schema: {
        tags,
        summary: 'Prepare a certificate for the principal (or issue your own at once)',
        body: CertificateCreateSchema,
        response: { 201: CertificateSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.create(req.principal!, req.body, auditMeta(req))),
  );

  r.get(
    '/:id',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'One certificate with what it prints',
        params: CertificateIdParamsSchema,
        response: { 200: CertificateSchema },
      },
    },
    (req) => svc.get(req.params.id),
  );

  r.post(
    '/:id/issue',
    {
      ...guard(P.approve),
      schema: {
        tags,
        summary: 'Issue a requested certificate (principal; a TC with fees owed needs a reason)',
        params: CertificateIdParamsSchema,
        body: CertificateIssueSchema,
        response: { 200: CertificateSchema },
      },
    },
    (req) => svc.issue(req.principal!, req.params.id, req.body?.duesReason ?? null, auditMeta(req)),
  );

  r.post(
    '/:id/decline',
    {
      ...guard(P.approve),
      schema: {
        tags,
        summary: 'Decline a requested certificate (principal)',
        params: CertificateIdParamsSchema,
        body: CertificateReasonSchema,
        response: { 200: CertificateSchema },
      },
    },
    (req) => svc.decline(req.principal!, req.params.id, req.body.reason, auditMeta(req)),
  );

  r.post(
    '/:id/cancel',
    {
      ...guard(P.approve),
      schema: {
        tags,
        summary: 'Cancel an issued certificate (principal)',
        params: CertificateIdParamsSchema,
        body: CertificateReasonSchema,
        response: { 200: CertificateSchema },
      },
    },
    (req) => svc.cancel(req.principal!, req.params.id, req.body.reason, auditMeta(req)),
  );

  r.post(
    '/:id/copies',
    {
      ...guard(P.approve),
      schema: {
        tags,
        summary: 'Record a duplicate copy of an issued certificate (principal)',
        params: CertificateIdParamsSchema,
        body: CertificateReasonSchema,
        response: { 200: CertificateSchema },
      },
    },
    (req) => svc.copy(req.principal!, req.params.id, req.body.reason, auditMeta(req)),
  );

  // Public: the QR's verify page (no sign-in; the school comes from the address).
  r.get(
    '/verify/:code',
    {
      config: { rateLimit: { max: ctx.config.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Check a certificate from its QR code (public, minimal details)',
        params: CertificateVerifyParamsSchema,
        response: { 200: CertificateVerifySchema },
      },
    },
    (req) => svc.verify(req.params.code),
  );
}
