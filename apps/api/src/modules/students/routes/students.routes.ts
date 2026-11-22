import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AdmissionSchema,
  EnrollmentPutSchema,
  GuardianLinkSchema,
  GuardianLookupSchema,
  GuardianPatchSchema,
  IndianMobileSchema,
  NextAdmissionNoSchema,
  RELATIONS,
  StudentDetailSchema,
  StudentListQuerySchema,
  StudentListSchema,
  StudentPatchSchema,
  STUDENTS_PERMISSIONS as P,
  PromotionPreviewQuerySchema,
  PromotionPreviewSchema,
  PromotionResultSchema,
  PromotionSchema,
  DocumentUploadSchema,
  IdCardsQuerySchema,
  IdCardsSchema,
  PhotoUploadSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { studentsService } from '../services/students.service.js';

const Id = z.object({ id: z.uuid() });
const StudentGuardianParams = z.object({ id: z.uuid(), guardianId: z.uuid() });

/** Mounted at /api/v1/students (module prefix). */
export async function studentsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = studentsService(ctx);
  const { authenticate, requirePermission } = ctx.guards;
  const read = { onRequest: [authenticate], preValidation: [requirePermission(P.studentRead)] };
  const manage = { onRequest: [authenticate], preValidation: [requirePermission(P.studentManage)] };
  const tags = ['students'];

  r.get(
    '',
    {
      ...read,
      schema: {
        tags,
        summary: 'Search and filter students (placements are for the current year)',
        querystring: StudentListQuerySchema,
        response: { 200: StudentListSchema },
      },
    },
    (req) => svc.list(req.query, req.principal!),
  );

  r.get(
    '/next-admission-no',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Suggested next admission number',
        response: { 200: NextAdmissionNoSchema },
      },
    },
    () => svc.nextAdmissionNo(),
  );

  r.get(
    '/guardians',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Find guardians by mobile number (to link siblings)',
        querystring: z.object({ phone: IndianMobileSchema }),
        response: { 200: GuardianLookupSchema },
      },
    },
    (req) => svc.lookupGuardians(req.query.phone),
  );

  r.post(
    '',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Admit a student (profile, guardians and section in one step)',
        body: AdmissionSchema,
        response: { 201: StudentDetailSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.admit(req.body, auditMeta(req))),
  );

  r.get(
    '/:id',
    {
      ...read,
      schema: {
        tags,
        summary: 'Student profile',
        params: Id,
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.get(req.params.id, req.principal!),
  );

  r.patch(
    '/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Edit a student, or mark them as left/graduated',
        params: Id,
        body: StudentPatchSchema,
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.update(req.params.id, req.body, auditMeta(req)),
  );

  r.put(
    '/:id/enrollment',
    {
      ...manage,
      schema: {
        tags,
        summary: "Set the student's section and roll no. for the current year",
        params: Id,
        body: EnrollmentPutSchema,
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.setEnrollment(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/:id/guardians',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Link a guardian (new or existing)',
        params: Id,
        body: GuardianLinkSchema,
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.addGuardian(req.params.id, req.body, auditMeta(req)),
  );

  r.patch(
    '/:id/guardians/:guardianId',
    {
      ...manage,
      schema: {
        tags,
        summary: "Edit a guardian's details, relation or make them the primary contact",
        params: StudentGuardianParams,
        body: GuardianPatchSchema.extend({
          relation: z.enum(RELATIONS).optional(),
          isPrimary: z.literal(true).optional(),
        }),
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.updateGuardian(req.params.id, req.params.guardianId, req.body, auditMeta(req)),
  );

  r.delete(
    '/:id/guardians/:guardianId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Unlink a guardian (at least one must remain)',
        params: StudentGuardianParams,
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.removeGuardian(req.params.id, req.params.guardianId, auditMeta(req)),
  );

  r.get(
    '/promotion/preview',
    {
      ...manage,
      schema: {
        tags,
        summary: "A section's students with a suggested next step (nothing is saved)",
        querystring: PromotionPreviewQuerySchema,
        response: { 200: PromotionPreviewSchema },
      },
    },
    (req) => svc.promotionPreview(req.query.sectionId, req.query.toYearId),
  );

  r.post(
    '/promotion',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Promote, keep back, or close out students into the next year (all or nothing)',
        body: PromotionSchema,
        response: { 200: PromotionResultSchema },
      },
    },
    (req) => svc.promote(req.body, auditMeta(req)),
  );

  const upload = (maxBytes: number) => Math.ceil(maxBytes * 1.4) + 16 * 1024;

  r.put(
    '/:id/photo',
    {
      ...manage,
      bodyLimit: upload(2 * 1024 * 1024),
      schema: {
        tags,
        summary: 'Set or replace the photo (JPG/PNG/WebP ≤ 2 MB)',
        params: Id,
        body: PhotoUploadSchema,
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.setPhoto(req.params.id, req.body, auditMeta(req)),
  );
  r.delete(
    '/:id/photo',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove the photo',
        params: Id,
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.removePhoto(req.params.id, auditMeta(req)),
  );
  r.post(
    '/:id/documents',
    {
      ...manage,
      bodyLimit: upload(5 * 1024 * 1024),
      schema: {
        tags,
        summary: 'Add a document (PDF/JPG/PNG ≤ 5 MB)',
        params: Id,
        body: DocumentUploadSchema,
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.addDocument(req.params.id, req.body, auditMeta(req)),
  );
  r.delete(
    '/:id/documents/:documentId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove a document',
        params: z.object({ id: z.uuid(), documentId: z.uuid() }),
        response: { 200: StudentDetailSchema },
      },
    },
    (req) => svc.removeDocument(req.params.id, req.params.documentId, auditMeta(req)),
  );
  r.get(
    '/id-cards',
    {
      ...manage,
      schema: {
        tags,
        summary: "A section's ID card data (print from the browser)",
        querystring: IdCardsQuerySchema,
        response: { 200: IdCardsSchema },
      },
    },
    (req) => svc.idCards(req.query.sectionId),
  );
}
