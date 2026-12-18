import { z } from 'zod';

export const DATA_TOOLS_PERMISSIONS = {
  importCreate: 'data-tools:import:create',
  importCommit: 'data-tools:import:commit',
  jobRead: 'data-tools:job:read',
} as const;

/** Limits for synchronous imports (spec §2.3). Bigger files will move to a background job. */
export const IMPORT_LIMITS = { maxBytes: 2 * 1024 * 1024, maxRows: 2000 } as const;

/* ------------------------------------------------------- student template */

export const STUDENT_TEMPLATE_VERSION = 'students-v1';

export interface TemplateColumn {
  key: string;
  header: string;
  required: boolean;
  /** Shown in the template's "Read me" sheet and the import screen. */
  help: string;
  /** Other header spellings we recognise (compared after normalising). */
  aliases?: string[];
  /** Keep as text in Excel (IDs, mobiles: no leading-zero loss, no 9.8E+09). */
  text?: boolean;
  /** Drop-down choices in the Excel template. */
  options?: string[];
}

export const STUDENT_COLUMNS: readonly TemplateColumn[] = [
  {
    key: 'admission_no',
    text: true,
    header: 'Admission No',
    required: true,
    help: 'Unique. Students are matched by this, never by name.',
    aliases: ['adm no', 'admission number', 'adm number', 'sr no', 'scholar no'],
  },
  {
    key: 'first_name',
    header: 'First Name',
    required: true,
    help: '',
    aliases: ['name', 'student name'],
  },
  { key: 'middle_name', header: 'Middle Name', required: false, help: '' },
  { key: 'last_name', header: 'Last Name', required: false, help: '', aliases: ['surname'] },
  {
    key: 'gender',
    options: ['Male', 'Female', 'Other'],
    header: 'Gender',
    required: true,
    help: 'Male / Female / Other (M / F also work).',
    aliases: ['sex'],
  },
  {
    key: 'dob',
    header: 'Date of Birth',
    required: true,
    help: 'DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD (always day first).',
    aliases: ['dob', 'birth date', 'date of birth dd mm yyyy'],
  },
  {
    key: 'class',
    text: true,
    header: 'Class',
    required: true,
    help: 'Exactly as on the Classes page, e.g. 8, Class 8, LKG.',
    aliases: ['grade', 'std', 'standard'],
  },
  {
    key: 'stream',
    options: ['Science', 'Commerce', 'Arts'],
    header: 'Stream',
    required: false,
    help: 'Science / Commerce / Arts, only for streamed classes.',
  },
  {
    key: 'section',
    text: true,
    header: 'Section',
    required: true,
    help: 'e.g. A',
    aliases: ['sec', 'division', 'div'],
  },
  {
    key: 'roll_no',
    text: true,
    header: 'Roll No',
    required: false,
    help: 'Whole number, unique in the section.',
    aliases: ['roll', 'roll number'],
  },
  {
    key: 'admitted_on',
    header: 'Admitted On',
    required: false,
    help: 'Admission date. Blank = today.',
    aliases: ['admission date', 'date of admission', 'doa'],
  },
  {
    key: 'blood_group',
    options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
    header: 'Blood Group',
    required: false,
    help: 'A+, B-, O+ …',
  },
  {
    key: 'category',
    options: ['General', 'OBC', 'SC', 'ST', 'EWS'],
    header: 'Category',
    required: false,
    help: 'General / OBC / SC / ST / EWS',
    aliases: ['caste category', 'social category'],
  },
  {
    key: 'aadhaar_last4',
    text: true,
    header: 'Aadhaar Last 4',
    required: false,
    help: 'Only the LAST 4 digits. Full Aadhaar numbers are rejected.',
    aliases: ['aadhaar', 'aadhar', 'aadhar last 4', 'uid'],
  },
  {
    key: 'apaar_id',
    text: true,
    header: 'APAAR ID',
    required: false,
    help: '12 digits.',
    aliases: ['apaar'],
  },
  {
    key: 'udise_pen',
    text: true,
    header: 'UDISE PEN',
    required: false,
    help: '11 digits.',
    aliases: ['pen', 'udise pen', 'udise plus pen'],
  },
  { key: 'address', header: 'Address', required: false, help: '' },
  {
    key: 'previous_school',
    header: 'Previous School',
    required: false,
    help: '',
    aliases: ['last school'],
  },
  {
    key: 'guardian_name',
    header: 'Guardian Name',
    required: true,
    help: 'Primary contact. Same name + mobile as another row links them as siblings.',
    aliases: ['father name', 'parent name', 'fathers name', 'guardian 1 name'],
  },
  {
    key: 'guardian_relation',
    options: ['Father', 'Mother', 'Guardian', 'Grandparent', 'Other'],
    header: 'Guardian Relation',
    required: true,
    help: 'Father / Mother / Guardian / Grandparent / Other',
    aliases: ['relation', 'guardian 1 relation'],
  },
  {
    key: 'guardian_phone',
    text: true,
    header: 'Guardian Mobile',
    required: true,
    help: '10-digit mobile.',
    aliases: [
      'mobile',
      'phone',
      'contact',
      'father mobile',
      'parent mobile',
      'guardian phone',
      'mobile no',
      'contact no',
    ],
  },
  {
    key: 'guardian_email',
    header: 'Guardian Email',
    required: false,
    help: '',
    aliases: ['email'],
  },
  {
    key: 'guardian2_name',
    header: 'Guardian 2 Name',
    required: false,
    help: 'Optional second parent.',
    aliases: ['mother name', 'mothers name'],
  },
  {
    key: 'guardian2_relation',
    options: ['Father', 'Mother', 'Guardian', 'Grandparent', 'Other'],
    header: 'Guardian 2 Relation',
    required: false,
    help: 'Blank = Mother.',
  },
  {
    key: 'guardian2_phone',
    text: true,
    header: 'Guardian 2 Mobile',
    required: false,
    help: '',
    aliases: ['mother mobile'],
  },
  { key: 'guardian2_email', header: 'Guardian 2 Email', required: false, help: '' },
];

