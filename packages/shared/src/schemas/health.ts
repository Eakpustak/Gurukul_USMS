import { z } from 'zod';

/** Health (docs/modules/health.md). */
export const HEALTH_PERMISSIONS = {
  /** See a child's whole health profile; every view is audited (school nurse, principal). */
  profileRead: 'health:profile:read',
  /** Change a child's health profile (school nurse, principal). */
  profileManage: 'health:profile:manage',
  /** See health alerts and emergency steps (nurse, principal, office; teachers own class). */
  alertRead: 'health:alert:read',
  /** See and decide parents' suggested changes (school nurse, principal). */
  suggestionReview: 'health:suggestion:review',
  /** Parents: see their child's health card, without the nurse's notes (own children). */
  childRead: 'health:child:read',
  /** Parents: suggest changes to their child's health record (own children). */
  suggestionCreate: 'health:suggestion:create',
} as const;

export const HEALTH_FLAGS = {
  /** Parents see their children's health card and suggest changes (slice 2). */
  parentView: 'health.parent_view',
} as const;

/** One line of text (spaces tidied), blank → null. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .transform((x) => x.replace(/\s+/g, ' '))
    .pipe(z.string().max(max, `Up to ${max} characters`))
    .transform((x) => x || null)
    .nullable()
    .optional();

/** Several lines (line breaks kept, extra blank lines dropped), blank → null. */
const block = (max: number) =>
  z
    .string()
    .trim()
    .transform((x) =>
      x
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n'),
    )
    .pipe(z.string().max(max, `Up to ${max} characters`))
    .transform((x) => x || null)
    .nullable()
    .optional();

/** Phone of the family doctor or clinic: digits, spaces, +, - only. */
const doctorPhone = z
  .string()
  .trim()
  .pipe(z.string().regex(/^$|^\+?[0-9][0-9 -]{5,18}[0-9]$/, 'Enter a phone number'))
  .transform((x) => x.replace(/\s+/g, ' ') || null)
  .nullable()
  .optional();

/** What the nurse saves (health.md §3). Every field may be left blank. */
export const HealthProfileInputSchema = z.object({
  /** Shown to teachers and the office, e.g. "Severe peanut allergy — EpiPen in bag". */
  alert: line(140),
  /** What to do in an emergency; shown to teachers and the office. */
  emergency: block(500),
  allergies: block(500),
  conditions: block(500),
  medicines: block(500),
  diet: block(300),
  doctorName: line(100),
  doctorPhone,
  /** The nurse's own notes; never shown to teachers, office or parents. */
  notes: block(1000),
});
export type HealthProfileInput = z.input<typeof HealthProfileInputSchema>;

export const HEALTH_PROFILE_FIELDS = [
  'alert',
  'emergency',
  'allergies',
  'conditions',
  'medicines',
  'diet',
  'doctorName',
  'doctorPhone',
  'notes',
] as const;
export type HealthProfileField = (typeof HEALTH_PROFILE_FIELDS)[number];

export const HealthProfileSchema = z.object({
  alert: z.string().nullable(),
  emergency: z.string().nullable(),
  allergies: z.string().nullable(),
  conditions: z.string().nullable(),
  medicines: z.string().nullable(),
  diet: z.string().nullable(),
  doctorName: z.string().nullable(),
  doctorPhone: z.string().nullable(),
  notes: z.string().nullable(),
});
export type HealthProfile = z.infer<typeof HealthProfileSchema>;

export const HealthStudentSchema = z.object({
  student: z.object({
    id: z.uuid(),
    name: z.string(),
    classLabel: z.string().nullable(),
  }),
  /** `full` for the nurse and principal; `alert` for the office and teachers. */
  level: z.enum(['full', 'alert']),
  alert: z.string().nullable(),
  emergency: z.string().nullable(),
  /** The whole profile (full level only); null when there is none yet. */
  profile: HealthProfileSchema.nullable(),
  updatedAt: z.iso.datetime({ offset: true }).nullable(),
  updatedBy: z.string().nullable(),
  canEdit: z.boolean(),
  /** A parent's suggestion waiting for review (full level only). */
  pendingSuggestionId: z.uuid().nullable(),
});
export type HealthStudent = z.infer<typeof HealthStudentSchema>;

export const HealthAlertsQuerySchema = z.object({ sectionId: z.uuid().optional() });

