import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Certificates (docs/modules/certificates.md). */
export const CERTIFICATES_PERMISSIONS = {
  /** See the register of certificates (principal, office). */
  read: 'certificates:certificate:read',
  /** Prepare a certificate for the principal (principal, office). */
  request: 'certificates:certificate:request',
  /** Issue, decline and cancel certificates (principal). */
  approve: 'certificates:certificate:approve',
} as const;

export const CERTIFICATE_TYPES = ['bonafide', 'character', 'tc', 'fee'] as const;
export type CertificateType = (typeof CERTIFICATE_TYPES)[number];
export const CERTIFICATE_TYPE_LABEL: Record<CertificateType, string> = {
  bonafide: 'Bonafide certificate',
  character: 'Character certificate',
  tc: 'Transfer certificate',
  fee: 'Fee certificate',
};
/** Number prefix per type (certificates.md §13 (5)). */
export const CERTIFICATE_PREFIX: Record<CertificateType, string> = {
  bonafide: 'BC',
  character: 'CC',
  tc: 'TC',
  fee: 'FC',
};

export const CERTIFICATE_STATUSES = ['requested', 'issued', 'declined', 'cancelled'] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];
export const CERTIFICATE_STATUS_LABEL: Record<CertificateStatus, string> = {
  requested: 'To approve',
  issued: 'Issued',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

export const CONDUCTS = ['excellent', 'very_good', 'good', 'satisfactory'] as const;
export type Conduct = (typeof CONDUCTS)[number];
export const CONDUCT_LABEL: Record<Conduct, string> = {
  excellent: 'Excellent',
  very_good: 'Very good',
  good: 'Good',
  satisfactory: 'Satisfactory',
};

const text = (min: number, max: number, what: string) =>
  z
    .string({ error: `Enter ${what}` })
    .trim()
    .min(min, `Enter ${what}`)
    .max(max, `Up to ${max} characters`)
    .transform((x) => x.replace(/\s+/g, ' '));

export const TC_PROMOTIONS = ['yes', 'no', 'na'] as const;
export type TcPromotion = (typeof TC_PROMOTIONS)[number];
export const TC_PROMOTION_LABEL: Record<TcPromotion, string> = {
  yes: 'Yes',
  no: 'No',
  na: 'Not applicable',
};

const short = (max: number) => z.string().trim().max(max, `Up to ${max} characters`);

/** What the office types on a TC (certificates.md §13 (11)); stored with the request. */
export const TcDetailsSchema = z.object({
  reason: text(3, 120, 'the reason for leaving'),
  nationality: text(2, 40, 'the nationality').default('Indian'),
  /** "Annual exam 2025-26 (CBSE): passed". */
  lastExam: text(2, 120, 'the last exam and its result'),
  /** Whether failed, once or twice in the same class. */
  failed: text(1, 60, 'whether failed').default('No'),
  promotion: z.enum(TC_PROMOTIONS, { error: 'Choose whether promoted' }),
  promotedTo: short(40).nullish(),
  concession: text(1, 80, 'any fee concession').default('None'),
  ncc: short(80).nullish(),
  games: short(120).nullish(),
  applicationDate: IsoDateSchema,
  /** Only when the app has no attendance for the year. */
  workingDays: z.number().int().min(0).max(366).nullish(),
  daysPresent: z.number().min(0).max(366).nullish(),
  /** Only when the app has no fees for the student. */
  duesPaidUpTo: short(60).nullish(),
});
/** The same fields as stored and sent back (plain, so responses can be checked). */
export const TcDetailsStoredSchema = z.object({
  reason: z.string(),
  nationality: z.string(),
  lastExam: z.string(),
  failed: z.string(),
  promotion: z.enum(TC_PROMOTIONS),
  promotedTo: z.string().nullish(),
  concession: z.string(),
  ncc: z.string().nullish(),
  games: z.string().nullish(),
  applicationDate: IsoDateSchema,
  workingDays: z.number().nullish(),
  daysPresent: z.number().nullish(),
  duesPaidUpTo: z.string().nullish(),
});
export type TcDetails = z.infer<typeof TcDetailsStoredSchema>;
export type TcDetailsInput = z.input<typeof TcDetailsSchema>;

/** What the app fills in on a TC from its own records. */
export const TcAutoSchema = z.object({
  father: z.string().nullable(),
  mother: z.string().nullable(),
  category: z.string().nullable(),
  firstAdmission: z.object({ date: IsoDateSchema, classLabel: z.string().nullable() }),
  subjects: z.array(z.string()),
  /** Attendance this year up to the leaving date; null when not kept in the app. */
  workingDays: z.number().nullable(),
  daysPresent: z.number().nullable(),
  /** Last installment paid in full ("Term 2 (due 10 Oct 2026)"); null without fees. */
  duesPaidUpTo: z.string().nullable(),
  apaarId: z.string().nullable(),
  udisePen: z.string().nullable(),
});
export type TcAuto = z.infer<typeof TcAutoSchema>;

/** Fee certificate period (§13 (20)): a financial year by its first year, or an academic year. */
export const FeeCertificateInputSchema = z
  .object({
    /** Financial year starting 1 April of this year (2026 → FY 2026-27). */
    fy: z.number().int().min(2000).max(2100).nullish(),
    yearId: z.uuid().nullish(),
    /** Heads whose total is stated as tuition fees (the 80C claim). */
    tuitionHeadIds: z.array(z.uuid()).max(50).default([]),
  })
  .refine((v) => Boolean(v.fy) !== Boolean(v.yearId), {
    message: 'Choose a financial year or an academic year',
    path: ['fy'],
  });
export type FeeCertificateInput = z.input<typeof FeeCertificateInputSchema>;

export const FeePeriodSchema = z.object({
  kind: z.enum(['fy', 'academic']),
  /** "FY 2026-27" or the academic year's label. */
  label: z.string(),
  from: IsoDateSchema,
  to: IsoDateSchema,
});
export type FeePeriod = z.infer<typeof FeePeriodSchema>;
/** A fee certificate's stored fields. */
export const FeeDetailsStoredSchema = z.object({
  period: FeePeriodSchema,
  tuitionHeadIds: z.array(z.string()),
});
export type FeeDetails = z.infer<typeof FeeDetailsStoredSchema>;

/** "FY 2026-27": 1 April 2026 to 31 March 2027. */
export const financialYearPeriod = (startYear: number): FeePeriod => ({
  kind: 'fy',
  label: `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`,
  from: `${startYear}-04-01`,
  to: `${startYear + 1}-03-31`,
});
/** The financial year a date falls in, by its first year. */
export const financialYearOf = (ymd: string) => {
  const [y, m] = ymd.split('-').map(Number) as [number, number];
  return m >= 4 ? y : y - 1;
};

/** What a fee certificate prints: money received in the period (§13 (21)). */
export const FeeContentSchema = z.object({
  period: FeePeriodSchema,
  receipts: z.array(
    z.object({
      receiptNo: z.string(),
      paidOn: IsoDateSchema,
      amountPaise: z.number().int(),
      feePaise: z.number().int(),
    }),
  ),
  heads: z.array(
    z.object({
      headId: z.string(),
      name: z.string(),
      paise: z.number().int(),
      tuition: z.boolean(),
    }),
  ),
  tuitionPaise: z.number().int(),
  finesPaise: z.number().int(),
  chargesPaise: z.number().int(),
  advancePaise: z.number().int(),
  convenienceFeePaise: z.number().int(),
  totalPaise: z.number().int(),
});
export type FeeContent = z.infer<typeof FeeContentSchema>;

/** What a certificate prints (frozen when issued, certificates.md §13 (6)). */
export const CertificateContentSchema = z.object({
  studentName: z.string(),
  gender: z.enum(['male', 'female', 'other']),
  dob: IsoDateSchema,
  admissionNo: z.string(),
  /** "son of" / "daughter of" / "ward of" and the parent named (§13 (10)); null: none on file. */
  parent: z.object({ relation: z.enum(['son', 'daughter', 'ward']), name: z.string() }).nullable(),
  /** Bonafide: this year's class; Character: the class last studied. */
  classLabel: z.string().nullable(),
  yearLabel: z.string(),
  admittedOn: IsoDateSchema,
  /** Character: left on, or null = still studying ("till date"); TC: the leaving date. */
  leftOn: IsoDateSchema.nullable(),
  purpose: z.string().nullable(),
  conduct: z.enum(CONDUCTS).nullable(),
  remark: z.string().nullable(),
  /** TC only. */
  tc: z
    .object({ auto: TcAutoSchema, details: TcDetailsStoredSchema.nullable() })
    .nullable()
    .default(null),
  /** Fee certificate only. */
  fee: FeeContentSchema.nullable().default(null),
});
export type CertificateContent = z.infer<typeof CertificateContentSchema>;

/** Fees owed by the leaving date (§13 (13)); null when the school doesn't keep fees here. */
export const CertificateDuesSchema = z.object({
  owedPaise: z.number().int(),
  items: z.array(
    z.object({
      name: z.string(),
      dueOn: IsoDateSchema,
      outstandingPaise: z.number().int(),
      finePaise: z.number().int(),
    }),
  ),
  /** The last installment paid in full, with everything due before it. */
  paidUpTo: z.object({ name: z.string(), dueOn: IsoDateSchema }).nullable(),
});
export type CertificateDues = z.infer<typeof CertificateDuesSchema>;

export const CertificateSchema = z.object({
  id: z.uuid(),
  type: z.enum(CERTIFICATE_TYPES),
  status: z.enum(CERTIFICATE_STATUSES),
  number: z.string().nullable(),
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string() }),
  yearLabel: z.string(),
  purpose: z.string().nullable(),
  conduct: z.enum(CONDUCTS).nullable(),
  remark: z.string().nullable(),
  /** TC: the leaving date. */
  leftOn: IsoDateSchema.nullable(),
  /** TC waiting for the principal: what is owed now (§13 (13)). */
  dues: CertificateDuesSchema.nullable(),
  /** TC issued while fees were owed: how much, and the principal's reason. */
  issuedWithDues: z.object({ paise: z.number().int(), reason: z.string() }).nullable(),
  copies: z.array(
    z.object({
      copyNo: z.number().int(),
      reason: z.string(),
      issuedBy: z.string().nullable(),
      issuedAt: z.string(),
    }),
  ),
  requestedBy: z.string().nullable(),
  requestedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  declineReason: z.string().nullable(),
  cancelledBy: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  /** Set when issued: the path of the public verify page (`/verify/<code>`). */
  verifyPath: z.string().nullable(),
  /** Issued: the frozen copy; requested: as it would print now; null when it can't be made now. */
  content: CertificateContentSchema.nullable(),
  /** One certificate only (for printing): the school's letterhead. */
  school: z
    .object({
      name: z.string(),
      address: z.string().nullable(),
      phone: z.string().nullable(),
      affiliationNo: z.string().nullable(),
      udiseCode: z.string().nullable(),
    })
    .nullable(),
});
export type Certificate = z.infer<typeof CertificateSchema>;

