import { z } from 'zod';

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