export const HealthAlertsSchema = z.object({
  /** Sections of the current year the viewer may pick (a teacher's own only). */
  sections: z.array(z.object({ id: z.uuid(), label: z.string() })),
  sectionId: z.uuid().nullable(),
  /** The section's children, those with an alert first, then by roll no. */
  students: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      rollNo: z.number().int().nullable(),
      alert: z.string().nullable(),
      emergency: z.string().nullable(),
    }),
  ),
});
export type HealthAlerts = z.infer<typeof HealthAlertsSchema>;

/** Fields parents see and may suggest changes to: everything but the nurse's notes. */
export const HEALTH_PARENT_FIELDS = [
  'alert',
  'emergency',
  'allergies',
  'conditions',
  'medicines',
  'diet',
  'doctorName',
  'doctorPhone',
] as const satisfies readonly HealthProfileField[];
export type HealthParentField = (typeof HEALTH_PARENT_FIELDS)[number];

export const HEALTH_FIELD_LABEL: Record<HealthProfileField, string> = {
  alert: 'Alert line',
  emergency: 'In an emergency',
  allergies: 'Allergies',
  conditions: 'Conditions',
  medicines: 'Regular medicines',
  diet: 'Food / diet',
  doctorName: 'Family doctor',
  doctorPhone: 'Doctor’s phone',
  notes: 'Nurse’s notes',
};

export const HealthParentProfileSchema = HealthProfileSchema.omit({ notes: true });
export type HealthParentProfile = z.infer<typeof HealthParentProfileSchema>;

/** The parent's version of the fields and a note for the nurse. */
export const HealthSuggestionCreateSchema = HealthProfileInputSchema.omit({ notes: true }).extend({
  note: z
    .string()
    .trim()
    .max(300, 'Up to 300 characters')
    .transform((x) => x.replace(/\s+/g, ' ') || null)
    .nullable()
    .optional(),
});
export type HealthSuggestionCreate = z.input<typeof HealthSuggestionCreateSchema>;

export const HEALTH_SUGGESTION_STATUSES = ['pending', 'accepted', 'declined', 'withdrawn'] as const;
export type HealthSuggestionStatus = (typeof HEALTH_SUGGESTION_STATUSES)[number];

const ParentFieldSchema = z.enum(HEALTH_PARENT_FIELDS);

/** The parent's view of their latest suggestion. */
export const HealthChildSuggestionSchema = z.object({
  id: z.uuid(),
  status: z.enum(HEALTH_SUGGESTION_STATUSES),
  fields: z.array(ParentFieldSchema),
  askedAt: z.iso.datetime({ offset: true }),
  decidedAt: z.iso.datetime({ offset: true }).nullable(),
  declineReason: z.string().nullable(),
  /** The signed-in parent sent it (and may withdraw it while pending). */
  mine: z.boolean(),
});

export const HealthChildSchema = z.object({
  student: z.object({ id: z.uuid(), firstName: z.string() }),
  /** Null when the school has no health details yet. */
  profile: HealthParentProfileSchema.nullable(),
  suggestion: HealthChildSuggestionSchema.nullable(),
});
export type HealthChild = z.infer<typeof HealthChildSchema>;

const SuggestionRowSchema = z.object({
  id: z.uuid(),
  student: z.object({ id: z.uuid(), name: z.string(), classLabel: z.string().nullable() }),
  fields: z.array(ParentFieldSchema),
  status: z.enum(HEALTH_SUGGESTION_STATUSES),
  askedBy: z.string().nullable(),
  askedAt: z.iso.datetime({ offset: true }),
  decidedBy: z.string().nullable(),
  decidedAt: z.iso.datetime({ offset: true }).nullable(),
  declineReason: z.string().nullable(),
});
export type HealthSuggestionRow = z.infer<typeof SuggestionRowSchema>;

export const HealthSuggestionListSchema = z.object({
  pending: z.array(SuggestionRowSchema),
  /** Decided in the last 30 days, newest first. */
  decided: z.array(SuggestionRowSchema),
});
export type HealthSuggestionList = z.infer<typeof HealthSuggestionListSchema>;

export const HealthSuggestionDetailSchema = SuggestionRowSchema.extend({
  note: z.string().nullable(),
  changes: z.array(
    z.object({
      field: ParentFieldSchema,
      now: z.string().nullable(),
      suggested: z.string().nullable(),
    }),
  ),
  canAccept: z.boolean(),
});
export type HealthSuggestionDetail = z.infer<typeof HealthSuggestionDetailSchema>;

export const HealthDeclineSchema = z.object({
  reason: z
    .string()
    .trim()
    .transform((x) => x.replace(/\s+/g, ' '))
    .pipe(z.string().min(3, 'At least 3 characters').max(200, 'Up to 200 characters')),
});
