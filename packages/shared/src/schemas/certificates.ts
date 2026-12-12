import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Certificates (docs/modules/certificates.md). */
export const CERTIFICATES_PERMISSIONS = {
  /** See the register of certificates (principal, office). */
  read: 'certificates:certificate:read',
  /** Prepare a certificate for the principal (principal, office). */
  request: 'certificates:certificate:request',
  /** Issue, decline and cancel certificates (principal). */
  approve: 'certificates:certificate:approve',
} as const;

export const CERTIFICATE_TYPES = ['bonafide', 'character'] as const;
export type CertificateType = (typeof CERTIFICATE_TYPES)[number];
export const CERTIFICATE_TYPE_LABEL: Record<CertificateType, string> = {
  bonafide: 'Bonafide certificate',
  character: 'Character certificate',
};
/** Number prefix per type (certificates.md §13 (5)). */
export const CERTIFICATE_PREFIX: Record<CertificateType, string> = {
  bonafide: 'BC',
  character: 'CC',
};

export const CERTIFICATE_STATUSES = ['requested', 'issued', 'declined', 'cancelled'] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];
export const CERTIFICATE_STATUS_LABEL: Record<CertificateStatus, string> = {
  requested: 'To approve',
  issued: 'Issued',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

export const CONDUCTS = ['excellent', 'very_good', 'good', 'satisfactory'] as const;
export type Conduct = (typeof CONDUCTS)[number];
export const CONDUCT_LABEL: Record<Conduct, string> = {
  excellent: 'Excellent',
  very_good: 'Very good',
  good: 'Good',
  satisfactory: 'Satisfactory',
};

const text = (min: number, max: number, what: string) =>
  z
    .string({ error: `Enter ${what}` })
    .trim()
    .min(min, `Enter ${what}`)
    .max(max, `Up to ${max} characters`)
    .transform((x) => x.replace(/\s+/g, ' '));

/** What a certificate prints (frozen when issued, certificates.md §13 (6)). */
export const CertificateContentSchema = z.object({
  studentName: z.string(),
  gender: z.enum(['male', 'female', 'other']),
  dob: IsoDateSchema,
  admissionNo: z.string(),
  /** "son of" / "daughter of" / "ward of" and the parent named (§13 (10)); null: none on file. */
  parent: z.object({ relation: z.enum(['son', 'daughter', 'ward']), name: z.string() }).nullable(),
  /** Bonafide: this year's class; Character: the class last studied. */
  classLabel: z.string().nullable(),
  yearLabel: z.string(),
  admittedOn: IsoDateSchema,
  /** Character: left on, or null = still studying ("till date"). */
  leftOn: IsoDateSchema.nullable(),
  purpose: z.string().nullable(),
  conduct: z.enum(CONDUCTS).nullable(),
  remark: z.string().nullable(),
});
export type CertificateContent = z.infer<typeof CertificateContentSchema>;

export const CertificateSchema = z.object({
  id: z.uuid(),
  type: z.enum(CERTIFICATE_TYPES),
  status: z.enum(CERTIFICATE_STATUSES),
  number: z.string().nullable(),
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string() }),
  yearLabel: z.string(),
  purpose: z.string().nullable(),
  conduct: z.enum(CONDUCTS).nullable(),
  remark: z.string().nullable(),
  requestedBy: z.string().nullable(),
  requestedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  declineReason: z.string().nullable(),
  cancelledBy: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  /** Set when issued: the path of the public verify page (`/verify/<code>`). */
  verifyPath: z.string().nullable(),
  /** Issued: the frozen copy; requested: as it would print now; null when it can't be made now. */
  content: CertificateContentSchema.nullable(),
  /** One certificate only (for printing): the school's letterhead. */
  school: z
    .object({
      name: z.string(),
      address: z.string().nullable(),
      phone: z.string().nullable(),
      affiliationNo: z.string().nullable(),
      udiseCode: z.string().nullable(),
    })
    .nullable(),
});
export type Certificate = z.infer<typeof CertificateSchema>;

export const CertificateListQuerySchema = z.object({
  status: z.enum(CERTIFICATE_STATUSES).optional(),
  type: z.enum(CERTIFICATE_TYPES).optional(),
  q: z.string().trim().max(60).optional(),
});
export const CertificateListSchema = z.object({
  data: z.array(CertificateSchema),
  counts: z.object({
    requested: z.number().int(),
    issued: z.number().int(),
    all: z.number().int(),
  }),
  canRequest: z.boolean(),
  canApprove: z.boolean(),
});
export type CertificateList = z.infer<typeof CertificateListSchema>;

export const CertificatePreviewQuerySchema = z.object({
  studentId: z.uuid(),
  type: z.enum(CERTIFICATE_TYPES),
});

export const CertificateCreateSchema = z
  .object({
    studentId: z.uuid({ error: 'Choose the student' }),
    type: z.enum(CERTIFICATE_TYPES),
    purpose: text(3, 120, 'what it is for').nullish(),
    conduct: z.enum(CONDUCTS, { error: 'Choose the conduct' }).nullish(),
    remark: text(1, 200, 'a remark').nullish(),
    /** The principal issues their own at once (§13 (8)). */
    issueNow: z.boolean().optional(),
  })
  .superRefine((b, c) => {
    if (b.type === 'bonafide' && !b.purpose)
      c.addIssue({ code: 'custom', path: ['purpose'], message: 'Enter what it is for' });
    if (b.type === 'character' && !b.conduct)
      c.addIssue({ code: 'custom', path: ['conduct'], message: 'Choose the conduct' });
  });
export type CertificateCreate = z.input<typeof CertificateCreateSchema>;

export const CertificateIdParamsSchema = z.object({ id: z.uuid() });
export const CertificateReasonSchema = z.object({ reason: text(3, 200, 'the reason') });
export type CertificateReason = z.input<typeof CertificateReasonSchema>;

export const CertificateVerifyParamsSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
});
/** The public verify page (§13 (4)): never the date of birth, parents or class. */
export const CertificateVerifySchema = z.object({
  school: z.string(),
  type: z.enum(CERTIFICATE_TYPES),
  number: z.string(),
  issuedOn: IsoDateSchema,
  status: z.enum(['valid', 'cancelled']),
  /** First name and the surname's initial ("Aarav M."). */
  student: z.string(),
});
export type CertificateVerify = z.infer<typeof CertificateVerifySchema>;

/** "Aarav Kumar Mishra" → "Aarav M." (first name, last name's initial). */
export const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts.at(-1)![0]!.toUpperCase()}.`;
};
