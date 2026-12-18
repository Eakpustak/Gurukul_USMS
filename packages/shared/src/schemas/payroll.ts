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
