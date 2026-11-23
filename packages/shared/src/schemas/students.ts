import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

export const STUDENTS_PERMISSIONS = {
  studentRead: 'students:student:read',
  studentManage: 'students:student:manage',
  correctionCreate: 'students:correction:create',
  correctionReview: 'students:correction:review',
  /** Turn the parent app on or off for a guardian (office). */
  guardianAccess: 'students:guardian:access',
  /** Parents: see the children linked to them. */
  childRead: 'students:child:read',
} as const;

export const GENDERS = ['male', 'female', 'other'] as const;
export const GENDER_LABEL: Record<(typeof GENDERS)[number], string> = {
  male: 'Male',
  female: 'Female',
  other: 'Other',
};
export const STUDENT_STATUSES = ['active', 'left', 'graduated'] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];
export const STUDENT_STATUS_LABEL: Record<StudentStatus, string> = {
  active: 'Active',
  left: 'Left',
  graduated: 'Graduated',
};
export const CATEGORIES = ['general', 'obc', 'sc', 'st', 'ews'] as const;
export const CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = {
  general: 'General',
  obc: 'OBC',
  sc: 'SC',
  st: 'ST',
  ews: 'EWS',
};
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export const RELATIONS = ['father', 'mother', 'guardian', 'grandparent', 'other'] as const;
export type Relation = (typeof RELATIONS)[number];
export const RELATION_LABEL: Record<Relation, string> = {
  father: 'Father',
  mother: 'Mother',
  guardian: 'Guardian',
  grandparent: 'Grandparent',
  other: 'Other',
};

/* ------------------------------------------------------------ primitives */

/** Optional text field: "" (an empty form input) means "not set" → null. Keeps the field's own messages. */
export const opt = <T extends z.ZodType>(schema: T) =>
  z
    .string()
    .transform((v) => (v.trim() === '' ? null : v))
    .pipe(schema.nullable() as unknown as z.ZodType<z.output<T> | null, string | null>)
    .nullable()
    .optional();

