import { z } from 'zod';
import { IsoDateSchema } from './settings.js';
import { GENDERS, IndianMobileSchema, opt, personName, todayIst } from './students.js';

export const STAFF_PERMISSIONS = {
  staffRead: 'staff:staff:read',
  staffManage: 'staff:staff:manage',
  /** Create/disable logins and choose their roles — sensitive. */
  accessManage: 'staff:access:manage',
} as const;

/** Suggestions only; designation is free text. */
export const DESIGNATIONS = [
  'Principal',
  'Vice Principal',
  'Headmaster',
  'PGT',
  'TGT',
  'PRT',
  'NTT',
  'Teacher',
  'Accountant',
  'Office Assistant',
  'Clerk',
  'Librarian',
  'Lab Assistant',
  'Counsellor',
  'Nurse',
  'Driver',
  'Peon',
  'Security',
] as const;

export const STAFF_STATUSES = ['active', 'left'] as const;

export const EmployeeCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[A-Za-z0-9/-]+$/, 'Letters, digits, / and - only')
  .transform((v) => v.toUpperCase());

const fields = {
  firstName: personName,
  middleName: opt(personName),
  lastName: opt(personName),
  gender: z.enum(GENDERS, { error: 'Choose a gender' }),
  dob: opt(
    z.iso.date({ error: 'Enter a date' }).refine((d) => d <= todayIst(), 'Date is in the future'),
  ),
  phone: opt(IndianMobileSchema),
  email: opt(z.email('Enter a valid email').transform((v) => v.toLowerCase())),
  designation: z.string().trim().min(2, 'Enter a designation').max(60),
  department: opt(z.string().trim().max(60)),
  qualification: opt(z.string().trim().max(120)),
  address: opt(z.string().trim().max(300)),
};

export const StaffCreateSchema = z.object({
  ...fields,
  /** Blank → next number. */
  employeeCode: opt(EmployeeCodeSchema),
  joinedOn: z.iso.date({ error: 'Enter the joining date' }).optional(),
});
export type StaffCreate = z.input<typeof StaffCreateSchema>;

export const StaffPatchSchema = z
  .object({
    ...fields,
    employeeCode: EmployeeCodeSchema,
    joinedOn: IsoDateSchema,
    status: z.enum(STAFF_STATUSES),
  })
  .partial();
export type StaffPatch = z.input<typeof StaffPatchSchema>;

export const StaffListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  designation: z.string().trim().max(60).optional(),
  status: z.enum([...STAFF_STATUSES, 'all']).default('active'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type StaffListQuery = Partial<z.output<typeof StaffListQuerySchema>>;

const ClassTeacherOf = z.object({ sectionId: z.uuid(), label: z.string(), yearLabel: z.string() });
const Teaches = z.object({
  sectionId: z.uuid(),
  subjectId: z.uuid(),
  /** "Class 8-A" */
  sectionLabel: z.string(),
  subjectName: z.string(),
  subjectCode: z.string(),
  yearLabel: z.string(),
});
export type TeachingAssignment = z.infer<typeof Teaches>;

export const StaffListItemSchema = z.object({
  id: z.uuid(),
  employeeCode: z.string(),
  name: z.string(),
  designation: z.string(),
  department: z.string().nullable(),
  phone: z.string().nullable(),
  status: z.enum(STAFF_STATUSES),
  hasLogin: z.boolean(),
  classTeacherOf: z.array(ClassTeacherOf),
  teaches: z.array(Teaches),
});
export type StaffListItem = z.infer<typeof StaffListItemSchema>;

export const StaffListSchema = z.object({
  data: z.array(StaffListItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  designations: z.array(z.string()),
});

export const LoginSchema = z.object({
  email: z.string().nullable(),
  status: z.enum(['active', 'disabled']),
  lastLoginAt: z.string().nullable(),
  mustChangePassword: z.boolean(),
  /** Their authenticator app is set up (ADR-027). */
  twoStep: z.boolean(),
  roles: z.array(z.object({ key: z.string(), name: z.string() })),
});

export const StaffDetailSchema = z.object({
  id: z.uuid(),
  employeeCode: z.string(),
  firstName: z.string(),
  middleName: z.string().nullable(),
  lastName: z.string().nullable(),
  name: z.string(),
  gender: z.enum(GENDERS),
  dob: IsoDateSchema.nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  designation: z.string(),
  department: z.string().nullable(),
  qualification: z.string().nullable(),
  address: z.string().nullable(),
  joinedOn: IsoDateSchema,
  status: z.enum(STAFF_STATUSES),
  login: LoginSchema.nullable(),
  classTeacherOf: z.array(ClassTeacherOf),
  teaches: z.array(Teaches),
});
export type StaffDetail = z.infer<typeof StaffDetailSchema>;

/* ------------------------------------------------------------ app access */

export const AccessGrantSchema = z.object({
  email: z.email('Enter the email they will sign in with').transform((v) => v.toLowerCase()),
  roles: z.array(z.string().min(1)).min(1, 'Choose at least one role').max(5),
});
export type AccessGrant = z.input<typeof AccessGrantSchema>;

export const AccessRolesSchema = z.object({
  roles: z.array(z.string().min(1)).min(1, 'Choose at least one role').max(5),
});

/** The temporary password is returned exactly once and never stored in plain text. */
export const AccessIssuedSchema = z.object({
  temporaryPassword: z.string(),
  staff: StaffDetailSchema,
});

export const AssignableRolesSchema = z.object({
  data: z.array(
    z.object({ key: z.string(), name: z.string(), description: z.string().nullable() }),
  ),
});

/* ---------------------------------------------------------- class teacher */

export const ClassTeacherPutSchema = z.object({
  /** Sections (current year) this person is class teacher of. Replaces the current list. */
  sectionIds: z.array(z.uuid()).max(10),
});
export type ClassTeacherPut = z.input<typeof ClassTeacherPutSchema>;

/* -------------------------------------------------------- subject teacher */

export const TeachingPutSchema = z.object({
  /** Section + subject pairs (current year) this person teaches. Replaces the current list. */
  assignments: z
    .array(z.object({ sectionId: z.uuid(), subjectId: z.uuid() }))
    .max(40, 'Up to 40 subject–section pairs'),
});
export type TeachingPut = z.input<typeof TeachingPutSchema>;
