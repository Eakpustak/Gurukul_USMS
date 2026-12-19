import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AccessGrantSchema,
  AccessIssuedSchema,
  AccessRolesSchema,
  AssignableRolesSchema,
  ClassTeacherPutSchema,
  TeachingPutSchema,
  STAFF_PERMISSIONS as P,
  STAFF_COLUMNS,
  STAFF_TEMPLATE_VERSION,
  StaffCreateSchema,
  StaffDetailSchema,
  StaffListQuerySchema,
  StaffListSchema,
  StaffPatchSchema,
  ConfirmSelfSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { staffRepo } from '../repo/staff.repo.js';
import { staffService } from '../services/staff.service.js';

const Id = z.object({ id: z.uuid() });

/** Mounted at /api/v1/staff. */
export async function staffRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  ctx.setup.step({
    key: 'staff',
    moduleKey: 'staff',
    order: 50,
    title: 'Add your staff',
    body: 'One by one, or all at once from Excel with Import staff.',
    path: '/staff',
    permission: P.staffManage,
    done: (db) => staffRepo.hasStaff(db),
  });
  ctx.setup.step({
    key: 'staff-access',
    moduleKey: 'staff',
    order: 60,
    title: 'Give teachers app access',
    body: 'On a staff profile, App access creates their login and chooses their role.',
    path: '/staff',
    permission: P.accessManage,
    done: (db) => staffRepo.hasStaffLogin(db),
  });
  const svc = staffService(ctx);

  ctx.imports.provide({
    entity: 'staff',
    moduleKey: 'staff',
    permission: P.staffManage,
    templateVersion: STAFF_TEMPLATE_VERSION,
    columns: STAFF_COLUMNS,
    plan: (rows, onDuplicate) => svc.planImport(rows, onDuplicate),
    commit: (rows, onDuplicate, meta, ref) => svc.commitImport(rows, onDuplicate, meta, ref),
  });

  ctx.search.provide('staff', async (who, q, limit) => {
    if (!who.permissions.has(P.staffRead)) return [];
    const r = await svc.list({ q, status: 'all', page: 1, pageSize: limit });
    return r.data.map((s) => ({
      type: 'staff',
      id: s.id,
      title: s.name,
      subtitle: [s.employeeCode, s.designation, s.status === 'left' ? 'left' : null]
        .filter(Boolean)
        .join(' · '),
      path: `/staff/${s.id}`,
      imageUrl: null,
    }));
  });

  // "Own class" for everyone else (students, later attendance/marks) comes from here:
  // sections where the user is class teacher *or* teaches a subject this year.
  ctx.scopes.provideOwnSections(async (userId, yearId) =>
    ctx.registry.isEnabled('staff') ? staffRepo.sectionsTaughtBy(ctx.db, userId, yearId) : [],
  );
  ctx.scopes.provideClassSections(async (userId, yearId) =>
    ctx.registry.isEnabled('staff')
      ? staffRepo.sectionsTaughtBy(ctx.db, userId, yearId, 'class_teacher')
      : [],
  );
  ctx.scopes.provideSubjectSections(async (userId, yearId) =>
    ctx.registry.isEnabled('staff') ? staffRepo.subjectsTaughtBy(ctx.db, userId, yearId) : [],
  );
  ctx.scopes.provideClassTeachers(async (sectionId) =>
    ctx.registry.isEnabled('staff') ? staffRepo.classTeacherLogins(ctx.db, sectionId) : [],
  );
  const { authenticate, requirePermission } = ctx.guards;
  const can = (...perms: string[]) => ({
    onRequest: [authenticate],
    preValidation: perms.map((p) => requirePermission(p)),
  });
  const tags = ['staff'];

  r.get(
    '',
    {
      ...can(P.staffRead),
      schema: {
        tags,
        summary: 'Search staff',
        querystring: StaffListQuerySchema,
        response: { 200: StaffListSchema },
      },
    },
    (req) => svc.list(req.query),
  );
  r.get(
    '/next-employee-code',
    {
      ...can(P.staffManage),
      schema: {
        tags,
        summary: 'Suggested next employee code',
        response: { 200: z.object({ employeeCode: z.string() }) },
      },
    },
    () => svc.nextEmployeeCode(),
  );
  r.get(
    '/roles',
    {
      ...can(P.accessManage),
      schema: {
        tags,
        summary: 'Roles that can be given to staff logins',
        response: { 200: AssignableRolesSchema },
      },
    },
    () => svc.roles(),
  );
  r.post(
    '',
    {
      ...can(P.staffManage),
      schema: {
        tags,
        summary: 'Add a staff member',
        body: StaffCreateSchema,
        response: { 201: StaffDetailSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.create(req.body, auditMeta(req))),
  );
  r.get(
    '/:id',
    {
      ...can(P.staffRead),
      schema: { tags, summary: 'Staff profile', params: Id, response: { 200: StaffDetailSchema } },
    },
    (req) => svc.get(req.params.id),
  );
  r.patch(
    '/:id',
    {
      ...can(P.staffManage),
      schema: {
        tags,
        summary: 'Edit a staff member (leaving also switches off their login)',
        params: Id,
        body: StaffPatchSchema,
        response: { 200: StaffDetailSchema },
      },
    },
    (req) => svc.update(req.params.id, req.body, auditMeta(req)),
  );
  r.put(
    '/:id/class-teacher',
    {
      ...can(P.staffManage),
      schema: {
        tags,
        summary: 'Sections they are class teacher of (current year)',
        params: Id,
        body: ClassTeacherPutSchema,
        response: { 200: StaffDetailSchema },
      },
    },
    (req) => svc.setClassTeacher(req.params.id, req.body, auditMeta(req)),
  );

  r.put(
    '/:id/subjects',
    {
      ...can(P.staffManage),
      schema: {
        tags,
        summary: 'Subjects they teach, per section (current year). Widens their own-class access.',
        params: Id,
        body: TeachingPutSchema,
        response: { 200: StaffDetailSchema },
      },
    },
    (req) => svc.setTeaching(req.params.id, req.body, auditMeta(req)),
  );

  // App access: sensitive, separate permission.
  r.post(
    '/:id/access',
    {
      ...can(P.accessManage),
      schema: {
        tags,
        summary: 'Give app access (returns a one-time temporary password)',
        params: Id,
        body: AccessGrantSchema,
        response: { 201: AccessIssuedSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.grantAccess(req.params.id, req.body, auditMeta(req))),
  );
  r.put(
    '/:id/access/roles',
    {
      ...can(P.accessManage),
      schema: {
        tags,
        summary: "Change their login's roles",
        params: Id,
        body: AccessRolesSchema,
        response: { 200: StaffDetailSchema },
      },
    },
    (req) => svc.setRoles(req.params.id, req.body.roles, auditMeta(req)),
  );
  r.post(
    '/:id/access/reset',
    {
      ...can(P.accessManage),
      schema: {
        tags,
        summary: 'New temporary password (re-enables a switched-off login)',
        params: Id,
        response: { 200: AccessIssuedSchema },
      },
    },
    (req) => svc.resetAccess(req.params.id, auditMeta(req)),
  );
  r.post(
    '/:id/access/two-step-reset',
    {
      ...can(P.accessManage),
      config: {
        rateLimit: { max: ctx.config.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' },
      },
      schema: {
        tags,
        summary: 'Lost phone: take off their authenticator app (Super Admin, re-enters password)',
        params: Id,
        body: ConfirmSelfSchema,
        response: { 200: StaffDetailSchema },
      },
    },
    (req) => svc.resetTwoStep(req.params.id, req.principal!, req.body, auditMeta(req)),
  );
  r.post(
    '/:id/access/revoke',
    {
      ...can(P.accessManage),
      schema: {
        tags,
        summary: 'Switch off their login and sign them out everywhere',
        params: Id,
        response: { 200: StaffDetailSchema },
      },
    },
    (req) => svc.revokeAccess(req.params.id, auditMeta(req)),
  );
}