/** "Admission No." → "admissionno": compare headers without case, spaces or punctuation. */
export const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Maps file headers to template keys. Unknown headers are reported, not fatal. */
export function mapHeaders(
  headers: string[],
  columns: readonly TemplateColumn[] = STUDENT_COLUMNS,
) {
  const lookup = new Map<string, string>();
  for (const c of columns) {
    for (const name of [c.key, c.header, ...(c.aliases ?? [])])
      lookup.set(normaliseHeader(name), c.key);
  }
  const mapping: Record<number, string> = {};
  const used = new Set<string>();
  const unknown: string[] = [];
  headers.forEach((h, i) => {
    const key = lookup.get(normaliseHeader(h));
    if (key && !used.has(key)) {
      mapping[i] = key;
      used.add(key);
    } else if (h.trim()) unknown.push(h.trim());
  });
  const missing = columns.filter((c) => c.required && !used.has(c.key)).map((c) => c.header);
  return { mapping, unknown, missing };
}

/* ---------------------------------------------------------- staff template */

export const STAFF_TEMPLATE_VERSION = 'staff-v1';

export const STAFF_COLUMNS: readonly TemplateColumn[] = [
  {
    key: 'employee_code',
    header: 'Employee Code',
    required: true,
    text: true,
    help: 'Unique. Staff are matched by this, never by name.',
    aliases: ['emp code', 'employee id', 'emp id', 'staff code', 'staff id'],
  },
  {
    key: 'first_name',
    header: 'First Name',
    required: true,
    help: '',
    aliases: ['name', 'staff name'],
  },
  { key: 'middle_name', header: 'Middle Name', required: false, help: '' },
  { key: 'last_name', header: 'Last Name', required: false, help: '', aliases: ['surname'] },
  {
    key: 'gender',
    header: 'Gender',
    required: true,
    options: ['Male', 'Female', 'Other'],
    help: 'Male / Female / Other (M / F also work).',
    aliases: ['sex'],
  },
  {
    key: 'designation',
    header: 'Designation',
    required: true,
    help: 'e.g. TGT, PRT, Accountant, Driver.',
    aliases: ['post', 'role', 'position'],
  },
  {
    key: 'department',
    header: 'Department',
    required: false,
    help: 'Or main subject, e.g. Mathematics.',
    aliases: ['subject', 'dept'],
  },
  {
    key: 'phone',
    header: 'Mobile',
    required: false,
    text: true,
    help: '10-digit mobile.',
    aliases: ['phone', 'mobile no', 'contact', 'contact no'],
  },
  { key: 'email', header: 'Email', required: false, help: 'Needed later for a login.' },
  {
    key: 'dob',
    header: 'Date of Birth',
    required: false,
    help: 'DD-MM-YYYY.',
    aliases: ['dob', 'birth date'],
  },
  {
    key: 'joined_on',
    header: 'Joined On',
    required: false,
    help: 'DD-MM-YYYY. Blank = today.',
    aliases: ['date of joining', 'doj', 'joining date'],
  },
  { key: 'qualification', header: 'Qualification', required: false, help: 'e.g. M.Sc., B.Ed.' },
  { key: 'address', header: 'Address', required: false, help: '' },
];