export const personName = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(60)
  .regex(/^[\p{L}\p{M} .'-]+$/u, 'Letters, spaces, dots and dashes only');

/** Indian mobile → 10 digits. Accepts spaces, dashes and a +91 / 0 prefix. */
export const IndianMobileSchema = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number'));

/** Today in IST as YYYY-MM-DD (calendar facts are IST, DATABASE.md §1). */
export const todayIst = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

export const AdmissionNoSchema = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[A-Za-z0-9/-]+$/, 'Letters, digits, / and - only')
  .transform((v) => v.toUpperCase());

/* --------------------------------------------------------------- student */

const studentFields = {
  firstName: personName,
  middleName: opt(personName),
  lastName: opt(personName),
  gender: z.enum(GENDERS, { error: 'Choose a gender' }),
  dob: z.iso
    .date({ error: 'Enter the date of birth' })
    .refine((d) => d <= todayIst(), 'Date of birth is in the future'),
  bloodGroup: opt(z.enum(BLOOD_GROUPS)),
  category: opt(z.enum(CATEGORIES)),
  aadhaarLast4: opt(
    z
      .string()
      .trim()
      .refine((v) => !/^\d{12}$/.test(v.replace(/\s/g, '')), {
        message: "Don't enter the full Aadhaar — only its last 4 digits",
      })
      .pipe(z.string().regex(/^\d{4}$/, 'Last 4 digits only')),
  ),
  apaarId: opt(
    z
      .string()
      .trim()
      .regex(/^\d{12}$/, 'APAAR ID is 12 digits'),
  ),
  udisePen: opt(
    z
      .string()
      .trim()
      .regex(/^\d{11}$/, 'PEN is 11 digits'),
  ),
  address: opt(z.string().trim().max(300)),
  previousSchool: opt(z.string().trim().max(120)),
};

export const StudentPatchSchema = z
  .object({
    ...studentFields,
    admissionNo: AdmissionNoSchema,
    admittedOn: IsoDateSchema,
    status: z.enum(STUDENT_STATUSES),
  })
  .partial();
export type StudentPatch = z.input<typeof StudentPatchSchema>;

/* -------------------------------------------------------------- guardian */

const guardianFields = {
  name: personName,
  phone: IndianMobileSchema,
  email: opt(z.email('Enter a valid email').transform((v) => v.toLowerCase())),
  occupation: opt(z.string().trim().max(60)),
};

/** Link an existing guardian (sibling) or create a new one. */
export const GuardianLinkSchema = z.union([
  z.object({
    guardianId: z.uuid(),
    relation: z.enum(RELATIONS),
    isPrimary: z.boolean().default(false),
  }),
  z.object({
    ...guardianFields,
    relation: z.enum(RELATIONS),
    isPrimary: z.boolean().default(false),
  }),
]);
export type GuardianLink = z.input<typeof GuardianLinkSchema>;

export const GuardianPatchSchema = z.object(guardianFields).partial();
export type GuardianPatch = z.input<typeof GuardianPatchSchema>;

/* -------------------------------------------------------------- admission */

export const AdmissionSchema = z
  .object({
    /** Blank → next number (digits only). */
    admissionNo: opt(AdmissionNoSchema),
    admittedOn: z.iso.date({ error: 'Enter the admission date' }).optional(),
    student: z.object(studentFields),
    guardians: z
      .array(GuardianLinkSchema)
      .min(1, 'Add at least one parent or guardian')
      .max(4, 'Up to 4 guardians'),
    enrollment: z.object({
      sectionId: z.uuid({ error: 'Choose a class and section' }),
      rollNo: z.number().int().min(1).max(999).nullable().optional(),
    }),
  })
  .refine((v) => v.guardians.filter((g) => g.isPrimary).length <= 1, {
    message: 'Only one primary contact',
    path: ['guardians'],
  });
export type Admission = z.input<typeof AdmissionSchema>;
/** Validated, normalised admission (upper-case admission no., 10-digit phones…). */
export type AdmissionData = z.output<typeof AdmissionSchema>;

export const EnrollmentPutSchema = z.object({
  sectionId: z.uuid(),
  rollNo: z.number().int().min(1).max(999).nullable().optional(),
});
export type EnrollmentPut = z.input<typeof EnrollmentPutSchema>;

/* ---------------------------------------------------------------- outputs */

const Placement = z.object({
  enrollmentId: z.uuid(),
  yearId: z.uuid(),
  yearLabel: z.string(),
  classId: z.uuid(),
  classLabel: z.string(),
  sectionId: z.uuid(),
  sectionName: z.string(),
  rollNo: z.number().int().nullable(),
  status: z.string(),
});
export type Placement = z.infer<typeof Placement>;

export const StudentListItemSchema = z.object({
  id: z.uuid(),
  admissionNo: z.string(),
  name: z.string(),
  gender: z.enum(GENDERS),
  status: z.enum(STUDENT_STATUSES),
  placement: Placement.nullable(),
  primaryGuardian: z.object({ name: z.string(), phone: z.string() }).nullable(),
  /** Short-lived signed link, or null. */
  photoUrl: z.string().nullable(),
});
export type StudentListItem = z.infer<typeof StudentListItemSchema>;

export const StudentListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  status: z.enum([...STUDENT_STATUSES, 'all']).default('active'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
/** What clients send (numbers, not strings). */
export type StudentListQuery = Partial<z.output<typeof StudentListQuerySchema>>;

export const StudentListSchema = z.object({
  data: z.array(StudentListItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /** Year the placements are for (current year), null if none is set. */
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  /** What the caller may see: everyone, or only their own class(es) (teachers). */
  scope: z.object({
    kind: z.enum(['all', 'own-class']),
    sections: z.array(z.object({ id: z.uuid(), label: z.string() })),
  }),
});
export type StudentList = z.infer<typeof StudentListSchema>;

export const GuardianSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  occupation: z.string().nullable(),
  relation: z.enum(RELATIONS),
  isPrimary: z.boolean(),
  /** Parent app login: none yet, on, or switched off. */
  appAccess: z.enum(['none', 'on', 'off']),
  /** Other students this guardian is linked to (siblings). */
  siblings: z.array(z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string() })),
});
export type Guardian = z.infer<typeof GuardianSchema>;

