import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** RTE & scholarships (docs/modules/rte.md). */
export const RTE_PERMISSIONS = {
  /** See the RTE register (principal, office, accountant). */
  read: 'rte:student:read',
  /** Mark / end RTE and ask for the RTE concession (principal, office). */
  manage: 'rte:student:manage',
  /** Choose the fee heads RTE covers (principal). */
  settings: 'rte:settings:manage',
} as const;

/** This year's RTE concession for a student; `off` when fees aren't kept in the app. */
export const RTE_CONCESSION_STATES = ['off', 'none', 'pending', 'approved'] as const;
export type RteConcessionState = (typeof RTE_CONCESSION_STATES)[number];
export const RTE_CONCESSION_LABEL: Record<RteConcessionState, string> = {
  off: '—',
  none: 'Not asked yet',
  pending: 'Waiting for approval',
  approved: 'Approved',
};

export const RTE_SKIP_REASONS = ['not_on_roll', 'no_class', 'no_heads', 'already'] as const;
export type RteSkipReason = (typeof RTE_SKIP_REASONS)[number];
export const RTE_SKIP_LABEL: Record<RteSkipReason, string> = {
  not_on_roll: 'Not on the roll',
  no_class: 'Not in a class that year',
  no_heads: 'Their class isn’t charged any covered head',
  already: 'Already has one',
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Up to ${max} characters`)
    .transform((x) => x.replace(/\s+/g, ' ') || null);

export const RteStudentSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  /** Class and section in the chosen year, or null. */
  classLabel: z.string().nullable(),
  allottedOn: IsoDateSchema,
  allotmentRef: z.string().nullable(),
  note: z.string().nullable(),
  endedOn: IsoDateSchema.nullable(),
  endReason: z.string().nullable(),
  concession: z.enum(RTE_CONCESSION_STATES),
  createdBy: z.string().nullable(),
});
export type RteStudent = z.infer<typeof RteStudentSchema>;

export const RteListQuerySchema = z.object({
  yearId: z.uuid().optional(),
  ended: z.coerce.boolean().optional(),
});
export const RteListSchema = z.object({
  /** Null until the school sets up its academic year. */
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
  data: z.array(RteStudentSchema),
  settings: z.object({ headIds: z.array(z.string()) }),
  /** The school's fee heads (empty when fees are off). */
  heads: z.array(z.object({ id: z.string(), name: z.string() })),
  feesOn: z.boolean(),
  counts: z.object({ current: z.number().int(), ended: z.number().int() }),
  canManage: z.boolean(),
  canSettings: z.boolean(),
});
export type RteList = z.infer<typeof RteListSchema>;

export const RteCreateSchema = z.object({
  studentId: z.uuid({ error: 'Choose the student' }),
  allottedOn: IsoDateSchema,
  allotmentRef: text(60).optional(),
  note: text(300).optional(),
});
export const RteEndSchema = z.object({
  endedOn: IsoDateSchema,
  reason: z.string().trim().min(3, 'At least 3 characters').max(200, 'Up to 200 characters'),
});
export const RteApplySchema = z.object({ yearId: z.uuid() });
export const RteApplyResultSchema = z.object({
  requested: z.number().int(),
  skipped: z.array(
    z.object({ studentId: z.uuid(), name: z.string(), reason: z.enum(RTE_SKIP_REASONS) }),
  ),
});
export const RteSettingsPutSchema = z.object({
  headIds: z.array(z.uuid()).max(50),
});
/** Mark result: the record and what happened to this year's concession. */
export const RteCreateResultSchema = z.object({
  student: RteStudentSchema,
  concession: z.union([
    z.object({ ok: z.literal(true), status: z.enum(['pending', 'approved']) }),
    z.object({ ok: z.literal(false), reason: z.enum([...RTE_SKIP_REASONS, 'off', 'no_settings']) }),
  ]),
});
