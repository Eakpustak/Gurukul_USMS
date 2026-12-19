import { z } from 'zod';
import { MonthSchema } from './attendance.js';

/** Payroll (docs/modules/payroll.md): pay heads, salary templates, each person's salary. */
export const PAYROLL_PERMISSIONS = {
  /** See pay heads, templates and salaries. */
  salaryRead: 'payroll:salary:read',
  /** Add and change pay heads and salary templates. */
  setupManage: 'payroll:setup:manage',
  /** Set and change staff salaries. */
  salaryManage: 'payroll:salary:manage',
  /** Prepare a month's run: refresh, TDS / PT, send for approval (slice 3). */
  runPrepare: 'payroll:run:prepare',
  /** Approve (lock) or reopen a month's run (slice 3). */
  runApprove: 'payroll:run:approve',
  /** One's own payslips (scope own-record; slice 3). */
  payslipOwn: 'payroll:payslip:own',
  /** Bank file and marking an approved month paid (slice 4). */
  runPay: 'payroll:run:pay',
} as const;

const squash = (s: string) => s.trim().replace(/\s+/g, ' ');
const text = (min: number, max: number, msg = 'Required') =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().min(min, msg).max(max, `Up to ${max} characters`));
const opt = (max: number) =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().max(max, `Up to ${max} characters`))
    .transform((s) => s || null)
    .nullable()
    .optional();

export const PAY_HEAD_KINDS = ['earning', 'deduction'] as const;
export type PayHeadKind = (typeof PAY_HEAD_KINDS)[number];
export const PAY_HEAD_CALCS = ['fixed', 'percent'] as const;
export type PayHeadCalc = (typeof PAY_HEAD_CALCS)[number];

// ---------- Heads ----------

export const PayHeadInputSchema = z.object({
  name: text(1, 40, 'Enter a name'),
  kind: z.enum(PAY_HEAD_KINDS),
  calc: z.enum(PAY_HEAD_CALCS),
  active: z.boolean().optional(),
});
export type PayHeadInput = z.input<typeof PayHeadInputSchema>;
export const PayHeadSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(PAY_HEAD_KINDS),
  calc: z.enum(PAY_HEAD_CALCS),
  isBasic: z.boolean(),
  active: z.boolean(),
  /** Used by a template or salary: kind and calc can't change. */
  used: z.boolean(),
});
export type PayHead = z.infer<typeof PayHeadSchema>;

// ---------- Lines ----------

/** One head's value: a fixed amount in paise, or basis points of Basic (4000 = 40 %). */
export const PayLineInputSchema = z
  .object({
    headId: z.uuid(),
    amountPaise: z.number().int().min(0).max(100_000_000).nullable().optional(),
    percentBp: z
      .number()
      .int()
      .min(1, 'More than 0 %')
      .max(10_000, 'Up to 100 %')
      .nullable()
      .optional(),
  })
  .refine((l) => (l.amountPaise == null) !== (l.percentBp == null), {
    path: ['amountPaise'],
    message: 'Enter an amount or a %',
  });
export type PayLineInput = z.input<typeof PayLineInputSchema>;
const Lines = z
  .array(PayLineInputSchema)
  .max(40)
  .refine((ls) => new Set(ls.map((l) => l.headId)).size === ls.length, {
    message: 'Each head once',
  });

export const PayLineSchema = z.object({
  headId: z.uuid(),
  name: z.string(),
  kind: z.enum(PAY_HEAD_KINDS),
  calc: z.enum(PAY_HEAD_CALCS),
  isBasic: z.boolean(),
  amountPaise: z.number().int().nullable(),
  percentBp: z.number().int().nullable(),
  /** Worked out for the month: % of Basic rounded to the rupee. */
  valuePaise: z.number().int(),
});
export type PayLine = z.infer<typeof PayLineSchema>;

/**
 * Works a salary's lines out on its Basic (payroll.md §13 (6)): % lines rounded to the nearest
 * rupee. Shared so the salary dialog shows the same figures the server stores.
 */
export function payTotals<
  L extends {
    kind: PayHeadKind;
    isBasic: boolean;
    amountPaise: number | null;
    percentBp: number | null;
  },
