import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  MobileGoogleSchema,
  MobileLoginSchema,
  MobileLogoutSchema,
  MobileOtpVerifySchema,
  MobileRefreshSchema,
  MobileSignedInSchema,
  MobileSignInResultSchema,
  MobileTokenSchema,
  MobileTwoStepSchema,
  OkSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { AppError } from '../../../platform/errors/index.js';
import { auditMeta } from '../../../platform/http/meta.js';
import type { AuthService, Issued, NeedsCode } from '../services/auth.service.js';

/**
 * Sign-in for the phone app (ADR-030): the same checks, sessions and limits as the website, but
 * the refresh token travels in the body for the phone's secure storage instead of a cookie.
 * No cookie is read or set here, so there is nothing for another site to ride on (CSRF).
 */
export function mobileAuthRoutes(app: FastifyInstance, ctx: PlatformContext, auth: AuthService) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const perMinute = ctx.config.AUTH_RATE_LIMIT_PER_MIN;
  const rateLimit = { max: perMinute, timeWindow: '1 minute' };

  /** The app always says which school: it must never land in the default one by accident. */
  const namesSchool = async (req: FastifyRequest) => {
    if (!req.schoolHint?.explicit)
      throw new AppError('VALIDATION_ERROR', 400, 'Choose your school first.');
  };
  const open = { onRequest: [namesSchool], config: { rateLimit } };

  const tokens = (issued: Issued) => ({
    accessToken: issued.accessToken,
    expiresIn: ctx.config.ACCESS_TOKEN_TTL_SEC,
    user: issued.user,
    refreshToken: issued.refreshToken,
    refreshExpiresAt: issued.refreshExpiresAt.toISOString(),
  });
  const signedIn = async (req: FastifyRequest, issued: Issued, deviceToken?: string) => ({
    ...tokens(issued),
    deviceToken: await auth.rememberDevice(issued.user.id, deviceToken, auditMeta(req)),
  });
  const result = async (req: FastifyRequest, issued: Issued | NeedsCode, deviceToken?: string) =>
    'challenge' in issued
      ? { twoStepNeeded: true as const, challenge: issued.challenge }
      : signedIn(req, issued, deviceToken);

  r.post(
    '/auth/mobile/login',
    {
      ...open,
      schema: {
        tags: ['mobile'],
        summary: 'App: sign in with a password (email, or a parent’s mobile number)',
        body: MobileLoginSchema,
        response: { 200: MobileSignInResultSchema },
      },
    },
    async (req) => {
      const { password, deviceToken, ...id } = req.body;
      return result(req, await auth.login(id, password, auditMeta(req), 'android'), deviceToken);
    },
  );

  r.post(
    '/auth/mobile/google',
    {
      ...open,
      schema: {
        tags: ['mobile'],
        summary: 'App: sign in with Google (an ID token from the phone’s own Google sign-in)',
        body: MobileGoogleSchema,
        response: { 200: MobileSignInResultSchema },
      },
    },
    async (req) =>
      result(
        req,
        await auth.googleLogin(req.body.credential, auditMeta(req), 'android'),
        req.body.deviceToken,
      ),
  );

  r.post(
    '/auth/mobile/otp/verify',
    {
      ...open,
      schema: {
        tags: ['mobile'],
        summary: 'App: parents sign in with the code (asked for with /auth/otp/request)',
        body: MobileOtpVerifySchema,
        response: { 200: MobileSignInResultSchema },
      },
    },
    async (req) => {
      const { code, deviceToken, ...target } = req.body;
      return result(
        req,
        await auth.verifyOtp(target, code, auditMeta(req), 'android'),
        deviceToken,
      );
    },
  );

  r.post(
    '/auth/mobile/two-step',
    {
      ...open,
      schema: {
        tags: ['mobile'],
        summary: 'App: finish signing in with an authenticator or recovery code',
        body: MobileTwoStepSchema,
        response: { 200: MobileSignedInSchema },
      },
    },
    async (req) => {
      const { challenge, code, deviceToken } = req.body;
      const issued = await auth.loginTwoStep(challenge, code, auditMeta(req), 'android');
      return signedIn(req, issued, deviceToken);
    },
  );

  r.post(
    '/auth/mobile/refresh',
    {
      onRequest: [namesSchool],
      config: { rateLimit: { max: perMinute * 6, timeWindow: '1 minute' } },
      schema: {
        tags: ['mobile'],
        summary: 'App: swap the refresh token for the next one (safe to repeat if no answer came)',
        body: MobileRefreshSchema,
        response: { 200: MobileTokenSchema },
      },
    },
    async (req) =>
      tokens(
        await auth.refresh(req.body.refreshToken, auditMeta(req), 'android', req.body.nextToken),
      ),
  );

  r.post(
    '/auth/mobile/logout',
    {
      onRequest: [namesSchool],
      config: { rateLimit: { max: perMinute * 6, timeWindow: '1 minute' } },
      schema: {
        tags: ['mobile'],
        summary: 'App: sign out this phone',
        body: MobileLogoutSchema,
        response: { 200: OkSchema },
      },
    },
    async (req) => {
      await auth.logout(req.body.refreshToken, auditMeta(req), 'android');
      return { ok: true as const };
    },
  );
}
