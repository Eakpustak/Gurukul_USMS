import { z } from 'zod';
import { GstStateSchema, GstinSchema } from './gst.js';
import { IsoDateSchema } from './settings.js';

/**
 * Platform billing (ADR-026), slice 1: EakPustak's catalogue of packages and paid add-ons, and
 * the plan each school is on. Prices are integer paise per student per academic year, before GST
 * (GST is added on the invoice). A school's plan keeps its own copy of each price, so catalogue
 * changes only reach new plans.
 */

export const BILLING_KINDS = ['package', 'addon'] as const;
export type BillingKind = (typeof BILLING_KINDS)[number];
export const BILLING_STATUSES = ['active', 'archived'] as const;

/** Up to ₹1,00,000 per student per year: a typo guard, not a business rule. */
export const BILLING_PRICE_MAX_PAISE = 1_00_000_00;

const PricePaise = z
  .number()
  .int('Whole paise only')
  .min(0, 'Not below ₹0')
  .max(BILLING_PRICE_MAX_PAISE, 'Up to ₹1,00,000 per student');

const ModuleKeys = z
  .array(z.string().min(1).max(60))
  .max(60)
  .transform((v) => [...new Set(v)]);

/** A module a school can be charged for: any module that isn't core (always included). */
export const BillableModuleSchema = z.object({ key: z.string(), name: z.string() });

export const BillingProductSchema = z.object({
  id: z.uuid(),
  kind: z.enum(BILLING_KINDS),
  name: z.string(),
  description: z.string().nullable(),
  modules: z.array(z.string()),
  /** Per student per academic year, before GST. */
  pricePaise: z.number().int(),
  status: z.enum(BILLING_STATUSES),
  /** Schools whose plan uses it (package or add-on). */
  schools: z.number().int(),
  updatedAt: z.string(),
});
export type BillingProduct = z.infer<typeof BillingProductSchema>;

export const BillingCatalogueSchema = z.object({
  data: z.array(BillingProductSchema),
  modules: z.array(BillableModuleSchema),
});

const ProductName = z.string().trim().min(2, 'At least 2 characters').max(80, 'Up to 80');
const Description = z
  .string()
  .trim()
  .max(300, 'Up to 300 characters')
  .transform((v) => v || null)
  .nullable()
  .optional();

export const BillingProductCreateSchema = z.object({
  kind: z.enum(BILLING_KINDS),
  name: ProductName,
  description: Description,
  modules: ModuleKeys.refine((v) => v.length > 0, 'Choose at least one module'),
  pricePaise: PricePaise,
});
export type BillingProductCreate = z.input<typeof BillingProductCreateSchema>;

export const BillingProductUpdateSchema = z
  .object({
    name: ProductName.optional(),
    description: Description,
    modules: ModuleKeys.refine((v) => v.length > 0, 'Choose at least one module').optional(),
    /** Changes the catalogue only: schools already on it keep their own price. */
    pricePaise: PricePaise.optional(),
    status: z.enum(BILLING_STATUSES).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');

export const BillingProductParamsSchema = z.object({ id: z.uuid() });

/** Days in each month of a non-leap year: a count date must exist every year (no 29 Feb). */
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** Who the invoice is made out to: the school's billing name, address and GST state. */
export const BillToSchema = z
  .object({
    name: z.string().trim().min(3, 'At least 3 characters').max(120, 'Up to 120'),
    address: z.string().trim().min(10, 'The full postal address').max(300, 'Up to 300'),
    /** Decides CGST + SGST (same state as EakPustak) or IGST. */
    stateCode: GstStateSchema,
    /** Only when the school is GST-registered. */
    gstin: GstinSchema.nullable()
      .optional()
      .or(z.literal('').transform(() => null)),
  })
  .refine((v) => !v.gstin || v.gstin.startsWith(v.stateCode), {
    path: ['gstin'],
    message: 'This GSTIN is from another state',
  });

/** Each school's plan: what it pays for, at which price, from when, and when students are counted. */
export const BillingPlanSchema = z.object({
  schoolId: z.uuid(),
  package: z.object({
    id: z.uuid(),
    name: z.string(),
    status: z.enum(BILLING_STATUSES),
    pricePaise: z.number().int(),
    /** The catalogue price today, to show when the school's own differs. */
    cataloguePricePaise: z.number().int(),
  }),
  addons: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      status: z.enum(BILLING_STATUSES),
      pricePaise: z.number().int(),
      cataloguePricePaise: z.number().int(),
    }),
  ),
  /** Modules the operator gives this school at no charge. */
  freeModules: z.array(z.string()),
  /** Package + add-ons, per student per year, before GST. */
  perStudentPaise: z.number().int(),
  /** Every module the plan covers: core, package, add-ons and free ones. */
  covered: z.array(z.string()),
  billingStartsOn: z.string(),
  countMonth: z.number().int(),
  countDay: z.number().int(),
  note: z.string().nullable(),
  /** Null only on plans saved before invoice details existed. */
  billTo: z
    .object({
      name: z.string(),
      address: z.string(),
      stateCode: z.string(),
      gstin: z.string().nullable(),
    })
    .nullable(),
  updatedAt: z.string(),
});
export type BillingPlan = z.infer<typeof BillingPlanSchema>;