>(lines: L[]) {
  const basic = lines.find((l) => l.isBasic)?.amountPaise ?? 0;
  const worked = lines.map((l) => ({
    ...l,
    valuePaise:
      l.amountPaise != null
        ? l.amountPaise
        : Math.round((basic * (l.percentBp ?? 0)) / 10_000 / 100) * 100,
  }));
  const sum = (k: PayHeadKind) =>
    worked.filter((l) => l.kind === k).reduce((n, l) => n + l.valuePaise, 0);
  const grossPaise = sum('earning');
  const deductionsPaise = sum('deduction');
  return {
    lines: worked,
    basicPaise: basic,
    grossPaise,
    deductionsPaise,
    netPaise: grossPaise - deductionsPaise,
  };
}

// ---------- Statutory deductions (slice 2, payroll.md §13 (2), (7)–(10)) ----------

const Bp = z.number().int().min(0).max(10_000);
const Paise = z.number().int().min(0).max(100_000_000);
export const PayStatutorySchema = z.object({
  pf: z
    .object({
      on: z.boolean(),
      /** 1200 = 12 % of PF wages. */
      employeeBp: Bp,
      employerBp: Bp,
      /** PF wages counted up to this a month; null = no cap. */
      ceilingPaise: Paise.nullable(),
      /** Earning heads that make up PF wages. */
      headIds: z.array(z.uuid()).max(40),
    })
    .refine((p) => !p.on || p.headIds.length > 0, {
      path: ['headIds'],
      message: 'Choose the heads PF is worked out on',
    }),
  esi: z.object({
    on: z.boolean(),
    employeeBp: Bp,
    employerBp: Bp,
    /** Only when monthly gross is at most this. */
    ceilingPaise: Paise,
  }),
  pt: z
    .object({
      on: z.boolean(),
      /** Monthly gross from this amount pays this much a month. */
      slabs: z.array(z.object({ fromPaise: Paise, amountPaise: Paise })).max(20),
    })
    .refine((p) => new Set(p.slabs.map((x) => x.fromPaise)).size === p.slabs.length, {
      path: ['slabs'],
      message: 'Each slab starts at a different amount',
    }),
});
export type PayStatutory = z.infer<typeof PayStatutorySchema>;
export type PayStatutoryInput = z.input<typeof PayStatutorySchema>;

/** Who a salary leaves out of PF, ESI or PT (all apply by default). */
export type PayStatutoryFlags = { pf: boolean; esi: boolean; pt: boolean };

export const PayStatutoryAmountsSchema = z.object({
  pfWagesPaise: z.number().int(),
  pfPaise: z.number().int(),
  pfEmployerPaise: z.number().int(),
  esiPaise: z.number().int(),
  esiEmployerPaise: z.number().int(),
  ptPaise: z.number().int(),
});
export type PayStatutoryAmounts = z.infer<typeof PayStatutoryAmountsSchema>;

/**
 * PF on the chosen heads (capped at the ceiling) rounded to the nearest rupee; ESI on gross when
 * gross is at most the ceiling, rounded up to the rupee; PT from the highest slab gross reaches.
 * Shared so screens show what the server works out.
 */
export function payStatutory(
  worked: {
    lines: Array<{ headId: string; kind: PayHeadKind; valuePaise: number }>;
    grossPaise: number;
  },
  s: PayStatutory,
  flags: PayStatutoryFlags,
): PayStatutoryAmounts {
  const on = (k: keyof PayStatutoryFlags) => s[k].on && flags[k];
  const heads = new Set(s.pf.headIds);
  const wagesAll = worked.lines
    .filter((l) => l.kind === 'earning' && heads.has(l.headId))
    .reduce((n, l) => n + l.valuePaise, 0);
  const wages = s.pf.ceilingPaise == null ? wagesAll : Math.min(wagesAll, s.pf.ceilingPaise);
  const nearest = (paise: number, bp: number) => Math.round((paise * bp) / 1_000_000) * 100;
  const up = (paise: number, bp: number) => Math.ceil((paise * bp) / 1_000_000) * 100;
  const pf = on('pf');
  const esi = on('esi') && worked.grossPaise > 0 && worked.grossPaise <= s.esi.ceilingPaise;
  const slab = on('pt')
    ? [...s.pt.slabs]
        .sort((a, b) => b.fromPaise - a.fromPaise)
        .find((x) => worked.grossPaise >= x.fromPaise)
    : undefined;
  return {
    pfWagesPaise: pf ? wages : 0,
    pfPaise: pf ? nearest(wages, s.pf.employeeBp) : 0,
    pfEmployerPaise: pf ? nearest(wages, s.pf.employerBp) : 0,
    esiPaise: esi ? up(worked.grossPaise, s.esi.employeeBp) : 0,
    esiEmployerPaise: esi ? up(worked.grossPaise, s.esi.employerBp) : 0,
    ptPaise: slab?.amountPaise ?? 0,
  };
}

