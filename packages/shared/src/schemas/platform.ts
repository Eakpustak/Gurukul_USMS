import { z } from 'zod';

/** Platform console (ADR-025): EakPustak operators manage schools, never the data inside them. */

/** Every console request sends this header; with a SameSite=Strict cookie it stops cross-site use. */
export const PLATFORM_HEADER = 'x-usms-platform';

export const PlatformLoginSchema = z.object({
  email: z.email('Enter an email').transform((v) => v.toLowerCase()),
  password: z.string().min(1, 'Enter your password').max(200),
});

export const PlatformTotpLoginSchema = z.object({
  challenge: z.string().min(10),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

export const PlatformOperatorSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  totpEnabled: z.boolean(),
  mustChangePassword: z.boolean(),
});
export type PlatformOperator = z.infer<typeof PlatformOperatorSchema>;

export const PlatformLoginResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('signed-in'), operator: PlatformOperatorSchema }),
  /** Password right; an authenticator code is needed next (challenge valid 5 minutes). */
  z.object({ status: z.literal('totp'), challenge: z.string() }),
]);
export type PlatformLoginResult = z.infer<typeof PlatformLoginResultSchema>;

const NewPassword = z
  .string()
  .min(12, 'At least 12 characters')
  .max(200)
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), 'Use letters and numbers');

export const PlatformPasswordSchema = z.object({
  current: z.string().min(1, 'Enter your current password'),
  next: NewPassword,
});

export const PlatformTotpSetupSchema = z.object({ secret: z.string(), uri: z.string() });
export const PlatformTotpCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export const PlatformTotpOffSchema = z.object({
  password: z.string().min(1, 'Enter your password'),
});

export const SCHOOL_STATUSES = ['active', 'suspended'] as const;
const Slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/,
    'Lower-case letters, digits and hyphens (not at the ends), up to 40',
  );
const SchoolName = z
  .string()
  .trim()
  .min(3, 'At least 3 characters')
  .max(120, 'Up to 120 characters');

/** One school as the console sees it: counts and activity, no personal data. */
export const PlatformSchoolSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  status: z.enum(SCHOOL_STATUSES),
  createdAt: z.string(),
  students: z.number().int(),
  staff: z.number().int(),
  logins: z.number().int(),
  modulesOn: z.number().int(),
  lastSignInAt: z.string().nullable(),
  /** Setup guide progress: steps done of the steps for its modules. */
  setup: z.object({ done: z.number().int(), total: z.number().int() }),
});
export type PlatformSchool = z.infer<typeof PlatformSchoolSchema>;

export const PlatformSchoolsSchema = z.object({
  data: z.array(PlatformSchoolSchema),
  /** Where a school is reached: `<slug>.<baseDomain>` when set. */
  baseDomain: z.string().nullable(),
});

export const PlatformSchoolCreateSchema = z.object({
  slug: Slug,
  name: SchoolName,
  adminName: z.string().trim().min(2, 'At least 2 characters').max(80),
  adminEmail: z.email('Enter an email').transform((v) => v.toLowerCase()),
});
export type PlatformSchoolCreate = z.input<typeof PlatformSchoolCreateSchema>;

export const PlatformSchoolCreatedSchema = z.object({
  school: PlatformSchoolSchema,
  /** Shown once: hand it to the school's first Super Admin; they choose their own at sign-in. */
  admin: z.object({ email: z.string(), temporaryPassword: z.string() }),
});

export const PlatformSchoolUpdateSchema = z
  .object({ name: SchoolName.optional(), status: z.enum(SCHOOL_STATUSES).optional() })
  .refine((v) => v.name !== undefined || v.status !== undefined, 'Nothing to change');

export const PlatformSchoolParamsSchema = z.object({ id: z.uuid() });

export const PlatformAuditSchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      at: z.string(),
      action: z.string(),
      operator: z.string().nullable(),
      school: z.string().nullable(),
      detail: z.unknown(),
      ip: z.string().nullable(),
    }),
  ),
});
