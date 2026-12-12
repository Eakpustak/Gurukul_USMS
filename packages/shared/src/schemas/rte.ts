import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** RTE & scholarships (docs/modules/rte.md). */
export const RTE_PERMISSIONS = {
  /** See the RTE register (principal, office, accountant). */
  read: 'rte:student:read',
  /** Mark / end RTE and ask for the RTE concession (principal, office). */
  manage: 'rte:student:manage',
  /** Choose the fee heads RTE covers and the state's rate per child (principal). */
  settings: 'rte:settings:manage',
  /** See reimbursement claims (principal, office, accountant). */
  claimRead: 'rte:claim:read',
  /** Prepare and send claims, record the state's payments (principal, office, accountant). */
  claimManage: 'rte:claim:manage',
  /** Close a claim short of what was claimed (principal). */
  claimClose: 'rte:claim:close',
  /** See scholarships (principal, office, accountant). */
  scholarshipRead: 'rte:scholarship:read',
  /** Add schemes and scholarships and move them on (principal, office). */
  scholarshipManage: 'rte:scholarship:manage',
  /** Record a scholarship's money as received (principal, office, accountant). */
  scholarshipReceive: 'rte:scholarship:receive',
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

// ── Reimbursement claims (slice 3, rte.md §13 (12)–(18)) ─────────────────────────────────────

export const RTE_CLAIM_STATUSES = [
  'draft',
  'submitted',
  'received',
  'closed',
  'cancelled',
] as const;
export type RteClaimStatus = (typeof RTE_CLAIM_STATUSES)[number];
export const RTE_CLAIM_STATUS_LABEL: Record<RteClaimStatus, string> = {
  draft: 'Draft',
  submitted: 'Sent to the state',
  received: 'Received in full',
  closed: 'Closed short',
  cancelled: 'Cancelled',
};

/** Up to ₹10,00,000 per child. */
const childPaise = z
  .number()
  .int('Whole paise')
  .min(1, 'At least ₹0.01')
  .max(100_000_000, 'Up to ₹10,00,000');
const reason = z.string().trim().min(3, 'At least 3 characters').max(200, 'Up to 200 characters');

export const RteRatesSchema = z.object({
  /** The year's rate per child for every class without its own; null until set. */
  defaultPaise: z.number().int().nullable(),
  classes: z.array(
    z.object({ classId: z.uuid(), label: z.string(), amountPaise: z.number().int().nullable() }),
  ),
});
export type RteRates = z.infer<typeof RteRatesSchema>;
export const RteRatesPutSchema = z.object({
  yearId: z.uuid(),
  defaultPaise: childPaise.nullable(),
  classes: z.array(z.object({ classId: z.uuid(), amountPaise: childPaise.nullable() })).max(100),
});

export const RteClaimSummarySchema = z.object({
  id: z.uuid(),
  yearId: z.uuid(),
  number: z.string(),
  name: z.string(),
  status: z.enum(RTE_CLAIM_STATUSES),
  children: z.number().int(),
  totalPaise: z.number().int(),
  receivedPaise: z.number().int(),
  /** Still to come: total − received while sent; 0 otherwise. */
  outstandingPaise: z.number().int(),
  submittedOn: IsoDateSchema.nullable(),
  submittedRef: z.string().nullable(),
  createdAt: z.string(),
});
export type RteClaimSummary = z.infer<typeof RteClaimSummarySchema>;

export const RteClaimLineSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  classLabel: z.string().nullable(),
  amountPaise: z.number().int(),
  included: z.boolean(),
  excludeReason: z.string().nullable(),
  /** Other live claims of the year this child is on (so double claims show). */
  otherClaims: z.array(z.string()),
});
export const RteClaimPaymentSchema = z.object({
  id: z.uuid(),
  receivedOn: IsoDateSchema,
  amountPaise: z.number().int(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  voidedAt: z.string().nullable(),
  voidReason: z.string().nullable(),
});
export const RteClaimSchema = RteClaimSummarySchema.extend({
  yearLabel: z.string(),
  lines: z.array(RteClaimLineSchema),
  payments: z.array(RteClaimPaymentSchema),
  closeReason: z.string().nullable(),
  cancelReason: z.string().nullable(),
  createdBy: z.string().nullable(),
  submittedBy: z.string().nullable(),
  closedBy: z.string().nullable(),
  canManage: z.boolean(),
  canClose: z.boolean(),
});
export type RteClaim = z.infer<typeof RteClaimSchema>;

export const RteClaimsQuerySchema = z.object({ yearId: z.uuid().optional() });
export const RteClaimsSchema = z.object({
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
  rates: RteRatesSchema,
  data: z.array(RteClaimSummarySchema),
  /** Sent, received and closed claims of the year. */
  totals: z.object({
    claimedPaise: z.number().int(),
    receivedPaise: z.number().int(),
    outstandingPaise: z.number().int(),
  }),
  canManage: z.boolean(),
  canClose: z.boolean(),
  canRates: z.boolean(),
});
export type RteClaims = z.infer<typeof RteClaimsSchema>;

export const RteClaimCreateSchema = z.object({
  yearId: z.uuid(),
  name: z.string().trim().min(2, 'At least 2 characters').max(60, 'Up to 60 characters'),
});
export const RteClaimLinePatchSchema = z
  .object({
    included: z.boolean().optional(),
    excludeReason: reason.optional(),
    amountPaise: z.number().int().min(0, 'Can’t be below zero').max(100_000_000).optional(),
  })
  .refine((b) => b.included !== false || b.excludeReason, {
    path: ['excludeReason'],
    message: 'Say why the child is left out',
  });
export const RteClaimSubmitSchema = z.object({
  submittedOn: IsoDateSchema,
  reference: text(60).optional(),
});
export const RteClaimPaymentCreateSchema = z.object({
  receivedOn: IsoDateSchema,
  amountPaise: z
    .number()
    .int('Whole paise')
    .min(1, 'At least ₹0.01')
    .max(2_000_000_000, 'Too large'),
  reference: text(60).optional(),
  note: text(300).optional(),
});
export const RteReasonSchema = z.object({ reason });

// ── Scholarships (slice 4, rte.md §13 (19)–(25)) ─────────────────────────────────────────────

export const SCHOLARSHIP_GIVERS = ['state', 'central', 'trust', 'other'] as const;
export type ScholarshipGiver = (typeof SCHOLARSHIP_GIVERS)[number];
export const SCHOLARSHIP_GIVER_LABEL: Record<ScholarshipGiver, string> = {
  state: 'State government',
  central: 'Central government / NSP',
  trust: 'Trust or company',
  other: 'Other',
};
export const SCHOLARSHIP_PAYS_TO = ['parent', 'school'] as const;
export type ScholarshipPaysTo = (typeof SCHOLARSHIP_PAYS_TO)[number];
export const SCHOLARSHIP_PAYS_TO_LABEL: Record<ScholarshipPaysTo, string> = {
  parent: 'Parent’s bank account',
  school: 'The school',
};
export const SCHOLARSHIP_STATUSES = [
  'applied',
  'verified',
  'sanctioned',
  'received',
  'rejected',
  'withdrawn',
] as const;
export type ScholarshipStatus = (typeof SCHOLARSHIP_STATUSES)[number];
export const SCHOLARSHIP_STATUS_LABEL: Record<ScholarshipStatus, string> = {
  applied: 'Applied',
  verified: 'Verified by school',
  sanctioned: 'Sanctioned',
  received: 'Received',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};
/** Moves forward (Verified can be skipped); Rejected / Withdrawn until received (21). */
export const SCHOLARSHIP_MOVES: Record<ScholarshipStatus, readonly ScholarshipStatus[]> = {
  applied: ['verified', 'sanctioned', 'rejected', 'withdrawn'],
  verified: ['sanctioned', 'rejected', 'withdrawn'],
  sanctioned: ['received', 'rejected', 'withdrawn'],
  received: [],
  rejected: [],
  withdrawn: [],
};

export const RteSchemeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  giver: z.enum(SCHOLARSHIP_GIVERS),
  amountPaise: z.number().int().nullable(),
  applyBy: IsoDateSchema.nullable(),
  paysTo: z.enum(SCHOLARSHIP_PAYS_TO),
  active: z.boolean(),
});
export type RteScheme = z.infer<typeof RteSchemeSchema>;
const schemeFields = {
  name: z.string().trim().min(2, 'At least 2 characters').max(80, 'Up to 80 characters'),
  giver: z.enum(SCHOLARSHIP_GIVERS),
  amountPaise: childPaise.nullable().optional(),
  applyBy: IsoDateSchema.nullable().optional(),
  paysTo: z.enum(SCHOLARSHIP_PAYS_TO),
};
export const RteSchemeCreateSchema = z.object(schemeFields);
export const RteSchemePatchSchema = z.object({ ...schemeFields, active: z.boolean() }).partial();