// ---------- Templates ----------

export const PayTemplateInputSchema = z.object({
  name: text(1, 40, 'Enter a name'),
  active: z.boolean().optional(),
  lines: Lines,
});
export type PayTemplateInput = z.input<typeof PayTemplateInputSchema>;
export const PayTemplateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
  lines: z.array(PayLineSchema),
  grossPaise: z.number().int(),
  netPaise: z.number().int(),
});
export type PayTemplate = z.infer<typeof PayTemplateSchema>;

export const PaySetupSchema = z.object({
  heads: z.array(PayHeadSchema),
  templates: z.array(PayTemplateSchema),
  statutory: PayStatutorySchema,
  canManage: z.boolean(),
});
export type PaySetup = z.infer<typeof PaySetupSchema>;

// ---------- Salaries ----------

export const PaySalaryInputSchema = z.object({
  staffId: z.uuid(),
  fromMonth: MonthSchema,
  templateId: z.uuid().nullable().optional(),
  note: opt(300),
  lines: Lines,
  /** Leave this person out of PF / ESI / PT (each applies when the school has it on). */
  pf: z.boolean().default(true),
  esi: z.boolean().default(true),
  pt: z.boolean().default(true),
});
export type PaySalaryInput = z.input<typeof PaySalaryInputSchema>;
export const PaySalaryUpdateSchema = PaySalaryInputSchema.omit({ staffId: true, fromMonth: true });
export type PaySalaryUpdate = z.input<typeof PaySalaryUpdateSchema>;

export const PaySalarySchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  fromMonth: z.string(),
  template: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  note: z.string().nullable(),
  lines: z.array(PayLineSchema),
  grossPaise: z.number().int(),
  deductionsPaise: z.number().int(),
  netPaise: z.number().int(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
  pf: z.boolean(),
  esi: z.boolean(),
  pt: z.boolean(),
  /** Worked out with the school's settings; included in deductions and net. */
  statutory: PayStatutoryAmountsSchema,
});
export type PaySalary = z.infer<typeof PaySalarySchema>;

const PayStaffSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  designation: z.string(),
  employeeCode: z.string(),
});
export const PaySalariesQuerySchema = z.object({ month: MonthSchema.optional() });
export const PaySalariesSchema = z.object({
  month: z.string(),
  data: z.array(z.object({ staff: PayStaffSchema, salary: PaySalarySchema.nullable() })),
  totals: z.object({
    staff: z.number().int(),
    withSalary: z.number().int(),
    grossPaise: z.number().int(),
    netPaise: z.number().int(),
  }),
  canManage: z.boolean(),
});
export type PaySalaries = z.infer<typeof PaySalariesSchema>;
export const PaySalaryHistorySchema = z.object({
  staff: PayStaffSchema,
  data: z.array(PaySalarySchema),
});
export type PaySalaryHistory = z.infer<typeof PaySalaryHistorySchema>;

// ---------- Monthly run (slice 3, payroll.md §13 (3)–(4), (11)–(15)) ----------

export const PAY_RUN_STATUSES = ['draft', 'approved', 'paid'] as const;
export type PayRunStatus = (typeof PAY_RUN_STATUSES)[number];

export const PayRunItemSchema = z.object({
  headId: z.uuid(),
  name: z.string(),
  kind: z.enum(PAY_HEAD_KINDS),
  /** The salary's amount for a full month. */
  fullPaise: z.number().int(),
  /** Paid this month: earnings cut for days without pay; deductions in full. */
  paidPaise: z.number().int(),
});
export type PayRunItem = z.infer<typeof PayRunItemSchema>;

