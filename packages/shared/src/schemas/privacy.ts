import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Privacy: notice, consents and requests (docs/modules/privacy.md). */
export const PRIVACY_PERMISSIONS = {
  /** See the notice and every child's consents (principal, office). */
  read: 'privacy:consent:read',
  /** Record a signed paper form (principal, office). */
  record: 'privacy:consent:record',
  /** Write and publish the privacy notice (principal). */
  notice: 'privacy:notice:publish',
  /** Write down a parent's privacy request (principal, office). */
  request: 'privacy:request:create',
  /** Approve or decline requests, open a child's data copy, erase (principal). */
  decide: 'privacy:request:decide',
  /** A parent reads the notice and answers for their own child (own-children). */
  childConsent: 'privacy:child:consent',
} as const;

export const PrivacyPurposeSchema = z.object({
  /** Stays the same when the wording changes, so answers can be followed across versions. */
  key: z.uuid(),
  title: z.string().trim().min(3, 'Say what it is for').max(80),
  detail: z.string().trim().min(10, 'Explain it in a sentence').max(500),
});
export type PrivacyPurpose = z.infer<typeof PrivacyPurposeSchema>;

export const PrivacyNoticeInputSchema = z
  .object({
    body: z.string().trim().min(50, 'Write the notice parents will read').max(20_000),
    purposes: z.array(PrivacyPurposeSchema).min(1, 'Add at least one purpose').max(15),
  })
  .refine((v) => new Set(v.purposes.map((p) => p.key)).size === v.purposes.length, {
    message: 'A purpose is listed twice',
    path: ['purposes'],
  });
export type PrivacyNoticeInput = z.infer<typeof PrivacyNoticeInputSchema>;

export const PrivacyNoticeSchema = z.object({
  id: z.uuid(),
  version: z.number().int(),
  body: z.string(),
  purposes: z.array(PrivacyPurposeSchema),
  publishedAt: z.string(),
  publishedByName: z.string().nullable(),
});
export type PrivacyNotice = z.infer<typeof PrivacyNoticeSchema>;
export const PrivacyNoticesSchema = z.object({
  current: PrivacyNoticeSchema.nullable(),
  earlier: z.array(PrivacyNoticeSchema),
});

/** none: never answered. */
export const CONSENT_STATES = ['given', 'refused', 'withdrawn', 'none'] as const;
export type ConsentState = (typeof CONSENT_STATES)[number];
export const CONSENT_STATE_LABEL: Record<ConsentState, string> = {
  given: 'Yes',
  refused: 'No',
  withdrawn: 'Withdrawn',
  none: 'No answer',
};

export const ConsentAnswerSchema = z.object({ key: z.uuid(), given: z.boolean() });
const answers = z
  .array(ConsentAnswerSchema)
  .min(1)
  .max(15)
  .refine((v) => new Set(v.map((a) => a.key)).size === v.length, 'A purpose is answered twice');

export const ChildConsentInputSchema = z.object({
  /** The version the parent read; refused if a newer one is out. */
  noticeId: z.uuid(),
  answers,
});
export type ChildConsentInput = z.infer<typeof ChildConsentInputSchema>;

export const PaperConsentInputSchema = ChildConsentInputSchema.extend({
  guardianId: z.uuid(),
  signedOn: IsoDateSchema,
});
export type PaperConsentInput = z.infer<typeof PaperConsentInputSchema>;

export const ConsentLineSchema = PrivacyPurposeSchema.extend({
  state: z.enum(CONSENT_STATES),
  /** Answered for the notice in force now. */
  current: z.boolean(),
  by: z.string().nullable(),
  at: z.string().nullable(),
});
export const ChildConsentsSchema = z.object({
  studentId: z.uuid(),
  firstName: z.string(),
  notice: PrivacyNoticeSchema.nullable(),
  lines: z.array(ConsentLineSchema),
  /** The notice is new or changed and hasn't been answered for this child. */
  needsAnswer: z.boolean(),
});
export type ChildConsents = z.infer<typeof ChildConsentsSchema>;

