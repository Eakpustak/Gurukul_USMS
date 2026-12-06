import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ACADEMICS_PERMISSIONS as P,
  ClassCreateSchema,
  ClassListQuerySchema,
  ClassListSchema,
  ClassPatchSchema,
  QuickSetupResultSchema,
  QuickSetupSchema,
  SchoolClassSchema,
  SectionCreateSchema,
  SectionPatchSchema,
  SectionSchema,
  ClassSubjectsPutSchema,
  StarterApplySchema,
  StarterResultSchema,
  SubjectCreateSchema,
  SubjectListSchema,
  SubjectPatchSchema,
  SubjectSchema,
  RolloverSchema,
  RolloverResultSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { academicsService } from '../services/academics.service.js';
import { academicsRepo } from '../repo/academics.repo.js';

const Id = z.object({ id: z.uuid() });

/** Mounted at /api/v1/academics (module prefix). */
export async function academicsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  ctx.setup.step({
    key: 'classes',
    moduleKey: 'academics',
    order: 30,
    title: 'Add classes and sections',
    body: 'Quick setup makes Nursery to 12 in one go; then add sections such as A and B.',
    path: '/classes',
    permission: P.classManage,
    done: (db) => academicsRepo.hasSections(db),
  });
  ctx.setup.step({
    key: 'subjects',
    moduleKey: 'academics',
    order: 40,
    title: 'Choose subjects for each class',
    body: 'Start from the common list, then tick what each class studies.',
    path: '/subjects',
    permission: P.classManage,
    done: (db) => academicsRepo.hasClassSubjects(db),
  });
  const svc = academicsService(ctx);
  const { authenticate, requirePermission } = ctx.guards;
  const read = { onRequest: [authenticate], preValidation: [requirePermission(P.classRead)] };
  const manage = { onRequest: [authenticate], preValidation: [requirePermission(P.classManage)] };
  const tags = ['academics'];

  r.get(
    '/classes',
    {
      ...read,
      schema: {
        tags,
        summary: 'Classes with their sections (current year unless yearId is given)',
        querystring: ClassListQuerySchema,
        response: { 200: ClassListSchema },
      },
    },
    (req) => svc.list(req.query.yearId),
  );

  r.post(
    '/classes',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add a class',
        body: ClassCreateSchema,
        response: { 201: SchoolClassSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.createClass(req.body, auditMeta(req))),
  );

  r.post(
    '/classes/quick-setup',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Create many classes with sections at once (skips ones that exist)',
        body: QuickSetupSchema,
        response: { 200: QuickSetupResultSchema },
      },
    },
    (req) => svc.quickSetup(req.body, auditMeta(req)),
  );

  r.patch(
    '/classes/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Rename, re-stream or reorder a class',
        params: Id,
        body: ClassPatchSchema,
        response: { 200: SchoolClassSchema },
      },
    },
    (req) => svc.updateClass(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/classes/:id',
    { ...manage, schema: { tags, summary: 'Delete a class and its sections', params: Id } },
    async (req, reply) => {
      await svc.deleteClass(req.params.id, auditMeta(req));
      return reply.code(204).send();
    },
  );

  r.post(
    '/classes/:id/sections',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add a section to a class',
        params: Id,
        body: SectionCreateSchema,
        response: { 201: SectionSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await svc.addSection(req.params.id, req.body, auditMeta(req))),
  );

  r.patch(
    '/sections/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Rename a section or change its capacity',
        params: Id,
        body: SectionPatchSchema,
        response: { 200: SectionSchema },
      },
    },
    (req) => svc.updateSection(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/sections/:id',
    { ...manage, schema: { tags, summary: 'Delete a section', params: Id } },
    async (req, reply) => {
      await svc.deleteSection(req.params.id, auditMeta(req));
      return reply.code(204).send();
    },
  );

  r.get(
    '/subjects',
    {
      ...read,
      schema: {
        tags,
        summary: 'Subject catalog with how many classes take each (current year unless yearId)',
        querystring: ClassListQuerySchema,
        response: { 200: SubjectListSchema },
      },
    },
    async (req) => ({ data: await svc.listSubjects(req.query.yearId) }),
  );

  r.post(
    '/subjects',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add a subject',
        body: SubjectCreateSchema,
        response: { 201: SubjectSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.createSubject(req.body, auditMeta(req))),
  );

  r.post(
    '/subjects/starter',
    {
      ...manage,
      schema: {
        tags,
        summary: "Add a board's starter subjects and link them to this year's classes",
        body: StarterApplySchema,
        response: { 200: StarterResultSchema },
      },
    },
    (req) => svc.applyStarter(req.body, auditMeta(req)),
  );

  r.patch(
    '/subjects/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Rename or recode a subject',
        params: Id,
        body: SubjectPatchSchema,
        response: { 200: SubjectSchema },
      },
    },
    (req) => svc.updateSubject(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/subjects/:id',
    { ...manage, schema: { tags, summary: 'Delete a subject (and its class links)', params: Id } },
    async (req, reply) => {
      await svc.deleteSubject(req.params.id, auditMeta(req));
      return reply.code(204).send();
    },
  );

  r.put(
    '/classes/:id/subjects',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Set the subjects a class takes',
        params: Id,
        body: ClassSubjectsPutSchema,
        response: { 200: SchoolClassSchema },
      },
    },
    (req) => svc.setClassSubjects(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/rollover',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Copy classes, sections and subjects into a later academic year',
        body: RolloverSchema,
        response: { 200: RolloverResultSchema },
      },
    },
    (req) => svc.rollover(req.body, auditMeta(req)),
  );
}
