import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AdmissionSchema,
  EnrollmentPutSchema,
  GuardianAccessSchema,
  GuardianLinkSchema,
  MyChildrenSchema,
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
  STUDENT_COLUMNS,
  STUDENT_TEMPLATE_VERSION,
  PromotionPreviewQuerySchema,
  PromotionPreviewSchema,
  PromotionResultSchema,
  PromotionSchema,
  DocumentUploadSchema,
  IdCardsQuerySchema,
  IdCardsSchema,
  PhotoUploadSchema,
  CorrectionCreateSchema,
  CorrectionDecisionSchema,
  CorrectionListQuerySchema,
  CorrectionListSchema,
  CorrectionSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { studentsService } from '../services/students.service.js';
import { correctionsService } from '../services/corrections.service.js';
import { ACCOUNT_DELETED } from '../../core-auth/index.js';
import { listYearClasses } from '../../academics/index.js';
import { resolveAcademicYear } from '../../core-settings/index.js';
import { studentsRepo } from '../repo/students.repo.js';
import { studentsPersonalData } from '../repo/personal-data.js';

const Id = z.object({ id: z.uuid() });
const StudentGuardianParams = z.object({ id: z.uuid(), guardianId: z.uuid() });

/** Mounted at /api/v1/students (module prefix). */
export async function studentsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(studentsPersonalData);
  ctx.events.subscribe('students', ACCOUNT_DELETED, (payload) =>
    studentsRepo.unlinkLogin(ctx.db, (payload as { userId: string }).userId),
  );

  ctx.setup.step({
    key: 'students',
    moduleKey: 'students',
    order: 70,
    title: 'Add your students',
    body: 'Admit them one by one, or bring the whole school in from Excel with Import students.',
    path: '/students',
    permission: P.studentManage,
    done: (db) => studentsRepo.hasStudents(db),
  });
  const svc = studentsService(ctx);

  // Bulk import (data-tools): row rules stay here, shared with the admission wizard.
  ctx.imports.provide({
    entity: 'students',
    moduleKey: 'students',
    permission: P.studentManage,
    templateVersion: STUDENT_TEMPLATE_VERSION,
    columns: STUDENT_COLUMNS,
    readMe: async () => {
      const year = await resolveAcademicYear(ctx.db);
      const classes = year ? await listYearClasses(ctx.db, year.id) : [];
      return [
        {
          heading: `Classes set up for ${year?.label ?? 'the current year'}`,
          rows: classes.length
            ? classes.map((c) => [
                c.label,
                '',
                c.sections.length
                  ? `Sections: ${c.sections.map((x) => x.name).join(', ')}`
                  : 'No sections',
              ])
            : [['No classes yet. Set them up on the Classes page first.']],
        },
      ];
    },
    plan: (rows, onDuplicate) => svc.planImport(rows, onDuplicate),
    commit: (rows, onDuplicate, meta, ref) => svc.commitImport(rows, onDuplicate, meta, ref),
  });

  // Global search (⌘K): same rules as the list, incl. own-class for teachers.
  ctx.search.provide('students', async (who, q, limit) => {
    if (!who.permissions.has(P.studentRead)) return [];
    const r = await svc.list({ q, status: 'all', page: 1, pageSize: limit }, who);
    return r.data.map((s) => ({
      type: 'student',
      id: s.id,
      title: s.name,
      subtitle: [
        s.admissionNo,
        s.placement ? `${s.placement.classLabel}-${s.placement.sectionName}` : null,
        s.status !== 'active' ? s.status : null,
      ]
        .filter(Boolean)
        .join(' · '),
      path: `/students/${s.id}`,
      imageUrl: s.photoUrl,
    }));
  });
  const { authenticate, requirePermission } = ctx.guards;
  const read = { onRequest: [authenticate], preValidation: [requirePermission(P.studentRead)] };
  const manage = { onRequest: [authenticate], preValidation: [requirePermission(P.studentManage)] };
  const tags = ['students'];
  const corrections = correctionsService(ctx, svc);
  const raise = {
    onRequest: [authenticate],
    preValidation: [requirePermission(P.correctionCreate)],
  };
  const review = {
    onRequest: [authenticate],
    preValidation: [requirePermission(P.correctionReview)],
  };
  const ctags = ['students', 'corrections'];

  // Correction requests: raised by people who can't edit (teachers; parents later), reviewed
  // by the office/principal. Listing shows reviewers everything, others their own requests.
  r.get(
    '/corrections',
    {
      onRequest: [authenticate],
      preValidation: [
        async (req, reply) => {
          const who = req.principal!;
          if (
            !who.permissions.has(P.correctionReview) &&
            !who.permissions.has(P.correctionCreate)
          ) {
            return requirePermission(P.correctionCreate)(req, reply);
          }
        },
      ],
      schema: {
        tags: ctags,
        summary: 'Correction requests (reviewers: all; others: the ones they raised)',
        querystring: CorrectionListQuerySchema,
        response: { 200: CorrectionListSchema },
      },
    },
    (req) => corrections.list(req.query, req.principal!),
  );
  r.post(
    '/corrections/:id/decision',
    {
      ...review,
      schema: {
        tags: ctags,
        summary: 'Approve (applies the change) or reject a correction request',
        params: Id,
        body: CorrectionDecisionSchema,
        response: { 200: CorrectionSchema },
      },
    },
    (req) => corrections.decide(req.params.id, req.body, req.principal!, auditMeta(req)),
  );
  r.post(
    '/corrections/:id/withdraw',
    {
      ...raise,
      schema: {
        tags: ctags,
        summary: 'Withdraw a pending request you raised',
        params: Id,
        response: { 200: CorrectionSchema },
      },
    },
    (req) => corrections.withdraw(req.params.id, req.principal!, auditMeta(req)),
  );
  r.get(
    '/:id/corrections',
    {
      ...read,
      schema: {
        tags: ctags,
        summary: "A student's correction requests",
        params: Id,
        response: { 200: CorrectionListSchema },
      },
    },
    (req) => corrections.forStudent(req.params.id, req.principal!),
  );
  r.post(
    '/:id/corrections',
    {
      ...raise,
      schema: {
        tags: ctags,
        summary: 'Ask for a change to a student or guardian detail (applied only when approved)',
        params: Id,
        body: CorrectionCreateSchema,
        response: { 201: CorrectionSchema },
      },
    },
    async (req, reply) =>
      reply
        .code(201)
        .send(await corrections.create(req.params.id, req.body, req.principal!, auditMeta(req))),
  );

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

  const access = {
    onRequest: [authenticate],
    preValidation: [requirePermission(P.guardianAccess)],
  };
  const GuardianId = z.object({ guardianId: z.uuid() });

  r.post(
    '/guardians/:guardianId/access',
    {
      ...access,
      schema: {
        tags,
        summary: 'Turn the parent app on for a guardian (phone sign-in with a code)',
        params: GuardianId,
        response: { 200: GuardianAccessSchema },
      },
    },
    (req) => svc.grantGuardianAccess(req.params.guardianId, auditMeta(req)),
  );

  r.post(
    '/guardians/:guardianId/access/revoke',
    {
      ...access,
      schema: {
        tags,
        summary: 'Turn the parent app off for a guardian (signs them out everywhere)',
        params: GuardianId,
        response: { 200: GuardianAccessSchema },
      },
    },
    (req) => svc.revokeGuardianAccess(req.params.guardianId, auditMeta(req)),
  );

  r.post(
    '/guardians/:guardianId/access/password',
    {
      ...access,
      schema: {
        tags,
        summary: 'New one-time password for a parent (email + password schools)',
        params: GuardianId,
        response: { 200: GuardianAccessSchema },
      },
    },
    (req) => svc.resetGuardianPassword(req.params.guardianId, auditMeta(req)),
  );

  r.get(
    '/my-children',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(P.childRead)],
      schema: {
        tags,
        summary: 'Parents: my children (linked to my guardian record)',
        response: { 200: MyChildrenSchema },
      },
    },
    (req) => svc.myChildren(req.principal!),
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
