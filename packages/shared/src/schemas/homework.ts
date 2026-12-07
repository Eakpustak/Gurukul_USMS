import { z } from 'zod';
import { LIBRARY_CATEGORIES } from './library.js';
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

/** A stored file with a short-lived signed link (5 minutes). */
export const HomeworkFileLinkSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  mime: z.string(),
  size: z.number().int(),
  url: z.string(),
});

/** Most library resources linked to one homework (homework.md §13 (16)). */
export const HOMEWORK_MAX_RESOURCES = 5;

/**
 * A library resource linked to a homework (homework.md §13 (15)–(19)). File links are signed for 5
 * minutes; `downloadUrl` is null for parents when the resource is view only.
 */
export const HomeworkResourceSchema = z.object({
  /** The library resource's id. */
  id: z.uuid(),
  title: z.string(),
  category: z.enum(LIBRARY_CATEGORIES),
  kind: z.enum(['file', 'link']),
  fileName: z.string().nullable(),
  mime: z.string().nullable(),
  viewUrl: z.string().nullable(),
  downloadUrl: z.string().nullable(),
  /** The web address of a link resource. */
  url: z.string().nullable(),
  viewOnly: z.boolean(),
  /** Staff only see false: archived in the library since, so parents no longer see it. */
  available: z.boolean(),
});
export type HomeworkResource = z.infer<typeof HomeworkResourceSchema>;

export const HomeworkResourceLinkSchema = z.object({ resourceId: z.uuid() });
export const HomeworkResourceParamsSchema = z.object({ id: z.uuid(), resourceId: z.uuid() });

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
  /** Closed to new hand-ins and redos (slice 3); null = open. */
  closedAt: z.string().nullable(),
  /** The teacher's attachments (slice 3). */
  files: z.array(HomeworkFileLinkSchema),
  /** Linked library resources (empty while the Library module is off). */
  resources: z.array(HomeworkResourceSchema),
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
      closed: z.boolean(),
      /** The child's hand-in so far: null = not started. */
      handIn: z
        .object({
          status: z.enum(['draft', 'handed_in', 'reviewed']),
          late: z.boolean(),
          /** The teacher's mark once reviewed. */
          mark: z.enum(['well_done', 'good', 'needs_work']).nullable(),
          /** Sent back to redo and not handed in again yet. */
          returned: z.boolean(),
        })
        .nullable(),
    }),
  ),
});
export type ChildHomework = z.infer<typeof ChildHomeworkSchema>;

/* ---------- Slice 2: hand-ins (homework.md §13 (2)–(3)) ---------- */

export const HOMEWORK_HAND_IN_MAX_FILES = 5;
export const HOMEWORK_HAND_IN_MAX_BYTES = 10 * 1024 * 1024;

export const HandInStatusSchema = z.enum(['draft', 'handed_in', 'reviewed']);
export const HandInFileSchema = HomeworkFileLinkSchema;

/** The teacher's mark on a reviewed hand-in (slice 3, homework.md §13 (10)). */
export const HOMEWORK_MARKS = ['well_done', 'good', 'needs_work'] as const;
export type HomeworkMark = (typeof HOMEWORK_MARKS)[number];
export const HOMEWORK_MARK_LABEL: Record<HomeworkMark, string> = {
  well_done: 'Well done',
  good: 'Good',
  needs_work: 'Needs work',
};

export const HandInSchema = z.object({
  id: z.uuid(),
  status: HandInStatusSchema,
  text: z.string().nullable(),
  files: z.array(HandInFileSchema),
  handedInAt: z.string().nullable(),
  late: z.boolean(),
  review: z
    .object({
      mark: z.enum(HOMEWORK_MARKS),
      remark: z.string().nullable(),
      reviewedAt: z.string(),
    })
    .nullable(),
  /** Why the teacher sent it back to redo; shown while it is a draft again. */
  returned: z.object({ note: z.string(), returnedAt: z.string() }).nullable(),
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
    closed: z.boolean(),
    files: z.array(HomeworkFileLinkSchema),
    /** Published library resources linked to it. */
    resources: z.array(HomeworkResourceSchema),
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
    /** Handed in or reviewed. */
    handedIn: z.number().int(),
    reviewed: z.number().int(),
    late: z.number().int(),
    sentBack: z.number().int(),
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

/* ---------- Slice 3: review, send back, close, attachments ---------- */

export const HandInStudentParamsSchema = z.object({ id: z.uuid(), studentId: z.uuid() });
export const HomeworkFileParamsSchema = z.object({ id: z.uuid(), fileId: z.uuid() });

export const HandInReviewSchema = z.object({
  mark: z.enum(HOMEWORK_MARKS),
  remark: z
    .string()
    .trim()
    .max(500, 'Up to 500 characters')
    .transform((v) => v || null)
    .nullable()
    .optional(),
});
export type HandInReview = z.input<typeof HandInReviewSchema>;

export const HandInSendBackSchema = z.object({
  note: z.string().trim().min(3, 'Say what to redo').max(300, 'Up to 300 characters'),
});

/** Most files a teacher attaches to one homework. */
export const HOMEWORK_MAX_FILES = 5;
