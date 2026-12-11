import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ADMISSIONS_PERMISSIONS as P,
  AdmissionOptionsSchema,
  ApplicationAdmitSchema,
  ApplicationCreateSchema,
  ApplicationIdParamsSchema,
  ApplicationListQuerySchema,
  ApplicationListSchema,
  ApplicationMoveSchema,
  ApplicationSchema,
  ApplicationUpdateSchema,
  SeatsPutSchema,
  SeatsQuerySchema,
  SeatsSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { admissionsService } from '../services/admissions.service.js';

/** Admissions (admissions.md §6): the office register of enquiries and applications. */
export async function admissionsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = admissionsService(ctx);
  const tags = ['admissions'];
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.read)],
  };
  const write = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.write)],
  };

  r.get(
    '/options',
    {
      ...read,
      schema: {
        tags,
        summary: 'Years open for admissions, with their classes',
        response: { 200: AdmissionOptionsSchema },
      },
    },
    () => svc.options(),
  );

  r.get(
    '/applications',
    {
      ...read,
      schema: {
        tags,
        summary: 'Applications of a year, with counts per stage',
        querystring: ApplicationListQuerySchema,
        response: { 200: ApplicationListSchema },
      },
    },
    (req) => svc.list(req.query),
  );

  r.post(
    '/applications',
    {
      ...write,
      schema: {
        tags,
        summary: 'Record an enquiry or application',
        body: ApplicationCreateSchema,
        response: { 201: ApplicationSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.create(req.body, auditMeta(req))),
  );

  r.get(
    '/applications/:id',
    {
      ...read,
      schema: {
        tags,
        summary: 'One application',
        params: ApplicationIdParamsSchema,
        response: { 200: ApplicationSchema },
      },
    },
    (req) => svc.get(req.params.id),
  );

  r.patch(
    '/applications/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Change an application’s details',
        params: ApplicationIdParamsSchema,
        body: ApplicationUpdateSchema,
        response: { 200: ApplicationSchema },
      },
    },
    (req) => svc.update(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/applications/:id/stage',
    {
      ...write,
      schema: {
        tags,
        summary: 'Move an application to another stage',
        params: ApplicationIdParamsSchema,
        body: ApplicationMoveSchema,
        response: { 200: ApplicationSchema },
      },
    },
    (req) => svc.move(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/applications/:id/admit',
    {
      ...write,
      schema: {
        tags,
        summary: 'Admit an offered application: make the student (needs students:student:manage)',
        params: ApplicationIdParamsSchema,
        body: ApplicationAdmitSchema,
        response: { 200: ApplicationSchema },
      },
    },
    (req) => svc.admit(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.get(
    '/seats',
    {
      ...read,
      schema: {
        tags,
        summary: 'Seats, test stage and counts per class for a year',
        querystring: SeatsQuerySchema,
        response: { 200: SeatsSchema },
      },
    },
    (req) => svc.seats(req.principal!, req.query.yearId),
  );

  r.put(
    '/seats',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.seats)],
      schema: {
        tags,
        summary: 'Set seats and the test stage per class (principal)',
        body: SeatsPutSchema,
        response: { 200: SeatsSchema },
      },
    },
    (req) => svc.setSeats(req.principal!, req.body, auditMeta(req)),
  );
}
