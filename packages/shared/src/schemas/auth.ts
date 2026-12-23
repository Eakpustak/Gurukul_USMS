import { z } from 'zod';
import { isWeakPassword, WEAK_PASSWORD_MESSAGE } from '../weak-password.js';
import { ParentLanguageSchema } from '../languages.js';
import { IndianMobileSchema } from './students.js';

/** Password sign-in with an email, or (parents) the mobile number on their login. */
export const LoginBodySchema = z
  .object({
    email: z
      .email()
      .max(254)
      .transform((v) => v.toLowerCase())
      .optional(),
    phone: IndianMobileSchema.optional(),
    password: z.string().min(1).max(256),
  })
  .refine((v) => Boolean(v.email) !== Boolean(v.phone), {
    message: 'Give an email or a mobile number',
    path: ['email'],
  });
export type LoginBody = z.input<typeof LoginBodySchema>;

/* ------------------------------------------ two-step sign-in (ADR-027) */

/** Roles that must use an authenticator app; other staff may. */
export const TWO_STEP_ROLES = ['super_admin', 'principal', 'accountant'] as const;
export const TWO_STEP_GRACE_DAYS = 14;
export const RECOVERY_CODES = 10;
export const needsTwoStep = (roles: readonly string[]) =>
  roles.some((r) => (TWO_STEP_ROLES as readonly string[]).includes(r));

export const TwoStepStateSchema = z.object({
  enabled: z.boolean(),
  /** One of their roles needs it. */
  required: z.boolean(),
  /** When it is required and not on yet: from this time nothing else works without it. */
  dueAt: z.string().nullable(),
});
export type TwoStepState = z.infer<typeof TwoStepStateSchema>;

export const TwoStepViewSchema = TwoStepStateSchema.extend({
  recoveryCodesLeft: z.number().int(),
  /** False when the server has no key to store secrets with. */
  available: z.boolean(),
});
export type TwoStepView = z.infer<typeof TwoStepViewSchema>;

/** A code from the app, or a recovery code. */
export const TwoStepCodeSchema = z.object({
  code: z.string().trim().min(6, 'Enter the code').max(20),
});
export const TwoStepSetupSchema = z.object({ secret: z.string(), uri: z.string() });
/** Shown once. */
export const RecoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) });
export const TwoStepSignInSchema = TwoStepCodeSchema.extend({
  challenge: z.string().min(20).max(2048),
});
/** Who is asking confirms with their password (or their own code, if they have none). */
export const ConfirmSelfSchema = z.object({
  password: z.string().max(256).optional(),
  code: z.string().trim().max(20).optional(),
});
export type ConfirmSelf = z.infer<typeof ConfirmSelfSchema>;

export const AuthUserSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  roles: z.array(z.string()),
  theme: z.enum(['dark', 'light', 'system']),
  locale: z.string(),
  /** Signed in with a temporary password: must choose their own before anything else. */
  mustChangePassword: z.boolean(),
  twoStep: TwoStepStateSchema,
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const TokenResponseSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int(),
  user: AuthUserSchema,
});
export type TokenResponse = z.infer<typeof TokenResponseSchema>;

/** Password or Google was right, but a code from the authenticator app is needed too. */
export const TwoStepNeededSchema = z.object({
  twoStepNeeded: z.literal(true),
  /** Send it back with the code within 5 minutes. */
  challenge: z.string(),
});
export const SignInResultSchema = z.union([TokenResponseSchema, TwoStepNeededSchema]);
export type SignInResult = z.infer<typeof SignInResultSchema>;

/** Passwords: min 10 chars, no forced complexity games (SECURITY.md §2, NIST 800-63B). */
/** A password someone chooses: long enough and not one people try first (SECURITY.md §2). */
export const PasswordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(256)
  .refine((v) => !isWeakPassword(v), WEAK_PASSWORD_MESSAGE);

