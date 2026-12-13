import { z } from 'zod';
import { IsoDateSchema } from './settings.js';
import { IndianMobileSchema, PhotoUploadSchema } from './students.js';

/** Visitors (docs/modules/visitors.md). */
export const VISITORS_PERMISSIONS = {
  /** See the visitor register (principal, office, gate security). */
  read: 'visitors:visit:read',
  /** Check visitors in and out and correct their details (principal, office, gate security). */
  record: 'visitors:visit:record',
  /** See who may collect a child (principal, office, gate security). */
  pickupRead: 'visitors:pickup:read',
  /** Add and remove people on a child's pickup list (principal, office). */
  pickupManage: 'visitors:pickup:manage',
} as const;

export const VISIT_PURPOSES = [
  'meeting',
  'parent',
  'admission',
  'delivery',
  'official',
  'work',
  'other',
] as const;
export type VisitPurpose = (typeof VISIT_PURPOSES)[number];
export const VISIT_PURPOSE_LABEL: Record<VisitPurpose, string> = {
  meeting: 'Meeting',
  parent: 'Parent visit',
  admission: 'Admission enquiry',
  delivery: 'Delivery',
  official: 'Official / inspection',
  work: 'Repair or work',
  other: 'Other',
};

/** ID shown at the gate. Only its last 4 characters are ever kept (visitors.md §13 (2)). */
export const VISITOR_ID_TYPES = [
  'aadhaar',
  'driving_licence',
  'voter_id',
  'pan',
  'passport',
  'staff_card',
  'other',
] as const;
export type VisitorIdType = (typeof VISITOR_ID_TYPES)[number];
export const VISITOR_ID_TYPE_LABEL: Record<VisitorIdType, string> = {
  aadhaar: 'Aadhaar',
  driving_licence: 'Driving licence',
  voter_id: 'Voter ID',
  pan: 'PAN',
  passport: 'Passport',
  staff_card: 'Company / office ID',
  other: 'Other',
};

const text = (min: number, max: number, what: string) =>
  z
    .string()
    .trim()
    .transform((x) => x.replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(min, min === 1 ? `Enter ${what}` : `At least ${min} characters`)
        .max(max, `Up to ${max} characters`),
    );
const optionalNote = z
  .string()
  .trim()
  .max(200, 'Up to 200 characters')
  .transform((x) => x.replace(/\s+/g, ' ') || null)
  .nullable()
  .optional();

/** Exactly the last 4 letters or digits of the ID; never the whole number. */
export const IdLast4Schema = z
  .string()
  .trim()
  .transform((x) => x.replace(/\s+/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9]{4}$/, 'Enter only the last 4 letters or digits'));

const visitFields = {
  name: text(2, 80, 'the name'),
  phone: IndianMobileSchema,
  purpose: z.enum(VISIT_PURPOSES),
  purposeNote: optionalNote,
  toMeet: text(2, 80, 'whom they meet'),
  people: z.number().int().min(1, 'At least 1').max(50, 'Up to 50'),
  idType: z.enum(VISITOR_ID_TYPES).nullable().optional(),
  idLast4: IdLast4Schema.nullable().optional(),
};
const idBoth = (v: { idType?: string | null; idLast4?: string | null }, ctx: z.RefinementCtx) => {
  if (v.idType && !v.idLast4)
    ctx.addIssue({ code: 'custom', path: ['idLast4'], message: 'Enter the last 4 of the ID' });
  if (!v.idType && v.idLast4)
    ctx.addIssue({ code: 'custom', path: ['idType'], message: 'Choose the ID shown' });
};

export const VisitCreateSchema = z
  .object({ ...visitFields, photo: PhotoUploadSchema.nullable().optional() })
  .superRefine(idBoth);
export type VisitCreate = z.input<typeof VisitCreateSchema>;

export const VisitPatchSchema = z.object(visitFields).partial().superRefine(idBoth);
export type VisitPatch = z.input<typeof VisitPatchSchema>;

export const VisitSchema = z.object({
  id: z.uuid(),
  date: IsoDateSchema,
  number: z.number().int(),
  name: z.string(),
  phone: z.string(),
  purpose: z.enum(VISIT_PURPOSES),
  purposeNote: z.string().nullable(),
  toMeet: z.string(),
  people: z.number().int(),
  idType: z.enum(VISITOR_ID_TYPES).nullable(),
  idLast4: z.string().nullable(),
  photoUrl: z.string().nullable(),
  inAt: z.iso.datetime({ offset: true }),
  outAt: z.iso.datetime({ offset: true }).nullable(),
  recordedBy: z.string().nullable(),
});
export type Visit = z.infer<typeof VisitSchema>;

export const VisitsQuerySchema = z.object({
  date: IsoDateSchema.optional(),
  q: z.string().trim().max(80).optional(),
});

export const VisitsListSchema = z.object({
  date: IsoDateSchema,
  /** Visitors (people) still inside on that day, and those who have left. */
  inside: z.number().int(),
  left: z.number().int(),
  visits: z.array(VisitSchema),
});
export type VisitsList = z.infer<typeof VisitsListSchema>;

// ---------- Pickup lists (slice 2) ----------

export const PickupPersonCreateSchema = z
  .object({
    studentId: z.uuid(),
    name: text(2, 80, 'the name'),
    relation: text(2, 40, 'how they are related'),
    phone: IndianMobileSchema,
    idType: z.enum(VISITOR_ID_TYPES).nullable().optional(),
    idLast4: IdLast4Schema.nullable().optional(),
    note: optionalNote,
    photo: PhotoUploadSchema.nullable().optional(),
  })
  .superRefine(idBoth);
export type PickupPersonCreate = z.input<typeof PickupPersonCreateSchema>;

export const PickupRemoveSchema = z.object({ reason: text(3, 200, 'a reason') });

export const PickupPersonSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  relation: z.string(),
  phone: z.string(),
  idType: z.enum(VISITOR_ID_TYPES).nullable(),
  idLast4: z.string().nullable(),
  note: z.string().nullable(),
  photoUrl: z.string().nullable(),
  addedBy: z.string().nullable(),
  addedAt: z.iso.datetime({ offset: true }),
  removedAt: z.iso.datetime({ offset: true }).nullable(),
  removedBy: z.string().nullable(),
  removeReason: z.string().nullable(),
});
export type PickupPerson = z.infer<typeof PickupPersonSchema>;

export const PickupStudentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  classLabel: z.string().nullable(),
  photoUrl: z.string().nullable(),
});
export type PickupStudent = z.infer<typeof PickupStudentSchema>;

export const PickupListSchema = z.object({
  student: PickupStudentSchema,
  /** On the list automatically (from the student record), primary first. */
  guardians: z.array(
    z.object({ name: z.string(), relation: z.string(), phone: z.string(), isPrimary: z.boolean() }),
  ),
  /** Added by the office, newest first. */
  people: z.array(PickupPersonSchema),
  /** Removed from the list, latest first. */
  removed: z.array(PickupPersonSchema),
  canManage: z.boolean(),
});
export type PickupList = z.infer<typeof PickupListSchema>;

export const PickupStudentsQuerySchema = z.object({ q: z.string().trim().min(2).max(60) });
export const PickupStudentsSchema = z.object({ students: z.array(PickupStudentSchema) });