export const CertificateListQuerySchema = z.object({
  status: z.enum(CERTIFICATE_STATUSES).optional(),
  type: z.enum(CERTIFICATE_TYPES).optional(),
  q: z.string().trim().max(60).optional(),
});
export const CertificateListSchema = z.object({
  data: z.array(CertificateSchema),
  counts: z.object({
    requested: z.number().int(),
    issued: z.number().int(),
    all: z.number().int(),
  }),
  canRequest: z.boolean(),
  canApprove: z.boolean(),
  /** Academic years, newest first (the fee certificate's period). */
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
});
export type CertificateList = z.infer<typeof CertificateListSchema>;

export const CertificatePreviewQuerySchema = z.object({
  studentId: z.uuid(),
  type: z.enum(CERTIFICATE_TYPES),
  /** TC: the leaving date (default today, or the date the student left). */
  leftOn: IsoDateSchema.optional(),
  /** Fee certificate: a financial year by its first year, or an academic year. */
  fy: z.coerce.number().int().min(2000).max(2100).optional(),
  periodYearId: z.uuid().optional(),
});
export const CertificatePreviewSchema = z.object({
  content: CertificateContentSchema,
  dues: CertificateDuesSchema.nullable(),
});
export type CertificatePreview = z.infer<typeof CertificatePreviewSchema>;

