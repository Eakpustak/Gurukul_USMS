import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AccountDeletionSchema,
  AuthUserSchema,
  ChangePasswordSchema,
  GoogleSignInSchema,
  LoginBodySchema,
  OkSchema,
  OtpRequestResponseSchema,
  OtpRequestSchema,
  OtpVerifySchema,
  CORE_PERMISSIONS,
  SignInMethodsSchema,
  SignInSettingsOutSchema,
  SignInSettingsSchema,
  SignInResultSchema,
  RecoveryCodesSchema,
  TokenResponseSchema,
  TwoStepCodeSchema,
  TwoStepSetupSchema,
  TwoStepSignInSchema,
  TwoStepViewSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { createJwt } from '../../../platform/auth/jwt.js';
import { AppError } from '../../../platform/errors/index.js';
import { auditMeta } from '../../../platform/http/meta.js';
import {
  createAuthService,
  DEVICE_COOKIE,
  DEVICE_DAYS,
  REFRESH_COOKIE,
  type Issued,
} from '../services/auth.service.js';
import { accountDeletion } from '../services/delete-account.js';
import { createSenders } from '../services/senders/index.js';
import { mobileAuthRoutes } from './mobile-auth.routes.js';

const COOKIE_PATH = '/api/v1/auth';

export async function authRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const jwt = createJwt(ctx.config.JWT_SECRET, ctx.config.ACCESS_TOKEN_TTL_SEC);
  const auth = createAuthService(ctx, jwt, createSenders(ctx.services, ctx.config, app.log), {
    // Console setting (school, then platform default), else GOOGLE_CLIENT_ID.
    googleClientId: () =>
      (ctx.services.get('google')?.settings.clientId as string | undefined) ||
      ctx.config.GOOGLE_CLIENT_ID ||
      null,
    log: app.log,
  });
  mobileAuthRoutes(app, ctx, auth);
  const rateLimit = { max: ctx.config.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' };

  /** Cookie-authenticated endpoints must come from an allowed origin (CSRF, SECURITY.md §5). */
  const assertOrigin = async (req: FastifyRequest) => {
    const origin = req.headers.origin;
    if (!origin || !ctx.config.CORS_ORIGINS.includes(origin)) {
      throw new AppError('FORBIDDEN', 403, 'Request origin is not allowed.', {
        required: 'origin',
      });
    }
  };

  const setCookie = (reply: FastifyReply, issued: Issued) =>
    reply.setCookie(REFRESH_COOKIE, issued.refreshToken, {
      httpOnly: true,
      secure: ctx.config.COOKIE_SECURE,
      sameSite: 'lax',
      path: COOKIE_PATH,
      expires: issued.refreshExpiresAt,
    });

  /** A finished sign-in: the session cookie, and a note to the person if the browser is new. */
  const signedIn = async (req: FastifyRequest, reply: FastifyReply, issued: Issued) => {
    const device = await auth.rememberDevice(
      issued.user.id,
      req.cookies[DEVICE_COOKIE],
      auditMeta(req),
    );
    reply.setCookie(DEVICE_COOKIE, device, {
      httpOnly: true,
      secure: ctx.config.COOKIE_SECURE,
      sameSite: 'lax',
      path: COOKIE_PATH,
      maxAge: DEVICE_DAYS * 86_400,
    });
    setCookie(reply, issued);
    return body(issued);
  };

  const body = (issued: Issued) => ({
    accessToken: issued.accessToken,
    expiresIn: jwt.ttlSec,
    user: issued.user,
  });

  r.post(
    '/auth/login',
    {
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Sign in with a password: email (anyone) or mobile number (parents)',
        body: LoginBodySchema,
        response: { 200: SignInResultSchema },
      },
    },
    async (req, reply) => {
      const { password, ...id } = req.body;
      const issued = await auth.login(id, password, auditMeta(req));
      if ('challenge' in issued)
        return { twoStepNeeded: true as const, challenge: issued.challenge };
      return signedIn(req, reply, issued);
    },
  );

  r.post(
    '/auth/google',
    {
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Sign in with Google (staff and parents; the email must already have a login)',
        body: GoogleSignInSchema,
        response: { 200: SignInResultSchema },
      },
    },
    async (req, reply) => {
      const issued = await auth.googleLogin(req.body.credential, auditMeta(req));
      if ('challenge' in issued)
        return { twoStepNeeded: true as const, challenge: issued.challenge };
      return signedIn(req, reply, issued);
    },
  );

  r.post(
    '/auth/two-step',
    {
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Finish signing in with a code from the authenticator app, or a recovery code',
        body: TwoStepSignInSchema,
        response: { 200: TokenResponseSchema },
      },
    },
    async (req, reply) => {
      const issued = await auth.loginTwoStep(req.body.challenge, req.body.code, auditMeta(req));
      return signedIn(req, reply, issued);
    },
  );

  const mine = { onRequest: [ctx.guards.authenticate], config: { rateLimit } };

  r.get(
    '/me/two-step',
    {
      onRequest: [ctx.guards.authenticate],
      schema: {
        tags: ['auth'],
        summary: 'My two-step sign-in: on or off, needed or not, recovery codes left',
        response: { 200: TwoStepViewSchema },
      },
    },
    (req) => auth.twoStep.view(req.principal!.userId),
  );
  r.post(
    '/me/two-step/setup',
    {
      ...mine,
      schema: {
        tags: ['auth'],
        summary: 'A new key for my authenticator app (in force once a code confirms it)',
        response: { 200: TwoStepSetupSchema },
      },
    },
    (req) => auth.twoStep.setup(req.principal!.userId, auditMeta(req)),
  );
  r.post(
    '/me/two-step/enable',
    {
      ...mine,
      schema: {
        tags: ['auth'],
        summary: 'Turn it on with the first code; returns my recovery codes, shown once',
        body: TwoStepCodeSchema,
        response: { 200: RecoveryCodesSchema },
      },
    },
    (req) =>
      auth.twoStep.enable(
        req.principal!.userId,
        req.principal!.sessionId,
        req.body.code,
        auditMeta(req),
      ),
  );
  r.post(
    '/me/two-step/recovery-codes',
    {
      ...mine,
      schema: {
        tags: ['auth'],
        summary: 'New recovery codes; the old ones stop working',
        body: TwoStepCodeSchema,
        response: { 200: RecoveryCodesSchema },
      },
    },
    (req) => auth.twoStep.newCodes(req.principal!.userId, req.body.code, auditMeta(req)),
  );
  r.post(
    '/me/two-step/disable',
    {
      ...mine,
      schema: {
        tags: ['auth'],
        summary: 'Turn it off (not for roles that need it)',
        body: TwoStepCodeSchema,
        response: { 200: TwoStepViewSchema },
      },
    },
    (req) => auth.twoStep.disable(req.principal!.userId, req.body.code, auditMeta(req)),
  );

  r.post(
    '/auth/otp/request',
    {
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Parents: send me a sign-in code by text or email (same answer for anyone)',
        body: OtpRequestSchema,
        response: { 200: OtpRequestResponseSchema },
      },
    },
    (req) => auth.requestOtp(req.body, auditMeta(req)),
  );

  r.post(
    '/auth/otp/verify',
    {
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Parents: sign in with the code',
        body: OtpVerifySchema,
        response: { 200: SignInResultSchema },
      },
    },
    async (req, reply) => {
      const { code, ...target } = req.body;
      const issued = await auth.verifyOtp(target, code, auditMeta(req));
      if ('challenge' in issued)
        return { twoStepNeeded: true as const, challenge: issued.challenge };
      return signedIn(req, reply, issued);
    },
  );

  r.get(
    '/auth/methods',
    {
      schema: {
        tags: ['auth'],
        summary: 'Public: how people can sign in at this school',
        response: { 200: SignInMethodsSchema },
      },
    },
    () => auth.methods(),
  );

  const signIn = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(CORE_PERMISSIONS.signInManage)],
  };

  r.get(
    '/settings/sign-in',
    {
      ...signIn,
      schema: {
        tags: ['auth'],
        summary: 'How people may sign in (Super Admin)',
        response: { 200: SignInSettingsOutSchema },
      },
    },
    () => auth.signInSettings(),
  );

  r.put(
    '/settings/sign-in',
    {
      ...signIn,
      schema: {
        tags: ['auth'],
        summary:
          'Choose how parents may sign in (mobile + code, email + code, password) and whether Google is on',
        body: SignInSettingsSchema,
        response: { 200: SignInSettingsOutSchema },
      },
    },
    (req) => auth.setSignIn(req.body, auditMeta(req)),
  );

  r.post(
    '/auth/refresh',
    {
      config: { rateLimit: { max: rateLimit.max * 6, timeWindow: '1 minute' } },
      onRequest: [assertOrigin],
      schema: {
        tags: ['auth'],
        summary: 'Rotate the refresh cookie and get a new access token',
        response: { 200: TokenResponseSchema },
      },
    },
    async (req, reply) => {
      const issued = await auth.refresh(req.cookies[REFRESH_COOKIE], auditMeta(req));
      setCookie(reply, issued);
      return body(issued);
    },
  );

  r.post(
    '/auth/logout',
    {
      onRequest: [assertOrigin],
      schema: { tags: ['auth'], summary: 'Sign out this device', response: { 200: OkSchema } },
    },
    async (req, reply) => {
      await auth.logout(req.cookies[REFRESH_COOKIE], auditMeta(req));
      reply.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
      return { ok: true as const };
    },
  );

  r.get(
    '/me',
    {
      onRequest: [ctx.guards.authenticate],
      schema: { tags: ['auth'], response: { 200: AuthUserSchema } },
    },
    async (req) => auth.me(req.principal!.userId),
  );

  r.patch(
    '/me',
    {
      onRequest: [ctx.guards.authenticate],
      schema: {
        tags: ['auth'],
        body: z.object({
          theme: z.enum(['dark', 'light', 'system']).optional(),
          locale: z.enum(['en', 'hi', 'or']).optional(),
        }),
        response: { 200: AuthUserSchema },
      },
    },
    async (req) => auth.updatePrefs(req.principal!.userId, req.body, auditMeta(req)),
  );

  const deletion = accountDeletion(ctx);
  r.get(
    '/me/account',
    {
      onRequest: [ctx.guards.authenticate],
      schema: {
        tags: ['auth'],
        summary: 'Whether I can delete my account here, and whether I must sign in again first',
        response: { 200: AccountDeletionSchema },
      },
    },
    (req) => deletion.look(req.principal!.userId, req.principal!.sessionId),
  );

  r.delete(
    '/me/account',
    {
      onRequest: [ctx.guards.authenticate],
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Parent: delete my account (the child’s record stays with the school)',
        response: { 200: OkSchema },
      },
    },
    (req) => deletion.remove(req.principal!.userId, req.principal!.sessionId, auditMeta(req)),
  );

  r.post(
    '/me/password',
    {
      onRequest: [ctx.guards.authenticate],
      config: { rateLimit },
      schema: {
        tags: ['auth'],
        summary: 'Change my password (signs out my other devices)',
        body: ChangePasswordSchema,
        response: { 200: AuthUserSchema },
      },
    },
    async (req) =>
      auth.changePassword(
        req.principal!.userId,
        req.principal!.sessionId,
        req.body,
        auditMeta(req),
      ),
  );
}
