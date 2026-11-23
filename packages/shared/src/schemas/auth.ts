import { z } from 'zod';
import { IndianMobileSchema } from './students.js';

export const LoginBodySchema = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(256),
});
export type LoginBody = z.input<typeof LoginBodySchema>;

export const AuthUserSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  roles: z.array(z.string()),
  theme: z.enum(['dark', 'light', 'system']),
  locale: z.string(),
  /** Signed in with a temporary password: must choose their own before anything else. */
  mustChangePassword: z.boolean(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const TokenResponseSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int(),
  user: AuthUserSchema,
});
export type TokenResponse = z.infer<typeof TokenResponseSchema>;

/** Passwords: min 10 chars, no forced complexity games (SECURITY.md §2, NIST 800-63B). */
export const PasswordSchema = z.string().min(10, 'Use at least 10 characters').max(256);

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

export const OtpRequestSchema = z.object({ phone: IndianMobileSchema });
export type OtpRequest = z.input<typeof OtpRequestSchema>;

/** Always the same answer, registered number or not (no enumeration). */
export const OtpRequestResponseSchema = z.object({
  ok: z.literal(true),
  expiresIn: z.number().int(),
});

export const OtpVerifySchema = z.object({
  phone: IndianMobileSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type OtpVerify = z.input<typeof OtpVerifySchema>;