export const BillingPlanResultSchema = z.object({
  plan: BillingPlanSchema.nullable(),
  /** Current students today, for an estimate; the bill uses the count on the count date. */
  students: z.number().int(),
});

const AddonPick = z.object({
  productId: z.uuid(),
  /** The school's own price; omit to take the catalogue's (or keep the one it has). */
  pricePaise: PricePaise.optional(),
});

export const BillingPlanPutSchema = z
  .object({
    packageId: z.uuid(),
    /** The school's own price; omit to take the catalogue's (or keep the one it has). */
    packagePricePaise: PricePaise.optional(),
    addons: z
      .array(AddonPick)
      .max(30)
      .refine((v) => new Set(v.map((a) => a.productId)).size === v.length, 'Each add-on only once'),
    freeModules: ModuleKeys,
    billingStartsOn: IsoDateSchema,
    countMonth: z.number().int().min(1).max(12),
    countDay: z.number().int().min(1).max(31),
    billTo: BillToSchema,
    note: z
      .string()
      .trim()
      .max(500, 'Up to 500 characters')
      .transform((v) => v || null)
      .nullable()
      .optional(),
  })
  .refine((v) => v.countDay <= MONTH_DAYS[v.countMonth - 1]!, {
    path: ['countDay'],
    message: 'That day isn’t in every year’s month',
  });
export type BillingPlanPut = z.input<typeof BillingPlanPutSchema>;

export const MONTH_NAMES = [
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
] as const;

/* ── Invoice details: EakPustak as the supplier (ADR-026 (5)) ── */

/** GST rate in basis points (1800 = 18 %). */
export const GstRateBpSchema = z.number().int('Up to two decimals').min(0).max(2800, 'Up to 28 %');

export const BillingSettingsPutSchema = z
  .object({
    legalName: z.string().trim().min(3, 'At least 3 characters').max(120),
    gstin: GstinSchema,
    stateCode: GstStateSchema,
    address: z.string().trim().min(10, 'The full registered address').max(300),
    email: z
      .email('Enter an email')
      .nullable()
      .optional()
      .or(z.literal('').transform(() => null)),
    gstRateBp: GstRateBpSchema,
    sac: z
      .string()
      .trim()
      .regex(/^99\d{4}$/, 'A 6-digit SAC for services (starts with 99)'),
    /** SAC on the monthly messaging usage invoice; none = no usage invoice is raised. */
    messagingSac: z
      .string()
      .trim()
      .regex(/^99\d{4}$/, 'A 6-digit SAC for services (starts with 99)')
      .nullable()
      .optional()
      .or(z.literal('').transform(() => null)),
    /** Invoice numbers are <prefix>/<yy-yy>/<nnnn>: at most 16 characters, as GST requires. */
    invoicePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,5}$/, '1–5 letters or digits'),
  })
  .refine((v) => v.gstin.startsWith(v.stateCode), {
    path: ['gstin'],
    message: 'This GSTIN is from another state',
  });
export type BillingSettingsPut = z.input<typeof BillingSettingsPutSchema>;