export const CertificateCreateSchema = z
  .object({
    studentId: z.uuid({ error: 'Choose the student' }),
    type: z.enum(CERTIFICATE_TYPES),
    purpose: text(3, 120, 'what it is for').nullish(),
    conduct: z.enum(CONDUCTS, { error: 'Choose the conduct' }).nullish(),
    remark: text(1, 200, 'a remark').nullish(),
    /** TC: the leaving date and the office's fields. */
    leftOn: IsoDateSchema.nullish(),
    tc: TcDetailsSchema.nullish(),
    /** Fee certificate: the period and tuition heads. */
    fee: FeeCertificateInputSchema.nullish(),
    /** The principal issues their own at once (§13 (8)). */
    issueNow: z.boolean().optional(),
    /** The principal issues a TC although fees are owed (§13 (3)). */
    duesReason: text(3, 200, 'why it is issued with fees owed').nullish(),
  })
  .superRefine((b, c) => {
    if (b.type === 'bonafide' && !b.purpose)
      c.addIssue({ code: 'custom', path: ['purpose'], message: 'Enter what it is for' });
    if (b.type === 'fee' && !b.fee)
      c.addIssue({ code: 'custom', path: ['fee'], message: 'Choose the period' });
    if ((b.type === 'character' || b.type === 'tc') && !b.conduct)
      c.addIssue({ code: 'custom', path: ['conduct'], message: 'Choose the conduct' });
    if (b.type === 'tc' && !b.leftOn)
      c.addIssue({ code: 'custom', path: ['leftOn'], message: 'Enter the leaving date' });
    if (b.type === 'tc' && !b.tc)
      c.addIssue({ code: 'custom', path: ['tc'], message: 'Fill in the transfer certificate' });
  });
