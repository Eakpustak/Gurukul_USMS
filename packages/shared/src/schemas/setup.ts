import { z } from 'zod';

/** Setup guide for new schools (core.settings): steps come from the enabled modules. */
export const SetupStepSchema = z.object({
  key: z.string(),
  title: z.string(),
  body: z.string(),
  path: z.string(),
  hash: z.string().nullable(),
  /** Done by the school's data, or marked done by hand. */
  done: z.boolean(),
  /** Marked by hand (can be unmarked); false when the data says it's done. */
  marked: z.boolean(),
  /** The caller can do it on its page. */
  canDo: z.boolean(),
});
export type SetupStep = z.infer<typeof SetupStepSchema>;

export const SetupGuideSchema = z.object({
  steps: z.array(SetupStepSchema),
  done: z.number().int(),
  total: z.number().int(),
  /** Hidden from the dashboard by someone at the school (it can be shown again). */
  hidden: z.boolean(),
});
export type SetupGuide = z.infer<typeof SetupGuideSchema>;

export const SetupUpdateSchema = z
  .object({
    hidden: z.boolean().optional(),
    /** Mark a step done by hand (e.g. "we don't give staff logins"), or take that back. */
    mark: z.object({ key: z.string().min(1).max(40), done: z.boolean() }).optional(),
  })
  .refine((v) => v.hidden !== undefined || v.mark !== undefined, 'Nothing to change');
