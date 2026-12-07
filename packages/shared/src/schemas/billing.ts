import { z } from 'zod';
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