export const StudentDetailSchema = z.object({
  id: z.uuid(),
  admissionNo: z.string(),
  firstName: z.string(),
  middleName: z.string().nullable(),
  lastName: z.string().nullable(),
  name: z.string(),
  gender: z.enum(GENDERS),
  dob: IsoDateSchema,
  bloodGroup: z.enum(BLOOD_GROUPS).nullable(),
  category: z.enum(CATEGORIES).nullable(),
  aadhaarLast4: z.string().nullable(),
  apaarId: z.string().nullable(),
  udisePen: z.string().nullable(),
  address: z.string().nullable(),
  previousSchool: z.string().nullable(),
  status: z.enum(STUDENT_STATUSES),
  admittedOn: IsoDateSchema,
  guardians: z.array(GuardianSchema),
  placements: z.array(Placement),
  photoUrl: z.string().nullable(),
  /** Only for people who can manage students (office); null for read-only roles. */
  documents: z.array(z.lazy(() => StudentDocumentSchema)).nullable(),
});
export type StudentDetail = z.infer<typeof StudentDetailSchema>;

export const GuardianLookupSchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      phone: z.string(),
      students: z.array(z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string() })),
    }),
  ),
});

export const NextAdmissionNoSchema = z.object({ admissionNo: z.string() });

export const fullName = (s: {
  firstName: string;
  middleName?: string | null;
  lastName?: string | null;
}) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

/* -------------------------------------------------------------- promotion */

export const PROMOTION_ACTIONS = ['promote', 'detain', 'leave', 'graduate'] as const;
export type PromotionAction = (typeof PROMOTION_ACTIONS)[number];
export const PROMOTION_ACTION_LABEL: Record<PromotionAction, string> = {
  promote: 'Promote',
  detain: 'Repeat class',
  leave: 'Left school',
  graduate: 'Graduated',
};

export const PromotionPreviewQuerySchema = z.object({
  sectionId: z.uuid(),
  toYearId: z.uuid(),
});

const TargetClass = z.object({
  classId: z.uuid(),
  label: z.string(),
  sortOrder: z.number().int(),
  sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

export const PromotionPreviewSchema = z.object({
  from: z.object({
    yearId: z.uuid(),
    yearLabel: z.string(),
    classId: z.uuid(),
    classLabel: z.string(),
    sectionName: z.string(),
  }),
  to: z.object({ yearId: z.uuid(), yearLabel: z.string() }),
  /** Every class in the target year, in ladder order. */
  targets: z.array(TargetClass),
  /** Where "Repeat class" goes: the same class in the target year, if it exists. */
  repeatClassId: z.uuid().nullable(),
  /** Where "Promote" goes by default; null at the top of the ladder or when a stream must be chosen. */
  nextClassId: z.uuid().nullable(),
  students: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      rollNo: z.number().int().nullable(),
      /** Already placed in the target year (e.g. promoted earlier): left alone. */
      alreadyIn: z.string().nullable(),
      suggestion: z.object({
        action: z.enum(PROMOTION_ACTIONS),
        sectionId: z.uuid().nullable(),
      }),
    }),
  ),
});
export type PromotionPreview = z.infer<typeof PromotionPreviewSchema>;

export const PromotionSchema = z.object({
  fromYearId: z.uuid(),
  toYearId: z.uuid(),
  items: z
    .array(
      z.object({
        studentId: z.uuid(),
        action: z.enum(PROMOTION_ACTIONS),
        /** Required for promote and repeat. */
        sectionId: z.uuid().nullable().optional(),
      }),
    )
    .min(1, 'Choose at least one student')
    .max(500),
  /** Give the newly placed students roll numbers in name order, after the section's last roll no. */
  renumber: z.boolean().default(false),
});
export type Promotion = z.input<typeof PromotionSchema>;