/** Fees: each student's balance when the school starts using the app (fees slice 16). */
export const FEE_OPENING_COLUMNS: readonly TemplateColumn[] = [
  {
    key: 'admission_no',
    text: true,
    header: 'Admission No',
    required: true,
    help: "The student's admission no. in this academic year. Matched by this, never by name.",
    aliases: ['adm no', 'admission number', 'adm number', 'sr no', 'scholar no'],
  },
  {
    key: 'amount',
    header: 'Amount',
    required: true,
    help: 'Rupees, e.g. 4500 or 4500.50. What the student still owes from before; a minus sign (-1200) means money paid ahead (credit).',
    aliases: ['balance', 'amount rs', 'amount (rs)', 'due', 'opening balance'],
  },
  {
    key: 'note',
    header: 'Note',
    required: false,
    help: 'Optional, e.g. "Register page 14". Up to 200 characters.',
    aliases: ['remarks', 'remark'],
  },
];

/** Library book register, one row per copy (library-books slice 5). */
export const LIBRARY_BOOK_COLUMNS: readonly TemplateColumn[] = [
  {
    key: 'accession_no',
    text: true,
    header: 'Accession No',
    required: false,
    help: 'The number written in the book, from your old register. Leave blank to give the next free number.',
    aliases: ['acc no', 'accession number', 'acc. no.', 'accn no', 'book no'],
  },
  {
    key: 'title',
    header: 'Title',
    required: true,
    help: 'Book title. Rows with the same ISBN, or the same title and author, become copies of one book.',
    aliases: ['book title', 'name of book', 'book name'],
  },
  {
    key: 'authors',
    header: 'Author',
    required: false,
    help: 'One or more, e.g. "R. K. Narayan".',
    aliases: ['authors', 'writer'],
  },
  {
    key: 'publisher',
    header: 'Publisher',
    required: false,
    help: 'Optional.',
    aliases: ['publication'],
  },
  {
    key: 'year',
    header: 'Year',
    required: false,
    help: 'Year published, e.g. 2019.',
    aliases: ['year of publication', 'pub year'],
  },
  {
    key: 'isbn',
    text: true,
    header: 'ISBN',
    required: false,
    help: '10 or 13 digits; checked.',
    aliases: ['isbn no', 'isbn number'],
  },
  {
    key: 'subject',
    header: 'Subject',
    required: false,
    help: 'e.g. Science, Hindi stories.',
    aliases: ['category'],
  },
  {
    key: 'call_number',
    header: 'Call No',
    required: false,
    help: 'Class number on the spine, e.g. 823.914 NAR.',
    aliases: ['call number', 'class no'],
  },
  {
    key: 'shelf',
    header: 'Shelf',
    required: false,
    help: 'Where the copy sits, e.g. Rack 3.',
    aliases: ['rack', 'almirah'],
  },
  {
    key: 'price',
    header: 'Price',
    required: false,
    help: 'Rupees, e.g. 250 or 199.50. Charged if the copy is lost.',
    aliases: ['price rs', 'price (rs)', 'cost', 'rate'],
  },
];