/** Whether this login can delete itself (parents), and whether it must sign in again first. */
export const AccountDeletionSchema = z.object({ allowed: z.boolean(), signInAgain: z.boolean() });
export type AccountDeletion = z.infer<typeof AccountDeletionSchema>;

export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(256),
    newPassword: PasswordSchema,
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: 'Choose a password different from the current one',
    path: ['newPassword'],
  });
export type ChangePassword = z.input<typeof ChangePasswordSchema>;

/* ------------------------------------------------------- parent phone OTP */

export const OTP_LENGTH = 6;
/** Minutes a sign-in code stays valid (SECURITY.md §2). */
export const OTP_TTL_MIN = 5;

/** Ways a parent can sign in. Each school picks any mix (Settings → Parent sign-in). */
export const PARENT_LOGIN_METHODS = ['phone_otp', 'email_otp', 'email_password'] as const;
export type ParentLoginMethod = (typeof PARENT_LOGIN_METHODS)[number];
export const PARENT_LOGIN_METHOD_LABEL: Record<ParentLoginMethod, string> = {
  phone_otp: 'Mobile number + code',
  email_otp: 'Email + code',
  email_password: 'Email or mobile + password',
};

/** Public: what the sign-in page offers in this school (no secrets). */
export const SignInMethodsSchema = z.object({
  parent: z.array(z.enum(PARENT_LOGIN_METHODS)),
  /** Google sign-in for staff and parents; null when the deployment or school has it off. */
  google: z.object({ clientId: z.string() }).nullable(),
  /** Parent app languages the school has on besides English, for the sign-in page (docs/I18N.md). */
  languages: z.array(ParentLanguageSchema),
});
export type SignInMethods = z.infer<typeof SignInMethodsSchema>;

export const SignInSettingsSchema = z.object({
  parentMethods: z
    .array(z.enum(PARENT_LOGIN_METHODS))
    .min(1, 'Keep at least one way for parents to sign in')
    .transform((v) => PARENT_LOGIN_METHODS.filter((m) => v.includes(m))),
  /** Staff and parents may also sign in with the Google account of their login email. */
  google: z.boolean().optional(),
});
export type SignInSettings = z.input<typeof SignInSettingsSchema>;

export const SignInSettingsOutSchema = z.object({
  parentMethods: z.array(z.enum(PARENT_LOGIN_METHODS)),
  google: z.boolean(),
  /** The deployment has a Google client ID (GOOGLE_CLIENT_ID); without it the switch does nothing. */
  googleAvailable: z.boolean(),
});

/** The ID token (JWT) Google Identity Services hands the browser. */
export const GoogleSignInSchema = z.object({ credential: z.string().min(20).max(4096) });
export type GoogleSignIn = z.infer<typeof GoogleSignInSchema>;

const otpEmail = z
  .email('Enter a valid email')
  .max(254)
  .transform((v) => v.toLowerCase());

/** A code to a mobile number, or to an email address: exactly one of them. */
const otpTarget = z
  .object({ phone: IndianMobileSchema.optional(), email: otpEmail.optional() })
  .refine((v) => Boolean(v.phone) !== Boolean(v.email), {
    message: 'Give a mobile number or an email',
    path: ['phone'],
  });

export const OtpRequestSchema = otpTarget;
export type OtpRequest = z.input<typeof OtpRequestSchema>;

/** Always the same answer, registered or not (no enumeration). */
export const OtpRequestResponseSchema = z.object({
  ok: z.literal(true),
  expiresIn: z.number().int(),
});

export const OtpVerifySchema = z
  .object({
    phone: IndianMobileSchema.optional(),
    email: otpEmail.optional(),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit code'),
  })
  .refine((v) => Boolean(v.phone) !== Boolean(v.email), {
    message: 'Give a mobile number or an email',
    path: ['phone'],
  });
export type OtpVerify = z.input<typeof OtpVerifySchema>;
