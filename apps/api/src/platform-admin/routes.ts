import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  BillingCatalogueSchema,
  BillingPlanPutSchema,
  BillingPlanResultSchema,
  MessagingCreditCreateSchema,
  MessagingPlanPutSchema,
  MessagingViewSchema,
  BillingProductCreateSchema,
  BillingProductParamsSchema,
  BillingProductSchema,
  BillingProductUpdateSchema,
  BillingSettingsPutSchema,
  BillingSettingsSchema,
  BillingPaymentClearSchema,
  BillingPaymentCreateSchema,
  BillingPaymentParamsSchema,
  BillingPaymentVoidSchema,
  InvoicePaymentsSchema,
  InvoiceListQuerySchema,
  InvoiceListSchema,
  InvoiceExtendSchema,
  InvoiceParamsSchema,
  InvoiceSchema,
  PLATFORM_HEADER,
  PlatformAuditSchema,
  PlatformLoginResultSchema,
  PlatformLoginSchema,
  PlatformOperatorSchema,
  PlatformPasswordSchema,
  PlatformSchoolCreateSchema,
  PlatformSchoolCreatedSchema,
  PlatformAdminParamsSchema,
  PlatformAdminResetResultSchema,
  PlatformAdminResetSchema,
  PlatformSchoolAdminsSchema,
  PlatformSchoolDeleteSchema,
  PlatformSchoolParamsSchema,
  PlatformSchoolSchema,
  PlatformSchoolUpdateSchema,
  PlatformSchoolsSchema,
  PlatformTotpCodeSchema,
  PlatformTotpLoginSchema,
  PlatformTotpOffSchema,
  PlatformTotpSetupSchema,
  PlatformServiceParamsSchema,
  PlatformServicePutSchema,
  PlatformServicesQuerySchema,
  PlatformServicesSchema,
  PlatformServiceTestSchema,
  PlatformAppVersionOutSchema,
  PlatformAppVersionPutSchema,
} from '@usms/shared';
import type { PlatformContext } from '../platform/context.js';
import { AppError, errors } from '../platform/errors/index.js';
import { billingService } from './billing.js';
import { invoiceService } from './invoices.js';
import { messagingService } from './messaging.js';
import { PLATFORM_SESSION_HOURS, platformService, type OperatorPrincipal } from './service.js';

export const PLATFORM_COOKIE = 'usms_platform';
const PREFIX = '/api/v1/platform';

declare module 'fastify' {
  interface FastifyRequest {
    operator?: OperatorPrincipal;
  }
}

/** Console routes that still work while the temporary password hasn't been changed. */
const BEFORE_PASSWORD = new Set([`${PREFIX}/me`, `${PREFIX}/me/password`, `${PREFIX}/logout`]);

/**
 * Platform console API (ADR-025), mounted at /api/v1/platform. Its own session cookie
 * (httpOnly, SameSite=Strict, path-limited to the console API) plus a required header: school
 * tokens don't work here and console sessions don't work on school routes.
 */