export const PromotionResultSchema = z.object({
  promoted: z.number().int(),
  detained: z.number().int(),
  left: z.number().int(),
  graduated: z.number().int(),
});

/* --------------------------------------------------- photo and documents */

/** No "Aadhaar copy": a scan would put the full Aadhaar number on file (SECURITY.md). */
export const DOCUMENT_TYPES = [
  'birth_certificate',
  'transfer_certificate',
  'previous_marksheet',
  'caste_certificate',
  'income_certificate',
  'medical',
  'migration_certificate',
  'other',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const DOCUMENT_TYPE_LABEL: Record<DocumentType, string> = {
  birth_certificate: 'Birth certificate',
  transfer_certificate: 'Transfer certificate (TC)',
  previous_marksheet: 'Previous marksheet / report card',
  caste_certificate: 'Caste certificate',
  income_certificate: 'Income certificate',
  medical: 'Medical record',
  migration_certificate: 'Migration certificate',
  other: 'Other',
};

const base64Of = (maxBytes: number, label: string) =>
  z.base64().max(Math.ceil((maxBytes * 4) / 3) + 4, `The file is larger than ${label}`);

export const PhotoUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  /** Image as base64. The web app resizes to 600 px and re-encodes (drops camera metadata). */
  file: base64Of(2 * 1024 * 1024, '2 MB'),
});
export type PhotoUpload = z.input<typeof PhotoUploadSchema>;

export const DocumentUploadSchema = z.object({
  type: z.enum(DOCUMENT_TYPES),
  title: opt(z.string().trim().max(80)),
  fileName: z.string().trim().min(1).max(200),
  file: base64Of(5 * 1024 * 1024, '5 MB'),
});
export type DocumentUpload = z.input<typeof DocumentUploadSchema>;

export const StudentDocumentSchema = z.object({
  id: z.uuid(),
  type: z.enum(DOCUMENT_TYPES),
  title: z.string().nullable(),
  fileName: z.string(),
  mime: z.string(),
  size: z.number().int(),
  uploadedAt: z.string(),
  /** Open in the browser (5-minute link). */
  url: z.string(),
  /** Download (5-minute link). */
  downloadUrl: z.string(),
});
export type StudentDocument = z.infer<typeof StudentDocumentSchema>;

/* --------------------------------------------------------------- ID cards */

export const IdCardsQuerySchema = z.object({ sectionId: z.uuid() });
export const IdCardsSchema = z.object({
  school: z.object({
    name: z.string(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  year: z.object({ label: z.string(), validTill: IsoDateSchema }),
  placement: z.string(),
  cards: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      rollNo: z.number().int().nullable(),
      dob: IsoDateSchema,
      bloodGroup: z.string().nullable(),
      guardianName: z.string().nullable(),
      guardianPhone: z.string().nullable(),
      address: z.string().nullable(),
      photoUrl: z.string().nullable(),
    }),
  ),
});
export type IdCards = z.infer<typeof IdCardsSchema>;

/* ------------------------------------------------------------ parent app */

export const GuardianAccessSchema = z.object({
  guardianId: z.uuid(),
  appAccess: z.enum(['none', 'on', 'off']),
  /** Shown once, only when the school allows email + password for parents. */
  temporaryPassword: z.string().nullable(),
  /** Sign-in id for email methods (the guardian's email), else null. */
  email: z.string().nullable(),
});
export type GuardianAccess = z.infer<typeof GuardianAccessSchema>;

/** A parent's own children (linked through their guardian record). */
export const MyChildrenSchema = z.object({
  guardianName: z.string().nullable(),
  data: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      firstName: z.string(),
      admissionNo: z.string(),
      relation: z.enum(RELATIONS),
      classLabel: z.string().nullable(),
      sectionName: z.string().nullable(),
      sectionId: z.uuid().nullable(),
      rollNo: z.number().int().nullable(),
      photoUrl: z.string().nullable(),
    }),
  ),
});
export type MyChildren = z.infer<typeof MyChildrenSchema>;
