import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ChildConsentInputSchema,
  ChildConsentsSchema,
  ConsentRegisterQuerySchema,
  ConsentRegisterSchema,
  PaperConsentInputSchema,
  PersonalDataCopySchema,
  PRIVACY_PERMISSIONS as P,
  PrivacyApproveSchema,
  PrivacyDeclineSchema,
  PrivacyNoticeInputSchema,
  PrivacyNoticesSchema,
  PrivacyRequestCreateSchema,
  PrivacyRequestSchema,
  PrivacyRequestsSchema,
  StudentConsentsSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { privacyPersonalData } from '../repo/personal-data.js';
import { consentsService } from '../services/consents.service.js';
import { requestsService } from '../services/requests.service.js';

const Student = z.object({ studentId: z.uuid() });
const Id = z.object({ id: z.uuid() });

/** Mounted at /api/v1/privacy (privacy.md §6). */
export async function privacyRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const consents = consentsService(ctx);
  const requests = requestsService(ctx);
  ctx.personalData.register(privacyPersonalData);
  const tags = ['privacy'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });

  r.get(
    '/notice',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'The privacy notice in force and earlier versions',
        response: { 200: PrivacyNoticesSchema },
      },
    },
    () => consents.notices(),
  );

  r.post(
    '/notice',
    {
      ...guard(P.notice),
      schema: {
        tags,
        summary: 'Publish a new version of the notice',
        body: PrivacyNoticeInputSchema,
        response: { 200: PrivacyNoticesSchema },
      },
    },
    (req) => consents.publish(req.body, auditMeta(req)),
  );

  r.get(
    '/consents',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A section’s consents, one column per purpose',
        querystring: ConsentRegisterQuerySchema,
        response: { 200: ConsentRegisterSchema },
      },
    },
    (req) => consents.register(req.query.sectionId),
  );

  r.get(
    '/students/:studentId',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'A child’s consents with their history',
        params: Student,
        response: { 200: StudentConsentsSchema },
      },
    },
    (req) => consents.student(req.params.studentId, req.principal!.permissions.has(P.record)),
  );

  r.post(
    '/students/:studentId/paper',
    {
      ...guard(P.record),
      schema: {
        tags,
        summary: 'Record a signed paper form',
        params: Student,
        body: PaperConsentInputSchema,
        response: { 200: StudentConsentsSchema },
      },
    },
    (req) => consents.paper(req.params.studentId, req.body, auditMeta(req)),
  );

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childConsent),
      schema: {
        tags,
        summary: 'A parent reads the notice and their answers for their child',
        params: Student,
        response: { 200: ChildConsentsSchema },
      },
    },
    (req) => consents.child(req.principal!, req.params.studentId),
  );

  r.post(
    '/children/:studentId',
    {
      ...guard(P.childConsent),
      schema: {
        tags,
        summary: 'A parent answers, or changes an answer, for their child',
        params: Student,
        body: ChildConsentInputSchema,
        response: { 200: ChildConsentsSchema },
      },
    },
    (req) => consents.answer(req.principal!, req.params.studentId, req.body, auditMeta(req)),
  );

  r.get(
    '/requests',
    {
      ...guard(P.request),
      schema: {
        tags,
        summary: 'Requests for a copy or erasure, newest first',
        response: { 200: PrivacyRequestsSchema },
      },
    },
    (req) => requests.list(req.principal!.permissions.has(P.decide)),
  );

  r.post(
    '/requests',
    {
      ...guard(P.request),
      schema: {
        tags,
        summary: 'Write down a parent’s request',
        body: PrivacyRequestCreateSchema,
        response: { 201: PrivacyRequestSchema },
      },
    },
    (req, reply) => {
      void reply.code(201);
      return requests.create(req.principal!, req.body, auditMeta(req));
    },
  );

  r.post(
    '/requests/:id/approve',
    {
      ...guard(P.decide),
      schema: {
        tags,
        summary: 'Approve: opens the copy, or erases the data now',
        params: Id,
        body: PrivacyApproveSchema,
        response: { 200: PrivacyRequestSchema },
      },
    },
    (req) => requests.approve(req.principal!, req.params.id, req.body.confirm, auditMeta(req)),
  );

  r.post(
    '/requests/:id/decline',
    {
      ...guard(P.decide),
      schema: {
        tags,
        summary: 'Decline with a reason',
        params: Id,
        body: PrivacyDeclineSchema,
        response: { 200: PrivacyRequestSchema },
      },
    },
    (req) => requests.decline(req.principal!, req.params.id, req.body.reason, auditMeta(req)),
  );

  r.get(
    '/requests/:id/copy',
    {
      ...guard(P.decide),
      schema: {
        tags,
        summary: 'The child’s data in plain tables (each view is logged)',
        params: Id,
        response: { 200: PersonalDataCopySchema },
      },
    },
    (req) => requests.copy(req.params.id, auditMeta(req)),
  );

  r.post(
    '/requests/:id/done',
    {
      ...guard(P.decide),
      schema: {
        tags,
        summary: 'The copy was handed over',
        params: Id,
        response: { 200: PrivacyRequestSchema },
      },
    },
    (req) => requests.finish(req.params.id, auditMeta(req)),
  );
}
