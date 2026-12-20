import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Library books: the physical library (docs/modules/library-books.md). */
export const LIBRARY_BOOKS_PERMISSIONS = {
  /** Search the catalogue and see copies (all staff). */
  catalogRead: 'library-books:catalog:read',
  /** Add and change books and copies, withdraw copies (librarian, principal). */
  catalogManage: 'library-books:catalog:manage',
  /** See who has which book, the overdue list (librarian, principal, office). */
  loanRead: 'library-books:loan:read',
  /** Issue, take back and renew books (librarian, principal). */
  loanManage: 'library-books:loan:manage',
  /** Loan rules: books at once and loan days per borrower type (principal). */
  settingsManage: 'library-books:settings:manage',
  /** Waive a late fine at return, with a reason (librarian, principal; §13 (2)). */
  fineWaive: 'library-books:fine:waive',
  /** Waive the charge for a lost or damaged copy (principal; §13 (3)). */
  chargeWaive: 'library-books:charge:waive',
  /** A parent's view of their child's books out (own-children, slice 5). */
  childRead: 'library-books:child:read',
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

/**
 * The same book's ISBN in both lengths: the barcode always has 13 digits, the catalogue may have
 * the 10 from an older title page. Only 978 numbers have a short form.
 */
export function isbnForms(isbn: string): string[] {
  if (isbn.length === 10) {
    const body = `978${isbn.slice(0, 9)}`;
    const sum = [...body].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
    return [isbn, `${body}${(10 - (sum % 10)) % 10}`];
  }
  if (!isbn.startsWith('978')) return [isbn];
  const body = isbn.slice(3, 12);
  const check = (11 - ([...body].reduce((a, c, i) => a + Number(c) * (10 - i), 0) % 11)) % 11;
  return [isbn, `${body}${check === 10 ? 'X' : check}`];
}

/** What a scanner or a person put in the desk's box: our copy's number, or the book's own ISBN. */
export function readBookCode(raw: string): { accessionNo: number } | { isbn: string } | null {
  const s = raw.replace(/[\s-]/g, '');
  if (/^\d{1,7}$/.test(s)) return Number(s) ? { accessionNo: Number(s) } : null;
  const isbn = normaliseIsbn(s);
  return isbn ? { isbn } : null;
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
  /** Who has it now (only for those who may see loans). */
  loan: z
    .object({ id: z.uuid(), borrower: z.string(), dueOn: IsoDateSchema, overdue: z.boolean() })
    .nullable(),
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
  /** A short-lived link to the cover picture. */
  coverUrl: z.string().nullable(),
  /** Copies not withdrawn or lost. */
  copies: z.number().int(),
  available: z.number().int(),
});
export type LibraryTitle = z.infer<typeof LibraryTitleSchema>;

/** What a public book catalogue knows about an ISBN, to fill in the Add a book form. */
export const LibraryBookInfoSchema = z.object({
  status: z.enum(['found', 'not_found', 'unavailable']),
  title: z.string().nullable(),
  authors: z.string().nullable(),
  publisher: z.string().nullable(),
  year: z.number().int().nullable(),
  /** The picture as base64; saved only when the librarian saves the book. */
  cover: z
    .object({
      fileName: z.string(),
      mime: z.enum(['image/jpeg', 'image/png']),
      file: z.string(),
    })
    .nullable(),
  /** The school already has this book: add copies to it instead. */
  existing: z.object({ id: z.uuid(), title: z.string() }).nullable(),
});
export type LibraryBookInfo = z.infer<typeof LibraryBookInfoSchema>;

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

// ---------- Slice 2: loan rules and the issue desk ----------

export const LIBRARY_BORROWER_KINDS = ['student', 'staff'] as const;
export type LibraryBorrowerKind = (typeof LIBRARY_BORROWER_KINDS)[number];

