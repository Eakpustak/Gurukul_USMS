import { z } from 'zod';
import { AuthUserSchema } from './auth.js';
import { BillingNoticeSchema } from './billing.js';
import { ParentLanguageSchema } from '../languages.js';
import { LightShadeSchema, SchoolColoursSchema } from '../school-colours.js';
import { MODULE_GROUPS } from './modules.js';

export const BootstrapSchema = z.object({
  user: AuthUserSchema,
  modules: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      group: z.enum(MODULE_GROUPS),
      icon: z.string(),
      version: z.string(),
      enabled: z.boolean(),
      /** View only while the school's EakPustak invoice is overdue (ADR-026 (13)). */
      readOnly: z.boolean(),
    }),
  ),
  flags: z.record(z.string(), z.boolean()),
  permissions: z.array(z.string()),
  /** Unpaid EakPustak invoices, for whoever manages modules; null for everyone else. */
  billing: BillingNoticeSchema.nullable(),
  settings: z.object({
    /** `code` is what people type or scan in the phone app (ADR-030 (3)). */
    school: z.object({ name: z.string(), code: z.string() }),
    /** Languages parents can choose besides English. */
    parentLanguages: z.array(ParentLanguageSchema),
    /** The school's own colours, or null for EakPustak's. */
    colours: SchoolColoursSchema.nullable(),
    /** Background of the Light theme at this school. */
    lightShade: LightShadeSchema,
    /** The current academic year, or null until an admin sets one. */
    academicYear: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  }),
});
export type Bootstrap = z.infer<typeof BootstrapSchema>;

export const HealthSchema = z.object({ status: z.literal('ok'), uptime: z.number() });
export const ReadySchema = z.object({
  status: z.enum(['ready', 'degraded']),
  checks: z.record(z.string(), z.enum(['ok', 'fail'])),
});
