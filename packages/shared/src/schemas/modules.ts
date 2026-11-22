import { z } from 'zod';

export const MODULE_GROUPS = [
  'core',
  'lifecycle',
  'academics',
  'money',
  'people',
  'comms',
  'campus',
  'engagement',
  'insight',
  'tools',
] as const;
export type ModuleGroup = (typeof MODULE_GROUPS)[number];

export const ModuleKeySchema = z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)?$/);
export const FlagKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)?\.[a-z][a-z0-9_]*$/);

export const FlagSchema = z.object({
  key: z.string(),
  moduleKey: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  default: z.boolean(),
});
export type Flag = z.infer<typeof FlagSchema>;

export const ModuleSummarySchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  group: z.enum(MODULE_GROUPS),
  icon: z.string(),
  locked: z.boolean(),
  enabled: z.boolean(),
  dependsOn: z.array(z.string()),
  /** Enabled modules that depend on this one (block disabling). */
  dependents: z.array(z.string()),
  flags: z.array(FlagSchema),
  impact: z.object({
    permissions: z.number().int(),
    widgets: z.number().int(),
    routes: z.number().int(),
  }),
  enabledAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type ModuleSummary = z.infer<typeof ModuleSummarySchema>;

export const ModuleListSchema = z.object({ data: z.array(ModuleSummarySchema) });

export const ModuleToggleBodySchema = z.object({ enabled: z.boolean() });
export type ModuleToggleBody = z.infer<typeof ModuleToggleBodySchema>;

export const ModuleToggleResponseSchema = z.object({
  module: ModuleSummarySchema,
  /** Dependencies that were switched on automatically to satisfy this module. */
  enabledDependencies: z.array(z.string()),
});

export const FlagToggleBodySchema = z.object({ enabled: z.boolean() });
