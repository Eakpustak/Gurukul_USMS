import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

/** `.env.example` is the contract; the app refuses to boot on bad config (ARCHITECTURE §5.8). */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().startsWith('postgres'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  COOKIE_SECURE: bool.default(false),
  AUTH_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(10),
  ENABLE_API_DOCS: bool.optional(),
  /** Name given to the DEFAULT_SCHOOL when it is first created. */
  SCHOOL_NAME: z.string().default('EakPustak Gurukul'),
  /**
   * School (slug) for requests that don't name one (ADR-020): single-school installs and dev.
   * Set it empty on a multi-school deployment so every school is reached by subdomain/header.
   */
  DEFAULT_SCHOOL: z
    .string()
    .regex(/^$|^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, 'lower-case letters, digits, hyphens')
    .default('default'),
  /** Schools are reached at `<slug>.<BASE_DOMAIN>`, e.g. BASE_DOMAIN=gurukul.app. Optional. */
  BASE_DOMAIN: z.string().optional(),
  /** Where uploaded files live (local driver). A Docker volume in production. */
  FILES_DIR: z.string().default('./data/files'),
  /**
   * How parent sign-in codes are sent. `console` (dev: logged, masked phone) · `memory` (tests)
   * · `none` (phone sign-in off). Production needs a real provider (PRD §12 Q6); until one is
   * added it must stay `none`. Default: `console` outside production, `none` in production.
   */
  SMS_DRIVER: z.enum(['console', 'memory', 'none']).optional(),
  /** Same choices for parent sign-in codes by email (an SMTP/API driver comes with a provider). */
  EMAIL_DRIVER: z.enum(['console', 'memory', 'none']).optional(),
});

export type SmsDriver = 'console' | 'memory' | 'none';
export type EmailDriver = SmsDriver;
export type Config = z.infer<typeof EnvSchema> & {
  isProd: boolean;
  apiDocs: boolean;
  smsDriver: SmsDriver;
  emailDriver: EmailDriver;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const c = parsed.data;
  const isProd = c.NODE_ENV === 'production';
  if (isProd && c.JWT_SECRET.includes('change-me')) {
    throw new Error(
      'Invalid configuration:\n  - JWT_SECRET: replace the example secret in production',
    );
  }
  const smsDriver: SmsDriver = c.SMS_DRIVER ?? (isProd ? 'none' : 'console');
  const emailDriver: EmailDriver = c.EMAIL_DRIVER ?? (isProd ? 'none' : 'console');
  for (const [name, driver] of [
    ['SMS_DRIVER', smsDriver],
    ['EMAIL_DRIVER', emailDriver],
  ] as const) {
    if (isProd && driver !== 'none') {
      throw new Error(
        `Invalid configuration:\n  - ${name}: "${driver}" would expose sign-in codes; use "none" until a provider is set up`,
      );
    }
  }
  return { ...c, isProd, apiDocs: c.ENABLE_API_DOCS ?? !isProd, smsDriver, emailDriver };
}