export function platformAdminRoutes(ctx: PlatformContext) {
  const svc = platformService(ctx);
  const billing = billingService(ctx);
  const messaging = messagingService(ctx);
  const invoices = invoiceService(ctx);
  const rateLimit = { max: ctx.config.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' };
  const where = (req: FastifyRequest) => ({ ip: req.ip ?? null });
  const setSession = (reply: FastifyReply, token: string) =>
    reply.setCookie(PLATFORM_COOKIE, token, {
      httpOnly: true,
      secure: ctx.config.COOKIE_SECURE,
      sameSite: 'strict',
      path: PREFIX,
      maxAge: PLATFORM_SESSION_HOURS * 3600,
    });

  const authenticate = async (req: FastifyRequest) => {
    const token = req.cookies[PLATFORM_COOKIE];
    if (!token) throw errors.unauthenticated();
    const who = await svc.authenticate(token);
    if (!who) throw errors.unauthenticated('Your console session has ended. Sign in again.');
    req.operator = who;
    if (who.mustChangePassword && !BEFORE_PASSWORD.has(req.routeOptions.url ?? '')) {
      throw new AppError('PASSWORD_CHANGE_REQUIRED', 403, 'Choose your own password to continue.');
    }
  };
  const signedIn = { onRequest: authenticate };

  return async (app: FastifyInstance) => {
    await app.register(
      async (scope) => {
        // A cross-site form can't set a custom header, so this (with SameSite=Strict) stops CSRF.
        scope.addHook('onRequest', async (req) => {
          if (req.headers[PLATFORM_HEADER] !== '1')
            throw new AppError('FORBIDDEN', 403, 'Use the platform console.');
        });
        const r = scope.withTypeProvider<ZodTypeProvider>();
        const tags = ['platform'];

        r.post(
          '/login',
          {
            config: { rateLimit },
            schema: {
              tags,
              summary: 'Operator sign-in: password, then an authenticator code if turned on',
              body: PlatformLoginSchema,
              response: { 200: PlatformLoginResultSchema },
            },
          },
          async (req, reply) => {
            const { token, ...result } = await svc.login(
              req.body.email,
              req.body.password,
              where(req),
            );
            if (token) setSession(reply, token);
            return result;
          },
        );

        r.post(
          '/login/totp',
          {
            config: { rateLimit },
            schema: {
              tags,
              summary: 'Second step: the 6-digit authenticator code',
              body: PlatformTotpLoginSchema,
              response: { 200: PlatformLoginResultSchema },
            },
          },
          async (req, reply) => {
            const { token, operator } = await svc.loginTotp(
              req.body.challenge,
              req.body.code,
              where(req),
            );
            setSession(reply, token);
            return { status: 'signed-in' as const, operator };
          },
        );

        r.post(
          '/logout',
          { ...signedIn, schema: { tags, summary: 'Sign out of the console' } },
          async (req, reply) => {
            await svc.logout(req.operator!, where(req));
            reply.clearCookie(PLATFORM_COOKIE, { path: PREFIX });
            return reply.code(204).send();
          },
        );

        r.get(
          '/me',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'The signed-in operator',
              response: { 200: PlatformOperatorSchema },
            },
          },
          (req) => svc.me(req.operator!),
        );

        r.post(
          '/me/password',
          {
            ...signedIn,
            config: { rateLimit },
            schema: {
              tags,
              summary: 'Change my password (ends my other sessions)',
              body: PlatformPasswordSchema,
              response: { 200: PlatformOperatorSchema },
            },
          },
          (req) => svc.changePassword(req.operator!, req.body.current, req.body.next, where(req)),
        );

        r.post(
          '/me/totp/setup',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'New authenticator secret to add to the app (not on until confirmed)',
              response: { 200: PlatformTotpSetupSchema },
            },
          },
          (req) => svc.totpSetup(req.operator!, where(req)),
        );

        r.post(
          '/me/totp/enable',
          {
            ...signedIn,
            config: { rateLimit },
            schema: {
              tags,
              summary: 'Turn the authenticator on with a code from the app',
              body: PlatformTotpCodeSchema,
              response: { 200: PlatformOperatorSchema },
            },
          },
          (req) => svc.totpEnable(req.operator!, req.body.code, where(req)),
        );

        r.post(
          '/me/totp/disable',
          {
            ...signedIn,
            config: { rateLimit },
            schema: {
              tags,
              summary: 'Turn the authenticator off (password needed)',
              body: PlatformTotpOffSchema,
              response: { 200: PlatformOperatorSchema },
            },
          },
          (req) => svc.totpDisable(req.operator!, req.body.password, where(req)),
        );

        r.get(
          '/schools',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Every school with counts and last sign-in (no personal data)',
              response: { 200: PlatformSchoolsSchema },
            },
          },
          () => svc.schools(),
        );

        r.post(
          '/schools',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Add a school with its first Super Admin (temporary password shown once)',
              body: PlatformSchoolCreateSchema,
              response: { 201: PlatformSchoolCreatedSchema },
            },
          },
          async (req, reply) =>
            reply.code(201).send(await svc.createSchool(req.operator!, req.body, where(req))),
        );

        r.patch(
          '/schools/:id',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Rename, suspend or reactivate a school, or choose its parent app languages',
              params: PlatformSchoolParamsSchema,
              body: PlatformSchoolUpdateSchema,
              response: { 200: PlatformSchoolSchema },
            },
          },
          (req) => svc.updateSchool(req.operator!, req.params.id, req.body, where(req)),
        );

        r.get(
          '/app-version',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Phone app: newest and oldest supported version',
              response: { 200: PlatformAppVersionOutSchema },
            },
          },
          () => svc.appVersion(),
        );

        r.put(
          '/app-version',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Phone app: set the versions (older than the minimum must update)',
              body: PlatformAppVersionPutSchema,
              response: { 200: PlatformAppVersionOutSchema },
            },
          },
          (req) => svc.setAppVersion(req.operator!, req.body, where(req)),
        );

        r.get(
          '/services',
          {
            ...signedIn,
            schema: {
              tags,
              summary:
                'Email, SMS and Google sign-in: platform default, a school’s own, what’s in use',
              querystring: PlatformServicesQuerySchema,
              response: { 200: PlatformServicesSchema },
            },
          },
          (req) => svc.services(req.query.schoolId),
        );

        r.put(
          '/services/:kind',
          {
            ...signedIn,
            schema: {
              tags,
              summary:
                'Save the platform default or a school’s own setup (secret sealed, never returned)',
              params: PlatformServiceParamsSchema,
              body: PlatformServicePutSchema,
            },
          },
          (req) => svc.saveService(req.operator!, req.params.kind, req.body, where(req)),
        );

        r.delete(
          '/services/:kind',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Remove a setup (a school goes back to the platform default)',
              params: PlatformServiceParamsSchema,
              querystring: PlatformServicesQuerySchema,
            },
          },
          (req) =>
            svc.removeService(req.operator!, req.params.kind, req.query.schoolId, where(req)),
        );

        r.post(
          '/services/:kind/test',
          {
            ...signedIn,
            config: { rateLimit },
            schema: {
              tags,
              summary:
                'Send one test email / SMS with what a school (or the platform) would use; for phone notifications, check the key with Firebase',
              params: z.object({ kind: z.enum(['email', 'sms', 'push']) }),
              body: PlatformServiceTestSchema,
              response: { 200: z.object({ sent: z.literal(true) }) },
            },
          },
          (req) => svc.testService(req.operator!, req.params.kind, req.body, req.log, where(req)),
        );

        r.post(
          '/schools/:id/delete',
          {
            ...signedIn,
            config: { rateLimit },
            schema: {
              tags,
              summary: 'Delete a school: closed now, erased after 30 days unless restored',
              params: PlatformSchoolParamsSchema,
              body: PlatformSchoolDeleteSchema,
              response: { 200: PlatformSchoolSchema },
            },
          },
          (req) => svc.deleteSchool(req.operator!, req.params.id, req.body, where(req)),
        );

        r.get(
          '/schools/:id/admins',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'A school’s Super Admin accounts (name and email), for a password reset',
              params: PlatformSchoolParamsSchema,
              response: { 200: PlatformSchoolAdminsSchema },
            },
          },
          (req) => svc.schoolAdmins(req.params.id),
        );

        r.post(
          '/schools/:id/admins/:userId/reset',
          {
            ...signedIn,
            config: { rateLimit },
            schema: {
              tags,
              summary:
                'Give a school’s Super Admin a new temporary password (operator re-enters theirs)',
              params: PlatformAdminParamsSchema,
              body: PlatformAdminResetSchema,
              response: { 200: PlatformAdminResetResultSchema },
            },
          },
          (req) =>
            svc.resetSchoolAdmin(
              req.operator!,
              req.params.id,
              req.params.userId,
              req.body,
              where(req),
            ),
        );

        r.post(
          '/schools/:id/restore',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Stop a deletion: the school opens again as it was',
              params: PlatformSchoolParamsSchema,
              response: { 200: PlatformSchoolSchema },
            },
          },
          (req) => svc.restoreSchool(req.operator!, req.params.id, where(req)),
        );

        /* ── Billing (ADR-026): catalogue and each school's plan ── */

        r.get(
          '/billing/products',
          {
            ...signedIn,
            schema: {
              tags,
              summary:
                'Packages and add-ons (per student per year, before GST) and billable modules',
              response: { 200: BillingCatalogueSchema },
            },
          },
          () => billing.catalogue(),
        );

        r.post(
          '/billing/products',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Add a package or an add-on to the catalogue',
              body: BillingProductCreateSchema,
              response: { 201: BillingProductSchema },
            },
          },
          async (req, reply) =>
            reply.code(201).send(await billing.createProduct(req.operator!, req.body, where(req))),
        );

        r.patch(
          '/billing/products/:id',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Change or archive a package / add-on (schools keep their own prices)',
              params: BillingProductParamsSchema,
              body: BillingProductUpdateSchema,
              response: { 200: BillingProductSchema },
            },
          },
          (req) => billing.updateProduct(req.operator!, req.params.id, req.body, where(req)),
        );

        r.get(
          '/billing/invoices',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Invoices, newest first, and plans that can’t be invoiced yet',
              querystring: InvoiceListQuerySchema,
              response: { 200: InvoiceListSchema },
            },
          },
          (req) => invoices.list(req.query.schoolId),
        );

        r.get(
          '/billing/invoices/:id',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'One invoice with everything printed on it',
              params: InvoiceParamsSchema,
              response: { 200: InvoiceSchema },
            },
          },
          (req) => invoices.get(req.params.id),
        );

        r.post(
          '/billing/invoices/:id/extend',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Give a school a later last day to pay an invoice, with a reason',
              params: InvoiceParamsSchema,
              body: InvoiceExtendSchema,
              response: { 200: InvoiceSchema },
            },
          },
          (req) => invoices.extend(req.operator!, req.params.id, req.body, where(req)),
        );

        r.get(
          '/billing/invoices/:id/payments',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Payments on an invoice and what is still owed',
              params: InvoiceParamsSchema,
              response: { 200: InvoicePaymentsSchema },
            },
          },
          (req) => invoices.payments(req.params.id),
        );

        r.post(
          '/billing/invoices/:id/payments',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Record a payment (bank, UPI or cheque) with any TDS; never more than owed',
              params: InvoiceParamsSchema,
              body: BillingPaymentCreateSchema,
              response: { 201: InvoicePaymentsSchema },
            },
          },
          async (req, reply) =>
            reply
              .code(201)
              .send(
                await invoices.record(
                  req.operator!,
                  req.params.id,
                  req.body,
                  new Date(),
                  where(req),
                ),
              ),
        );

        r.post(
          '/billing/payments/:id/clear',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Mark a cheque cleared: from then it counts towards the invoice',
              params: BillingPaymentParamsSchema,
              body: BillingPaymentClearSchema,
              response: { 200: InvoicePaymentsSchema },
            },
          },
          (req) => invoices.clear(req.operator!, req.params.id, req.body, new Date(), where(req)),
        );

        r.post(
          '/billing/payments/:id/void',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Void a payment recorded by mistake (or a bounced cheque), with a reason',
              params: BillingPaymentParamsSchema,
              body: BillingPaymentVoidSchema,
              response: { 200: InvoicePaymentsSchema },
            },
          },
          (req) => invoices.void(req.operator!, req.params.id, req.body.reason, where(req)),
        );

        r.get(
          '/billing/settings',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'EakPustak’s invoice details, GST rate and SAC (null until set)',
              response: { 200: BillingSettingsSchema },
            },
          },
          () => billing.settings(),
        );

        r.put(
          '/billing/settings',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Save EakPustak’s invoice details, GST rate and SAC',
              body: BillingSettingsPutSchema,
              response: { 200: BillingSettingsSchema },
            },
          },
          (req) => billing.saveSettings(req.operator!, req.body, where(req)),
        );

        r.get(
          '/schools/:id/plan',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'A school’s billing plan (null when it has none) and its students today',
              params: PlatformSchoolParamsSchema,
              response: { 200: BillingPlanResultSchema },
            },
          },
          (req) => billing.plan(req.params.id),
        );

        r.put(
          '/schools/:id/plan',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Put a school on a package with add-ons, free modules and a count date',
              params: PlatformSchoolParamsSchema,
              body: BillingPlanPutSchema,
              response: { 200: BillingPlanResultSchema },
            },
          },
          (req) => billing.savePlan(req.operator!, req.params.id, req.body, where(req)),
        );

        r.delete(
          '/schools/:id/plan',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Take a school off billing',
              params: PlatformSchoolParamsSchema,
            },
          },
          async (req, reply) => {
            await billing.removePlan(req.operator!, req.params.id, where(req));
            return reply.code(204).send();
          },
        );

        r.get(
          '/schools/:id/messaging',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Messages on EakPustak’s account: the school’s plan, credits and this month',
              params: PlatformSchoolParamsSchema,
              response: { 200: MessagingViewSchema },
            },
          },
          (req) => messaging.view(req.params.id),
        );

        r.put(
          '/schools/:id/messaging',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Let a school send on EakPustak’s account: billed per use or on credits',
              params: PlatformSchoolParamsSchema,
              body: MessagingPlanPutSchema,
              response: { 200: MessagingViewSchema },
            },
          },
          (req) => messaging.savePlan(req.operator!, req.params.id, req.body, where(req)),
        );

        r.delete(
          '/schools/:id/messaging',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Back to the school’s own accounts only (credits are kept)',
              params: PlatformSchoolParamsSchema,
              response: { 200: MessagingViewSchema },
            },
          },
          (req) => messaging.removePlan(req.operator!, req.params.id, where(req)),
        );

        r.post(
          '/schools/:id/messaging/credits',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'Record a credit pack the school bought, or a correction',
              params: PlatformSchoolParamsSchema,
              body: MessagingCreditCreateSchema,
              response: { 200: MessagingViewSchema },
            },
          },
          (req) => messaging.addCredits(req.operator!, req.params.id, req.body, where(req)),
        );

        r.get(
          '/audit',
          {
            ...signedIn,
            schema: {
              tags,
              summary: 'What operators did, newest first',
              querystring: z.object({
                limit: z.coerce.number().int().min(1).max(500).default(100),
              }),
              response: { 200: PlatformAuditSchema },
            },
          },
          (req) => svc.auditTrail(req.query.limit),
        );
      },
      { prefix: PREFIX },
    );
  };
}