/** Loan rules per borrower type (§13 (1)); defaults until the school changes them. */
export const LibrarySettingsSchema = z.object({
  studentBooks: z.number().int().min(1, 'At least 1').max(10, 'Up to 10'),
  studentDays: z.number().int().min(1, 'At least 1 day').max(60, 'Up to 60 days'),
  staffBooks: z.number().int().min(1, 'At least 1').max(20, 'Up to 20'),
  staffDays: z.number().int().min(1, 'At least 1 day').max(120, 'Up to 120 days'),
  /** Times a loan can be renewed (0 = never). */
  maxRenewals: z.number().int().min(0).max(5, 'Up to 5'),
  /** Late fine per calendar day in paise; 0 = no fines (§13 (2)). */
  finePerDayPaise: z.number().int().min(0).max(100_000, 'Up to ₹1,000 a day'),
  /** Fine cap when the copy has no price (the price caps it otherwise); null = no cap. */
  fineCapPaise: z.number().int().min(1).max(10_000_000).nullable(),
  /** Charged for a lost / damaged copy with no price; null = the copy needs a price (§13 (3)). */
  lostAmountPaise: z.number().int().min(1).max(10_000_000).nullable(),
});
export type LibrarySettings = z.infer<typeof LibrarySettingsSchema>;
export const LIBRARY_DEFAULT_SETTINGS: LibrarySettings = {
  studentBooks: 2,
  studentDays: 14,
  staffBooks: 5,
  staffDays: 30,
  maxRenewals: 1,
  finePerDayPaise: 100,
  fineCapPaise: null,
  lostAmountPaise: null,
};
export const LibrarySettingsViewSchema = LibrarySettingsSchema.extend({ canManage: z.boolean() });

export const LibraryBorrowerRefSchema = z.object({
  kind: z.enum(LIBRARY_BORROWER_KINDS),
  id: z.uuid(),
});
export type LibraryBorrowerRef = z.infer<typeof LibraryBorrowerRefSchema>;

export const LibraryBorrowerCardSchema = LibraryBorrowerRefSchema.extend({
  name: z.string(),
  /** Class and section for a student; designation and employee code for staff. */
  detail: z.string().nullable(),
});
export type LibraryBorrowerCard = z.infer<typeof LibraryBorrowerCardSchema>;

export const LibraryBorrowerSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(60),
});
export const LibraryBorrowerSearchSchema = z.object({ data: z.array(LibraryBorrowerCardSchema) });

export const LibraryLoanSchema = z.object({
  id: z.uuid(),
  copy: z.object({ id: z.uuid(), accessionNo: z.number().int() }),
  book: z.object({ id: z.uuid(), title: z.string(), authors: z.string().nullable() }),
  borrower: LibraryBorrowerCardSchema,
  issuedOn: IsoDateSchema,
  dueOn: IsoDateSchema,
  returnedOn: IsoDateSchema.nullable(),
  renewals: z.number().int(),
  /** Calendar days after the due date: up to today while out, up to the return date after. */
  daysLate: z.number().int(),
  canRenew: z.boolean(),
  /** How it ended: returned, lost, or returned damaged (null while out). */
  outcome: z.enum(['returned', 'lost', 'damaged']).nullable(),
  /** Late fine: so far while out (students only), as worked out at return after. */
  finePaise: z.number().int(),
  /** Waived at return, with the reason. */
  fineWaivedReason: z.string().nullable(),
  /** Put on the student's fee ledger. */
  fineCharged: z.boolean(),
  /** Charge for a lost / damaged copy. */
  chargePaise: z.number().int(),
  chargeWaivedReason: z.string().nullable(),
  chargeCharged: z.boolean(),
});
export type LibraryLoan = z.infer<typeof LibraryLoanSchema>;

export const LibraryBorrowerSchema = LibraryBorrowerCardSchema.extend({
  active: z.boolean(),
  /** Books at once and loan days for this borrower type. */
  limit: z.number().int(),
  days: z.number().int(),
  loans: z.array(LibraryLoanSchema),
  /** Why a new book can't be issued now (limit reached, an overdue book, left), or null. */
  blocked: z.string().nullable(),
});
export type LibraryBorrower = z.infer<typeof LibraryBorrowerSchema>;

