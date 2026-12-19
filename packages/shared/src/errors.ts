import { z } from 'zod';

/** Stable error codes (API.md §1). Clients branch on `code`, never on `title`. */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'DEPENDENCY_ACTIVE',
  'DEPENDENCY_MISSING',
  'MODULE_LOCKED',
  'MODULE_DISABLED',
  'MODULE_READ_ONLY',
  'FLAG_DISABLED',
  'RATE_LIMITED',
  'PAYMENT_FAILED',
  'IDEMPOTENCY_REPLAY',
  'PASSWORD_CHANGE_REQUIRED',
  'TWO_STEP_REQUIRED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** RFC 9457 problem+json body. Extra members (module, required, blockedBy) are allowed. */
export const ProblemSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    code: z.enum(ERROR_CODES),
    detail: z.string().optional(),
    requestId: z.string().optional(),
    errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  })
  .loose();
export type Problem = z.infer<typeof ProblemSchema>;