export const ConsentEventSchema = z.object({
  id: z.uuid(),
  purpose: z.string(),
  given: z.boolean(),
  noticeVersion: z.number().int(),
  channel: z.enum(['app', 'paper']),
  guardianName: z.string(),
  relation: z.string(),
  signedOn: z.string().nullable(),
  recordedByName: z.string().nullable(),
  at: z.string(),
});
export const StudentConsentsSchema = ChildConsentsSchema.extend({
  guardians: z.array(z.object({ id: z.uuid(), name: z.string(), relation: z.string() })),
  history: z.array(ConsentEventSchema),
  canRecord: z.boolean(),
});
export type StudentConsents = z.infer<typeof StudentConsentsSchema>;

export const ConsentRegisterQuerySchema = z.object({ sectionId: z.uuid().optional() });
export const ConsentRegisterSchema = z.object({
  notice: z.object({ id: z.uuid(), version: z.number().int() }).nullable(),
  purposes: z.array(z.object({ key: z.uuid(), title: z.string() })),
  sections: z.array(z.object({ id: z.uuid(), label: z.string() })),
  sectionId: z.uuid().nullable(),
  students: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      rollNo: z.number().int().nullable(),
      states: z.array(z.enum(CONSENT_STATES)),
      needsAnswer: z.boolean(),
    }),
  ),
});
export type ConsentRegister = z.infer<typeof ConsentRegisterSchema>;

/* ------------------------------------------------------------- requests */

export const PRIVACY_REQUEST_KINDS = ['access', 'erasure'] as const;
export type PrivacyRequestKind = (typeof PRIVACY_REQUEST_KINDS)[number];
export const PRIVACY_REQUEST_KIND_LABEL: Record<PrivacyRequestKind, string> = {
  access: 'Copy of the child’s data',
  erasure: 'Erase the child’s data',
};
export const PRIVACY_REQUEST_STATUSES = ['pending', 'approved', 'declined', 'done'] as const;
export type PrivacyRequestStatus = (typeof PRIVACY_REQUEST_STATUSES)[number];
export const PRIVACY_REQUEST_STATUS_LABEL: Record<PrivacyRequestStatus, string> = {
  pending: 'Waiting for the principal',
  approved: 'Approved',
  declined: 'Declined',
  done: 'Done',
};

export const PrivacyRequestCreateSchema = z.object({
  studentId: z.uuid(),
  kind: z.enum(PRIVACY_REQUEST_KINDS),
  /** Who asked, and how the school knows it is them. */
  askedBy: z.string().trim().min(2, 'Who asked?').max(120),
  identityCheck: z.string().trim().min(5, 'How did you check who they are?').max(300),
  note: z.string().trim().max(500).optional(),
});
export type PrivacyRequestCreate = z.infer<typeof PrivacyRequestCreateSchema>;

export const PrivacyRequestSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  studentId: z.uuid(),
  studentName: z.string(),
  admissionNo: z.string(),
  studentStatus: z.string(),
  kind: z.enum(PRIVACY_REQUEST_KINDS),
  status: z.enum(PRIVACY_REQUEST_STATUSES),
  askedBy: z.string(),
  identityCheck: z.string(),
  note: z.string().nullable(),
  createdAt: z.string(),
  createdByName: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decidedByName: z.string().nullable(),
  decisionNote: z.string().nullable(),
  doneAt: z.string().nullable(),
});
export type PrivacyRequest = z.infer<typeof PrivacyRequestSchema>;
export const PrivacyRequestsSchema = z.object({
  data: z.array(PrivacyRequestSchema),
  canDecide: z.boolean(),
});
export const PrivacyDeclineSchema = z.object({
  reason: z.string().trim().min(5, 'Say why, so the parent can be told').max(500),
});
/** Erasing can't be undone, so the admission number is typed to confirm. */
export const PrivacyApproveSchema = z.object({ confirm: z.string().trim().max(40).optional() });

/** One table of a child's data copy. */
export const PersonalDataSectionSchema = z.object({
  title: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});
export type PersonalDataSection = z.infer<typeof PersonalDataSectionSchema>;
export const PersonalDataCopySchema = z.object({
  studentName: z.string(),
  admissionNo: z.string(),
  madeAt: z.string(),
  sections: z.array(PersonalDataSectionSchema),
});
export type PersonalDataCopy = z.infer<typeof PersonalDataCopySchema>;