export type CertificateCreate = z.input<typeof CertificateCreateSchema>;

export const CertificateIdParamsSchema = z.object({ id: z.uuid() });
export const CertificateReasonSchema = z.object({ reason: text(3, 200, 'the reason') });
/** Issue: a TC with fees owed needs the principal's reason (§13 (3)). */
export const CertificateIssueSchema = z
  .object({ duesReason: text(3, 200, 'why it is issued with fees owed').nullish() })
  .nullish();
export type CertificateIssue = z.input<typeof CertificateIssueSchema>;
export type CertificateReason = z.input<typeof CertificateReasonSchema>;

export const CertificateVerifyParamsSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
});
/** The public verify page (§13 (4)): never the date of birth, parents or class. */
export const CertificateVerifySchema = z.object({
  school: z.string(),
  type: z.enum(CERTIFICATE_TYPES),
  number: z.string(),
  issuedOn: IsoDateSchema,
  status: z.enum(['valid', 'cancelled']),
  /** First name and the surname's initial ("Aarav M."). */
  student: z.string(),
});
export type CertificateVerify = z.infer<typeof CertificateVerifySchema>;

/** "Aarav Kumar Mishra" → "Aarav M." (first name, last name's initial). */
export const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts.at(-1)![0]!.toUpperCase()}.`;
};

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const ORDINAL: Record<string, string> = {
  One: 'First',
  Two: 'Second',
  Three: 'Third',
  Five: 'Fifth',
  Eight: 'Eighth',
  Nine: 'Ninth',
  Twelve: 'Twelfth',
};
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const under100 = (n: number) =>
  n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
const ordinal = (n: number) => {
  const words = under100(n).split(' ');
  const last = words.pop()!;
  const o = ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return [...words, o].join(' ');
};
const yearWords = (y: number) => {
  const th = Math.floor(y / 1000);
  const rest = y % 1000;
  const h = Math.floor(rest / 100);
  const r = rest % 100;
  return [th ? `${ONES[th]} Thousand` : '', h ? `${ONES[h]} Hundred` : '', r ? under100(r) : '']
    .filter(Boolean)
    .join(' ');
};
/** "2014-05-02" → "Second May Two Thousand Fourteen" (date of birth in words on a TC). */
export const dateInWords = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  return `${ordinal(d)} ${MONTHS[m - 1]} ${yearWords(y)}`;
};