export const IMPORT_ENTITIES = [
  'students',
  'staff',
  'fee_opening_balances',
  'library_books',
] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];
export const IMPORT_ENTITY_LABEL: Record<ImportEntity, string> = {
  students: 'Students',
  staff: 'Staff',
  fee_opening_balances: 'Opening balances',
  library_books: 'Library books',
};
export const IMPORT_COLUMNS: Record<ImportEntity, readonly TemplateColumn[]> = {
  students: STUDENT_COLUMNS,
  staff: STAFF_COLUMNS,
  fee_opening_balances: FEE_OPENING_COLUMNS,
  library_books: LIBRARY_BOOK_COLUMNS,
};

/* --------------------------------------------------------------- contracts */

export const ON_DUPLICATE = ['skip', 'reject'] as const;

export const ImportCreateSchema = z.object({
  entity: z.enum(IMPORT_ENTITIES),
  fileName: z.string().trim().min(1).max(200),
  /** The file, base64-encoded. */
  file: z
    .base64()
    .max(Math.ceil((IMPORT_LIMITS.maxBytes * 4) / 3) + 4, 'The file is larger than 2 MB'),
  onDuplicate: z.enum(ON_DUPLICATE).default('skip'),
});
export type ImportCreate = z.input<typeof ImportCreateSchema>;

export const ImportIssueSchema = z.object({
  /** Spreadsheet row number (header is row 1). */
  row: z.number().int(),
  /** Template column header, or null for whole-row problems. */
  column: z.string().nullable(),
  code: z.string(),
  message: z.string(),
});
export type ImportIssue = z.infer<typeof ImportIssueSchema>;

export const ImportRowOutcomeSchema = z.object({
  row: z.number().int(),
  status: z.enum(['create', 'skip', 'error']),
  admissionNo: z.string().nullable(),
  name: z.string().nullable(),
  placement: z.string().nullable(),
  issues: z.array(ImportIssueSchema),
});
export type ImportRowOutcome = z.infer<typeof ImportRowOutcomeSchema>;

export const IMPORT_STATUSES = [
  'validated',
  'committing',
  'committed',
  'cancelled',
  'expired',
  'failed',
] as const;

export const ImportSummarySchema = z.object({
  total: z.number().int(),
  create: z.number().int(),
  skip: z.number().int(),
  error: z.number().int(),
});

export const ImportJobSchema = z.object({
  id: z.uuid(),
  entity: z.string(),
  status: z.enum(IMPORT_STATUSES),
  fileName: z.string(),
  fileType: z.enum(['csv', 'xlsx']),
  templateVersion: z.string(),
  onDuplicate: z.enum(ON_DUPLICATE),
  summary: ImportSummarySchema,
  /** Headers we didn't recognise (ignored). */
  ignoredColumns: z.array(z.string()),
  requestedBy: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
  committedAt: z.string().nullable(),
  result: z.object({ created: z.number().int(), skipped: z.number().int() }).nullable(),
});
export type ImportJob = z.infer<typeof ImportJobSchema>;

export const ImportJobDetailSchema = ImportJobSchema.extend({
  /** Per-row outcome; omitted once the job is committed/cancelled (row data is purged). */
  rows: z.array(ImportRowOutcomeSchema),
});
export type ImportJobDetail = z.infer<typeof ImportJobDetailSchema>;

export const ImportJobListSchema = z.object({ data: z.array(ImportJobSchema) });

export const ImportCommitSchema = z.object({
  /** Client-generated; repeating a commit with the same key returns the first result. */
  idempotencyKey: z.string().min(8).max(100),
});
