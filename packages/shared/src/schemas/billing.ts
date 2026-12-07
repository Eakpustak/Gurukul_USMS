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
      invoicePrefix: z.string(),
      updatedAt: z.string(),
    })
    .nullable(),
});
export type BillingSettings = z.infer<typeof BillingSettingsSchema>['settings'];

/** How GST splits for one invoice: CGST + SGST within EakPustak's state, IGST outside it. */
export const gstKind = (supplierState: string, schoolState: string) =>
  supplierState === schoolState ? ('intra' as const) : ('inter' as const);
