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
  /**
   * The phone app's own origins (ADR-030; Capacitor on Android serves the app at https://localhost).
   * They may call the API with a bearer token but never with cookies, and the cookie endpoints
   * refuse them. Empty = no app.
   */
  APP_ORIGINS: z
    .string()
    .default('https://localhost')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  COOKIE_SECURE: bool.default(false),
  AUTH_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(10),
  /**
   * Requests a minute from one address, for everything without a stricter limit of its own. High on
   * purpose: a whole school often shares one internet address.
   */
  API_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(3000),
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
  /**
   * The API's public origin, e.g. https://gurukul.app, for callbacks from providers that run
   * without a request (SMS delivery reports). Unset: no delivery reports are asked for.
   */
  PUBLIC_API_URL: z
    .url()
    .transform((v) => v.replace(/\/+$/, ''))
    .optional(),
  /** Where uploaded files live (local driver). A Docker volume in production. */
  FILES_DIR: z.string().default('./data/files'),
  /**
   * How parent sign-in codes are sent. `console` (dev: logged, masked phone) · `memory` (tests)
   * · `none` (phone sign-in off). Production needs a real provider (PRD §12 Q6); until one is
   * added it must stay `none`. Default: `console` outside production, `none` in production.
   */
  SMS_DRIVER: z.enum(['console', 'memory', 'none', 'http']).optional(),
  /**
   * `http` SMS driver: any gateway that takes a POST. Body `{ to, text }` as JSON (to = 10-digit
   * Indian mobile); `SMS_HTTP_TOKEN`, when set, goes as `Authorization: Bearer …`. A gateway
   * with another shape gets a small driver of its own in `core-auth/services/senders/`.
   */
  SMS_HTTP_URL: z.url().optional(),
  SMS_HTTP_TOKEN: z.string().optional(),
  /** Same choices for parent sign-in codes by email, plus `smtp` (e.g. Zoho, Gmail, SES). */
  EMAIL_DRIVER: z.enum(['console', 'memory', 'none', 'smtp']).optional(),
  SMTP_HOST: z.string().optional(),
  /** 465 = TLS from the start (SMTP_SECURE true); 587 = STARTTLS (SMTP_SECURE false). */
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_SECURE: bool.optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** `"EakPustak Gurukul" <no-reply@school.in>`; must be an address the SMTP account may send as. */
  SMTP_FROM: z.string().optional(),
  /**
   * Google sign-in (staff and parents): the OAuth "Web application" client ID from Google Cloud
   * Console. Unset = Google sign-in off everywhere; each school also switches it on itself.
   */
  GOOGLE_CLIENT_ID: z.string().optional(),
  /**
   * Seals secrets kept in the database (payment gateway keys, ADR-023): at least 32 characters.
   * Required in production to store gateway keys; elsewhere a key derived from JWT_SECRET is used.
   * Changing it makes saved gateway keys unreadable (enter them again).
   */
  SECRETS_KEY: z.string().min(32, 'SECRETS_KEY must be at least 32 characters').optional(),
});

export type SmsDriver = 'console' | 'memory' | 'none' | 'http';
export type EmailDriver = 'console' | 'memory' | 'none' | 'smtp';
export type Config = z.infer<typeof EnvSchema> & {
  isProd: boolean;
  apiDocs: boolean;
  smsDriver: SmsDriver;
  emailDriver: EmailDriver;
};

/** Compose passes unset `${X:-}` as "": for these keys that means "not set". */
const BLANK_IS_UNSET = [
  'SMS_DRIVER',
  'SMS_HTTP_URL',
  'SMS_HTTP_TOKEN',
  'EMAIL_DRIVER',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'GOOGLE_CLIENT_ID',
  'SECRETS_KEY',
];

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cleaned = { ...env };
  for (const k of BLANK_IS_UNSET) if (cleaned[k]?.trim() === '') delete cleaned[k];
  const parsed = EnvSchema.safeParse(cleaned);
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
    if (isProd && (driver === 'console' || driver === 'memory')) {
      throw new Error(
        `Invalid configuration:\n  - ${name}: "${driver}" would expose sign-in codes; use a real provider or "none"`,
      );
    }
  }
  if (smsDriver === 'http' && !c.SMS_HTTP_URL) {
    throw new Error('Invalid configuration:\n  - SMS_HTTP_URL: required when SMS_DRIVER=http');
  }
  if (emailDriver === 'smtp') {
    const missing = (['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'] as const).filter(
      (k) => !c[k],
    );
    if (missing.length) {
      throw new Error(
        `Invalid configuration:\n${missing.map((k) => `  - ${k}: required when EMAIL_DRIVER=smtp`).join('\n')}`,
      );
    }
  }
  return { ...c, isProd, apiDocs: c.ENABLE_API_DOCS ?? !isProd, smsDriver, emailDriver };
}
