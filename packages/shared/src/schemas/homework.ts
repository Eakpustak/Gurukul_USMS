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
  /** A parent hands in their child's homework (slice 2). */
  handIn: 'homework:hand-in:submit',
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
  /** How many children have handed it in (slice 2). */
  handIns: z.number().int(),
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
    }).extend({
      /** The child's hand-in so far: null = not started. */
      handIn: z.object({ status: z.enum(['draft', 'handed_in']), late: z.boolean() }).nullable(),
    }),
  ),
});
export type ChildHomework = z.infer<typeof ChildHomeworkSchema>;

/* ---------- Slice 2: hand-ins (homework.md §13 (2)–(3)) ---------- */

export const HOMEWORK_HAND_IN_MAX_FILES = 5;
export const HOMEWORK_HAND_IN_MAX_BYTES = 10 * 1024 * 1024;

export const HandInStatusSchema = z.enum(['draft', 'handed_in']);

export const HandInFileSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  mime: z.string(),
  size: z.number().int(),
  /** Short-lived signed link (5 minutes). */
  url: z.string(),
});

export const HandInSchema = z.object({
  id: z.uuid(),
  status: HandInStatusSchema,
  text: z.string().nullable(),
  files: z.array(HandInFileSchema),
  handedInAt: z.string().nullable(),
  late: z.boolean(),
});
export type HandIn = z.infer<typeof HandInSchema>;

export const ChildHandInParamsSchema = z.object({ studentId: z.uuid(), homeworkId: z.uuid() });
export const ChildHandInFileParamsSchema = ChildHandInParamsSchema.extend({ fileId: z.uuid() });

/** One homework as a parent sees it, with the child's hand-in (null = nothing started). */
export const ChildHandInViewSchema = z.object({
  today: z.string(),
  homework: z.object({
    id: z.uuid(),
    subjectName: z.string(),
    title: z.string(),
    details: z.string().nullable(),
    setOn: z.string(),
    dueOn: z.string(),
  }),
  handIn: HandInSchema.nullable(),
});
export type ChildHandInView = z.infer<typeof ChildHandInViewSchema>;

export const HandInTextSchema = z.object({
  text: z
    .string()
    .trim()
    .max(4000, 'Up to 4000 characters')
    .transform((v) => v || null)
    .nullable(),
});

export const HandInFileUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  /** Photo or PDF as base64. The web app shrinks photos first (and drops camera metadata). */
  file: z
    .base64()
    .max(Math.ceil((HOMEWORK_HAND_IN_MAX_BYTES * 4) / 3) + 4, 'The file is larger than 10 MB'),
});
export type HandInFileUpload = z.input<typeof HandInFileUploadSchema>;

/** A section's hand-ins for one homework (staff). Drafts count as not handed in. */
export const HomeworkHandInsSchema = z.object({
  today: z.string(),
  homework: HomeworkSchema,
  counts: z.object({
    handedIn: z.number().int(),
    late: z.number().int(),
    notYet: z.number().int(),
  }),
  students: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      rollNo: z.number().int().nullable(),
      handIn: HandInSchema.nullable(),
    }),
  ),
});
export type HomeworkHandIns = z.infer<typeof HomeworkHandInsSchema>;
