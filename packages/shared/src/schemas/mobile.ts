import { z } from 'zod';
import { LightShadeSchema, SchoolColoursSchema } from '../school-colours.js';
import {
  GoogleSignInSchema,
  LoginBodySchema,
  OtpVerifySchema,
  TokenResponseSchema,
  TwoStepNeededSchema,
  TwoStepSignInSchema,
} from './auth.js';

/** The phone app (ADR-030): sign-in without cookies, finding a school, and app versions. */

/** A token the server or the app made: 32 random bytes, base64url. */
const Token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Not a valid token');

/** From an earlier sign-in on this phone, so it isn't reported as a new device each time. */
const device = { deviceToken: Token.optional() };
export const MobileLoginSchema = LoginBodySchema.safeExtend(device);
export const MobileGoogleSchema = GoogleSignInSchema.extend(device);
export const MobileOtpVerifySchema = OtpVerifySchema.safeExtend(device);
export const MobileTwoStepSchema = TwoStepSignInSchema.extend(device);

export const MobileTokenSchema = TokenResponseSchema.extend({
  /** For the phone's secure storage only. */
  refreshToken: z.string(),
  refreshExpiresAt: z.string(),
});
export type MobileToken = z.infer<typeof MobileTokenSchema>;
export const MobileSignedInSchema = MobileTokenSchema.extend({
  /** Kept on the phone after signing out; it signs nobody in. */
  deviceToken: z.string(),
});
export const MobileSignInResultSchema = z.union([MobileSignedInSchema, TwoStepNeededSchema]);
export type MobileSignInResult = z.infer<typeof MobileSignInResultSchema>;

export const MobileRefreshSchema = z
  .object({
    refreshToken: Token,
    /**
     * The token to use next, made and stored by the app before it asks. If the answer is lost on
     * the way, asking again with the same pair gives the same session instead of ending it.
     */
    nextToken: Token,
  })
  .refine((v) => v.nextToken !== v.refreshToken, {
    message: 'Make a new token',
    path: ['nextToken'],
  });
export const MobileLogoutSchema = z.object({ refreshToken: Token });

/* ------------------------------------------------------------- finding a school */

export const SchoolCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, 'Check the school code'),
});

/** Only what a sign-in page shows anyway. */
export const MobileSchoolSchema = z.object({
  slug: z.string(),
  name: z.string(),
  /** Path on the API, valid for a few minutes. */
  logoUrl: z.string().nullable(),
  colours: SchoolColoursSchema.nullable(),
  lightShade: LightShadeSchema,
});
export type MobileSchool = z.infer<typeof MobileSchoolSchema>;

/* ------------------------------------------------------------------ app versions */

export const AppVersionNumberSchema = z
  .string()
  .trim()
  .regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/, 'Three numbers, like 1.4.0');

/** Negative when a is older than b. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
}

export const AppVersionQuerySchema = z.object({
  platform: z.enum(['android']).default('android'),
  version: AppVersionNumberSchema.optional(),
});
export const AppVersionSchema = z.object({
  latest: z.string().nullable(),
  minimum: z.string().nullable(),
  storeUrl: z.string().nullable(),
  /** What the app that asked should do. */
  update: z.enum(['none', 'optional', 'required']),
});
export type AppVersion = z.infer<typeof AppVersionSchema>;

export const PlatformAppVersionSchema = z.object({
  latest: AppVersionNumberSchema,
  minimum: AppVersionNumberSchema,
  storeUrl: z
    .url('Enter the Google Play link')
    .refine(
      (u) => u.startsWith('https://play.google.com/store/apps/details?id='),
      'Use the app’s Google Play link',
    ),
});
export const PlatformAppVersionPutSchema = PlatformAppVersionSchema.refine(
  (v) => compareVersions(v.minimum, v.latest) <= 0,
  { message: 'Can’t be newer than the latest version', path: ['minimum'] },
);
export const PlatformAppVersionOutSchema = z.object({
  android: PlatformAppVersionSchema.extend({ updatedAt: z.string() }).nullable(),
});
export type PlatformAppVersionOut = z.infer<typeof PlatformAppVersionOutSchema>;
