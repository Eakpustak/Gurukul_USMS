import { z } from 'zod';
import { GuardianPatchSchema, StudentPatchSchema } from './students.js';

/**
 * Correction requests (FEATURES "Student profile correction requests"; SPEC §12.2): people who
 * can't edit a record directly (teachers now, parents later) ask for a change; an authorised
 * reviewer approves or rejects it. Nothing changes until approval.
 */

export const CORRECTION_STUDENT_FIELDS = [
  'firstName',
  'middleName',
  'lastName',
  'gender',
  'dob',
  'bloodGroup',
  'category',
  'aadhaarLast4',
  'apaarId',
  'udisePen',
  'address',
  'previousSchool',
] as const;
export type CorrectionStudentField = (typeof CORRECTION_STUDENT_FIELDS)[number];

export const CORRECTION_GUARDIAN_FIELDS = ['name', 'phone', 'email'] as const;
export type CorrectionGuardianField = (typeof CORRECTION_GUARDIAN_FIELDS)[number];

export const CORRECTION_FIELD_LABEL: Record<
  CorrectionStudentField | CorrectionGuardianField,
  string
> = {
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  gender: 'Gender',
  dob: 'Date of birth',
  bloodGroup: 'Blood group',
  category: 'Category',
  aadhaarLast4: 'Aadhaar (last 4)',
  apaarId: 'APAAR ID',
  udisePen: 'UDISE PEN',
  address: 'Address',
  previousSchool: 'Previous school',
  name: 'Name',
  phone: 'Mobile',
  email: 'Email',
};

export const CORRECTION_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];
export const CORRECTION_STATUS_LABEL: Record<CorrectionStatus, string> = {
  pending: 'Waiting for review',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

/** Blank → null (clear an optional field). */
const value = z
  .string()
  .trim()
  .max(300)
  .nullable()
  .transform((v) => (v === '' ? null : v));

export const CorrectionChangeInputSchema = z.discriminatedUnion('target', [
  z.object({ target: z.literal('student'), field: z.enum(CORRECTION_STUDENT_FIELDS), to: value }),
  z.object({
    target: z.literal('guardian'),
    guardianId: z.uuid(),
    field: z.enum(CORRECTION_GUARDIAN_FIELDS),
    to: value,
  }),
]);
export type CorrectionChangeInput = z.input<typeof CorrectionChangeInputSchema>;

export const CorrectionCreateSchema = z.object({
  changes: z
    .array(CorrectionChangeInputSchema)
    .min(1, 'Add at least one change')
    .max(10, 'Up to 10 changes in one request'),
  reason: z.string().trim().min(5, 'Say why, e.g. "Birth certificate shows 12 Mar 2014"').max(300),
  /** The guardian who asked (phone call, letter, at the desk). Null = noticed by school staff. */
  requestedByGuardianId: z.uuid().nullable().default(null),
  /** One of the student's documents, as proof (e.g. birth certificate). */
  evidenceDocumentId: z.uuid().nullable().default(null),
});
export type CorrectionCreate = z.input<typeof CorrectionCreateSchema>;

export const CorrectionDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().max(300).default(''),
  })
  .refine((d) => d.decision === 'approve' || d.note.length >= 3, {
    message: 'Tell them why it was rejected',
    path: ['note'],
  });
export type CorrectionDecision = z.input<typeof CorrectionDecisionSchema>;

export const CorrectionListQuerySchema = z.object({
  status: z.enum([...CORRECTION_STATUSES, 'all']).default('pending'),
  studentId: z.uuid().optional(),
});
export type CorrectionListQuery = z.input<typeof CorrectionListQuerySchema>;

const person = z.object({ id: z.uuid(), name: z.string() });

export const CorrectionSchema = z.object({
  id: z.uuid(),
  status: z.enum(CORRECTION_STATUSES),
  student: z.object({
    id: z.uuid(),
    name: z.string(),
    admissionNo: z.string(),
    placement: z.string().nullable(),
  }),
  changes: z.array(
    z.object({
      target: z.enum(['student', 'guardian']),
      guardianId: z.uuid().nullable(),
      /** "Student" or the guardian's name and relation. */
      whose: z.string(),
      field: z.string(),
      label: z.string(),
      from: z.string().nullable(),
      to: z.string().nullable(),
      /** The value now; differs from `from` when someone changed it after the request. */
      current: z.string().nullable(),
    }),
  ),
  reason: z.string(),
  requestedBy: person.nullable(),
  onBehalfOf: z.object({ id: z.uuid(), name: z.string(), relation: z.string() }).nullable(),
  evidence: z.object({ id: z.uuid(), title: z.string(), url: z.string() }).nullable(),
  decidedBy: person.nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
  /** Whether the caller may withdraw / decide it. */
  canWithdraw: z.boolean(),
  canDecide: z.boolean(),
});
export type Correction = z.infer<typeof CorrectionSchema>;

export const CorrectionListSchema = z.object({
  data: z.array(CorrectionSchema),
  pendingCount: z.number().int(),
});
export type CorrectionList = z.infer<typeof CorrectionListSchema>;

/** Validates a requested value with the same rules as a direct edit. Returns the error, or null. */
export function correctionValueProblem(
  change: z.output<typeof CorrectionChangeInputSchema>,
): string | null {
  const schema = change.target === 'student' ? StudentPatchSchema : GuardianPatchSchema;
  const r = schema.safeParse({ [change.field]: change.to ?? '' });
  return r.success ? null : (r.error.issues[0]?.message ?? 'Not a valid value');
}