export const RteScholarshipSchema = z.object({
  id: z.uuid(),
  schemeId: z.uuid(),
  schemeName: z.string(),
  studentId: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  classLabel: z.string().nullable(),
  /** On the RTE register now. */
  rte: z.boolean(),
  yearId: z.uuid(),
  status: z.enum(SCHOLARSHIP_STATUSES),
  applicationNo: z.string().nullable(),
  appliedOn: IsoDateSchema,
  verifiedOn: IsoDateSchema.nullable(),
  sanctionedPaise: z.number().int().nullable(),
  sanctionedOn: IsoDateSchema.nullable(),
  receivedPaise: z.number().int().nullable(),
  receivedOn: IsoDateSchema.nullable(),
  receivedRef: z.string().nullable(),
  paidTo: z.enum(SCHOLARSHIP_PAYS_TO).nullable(),
  reason: z.string().nullable(),
  note: z.string().nullable(),
  updatedAt: z.string(),
});
export type RteScholarship = z.infer<typeof RteScholarshipSchema>;

export const RteScholarshipsQuerySchema = z.object({
  yearId: z.uuid().optional(),
  schemeId: z.uuid().optional(),
  status: z.enum(SCHOLARSHIP_STATUSES).optional(),
  q: z.string().trim().max(60).optional(),
});
export const RteScholarshipsSchema = z.object({
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
  schemes: z.array(RteSchemeSchema),
  data: z.array(RteScholarshipSchema),
  /** Per status for the year (and scheme), before the status and search filters. */
  counts: z.record(z.enum(SCHOLARSHIP_STATUSES), z.number().int()),
  totals: z.object({ sanctionedPaise: z.number().int(), receivedPaise: z.number().int() }),
  canManage: z.boolean(),
  canReceive: z.boolean(),
});
export type RteScholarships = z.infer<typeof RteScholarshipsSchema>;

export const RteScholarshipCreateSchema = z.object({
  schemeId: z.uuid({ error: 'Choose the scheme' }),
  studentId: z.uuid({ error: 'Choose the student' }),
  yearId: z.uuid(),
  appliedOn: IsoDateSchema,
  applicationNo: text(60).optional(),
  note: text(300).optional(),
});
export const RteScholarshipPatchSchema = z.object({
  applicationNo: text(60).optional(),
  note: text(300).optional(),
});
export const RteScholarshipMoveSchema = z.object({
  to: z.enum(['verified', 'sanctioned', 'rejected', 'withdrawn']),
  on: IsoDateSchema.optional(),
  amountPaise: childPaise.optional(),
  reason: reason.optional(),
});
export const RteScholarshipReceiveSchema = z.object({
  receivedOn: IsoDateSchema,
  amountPaise: childPaise,
  reference: text(60).optional(),
  paidTo: z.enum(SCHOLARSHIP_PAYS_TO),
});