export const PayRunLineSchema = z.object({
  id: z.uuid(),
  staff: z.object({
    id: z.uuid(),
    name: z.string(),
    designation: z.string(),
    employeeCode: z.string(),
  }),
  daysInMonth: z.number().int(),
  /** Days without pay from leave, in halves (3 = 1½ days). */
  unpaidHalves: z.number().int(),
  items: z.array(PayRunItemSchema),
  grossPaise: z.number().int(),
  lwpPaise: z.number().int(),
  earnedPaise: z.number().int(),
  pfWagesPaise: z.number().int(),
  pfPaise: z.number().int(),
  pfEmployerPaise: z.number().int(),
  esiPaise: z.number().int(),
  esiEmployerPaise: z.number().int(),
  ptPaise: z.number().int(),
  /** PT typed for this month (e.g. February's extra) rather than from the slabs. */
  ptTyped: z.boolean(),
  tdsPaise: z.number().int(),
  deductionsPaise: z.number().int(),
  netPaise: z.number().int(),
  note: z.string().nullable(),
  /** How it was paid (slice 4); null = not yet. */
  paid: z
    .object({
      mode: z.enum(['bank', 'cash', 'cheque']),
      ref: z.string().nullable(),
      paidOn: z.string(),
      by: z.string().nullable(),
    })
    .nullable(),
  /** Bank details on file: last 4 digits of the account (slice 4). */
  bankLast4: z.string().nullable(),
});
export type PayRunLine = z.infer<typeof PayRunLineSchema>;

export const PayRunTotalsSchema = z.object({
  staff: z.number().int(),
  grossPaise: z.number().int(),
  lwpPaise: z.number().int(),
  earnedPaise: z.number().int(),
  deductionsPaise: z.number().int(),
  netPaise: z.number().int(),
  pfPaise: z.number().int(),
  esiPaise: z.number().int(),
  ptPaise: z.number().int(),
  tdsPaise: z.number().int(),
  /** The school's PF + ESI on top of pay. */
  employerPaise: z.number().int(),
});

