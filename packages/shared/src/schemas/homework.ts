import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Homework (docs/modules/homework.md). */
export const HOMEWORK_PERMISSIONS = {
  /** See homework (teachers: their own sections). */
  read: 'homework:homework:read',
  /** Set, change and remove homework (teachers: own subject in own sections; class teacher: own section). */
  manage: 'homework:homework:manage',
  /** A parent's view of their child's homework. */
  childRead: 'homework:homework:child-read',
} as const;

/** How far back the parent card looks for homework already due. */
export const HOMEWORK_PARENT_PAST_DAYS = 14;

const Title = z.string().trim().min(3, 'At least 3 characters').max(120, 'Up to 120 characters');
const Details = z
  .string()
  .trim()
  .max(4000, 'Up to 4000 characters')
  .transform((v) => v || null)
  .nullable()
  .optional();

export const HomeworkInputSchema = z.object({
  sectionId: z.uuid(),
  subjectId: z.uuid(),
  title: Title,
  details: Details,
  dueOn: IsoDateSchema,
});
export type HomeworkInput = z.input<typeof HomeworkInputSchema>;

export const HomeworkUpdateSchema = z
  .object({ title: Title.optional(), details: Details, dueOn: IsoDateSchema.optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');

export const HomeworkSchema = z.object({
  id: z.uuid(),
  sectionId: z.uuid(),
  sectionLabel: z.string(),
  subjectId: z.uuid(),
  subjectName: z.string(),
  title: z.string(),
  details: z.string().nullable(),
  setOn: z.string(),
  dueOn: z.string(),
  setBy: z.string().nullable(),
  /** Whether the signed-in user may change or remove it. */
  canManage: z.boolean(),
  updatedAt: z.string(),
});
export type Homework = z.infer<typeof HomeworkSchema>;

export const HomeworkListSchema = z.object({ data: z.array(HomeworkSchema) });
export const HomeworkListQuerySchema = z.object({
  sectionId: z.uuid(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
});
export const HomeworkIdParamsSchema = z.object({ id: z.uuid() });

/** Sections the user may see this year, with the subjects they may set homework for in each. */
export const HomeworkOptionsSchema = z.object({
  today: z.string(),
  sections: z.array(
    z.object({
      id: z.uuid(),
      label: z.string(),
      subjects: z.array(z.object({ id: z.uuid(), name: z.string(), canSet: z.boolean() })),
    }),
  ),
});
export type HomeworkOptions = z.infer<typeof HomeworkOptionsSchema>;

export const ChildHomeworkParamsSchema = z.object({ studentId: z.uuid() });
export const ChildHomeworkSchema = z.object({
  today: z.string(),
  data: z.array(
    HomeworkSchema.pick({
      id: true,
      subjectName: true,
      title: true,
      details: true,
      setOn: true,
      dueOn: true,
    }),
  ),
});
export type ChildHomework = z.infer<typeof ChildHomeworkSchema>;