export const LibraryIssueSchema = z.object({
  borrower: LibraryBorrowerRefSchema,
  accessionNo: z.number().int().min(1).max(ACCESSION_MAX),
});
export type LibraryIssue = z.infer<typeof LibraryIssueSchema>;

export const LIBRARY_LOAN_VIEWS = ['out', 'overdue', 'returned'] as const;
export const LibraryLoansQuerySchema = z.object({
  view: z.enum(LIBRARY_LOAN_VIEWS).default('out'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export const LibraryLoansSchema = z.object({
  data: z.array(LibraryLoanSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  counts: z.object({ out: z.number().int(), overdue: z.number().int() }),
});
export type LibraryLoans = z.infer<typeof LibraryLoansSchema>;

/** A copy found by its accession number at the desk, with its open loan. */
export const LibraryCopyLookupSchema = z.object({
  copy: LibraryCopySchema,
  book: z.object({ id: z.uuid(), title: z.string(), authors: z.string().nullable() }),
  loan: LibraryLoanSchema.nullable(),
});
export type LibraryCopyLookup = z.infer<typeof LibraryCopyLookupSchema>;

/** Every copy in stock of the book with this ISBN (a scan of its own barcode). */
export const LibraryIsbnLookupSchema = z.object({ data: z.array(LibraryCopyLookupSchema) });

/** Barcode labels to stick on copies: the accession number, so a scan types it. */
export const LIBRARY_LABELS_MAX = 500;
const LabelNo = z.coerce.number().int().min(1).max(ACCESSION_MAX).optional();
export const LibraryLabelsQuerySchema = z.object({
  from: LabelNo,
  to: LabelNo,
  titleId: z.uuid().optional(),
  /** Only books without an ISBN, which have no barcode of their own. */
  noIsbn: z.enum(['1']).optional(),
});
export const LibraryLabelsSchema = z.object({
  data: z.array(z.object({ accessionNo: z.number().int(), title: z.string() })),
  /** More copies match than fit in one go. */
  more: z.boolean(),
});

// ---------- Slices 3–4: fines, lost and damaged copies ----------

const Reason = z
  .string()
  .transform(squash)
  .pipe(z.string().min(3, 'At least 3 characters').max(200, 'Up to 200 characters'));

export const LibraryReturnSchema = z.object({
  /** Waive the late fine, with a reason (library-books:fine:waive). */
  waiveFine: Reason.nullable().optional(),
});
export type LibraryReturn = z.input<typeof LibraryReturnSchema>;

export const LibraryLostSchema = z.object({
  /** lost: the book won't come back; damaged: it came back unusable. */
  kind: z.enum(['lost', 'damaged']),
  /** Waive the charge, with a reason (library-books:charge:waive, principal). */
  waiveCharge: Reason.nullable().optional(),
});
export type LibraryLost = z.input<typeof LibraryLostSchema>;

// ---------- Slice 5: parent card ----------

export const ChildBookSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  accessionNo: z.number().int(),
  issuedOn: IsoDateSchema,
  dueOn: IsoDateSchema,
  returnedOn: IsoDateSchema.nullable(),
  outcome: z.enum(['returned', 'lost', 'damaged']).nullable(),
  daysLate: z.number().int(),
  /** Fine so far while out; the fine charged (0 when waived) once back. */
  finePaise: z.number().int(),
});
export type ChildBook = z.infer<typeof ChildBookSchema>;

export const ChildBooksSchema = z.object({
  /** Out now, earliest due first. */
  out: z.array(ChildBookSchema),
  /** Back in the last 60 days, newest first (up to 5). */
  recent: z.array(ChildBookSchema),
  /** Per-day fine for a late book (0 = no fines). */
  finePerDayPaise: z.number().int(),
});
export type ChildBooks = z.infer<typeof ChildBooksSchema>;
