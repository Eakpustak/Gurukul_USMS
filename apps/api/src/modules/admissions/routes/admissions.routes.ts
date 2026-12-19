import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ADMISSIONS_PERMISSIONS as P,
  AdmissionOptionsSchema,
  ApplicationAdmitSchema,
  ApplicationCreateSchema,
  ApplicationFormFeeSchema,
  ApplicationIdParamsSchema,
  ApplicationListQuerySchema,
  ApplicationListSchema,
  ApplicationMoveSchema,
  ApplicationSchema,
  ApplicationUpdateSchema,
  FormSettingsPutSchema,
  FormSettingsSchema,
  PublicApplicationDoneSchema,
  PublicApplicationSchema,
  PublicCodeRequestSchema,
  PublicCodeSentSchema,
  PublicFormSchema,
  PublicSubmissionParamsSchema,
  PublicSubmissionStatusSchema,
  OnlineConfirmSchema,
  SeatsPutSchema,
  SeatsQuerySchema,
  SeatsSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { admissionsPersonalData } from '../repo/personal-data.js';
import { admissionsService } from '../services/admissions.service.js';
import { formService } from '../services/form.service.js';
import { ERASE_JOB, erasureService } from '../services/erasure.service.js';

/** Admissions (admissions.md §6): the office register of enquiries and applications. */
export async function admissionsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(admissionsPersonalData);
  const svc = admissionsService(ctx);
  const form = formService(ctx, app.log);
  // Daily housekeeping (03:00 IST), once per school and day: erasure and old form codes.
  const erasure = erasureService(ctx);
  ctx.scheduler.daily(ERASE_JOB, 'admissions', (log) => erasure.daily(log).then(() => {}), 3, {
    evenReadOnly: true,
  });
  // The public form has no sign-in: the school comes from its address; a tight rate limit too.
  const open = {
    config: { rateLimit: { max: ctx.config.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' } },
  };
  const tags = ['admissions'];
  // Where the parent's browser and the gateway's events come back to (an allowed origin only).
  const origins = (req: FastifyRequest) => {
    const api = `${req.protocol}://${req.host}`;
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : null;
    const web =
      origin && (origin === api || ctx.config.CORS_ORIGINS.includes(origin)) ? origin : api;
    return { web, api };
  };
  // An admission form fee paid online (fees, possibly by webhook): the waiting form becomes
  // the application (admissions.md §13 (30)). Idempotent.
  ctx.events.subscribe('admissions', 'fees.form_fee.paid', async (payload) => {
    await form.finalize((payload as { applicationId: string }).applicationId);
  });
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

  r.post(
    '/applications/:id/form-fee',
    {
      ...write,
      schema: {
        tags,
        summary: 'Take the class’s admission form fee at the counter (needs fees:payment:collect)',
        params: ApplicationIdParamsSchema,
        body: ApplicationFormFeeSchema,
        response: { 200: ApplicationSchema },
      },
    },
    (req) => svc.takeFormFee(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.get(
    '/form',
    {
      ...read,
      schema: {
        tags,
        summary: 'The public online form’s settings',
        response: { 200: FormSettingsSchema },
      },
    },
    (req) => form.settings(req.principal!),
  );

  r.put(
    '/form',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.form)],
      schema: {
        tags,
        summary: 'Turn the public online form on or off; year, intro, consent (principal)',
        body: FormSettingsPutSchema,
        response: { 200: FormSettingsSchema },
      },
    },
    (req) => form.setSettings(req.principal!, req.body, auditMeta(req)),
  );

  r.get(
    '/public/form',
    {
      ...open,
      schema: {
        tags,
        summary: 'Public: the school’s open admission form (no sign-in; 404 when closed)',
        security: [],
        response: { 200: PublicFormSchema },
      },
    },
    () => form.publicForm(),
  );

  r.post(
    '/public/code',
    {
      ...open,
      schema: {
        tags,
        summary: 'Public: send a code to the parent’s mobile',
        security: [],
        body: PublicCodeRequestSchema,
        response: { 200: PublicCodeSentSchema },
      },
    },
    (req) => form.sendCode(req.body.phone, req.ip ?? null),
  );

  r.post(
    '/public/applications',
    {
      ...open,
      schema: {
        tags,
        summary: 'Public: apply with the mobile code and consent',
        security: [],
        body: PublicApplicationSchema,
        response: { 201: PublicApplicationDoneSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await form.apply(req.body, auditMeta(req), origins(req))),
  );

  r.post(
    '/public/payments/:id',
    {
      ...open,
      schema: {
        tags,
        summary: 'Public: open the form fee checkout again for a form waiting for it',
        security: [],
        params: PublicSubmissionParamsSchema,
        response: { 200: PublicApplicationDoneSchema },
      },
    },
    (req) => form.payAgain(req.params.id, origins(req)),
  );

  r.post(
    '/public/payments/:id/confirm',
    {
      ...open,
      config: { ...open.config, worksReadOnly: true }, // the parent has already paid
      schema: {
        tags,
        summary: 'Public: the checkout ended; verify the form fee with the gateway',
        security: [],
        params: PublicSubmissionParamsSchema,
        body: OnlineConfirmSchema,
        response: { 200: PublicSubmissionStatusSchema },
      },
    },
    (req) => form.confirm(req.params.id, req.body, auditMeta(req)),
  );

  r.get(
    '/public/payments/:id',
    {
      ...open,
      schema: {
        tags,
        summary: 'Public: where a form waiting for its fee stands (pending, sent, failed)',
        security: [],
        params: PublicSubmissionParamsSchema,
        response: { 200: PublicSubmissionStatusSchema },
      },
    },
    (req) => form.status(req.params.id),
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