export const BillingSettingsSchema = z.object({
  /** Null until an operator saves them; invoices can't be raised before then. */
  settings: z
    .object({
      legalName: z.string(),
      gstin: z.string(),
      stateCode: z.string(),
      address: z.string(),
      email: z.string().nullable(),
      gstRateBp: z.number().int(),
      sac: z.string(),
      messagingSac: z.string().nullable(),
      invoicePrefix: z.string(),
      updatedAt: z.string(),
    })
    .nullable(),
});
export type BillingSettings = z.infer<typeof BillingSettingsSchema>['settings'];

/** How GST splits for one invoice: CGST + SGST within EakPustak's state, IGST outside it. */
export const gstKind = (supplierState: string, schoolState: string) =>
  supplierState === schoolState ? ('intra' as const) : ('inter' as const);

/* ── Invoices (ADR-026 (7)): one a year per school, raised on its count date ── */

export interface InvoiceLineInput {
  name: string;
  kind: BillingKind;
  /** Per student, before GST. */
  unitPaise: number;
}

/** Half-up rounding of a non-negative ratio of integers, so a float never decides a paisa. */
const divRound = (num: number, den: number) => Math.floor((2 * num + den) / (2 * den));

/**
 * GST on a total taxable value, as CGST + SGST (half the rate each, each rounded) within
 * EakPustak's state or IGST outside it; then the total rounded to the rupee (half up), the
 * difference shown as round-off.
 */
function taxOn(taxablePaise: number, gstRateBp: number, kind: 'intra' | 'inter') {
  const half = divRound(taxablePaise * gstRateBp, 20_000);
  const cgstPaise = kind === 'intra' ? half : 0;
  const sgstPaise = kind === 'intra' ? half : 0;
  const igstPaise = kind === 'inter' ? divRound(taxablePaise * gstRateBp, 10_000) : 0;
  const exact = taxablePaise + cgstPaise + sgstPaise + igstPaise;
  const totalPaise = divRound(exact, 100) * 100;
  return {
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    roundOffPaise: totalPaise - exact,
    totalPaise,
  };
}

/**
 * The money on one invoice, all in integer paise. Each line is students × price per student;
 * GST on the total taxable value, as CGST + SGST (half the rate each, each rounded) within
 * EakPustak's state or IGST outside it; then the total is rounded to the rupee (half up) and
 * the difference shown as round-off.
 */
export function invoiceAmounts(
  lines: readonly InvoiceLineInput[],
  students: number,
  gstRateBp: number,
  kind: 'intra' | 'inter',
) {
  const items = lines.map((l) => ({ ...l, amountPaise: l.unitPaise * students }));
  const taxable = items.reduce((s, l) => s + l.amountPaise, 0);
  return { items, ...taxOn(taxable, gstRateBp, kind) };
}

/* ── Messaging usage invoices (communication.md §13 (26)–(30)): one a month per school ── */

export const USAGE_LINE_KINDS = ['sms', 'email'] as const;
export type UsageLineKind = (typeof USAGE_LINE_KINDS)[number];

export interface UsageLineInput {
  name: string;
  kind: UsageLineKind;
  /** SMS parts or emails. */
  quantity: number;
  /** Per SMS part / email, before GST. */
  unitPaise: number;
}

/** The money on a usage invoice: each line quantity × price, then GST as on yearly invoices. */
export function usageInvoiceAmounts(
  lines: readonly UsageLineInput[],
  gstRateBp: number,
  kind: 'intra' | 'inter',
) {
  const items = lines.map((l) => ({ ...l, amountPaise: l.unitPaise * l.quantity }));
  const taxable = items.reduce((s, l) => s + l.amountPaise, 0);
  return { items, ...taxOn(taxable, gstRateBp, kind) };
}

/** "2026-11-01" → "November 2026". */
export const monthLabel = (isoDate: string) =>
  `${MONTH_NAMES[Number(isoDate.slice(5, 7)) - 1]} ${isoDate.slice(0, 4)}`;