export const PayRunSchema = z.object({
  id: z.uuid(),
  month: z.string(),
  status: z.enum(PAY_RUN_STATUSES),
  totals: PayRunTotalsSchema,
  preparedBy: z.string().nullable(),
  preparedAt: z.string(),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  /** Why it was last reopened, if it was. */
  reopenReason: z.string().nullable(),
  /** Active staff with a salary this month who are not on the run (joined after preparing). */
  missing: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** Active staff with no salary in effect this month: not paid by the run. */
  noSalary: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type PayRun = z.infer<typeof PayRunSchema>;

export const PayRunViewSchema = z.object({
  month: z.string(),
  run: PayRunSchema.nullable(),
  lines: z.array(PayRunLineSchema),
  canPrepare: z.boolean(),
  canApprove: z.boolean(),
  canPay: z.boolean(),
});
export type PayRunView = z.infer<typeof PayRunViewSchema>;

export const PayRunsListSchema = z.object({
  data: z.array(
    PayRunSchema.pick({ id: true, month: true, status: true, totals: true, approvedAt: true }),
  ),
});

export const PayRunPrepareSchema = z.object({ month: MonthSchema });
export const PayRunLineUpdateSchema = z.object({
  tdsPaise: z.number().int().min(0).max(100_000_000),
  /** null = from the slabs. */
  ptPaise: z.number().int().min(0).max(10_000_000).nullable(),
  note: z.string().trim().max(200).nullable().optional(),
});
export type PayRunLineUpdate = z.infer<typeof PayRunLineUpdateSchema>;
export const PayRunReopenSchema = z.object({ reason: z.string().trim().min(3).max(300) });

export const MyPayslipsSchema = z.object({
  staff: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  data: z.array(
    z.object({
      runId: z.uuid(),
      month: z.string(),
      earnedPaise: z.number().int(),
      deductionsPaise: z.number().int(),
      netPaise: z.number().int(),
    }),
  ),
});
export type MyPayslips = z.infer<typeof MyPayslipsSchema>;

/**
 * One month's pay for a salary (§13 (3), (11)): each earning is cut by the days without pay
 * (a day = the line ÷ days in the month) and rounded to the rupee; deductions stay in full; PF / ESI /
 * PT on what is earned; PT typed for the month replaces the slab; TDS typed.
 */
export function payForMonth(
  salary: { lines: Array<{ headId: string; name: string; kind: PayHeadKind; valuePaise: number }> },
  s: PayStatutory,
  flags: PayStatutoryFlags,
  m: { daysInMonth: number; unpaidHalves: number; tdsPaise: number; ptPaise: number | null },
) {
  const halves = m.daysInMonth * 2;
  const unpaid = Math.min(m.unpaidHalves, halves);
  const items: PayRunItem[] = salary.lines.map((l) => ({
    headId: l.headId,
    name: l.name,
    kind: l.kind,
    fullPaise: l.valuePaise,
    paidPaise:
      l.kind === 'earning'
        ? Math.round((l.valuePaise * (halves - unpaid)) / halves / 100) * 100
        : l.valuePaise,
  }));
  const sum = (k: PayHeadKind, f: 'fullPaise' | 'paidPaise') =>
    items.filter((i) => i.kind === k).reduce((n, i) => n + i[f], 0);
  const grossPaise = sum('earning', 'fullPaise');
  const earnedPaise = sum('earning', 'paidPaise');
  const st = payStatutory(
    {
      lines: items.map((i) => ({ headId: i.headId, kind: i.kind, valuePaise: i.paidPaise })),
      grossPaise: earnedPaise,
    },
    s,
    flags,
  );
  const ptPaise = m.ptPaise ?? st.ptPaise;
  const deductionsPaise =
    sum('deduction', 'paidPaise') + st.pfPaise + st.esiPaise + ptPaise + m.tdsPaise;
  return {
    items,
    grossPaise,
    lwpPaise: grossPaise - earnedPaise,
    earnedPaise,
    ...st,
    ptPaise,
    ptTyped: m.ptPaise != null,
    tdsPaise: m.tdsPaise,
    deductionsPaise,
    netPaise: earnedPaise - deductionsPaise,
  };
}

// ---------- Paying (slice 4, payroll.md §13 (4), (16)–(19)) ----------

export const PAY_MODES = ['bank', 'cash', 'cheque'] as const;
export type PayMode = (typeof PAY_MODES)[number];

export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const PayBankAccountInputSchema = z.object({
  holderName: z.string().trim().min(2).max(80),
  /** 9–18 digits; sealed, never shown again in full. */
  accountNo: z
    .string()
    .trim()
    .regex(/^\d{9,18}$/, 'Enter 9 to 18 digits'),
  ifsc: z
    .string()
    .trim()
    .transform((x) => x.toUpperCase())
    .pipe(z.string().regex(IFSC_RE, 'IFSC is 11 characters, like SBIN0001234')),
  bankName: z.string().trim().max(80).nullable().optional(),
});
export type PayBankAccountInput = z.input<typeof PayBankAccountInputSchema>;

export const PayBankAccountsSchema = z.object({
  data: z.array(
    z.object({
      staff: z.object({
        id: z.uuid(),
        name: z.string(),
        designation: z.string(),
        employeeCode: z.string(),
      }),
      account: z
        .object({
          holderName: z.string(),
          ifsc: z.string(),
          bankName: z.string().nullable(),
          last4: z.string(),
          updatedAt: z.string(),
        })
        .nullable(),
    }),
  ),
  canManage: z.boolean(),
  /** False when the server has no SECRETS_KEY: bank details can't be saved. */
  canSeal: z.boolean(),
});
export type PayBankAccounts = z.infer<typeof PayBankAccountsSchema>;

export const PayRunPaySchema = z
  .object({
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    lines: z
      .array(
        z.object({
          lineId: z.uuid(),
          mode: z.enum(PAY_MODES),
          /** UTR / transfer reference for bank, cheque number for cheque. */
          ref: z.string().trim().max(40).nullable().optional(),
        }),
      )
      .min(1)
      .max(500),
  })
  .superRefine((b, c) =>
    b.lines.forEach((l, i) => {
      if (l.mode !== 'cash' && !l.ref?.trim())
        c.addIssue({
          code: 'custom',
          path: ['lines', i, 'ref'],
          message:
            l.mode === 'bank' ? 'Enter the transfer reference (UTR)' : 'Enter the cheque number',
        });
    }),
  );
export type PayRunPay = z.input<typeof PayRunPaySchema>;
