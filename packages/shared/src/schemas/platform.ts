import { z } from 'zod';
import { ParentLanguageSchema } from '../languages.js';
import { LightShadeSchema, SchoolColoursSchema } from '../school-colours.js';
import { isWeakPassword, WEAK_PASSWORD_MESSAGE } from '../weak-password.js';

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
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), 'Use letters and numbers')
  .refine((v) => !isWeakPassword(v), WEAK_PASSWORD_MESSAGE);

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
/** Names that belong to the installation: a school's code is also its subdomain. */
const RESERVED_SLUGS = new Set(
  'admin api app apps assets auth blog cdn console dev docs download eakpustak files ftp gurukul help localhost login mail mobile ns1 ns2 platform play root smtp staging static status support www'.split(
    ' ',
  ),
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
  /** Being deleted: closed now, erased for good at this time unless restored. */
  deleteAfter: z.string().nullable(),
  /** Billing plan (ADR-026): package name and price per student per year before GST. */
  /** Parent app languages besides English. */
  parentLanguages: z.array(ParentLanguageSchema),
  /** The school's own colours, or null for EakPustak's. */
  colours: SchoolColoursSchema.nullable(),
  /** How bright the Light theme is for its people. */
  lightShade: LightShadeSchema,
  plan: z.object({ packageName: z.string(), perStudentPaise: z.number().int() }).nullable(),
});
export type PlatformSchool = z.infer<typeof PlatformSchoolSchema>;

export const PlatformSchoolsSchema = z.object({
  data: z.array(PlatformSchoolSchema),
  /** Where a school is reached: `<slug>.<baseDomain>` when set. */
  baseDomain: z.string().nullable(),
});

export const PlatformSchoolCreateSchema = z.object({
  slug: Slug.refine((s) => !RESERVED_SLUGS.has(s), 'This address is reserved. Choose another'),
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
  .object({
    name: SchoolName.optional(),
    status: z.enum(SCHOOL_STATUSES).optional(),
    parentLanguages: z
      .array(ParentLanguageSchema)
      .refine((v) => new Set(v).size === v.length, 'Each language once')
      .optional(),
    /** null goes back to EakPustak's colours. */
    colours: SchoolColoursSchema.nullable().optional(),
    lightShade: LightShadeSchema.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');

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

/* ── Outside services (email, SMS, Google sign-in): platform default + school override ── */

export const SERVICE_KINDS = ['email', 'sms', 'google', 'push'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];
export const SERVICE_LABEL: Record<ServiceKind, string> = {
  email: 'Email (SMTP)',
  sms: 'SMS gateway',
  google: 'Google sign-in',
  push: 'Phone notifications (Firebase)',
};

export const EmailServiceSchema = z.object({
  host: z.string().trim().min(3, 'Enter the SMTP server').max(200),
  port: z.coerce.number().int().min(1).max(65535),
  /** true = TLS from the start (465); false = STARTTLS (587). */
  secure: z.boolean(),
  user: z.string().trim().min(1, 'Enter the username').max(200),
  from: z.string().trim().min(3, 'e.g. "EakPustak Gurukul" <no-reply@school.in>').max(200),
});
export const SmsServiceSchema = z.object({
  url: z
    .url('Enter the gateway URL (https://…)')
    .refine((u) => u.startsWith('https://'), 'Use https'),
});
export const GoogleServiceSchema = z.object({
  clientId: z
    .string()
    .trim()
    .regex(
      /^[\w-]+\.apps\.googleusercontent\.com$/,
      'A Google OAuth client ID (…apps.googleusercontent.com)',
    ),
});
/** Worked out from the key file by the server; what an operator types here is ignored. */
export const PushServiceSchema = z.object({
  projectId: z.string().regex(/^[a-z0-9-]{4,40}$/, 'Not a Firebase project'),
  clientEmail: z.string().max(200),
});
/** The parts we use of the key file from Firebase → Project settings → Service accounts. */
export const FirebaseKeySchema = z.object({
  type: z.literal('service_account'),
  project_id: PushServiceSchema.shape.projectId,
  client_email: z
    .string()
    .max(200)
    .regex(/^[^@\s]+@[\w.-]+\.gserviceaccount\.com$/),
  private_key: z.string().startsWith('-----BEGIN PRIVATE KEY-----').max(4000),
});
export const SERVICE_SCHEMAS = {
  email: EmailServiceSchema,
  sms: SmsServiceSchema,
  google: GoogleServiceSchema,
  push: PushServiceSchema,
} as const;

const ServiceRowSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
  /** A password / token is stored (never sent back). */
  hasSecret: z.boolean(),
  updatedAt: z.string(),
});
export const PlatformServiceSchema = z.object({
  kind: z.enum(SERVICE_KINDS),
  platform: ServiceRowSchema.nullable(),
  /** The school's own (only when a school is asked about). */
  school: ServiceRowSchema.nullable(),
  /** What is used: the school's own, the platform default, the server's .env, or nothing. */
  inUse: z.enum(['school', 'platform', 'env', 'off']),
});
export type PlatformService = z.infer<typeof PlatformServiceSchema>;
export const PlatformServicesSchema = z.object({ data: z.array(PlatformServiceSchema) });
export const PlatformServicesQuerySchema = z.object({ schoolId: z.uuid().optional() });
export const PlatformServiceParamsSchema = z.object({ kind: z.enum(SERVICE_KINDS) });
export const PlatformServicePutSchema = z.object({
  /** Omit for the platform default. */
  schoolId: z.uuid().optional(),
  settings: z.record(z.string(), z.unknown()),
  /** SMTP password / SMS token / Firebase key file. Omit to keep the stored one; "" to clear it. */
  secret: z.string().max(8000).optional(),
});
export const PlatformServiceTestSchema = z.object({
  schoolId: z.uuid().optional(),
  /** Email address or 10-digit mobile number. Not for phone notifications: that only checks the key. */
  to: z.string().trim().min(5).max(200).optional(),
});

/**
 * A school's Super Admin accounts (ADR-025 (8)): only what the operator needs to pick one for a
 * password reset; no other people in the school are listed.
 */
export const PlatformSchoolAdminSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  status: z.string(),
  /** Still on a temporary password (hasn't signed in and set their own yet). */
  mustChangePassword: z.boolean(),
});
export type PlatformSchoolAdmin = z.infer<typeof PlatformSchoolAdminSchema>;
export const PlatformSchoolAdminsSchema = z.object({ data: z.array(PlatformSchoolAdminSchema) });
export const PlatformAdminParamsSchema = z.object({ id: z.uuid(), userId: z.uuid() });
/** The operator re-enters their password (and authenticator code when it's on). */
export const PlatformAdminResetSchema = z.object({
  password: z.string().min(1, 'Enter your password'),
  code: z.string().trim().optional(),
  /** They lost their phone: also take off their authenticator app. */
  twoStep: z.boolean().optional(),
});
export const PlatformAdminResetResultSchema = z.object({
  email: z.string().nullable(),
  /** Shown once; they choose their own at the next sign-in. */
  temporaryPassword: z.string(),
});

export const PlatformSchoolDeleteSchema = z.object({
  /** The school's address (slug), typed to confirm. */
  confirm: z.string().min(1, 'Type the school’s address'),
  password: z.string().min(1, 'Enter your password'),
  code: z.string().trim().optional(),
});