/** Indian financial year of an ISO date: 2026-12-07 → "26-27", 2027-03-31 → "26-27". */
export function financialYear(isoDate: string): string {
  const y = Number(isoDate.slice(0, 4));
  const start = Number(isoDate.slice(5, 7)) >= 4 ? y : y - 1;
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** The latest count date on or before `today` (both ISO dates): this year's or last year's. */
export function lastCountDate(today: string, countMonth: number, countDay: number): string {
  const y = Number(today.slice(0, 4));
  const d = (yr: number) =>
    `${yr}-${String(countMonth).padStart(2, '0')}-${String(countDay).padStart(2, '0')}`;
  return d(y) <= today ? d(y) : d(y - 1);
}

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
const upTo99 = (n: number) =>
  n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
const upTo999 = (n: number) =>
  [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', n % 100 ? upTo99(n % 100) : '']
    .filter(Boolean)
    .join(' ');

/** Whole rupees in Indian words: 123456 → "One Lakh Twenty Three Thousand Four Hundred Fifty Six". */
export function rupeesInWords(rupees: number): string {
  if (!Number.isSafeInteger(rupees) || rupees < 0) throw new RangeError('Whole rupees only');
  if (rupees === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1_00_00_000);
  let rest = rupees % 1_00_00_000;
  if (crore) parts.push(`${rupeesInWords(crore)} Crore`);
  const lakh = Math.floor(rest / 1_00_000);
  rest %= 1_00_000;
  if (lakh) parts.push(`${upTo99(lakh)} Lakh`);
  const thousand = Math.floor(rest / 1000);
  rest %= 1000;
  if (thousand) parts.push(`${upTo99(thousand)} Thousand`);
  if (rest) parts.push(upTo999(rest));
  return parts.join(' ');
}

export const INVOICE_KINDS = ['yearly', 'messaging'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export const InvoiceSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  schoolId: z.uuid(),
  schoolName: z.string(),
  /** yearly = app, per student per year; messaging = SMS / email usage for one month. */
  kind: z.enum(INVOICE_KINDS),
  /** Invoice date (ISO): the count date, or the day raised if the server missed it. */
  issuedOn: z.string(),
  /** yearly: the count date; messaging: the first day of the month billed. */
  countDate: z.string(),
  /** 30 days from the invoice date; printed on the invoice. */
  dueOn: z.string(),
  /** The last day to pay: dueOn, or the later day an operator gave. */
  payBy: z.string(),
  /** Money is owed and payBy has passed. */
  overdue: z.boolean(),
  /** The extension in force, if any. */
  extension: z.object({ reason: z.string(), createdAt: z.string() }).nullable(),
  students: z.number().int(),
  supplier: z.object({
    legalName: z.string(),
    gstin: z.string(),
    stateCode: z.string(),
    address: z.string(),
    email: z.string().nullable(),
  }),
  billTo: z.object({
    name: z.string(),
    address: z.string(),
    stateCode: z.string(),
    gstin: z.string().nullable(),
  }),
  sac: z.string(),
  gstRateBp: z.number().int(),
  lines: z.array(
    z.object({
      name: z.string(),
      kind: z.enum([...BILLING_KINDS, ...USAGE_LINE_KINDS]),
      /** Messaging lines: SMS parts or emails (yearly lines use the invoice's students). */
      quantity: z.number().int().optional(),
      unitPaise: z.number().int(),
      amountPaise: z.number().int(),
    }),
  ),
  taxablePaise: z.number().int(),
  cgstPaise: z.number().int(),
  sgstPaise: z.number().int(),
  igstPaise: z.number().int(),
  roundOffPaise: z.number().int(),
  totalPaise: z.number().int(),
  /** Payments so far (ADR-026 (10)): only cleared, not-void payments count. */
  balance: z.object({
    status: z.enum(['unpaid', 'part', 'paid']),
    paidPaise: z.number().int(),
    tdsPaise: z.number().int(),
    pendingPaise: z.number().int(),
    balancePaise: z.number().int(),
  }),
  createdAt: z.string(),
});
export type Invoice = z.infer<typeof InvoiceSchema>;

export const InvoiceListSchema = z.object({
  data: z.array(InvoiceSchema),
  /** Why plans or messaging usage can't be invoiced right now (no invoice details, no bill-to). */
  blocked: z.array(
    z.object({
      schoolId: z.uuid(),
      schoolName: z.string(),
      kind: z.enum(INVOICE_KINDS),
      reason: z.string(),
    }),
  ),
});
export const InvoiceListQuerySchema = z.object({ schoolId: z.uuid().optional() });
export const InvoiceParamsSchema = z.object({ id: z.uuid() });

/* ── Grace (ADR-026 (8), (13)–(17)) ── */

/** An operator gives one invoice a later last day to pay; the due date gives it back. */
export const InvoiceExtendSchema = z.object({
  payBy: IsoDateSchema,
  reason: z.string().trim().min(5, 'Say why, in a few words').max(300),
});
export type InvoiceExtend = z.input<typeof InvoiceExtendSchema>;

/** What a school's admins see when an EakPustak invoice is nearly due or overdue. */
export const BillingNoticeSchema = z.object({
  invoices: z.array(
    z.object({
      number: z.string(),
      kind: z.enum(INVOICE_KINDS),
      payBy: z.string(),
      balancePaise: z.number().int(),
      overdue: z.boolean(),
    }),
  ),
});
export type BillingNotice = z.infer<typeof BillingNoticeSchema>;

/* ── Payments recorded by hand (ADR-026 (9)–(12)) ── */

export const BILLING_PAYMENT_MODES = ['bank', 'upi', 'cheque'] as const;
export type BillingPaymentMode = (typeof BILLING_PAYMENT_MODES)[number];
export const BILLING_PAYMENT_MODE_LABEL: Record<BillingPaymentMode, string> = {
  bank: 'Bank transfer (NEFT / RTGS / IMPS)',
  upi: 'UPI',
  cheque: 'Cheque',
};
export const INVOICE_STATUSES = ['unpaid', 'part', 'paid'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  unpaid: 'Unpaid',
  part: 'Part paid',
  paid: 'Paid',
};

const Paise = z.number().int('Whole paise only').min(0, 'Not below ₹0');

export const BillingPaymentCreateSchema = z
  .object({
    mode: z.enum(BILLING_PAYMENT_MODES),
    receivedOn: IsoDateSchema,
    /** Money that reached EakPustak's account. */
    amountPaise: Paise,
    /** Income tax the school deducted at source; counts towards the invoice. */
    tdsPaise: Paise.default(0),
    /** UTR for bank / UPI; cheque number for a cheque. */
    reference: z.string().trim().toUpperCase().min(1, 'Enter the reference').max(40),
    bankName: z
      .string()
      .trim()
      .max(80)
      .optional()
      .transform((v) => v || null),
    /** Date written on the cheque. */
    instrumentDate: IsoDateSchema.optional(),
    note: z
      .string()
      .trim()
      .max(300)
      .optional()
      .transform((v) => v || null),
  })
  .superRefine((v, c) => {
    if (v.amountPaise + v.tdsPaise <= 0)
      c.addIssue({ code: 'custom', path: ['amountPaise'], message: 'More than ₹0' });
    if (v.mode === 'cheque') {
      if (!/^\d{6}$/.test(v.reference))
        c.addIssue({ code: 'custom', path: ['reference'], message: 'The 6-digit cheque number' });
      if (!v.bankName)
        c.addIssue({ code: 'custom', path: ['bankName'], message: 'Which bank is it drawn on?' });
      if (!v.instrumentDate)
        c.addIssue({ code: 'custom', path: ['instrumentDate'], message: 'The date on the cheque' });
    } else if (!/^[A-Z0-9]{6,30}$/.test(v.reference))
      c.addIssue({
        code: 'custom',
        path: ['reference'],
        message: 'The UTR / transaction reference (6–30 letters or digits)',
      });
  });
export type BillingPaymentCreate = z.input<typeof BillingPaymentCreateSchema>;

export const BillingPaymentClearSchema = z.object({ clearedOn: IsoDateSchema });
export const BillingPaymentVoidSchema = z.object({
  reason: z.string().trim().min(5, 'Say why, in a few words').max(300),
});
export const BillingPaymentParamsSchema = z.object({ id: z.uuid() });

export const BillingPaymentSchema = z.object({
  id: z.uuid(),
  invoiceId: z.uuid(),
  mode: z.enum(BILLING_PAYMENT_MODES),
  receivedOn: z.string(),
  amountPaise: z.number().int(),
  tdsPaise: z.number().int(),
  reference: z.string(),
  bankName: z.string().nullable(),
  instrumentDate: z.string().nullable(),
  /** Null only for a cheque not cleared yet: it doesn't count until then. */
  clearedOn: z.string().nullable(),
  note: z.string().nullable(),
  status: z.enum(['active', 'void']),
  voidReason: z.string().nullable(),
  voidedAt: z.string().nullable(),
  recordedBy: z.string().nullable(),
  createdAt: z.string(),
});
export type BillingPayment = z.infer<typeof BillingPaymentSchema>;

/** What a school has paid on an invoice: only cleared, not-void payments count. */
export const InvoiceBalanceSchema = z.object({
  status: z.enum(INVOICE_STATUSES),
  /** Received + TDS, cleared. */
  paidPaise: z.number().int(),
  tdsPaise: z.number().int(),
  /** Cheques not cleared yet. */
  pendingPaise: z.number().int(),
  balancePaise: z.number().int(),
});
export type InvoiceBalance = z.infer<typeof InvoiceBalanceSchema>;

export const InvoicePaymentsSchema = z.object({
  balance: InvoiceBalanceSchema,
  data: z.array(BillingPaymentSchema),
});

/* --------------------------------------- messages on EakPustak's account */

/** billed = usage invoiced monthly; credits = prepaid packs (communication.md §13 (19)–(25)). */
export const MESSAGING_MODES = ['billed', 'credits'] as const;
export type MessagingMode = (typeof MESSAGING_MODES)[number];

const paise = z.number().int().min(0).max(10_000);

export const MessagingPlanPutSchema = z.object({
  mode: z.enum(MESSAGING_MODES),
  /** billed: paise per SMS part (160 characters, 70 with Hindi / Odia) and per email, before GST. */
  smsPartPaise: paise.default(0),
  emailPaise: paise.default(0),
  /** credits: credits per email (an SMS part is always 1 credit). */
  emailCredits: z.number().int().min(0).max(100).default(0),
  note: z.string().trim().max(300).nullable().default(null),
});
export type MessagingPlanPut = z.input<typeof MessagingPlanPutSchema>;

export const MessagingCreditCreateSchema = z
  .object({
    /** pack = credits bought; adjust = a correction (+ or −) with a note. */
    kind: z.enum(['pack', 'adjust']),
    credits: z.number().int().min(-10_000_000).max(10_000_000),
    /** pack: what the school paid, paise (record only). */
    pricePaise: z.number().int().min(0).nullable().default(null),
    reference: z.string().trim().max(100).nullable().default(null),
    note: z.string().trim().max(300).nullable().default(null),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'pack' && v.credits <= 0)
      ctx.addIssue({ code: 'custom', path: ['credits'], message: 'A pack adds credits' });
    if (v.kind === 'adjust' && v.credits === 0)
      ctx.addIssue({ code: 'custom', path: ['credits'], message: 'Enter the correction' });
    if (v.kind === 'adjust' && !v.note)
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'Say why' });
  });
export type MessagingCreditCreate = z.input<typeof MessagingCreditCreateSchema>;

const usage = z.object({
  units: z.number().int(),
  amountPaise: z.number().int(),
  credits: z.number().int(),
});

export const MessagingViewSchema = z.object({
  plan: z
    .object({
      mode: z.enum(MESSAGING_MODES),
      smsPartPaise: z.number().int(),
      emailPaise: z.number().int(),
      emailCredits: z.number().int(),
      note: z.string().nullable(),
      updatedAt: z.string(),
    })
    .nullable(),
  creditsLeft: z.number().int(),
  month: z.object({ month: z.string(), sms: usage, email: usage }),
  /** Packs and corrections, newest first (holds / releases are summed per message, not listed). */
  credits: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(['pack', 'adjust']),
      credits: z.number().int(),
      pricePaise: z.number().int().nullable(),
      reference: z.string().nullable(),
      note: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
export type MessagingView = z.infer<typeof MessagingViewSchema>;
