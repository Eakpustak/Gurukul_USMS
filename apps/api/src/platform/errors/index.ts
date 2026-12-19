import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import type { ErrorCode } from '@usms/shared';

const TITLES: Record<ErrorCode, string> = {
  VALIDATION_ERROR: 'Validation failed',
  UNAUTHENTICATED: 'Sign-in required',
  FORBIDDEN: 'Not allowed',
  NOT_FOUND: 'Not found',
  CONFLICT: 'Conflict',
  DEPENDENCY_ACTIVE: 'Other modules depend on this one',
  DEPENDENCY_MISSING: 'Missing dependency',
  MODULE_LOCKED: 'Core module is locked',
  MODULE_DISABLED: 'Module disabled',
  MODULE_READ_ONLY: 'View only right now',
  FLAG_DISABLED: 'Feature disabled',
  RATE_LIMITED: 'Too many requests',
  PAYMENT_FAILED: 'Payment failed',
  IDEMPOTENCY_REPLAY: 'Request already processed',
  PASSWORD_CHANGE_REQUIRED: 'Set your own password first',
  TWO_STEP_REQUIRED: 'Set up two-step sign-in first',
  SERVICE_UNAVAILABLE: 'Not available right now',
  INTERNAL: 'Something went wrong',
};

/** Typed error thrown by services. Rendered as RFC 9457 problem+json. */
export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    detail?: string,
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(detail ?? TITLES[code]);
    this.name = 'AppError';
  }
}

export const errors = {
  unauthenticated: (detail = 'Sign in to continue.') =>
    new AppError('UNAUTHENTICATED', 401, detail),
  forbidden: (required: string) =>
    new AppError('FORBIDDEN', 403, "You don't have access to this.", { required }),
  notFound: (what = 'Resource') => new AppError('NOT_FOUND', 404, `${what} not found.`),
  moduleDisabled: (module: string, name = module) =>
    new AppError(
      'MODULE_DISABLED',
      403,
      `${name} is switched off. Admins can turn it on in Modules.`,
      {
        module,
      },
    ),
  /** Says nothing about billing: teachers and parents see it too. Admins see why in the shell. */
  moduleReadOnly: (module: string, name = module) =>
    new AppError(
      'MODULE_READ_ONLY',
      403,
      `${name} is view only right now, so nothing was changed. Please ask the school office.`,
      { module },
    ),
  conflict: (detail: string) => new AppError('CONFLICT', 409, detail),
};

function send(
  reply: FastifyReply,
  req: FastifyRequest,
  status: number,
  code: ErrorCode,
  detail: string | undefined,
  extra: Record<string, unknown> = {},
) {
  return reply
    .status(status)
    .type('application/problem+json')
    .send({
      type: `https://usms.dev/errors/${code}`,
      title: TITLES[code],
      status,
      code,
      detail,
      requestId: req.id,
      ...extra,
    });
}

export function registerErrorHandling(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError)
      return send(reply, req, err.status, err.code, err.message, err.extra);

    if (hasZodFastifySchemaValidationErrors(err)) {
      const issues = err.validation.map((v) => ({
        path: v.instancePath.replace(/^\//, '').replaceAll('/', '.') || '(root)',
        message: v.message ?? 'Invalid value',
      }));
      return send(reply, req, 400, 'VALIDATION_ERROR', 'Some fields need attention.', {
        errors: issues,
      });
    }

    if (err.statusCode === 429) {
      return send(reply, req, 429, 'RATE_LIMITED', 'Slow down a little and try again shortly.');
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      const code: ErrorCode = err.statusCode === 404 ? 'NOT_FOUND' : 'VALIDATION_ERROR';
      return send(reply, req, err.statusCode, code, err.message);
    }

    req.log.error({ err }, 'unhandled error');
    return send(
      reply,
      req,
      500,
      'INTERNAL',
      "That didn't go through. Try again, and share the request ID if it keeps happening.",
    );
  });

  app.setNotFoundHandler((req, reply) =>
    send(reply, req, 404, 'NOT_FOUND', `No route for ${req.method} ${req.url.split('?')[0]}`),
  );
}
