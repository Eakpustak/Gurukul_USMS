import { z } from 'zod';

/** Service book (Phase 8, docs/modules/service-book.md; rules decided 2026-12-18 in §13). */
export const SERVICE_BOOK_PERMISSIONS = {
  read: 'service-book:book:read',
  write: 'service-book:entry:write',
  disciplinary: 'service-book:disciplinary:write',
  own: 'service-book:book:own',
} as const;

/** Entries written by hand; joining, leaving and increments come from staff and payroll. */
export const SERVICE_ENTRY_KINDS = [
  'post',
  'qualification',
  'training',
  'award',
  'disciplinary',
  'other',
] as const;
export type ServiceEntryKind = (typeof SERVICE_ENTRY_KINDS)[number];
export const SERVICE_ENTRY_LABEL: Record<ServiceEntryKind | 'joined' | 'left' | 'salary', string> =
  {
    joined: 'Joined',
    post: 'Post / promotion',
    salary: 'Salary',
    qualification: 'Qualification',
    training: 'Training',
    award: 'Award',
    disciplinary: 'Disciplinary',
    other: 'Other',
    left: 'Relieved',
  };

const Date10 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const ServiceEntryInputSchema = z.object({
  kind: z.enum(SERVICE_ENTRY_KINDS),
  onDate: Date10,
  title: z.string().trim().min(2, 'At least 2 characters').max(120),
  details: z.string().trim().max(1000).nullable().optional(),
  /** Order or letter number. */
  orderRef: z.string().trim().max(60).nullable().optional(),
});
export type ServiceEntryInput = z.input<typeof ServiceEntryInputSchema>;

export const ServiceEntryStrikeSchema = z.object({
  reason: z.string().trim().min(3, 'Say why').max(300),
});

/** One line of the book: written (`id` set) or from the staff record / payroll (`id` null). */
export const ServiceLineSchema = z.object({
  id: z.uuid().nullable(),
  kind: z.enum([...SERVICE_ENTRY_KINDS, 'joined', 'left', 'salary']),
  onDate: z.string(),
  title: z.string(),
  details: z.string().nullable(),
  orderRef: z.string().nullable(),
  source: z.enum(['entry', 'staff', 'payroll']),
  writtenBy: z.string().nullable(),
  writtenAt: z.string().nullable(),
  struck: z.object({ by: z.string().nullable(), at: z.string(), reason: z.string() }).nullable(),
});
export type ServiceLine = z.infer<typeof ServiceLineSchema>;

export const ServiceBookSchema = z.object({
  staff: z.object({
    id: z.uuid(),
    name: z.string(),
    designation: z.string(),
    employeeCode: z.string(),
    active: z.boolean(),
    joinedOn: z.string(),
    leftOn: z.string().nullable(),
    qualification: z.string().nullable(),
  }),
  lines: z.array(ServiceLineSchema),
  canWrite: z.boolean(),
  canWriteDisciplinary: z.boolean(),
});
export type ServiceBook = z.infer<typeof ServiceBookSchema>;

export const ServiceBookStaffSchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      designation: z.string(),
      employeeCode: z.string(),
      active: z.boolean(),
      entries: z.number().int(),
    }),
  ),
});
