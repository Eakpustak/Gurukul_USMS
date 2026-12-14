import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Library books: the physical library (docs/modules/library-books.md). */
export const LIBRARY_BOOKS_PERMISSIONS = {
  /** Search the catalogue and see copies (all staff). */
  catalogRead: 'library-books:catalog:read',
  /** Add and change books and copies, withdraw copies (librarian, principal). */
  catalogManage: 'library-books:catalog:manage',
} as const;

export const LIBRARY_COPY_STATUSES = ['available', 'issued', 'lost', 'withdrawn'] as const;
export type LibraryCopyStatus = (typeof LIBRARY_COPY_STATUSES)[number];
export const LIBRARY_COPY_STATUS_LABEL: Record<LibraryCopyStatus, string> = {
  available: 'On the shelf',
  issued: 'Issued',
  lost: 'Lost',
  withdrawn: 'Withdrawn',
};

export const LIBRARY_COPY_SOURCES = ['purchase', 'donation', 'other'] as const;
export type LibraryCopySource = (typeof LIBRARY_COPY_SOURCES)[number];
export const LIBRARY_COPY_SOURCE_LABEL: Record<LibraryCopySource, string> = {
  purchase: 'Bought',
  donation: 'Donated',
  other: 'Other',
};

/** Accession numbers are plain positive numbers, unique in the school (§13 (5)). */
export const ACCESSION_MAX = 9_999_999;
/** Most copies added at once. */
export const LIBRARY_MAX_COPIES_AT_ONCE = 50;

const squash = (v: string) => v.trim().replace(/\s+/g, ' ');
const opt = (max: number) =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().max(max, `Up to ${max} characters`))
    .transform((v) => v || null)
    .nullable()
    .optional();

/** ISBN-10 or ISBN-13 with a correct check digit; spaces and hyphens dropped, X upper-cased. */
export function normaliseIsbn(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((a, c, i) => a + (c === 'X' ? 10 : Number(c)) * (10 - i), 0);
    return sum % 11 === 0 ? s : null;
  }
  if (/^\d{13}$/.test(s)) {
    const sum = [...s].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? s : null;
  }
  return null;
}

const Isbn = z
  .string()
  .trim()
  .transform((v, c) => {
    if (!v) return null;
    const n = normaliseIsbn(v);
    if (!n) c.addIssue({ code: 'custom', message: 'Not a valid ISBN (check the digits)' });
    return n;
  })
  .nullable()
  .optional();

const thisYear = () => new Date().getFullYear();

export const LibraryTitleInputSchema = z.object({
  title: z
    .string()
    .transform(squash)
    .pipe(z.string().min(1, 'Enter the title').max(200, 'Up to 200 characters')),
  authors: opt(200),
  publisher: opt(120),
  edition: opt(40),
  year: z
    .number()
    .int()
    .min(1800, 'Year looks wrong')
    .refine((y) => y <= thisYear() + 1, 'Year looks wrong')
    .nullable()
    .optional(),
  isbn: Isbn,
  language: opt(40),
  /** Free text, e.g. Science, Hindi stories. */
  subject: opt(60),
  /** Call number / class number, e.g. 823.914 SHA. */
  callNumber: opt(30),
  notes: opt(500),
});
export type LibraryTitleInput = z.input<typeof LibraryTitleInputSchema>;

const Price = z
  .number()
  .int('In paise')
  .min(0)
  .max(100_000_00, 'Up to ₹1,00,000')
  .nullable()
  .optional();

export const LibraryCopiesInputSchema = z.object({
  count: z
    .number()
    .int()
    .min(1)
    .max(LIBRARY_MAX_COPIES_AT_ONCE, `Up to ${LIBRARY_MAX_COPIES_AT_ONCE} at once`),
  /** First accession number; the next free one when left out. The rest follow on. */
  firstAccessionNo: z.number().int().min(1).max(ACCESSION_MAX).nullable().optional(),
  shelf: opt(40),
  /** Price of one copy in paise (charged if lost, §13 (3)). */
  pricePaise: Price,
  acquiredOn: IsoDateSchema.nullable().optional(),
  source: z.enum(LIBRARY_COPY_SOURCES).default('purchase'),
  /** Shop or donor. */
  sourceName: opt(120),
  /** Bill or receipt number. */
  billNo: opt(40),
});
export type LibraryCopiesInput = z.input<typeof LibraryCopiesInputSchema>;

export const LibraryTitleCreateSchema = LibraryTitleInputSchema.extend({
  copies: LibraryCopiesInputSchema,
});
export type LibraryTitleCreate = z.input<typeof LibraryTitleCreateSchema>;

export const LibraryCopyUpdateSchema = z.object({
  shelf: opt(40),
  pricePaise: Price,
  acquiredOn: IsoDateSchema.nullable().optional(),
  source: z.enum(LIBRARY_COPY_SOURCES),
  sourceName: opt(120),
  billNo: opt(40),
});
export type LibraryCopyUpdate = z.input<typeof LibraryCopyUpdateSchema>;

export const LibraryReasonSchema = z.object({
  reason: z
    .string()
    .transform(squash)
    .pipe(z.string().min(3, 'At least 3 characters').max(200, 'Up to 200 characters')),
});

export const LibraryCopySchema = z.object({
  id: z.uuid(),
  titleId: z.uuid(),
  accessionNo: z.number().int(),
  shelf: z.string().nullable(),
  pricePaise: z.number().int().nullable(),
  acquiredOn: IsoDateSchema.nullable(),
  source: z.enum(LIBRARY_COPY_SOURCES),
  sourceName: z.string().nullable(),
  billNo: z.string().nullable(),
  status: z.enum(LIBRARY_COPY_STATUSES),
  withdrawnOn: IsoDateSchema.nullable(),
  withdrawnReason: z.string().nullable(),
});
export type LibraryCopy = z.infer<typeof LibraryCopySchema>;

export const LibraryTitleSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  authors: z.string().nullable(),
  publisher: z.string().nullable(),
  edition: z.string().nullable(),
  year: z.number().int().nullable(),
  isbn: z.string().nullable(),
  language: z.string().nullable(),
  subject: z.string().nullable(),
  callNumber: z.string().nullable(),
  notes: z.string().nullable(),
  /** Copies not withdrawn or lost. */
  copies: z.number().int(),
  available: z.number().int(),
});
export type LibraryTitle = z.infer<typeof LibraryTitleSchema>;

export const LibraryTitleDetailSchema = LibraryTitleSchema.extend({
  copyList: z.array(LibraryCopySchema),
  canManage: z.boolean(),
});
export type LibraryTitleDetail = z.infer<typeof LibraryTitleDetailSchema>;

export const LibraryTitlesQuerySchema = z.object({
  /** Title, author, ISBN, subject, or an accession number. */
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const LibraryTitlesSchema = z.object({
  data: z.array(LibraryTitleSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /** Whole library: copies in stock and on the shelf, and the next free accession number. */
  totals: z.object({
    titles: z.number().int(),
    copies: z.number().int(),
    available: z.number().int(),
  }),
  nextAccessionNo: z.number().int(),
  canManage: z.boolean(),
});
export type LibraryTitles = z.infer<typeof LibraryTitlesSchema>;
