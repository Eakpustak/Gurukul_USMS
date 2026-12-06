import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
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
  TokenResponseSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { createJwt } from '../../../platform/auth/jwt.js';
import { AppError } from '../../../platform/errors/index.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { createAuthService, REFRESH_COOKIE, type Issued } from '../services/auth.service.js';
import { createSenders } from '../services/senders/index.js';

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
        response: { 200: TokenResponseSchema },
      },
    },
    async (req, reply) => {
      const { password, ...id } = req.body;
      const issued = await auth.login(id, password, auditMeta(req));
      setCookie(reply, issued);
      return body(issued);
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
        response: { 200: TokenResponseSchema },
      },
    },
    async (req, reply) => {
      const issued = await auth.googleLogin(req.body.credential, auditMeta(req));
      setCookie(reply, issued);
      return body(issued);
    },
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
        response: { 200: TokenResponseSchema },
      },
    },
    async (req, reply) => {
      const { code, ...target } = req.body;
      const issued = await auth.verifyOtp(target, code, auditMeta(req));
      setCookie(reply, issued);
      return body(issued);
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
