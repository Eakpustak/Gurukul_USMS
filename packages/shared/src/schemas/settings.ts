import { z } from 'zod';

/** Calendar date `YYYY-MM-DD` (no time, no zone — DATABASE.md §1). */
export const IsoDateSchema = z.iso.date();

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

export const BOARDS = ['cbse', 'icse', 'state', 'other'] as const;
export type Board = (typeof BOARDS)[number];
export const BOARD_LABEL: Record<Board, string> = {
  cbse: 'CBSE',
  icse: 'CISCE (ICSE / ISC)',
  state: 'State board',
  other: 'Other',
};

export const SchoolProfileSchema = z.object({
  name: z.string(),
  address: z.string().nullable(),
  affiliationNo: z.string().nullable(),
  udiseCode: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  website: z.string().nullable(),
  board: z.enum(BOARDS).nullable(),
  boardName: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type SchoolProfile = z.infer<typeof SchoolProfileSchema>;

/** The school's logo: a short-lived link, or null when none is uploaded. */
export const SchoolLogoSchema = z.object({ url: z.string().nullable() });

export const SchoolProfilePatchSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter the school name').max(120),
    address: optionalText(300),
    affiliationNo: optionalText(40),
    udiseCode: z
      .string()
      .trim()
      .regex(/^(\d{11})?$/, 'UDISE+ code is 11 digits')
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    phone: z
      .string()
      .trim()
      .regex(/^(\+?[0-9 -]{7,20})?$/, 'Enter a valid phone number')
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    email: z
      .union([z.literal(''), z.email('Enter a valid email')])
      .transform((v) => (v === '' ? null : v.toLowerCase()))
      .nullable()
      .optional(),
    website: z
      .union([z.literal(''), z.url({ protocol: /^https?$/, error: 'Enter a full https:// link' })])
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    board: z.enum(BOARDS).nullable().optional(),
    /** e.g. "BSE Odisha" — mostly for state boards. */
    boardName: optionalText(80),
  })
  .partial();
export type SchoolProfilePatch = z.input<typeof SchoolProfilePatchSchema>;

export const AcademicYearSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  isCurrent: z.boolean(),
});
export type AcademicYear = z.infer<typeof AcademicYearSchema>;
export const AcademicYearListSchema = z.object({ data: z.array(AcademicYearSchema) });

const yearFields = {
  label: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, 'Use the form 2026-27'),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
};
const datesInOrder = (v: { startDate?: string; endDate?: string }) =>
  !v.startDate || !v.endDate || v.endDate > v.startDate;
const DATES_MSG = { message: 'The year must end after it starts', path: ['endDate'] };

export const AcademicYearCreateSchema = z
  .object({ ...yearFields, makeCurrent: z.boolean().default(false) })
  .refine(datesInOrder, DATES_MSG);
export type AcademicYearCreate = z.input<typeof AcademicYearCreateSchema>;

export const AcademicYearPatchSchema = z
  .object(yearFields)
  .partial()
  .refine(datesInOrder, DATES_MSG);
export type AcademicYearPatch = z.input<typeof AcademicYearPatchSchema>;

/**
 * Default label/dates for the Indian academic year (April → March) containing `on`.
 * `2026-11-22` → `2026-27`, 2026-04-01 … 2027-03-31.
 */
export function defaultAcademicYear(on: Date = new Date()) {
  const y = on.getUTCMonth() >= 3 ? on.getUTCFullYear() : on.getUTCFullYear() - 1;
  return {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: `${y}-04-01`,
    endDate: `${y + 1}-03-31`,
  };
}
