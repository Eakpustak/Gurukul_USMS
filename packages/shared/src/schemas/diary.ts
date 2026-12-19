import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Class diary (docs/modules/diary.md). */
export const DIARY_PERMISSIONS = {
  /** See a section's diary (teachers: sections they teach or are class teacher of). */
  read: 'diary:entry:read',
  /** Write diary lines (teachers: own subject in own sections; class teacher: any line in own section). */
  write: 'diary:entry:write',
  /** Publish a day's page to parents (teachers: class teacher of the section). */
  publish: 'diary:entry:publish',
  /** A parent's view of their child's class diary. */
  childRead: 'diary:entry:child-read',
  /** A parent confirms "Seen" on a page that asks for it (slice 2). */
  acknowledge: 'diary:entry:acknowledge',
} as const;

export const DIARY_LINE_KINDS = ['classwork', 'reminder', 'remark'] as const;
export type DiaryLineKind = (typeof DIARY_LINE_KINDS)[number];
export const DIARY_LINE_KIND_LABEL: Record<DiaryLineKind, string> = {
  classwork: 'Classwork',
  reminder: 'Reminder',
  remark: 'Remark',
};

/** Most lines on one day's page. */
export const DIARY_MAX_LINES = 40;
/** How many days back the parent card shows. */
export const DIARY_PARENT_DAYS = 7;

const Text = z.string().trim().min(2, 'At least 2 characters').max(1000, 'Up to 1000 characters');

export const DiaryLineInputSchema = z
  .object({
    sectionId: z.uuid(),
    date: IsoDateSchema,
    kind: z.enum(DIARY_LINE_KINDS),
    subjectId: z.uuid().nullable().optional(),
    text: Text,
  })
  .refine((v) => v.kind !== 'classwork' || !!v.subjectId, {
    path: ['subjectId'],
    message: 'Choose the subject for classwork',
  });
export type DiaryLineInput = z.input<typeof DiaryLineInputSchema>;

export const DiaryLineUpdateSchema = z.object({ text: Text });
export const DiaryLineIdParamsSchema = z.object({ id: z.uuid() });
export const DiaryPageIdParamsSchema = z.object({ id: z.uuid() });
export const DiaryPageQuerySchema = z.object({ sectionId: z.uuid(), date: IsoDateSchema });

/** An earlier wording of a line, kept when a published line is changed or removed. */
export const DiaryRevisionSchema = z.object({
  text: z.string(),
  /** edited = this was the text before a change; removed = the text when it was removed. */
  action: z.enum(['edited', 'removed']),
  at: z.string(),
});

export const DiaryLineSchema = z.object({
  id: z.uuid(),
  kind: z.enum(DIARY_LINE_KINDS),
  subjectId: z.uuid().nullable(),
  subjectName: z.string().nullable(),
  text: z.string(),
  /** Changed after the page was published. */
  edited: z.boolean(),
  /** Whether the signed-in user may change or remove it. */
  canEdit: z.boolean(),
  /** Earlier wordings, oldest first (published pages only). */
  history: z.array(DiaryRevisionSchema),
  updatedAt: z.string(),
});
export type DiaryLine = z.infer<typeof DiaryLineSchema>;

/** Homework set for the section that day (from the Homework module while it is on). */
export const DiaryHomeworkSchema = z.object({
  subjectName: z.string(),
  title: z.string(),
  dueOn: z.string(),
});

/** A section's diary page for one day. `id` is null when nothing has been written yet. */
export const DiaryPageSchema = z.object({
  id: z.uuid().nullable(),
  sectionId: z.uuid(),
  sectionLabel: z.string(),
  date: z.string(),
  status: z.enum(['empty', 'draft', 'published']),
  publishedAt: z.string().nullable(),
  lines: z.array(DiaryLineSchema),
  /** Lines removed after publishing (kept with their history; staff only). */
  removed: z.array(DiaryLineSchema),
  homework: z.array(DiaryHomeworkSchema),
  /** Parents are asked to confirm they've seen it (slice 2). */
  ackRequested: z.boolean(),
  /** 0 while a draft; 1 when published, +1 for every change after that. */
  version: z.number().int(),
  /** Children whose parents confirmed (any version / this version) out of the section; published pages that ask only. */
  acks: z
    .object({ seen: z.number().int(), current: z.number().int(), total: z.number().int() })
    .nullable(),
  /** The user may add lines (for some subject or a general line). */
  canWrite: z.boolean(),
  canPublish: z.boolean(),
  /** The user may ask parents to confirm, or stop asking (class teacher / office). */
  canAsk: z.boolean(),
});
export type DiaryPage = z.infer<typeof DiaryPageSchema>;

/** Sections the user may see this year, what they may write in each, and whether they publish. */
export const DiaryOptionsSchema = z.object({
  today: z.string(),
  /** First day of the current academic year (pages can't be earlier). */
  yearStart: z.string().nullable(),
  sections: z.array(
    z.object({
      id: z.uuid(),
      label: z.string(),
      /** May write lines without a subject (reminders and remarks for the whole class). */
      canWriteGeneral: z.boolean(),
      canPublish: z.boolean(),
      subjects: z.array(z.object({ id: z.uuid(), name: z.string(), canWrite: z.boolean() })),
    }),
  ),
});
export type DiaryOptions = z.infer<typeof DiaryOptionsSchema>;

export const DiaryAckRequestSchema = z.object({ ask: z.boolean() });

/** Most children one note can go to at once. */
export const DIARY_NOTE_MAX_STUDENTS = 80;

/** A note about chosen children: each child's parents see only their own (issue #41). */
export const DiaryNoteInputSchema = z.object({
  sectionId: z.uuid(),
  date: IsoDateSchema,
  studentIds: z
    .array(z.uuid())
    .min(1, 'Choose at least one student')
    .max(DIARY_NOTE_MAX_STUDENTS)
    .transform((ids) => [...new Set(ids)]),
  /** A subject teacher writes for their own subject; without one it's from the class teacher. */
  subjectId: z.uuid().nullish(),
  text: Text,
});
export type DiaryNoteInput = z.input<typeof DiaryNoteInputSchema>;
export const DiaryNoteIdParamsSchema = z.object({ id: z.uuid() });

/** A section's notes for a day. Class teacher and office see all, others the ones they wrote. */
export const DiaryNotesSchema = z.object({
  students: z.array(
    z.object({ id: z.uuid(), name: z.string(), rollNo: z.number().int().nullable() }),
  ),
  data: z.array(
    z.object({
      id: z.uuid(),
      studentId: z.uuid(),
      studentName: z.string(),
      subjectName: z.string().nullable(),
      text: z.string(),
      createdAt: z.string(),
      canRemove: z.boolean(),
    }),
  ),
});
export type DiaryNotes = z.infer<typeof DiaryNotesSchema>;

/** Who in the section has confirmed a page, in roll order (slice 2). */
export const DiaryAcksSchema = z.object({
  version: z.number().int(),
  data: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      rollNo: z.number().int().nullable(),
      /** Latest "Seen" from any of the child's parents; null = not yet. */
      seen: z.object({ at: z.string(), current: z.boolean() }).nullable(),
    }),
  ),
});
export type DiaryAcks = z.infer<typeof DiaryAcksSchema>;

export const ChildDiaryPageParamsSchema = z.object({ studentId: z.uuid(), pageId: z.uuid() });

export const ChildDiaryParamsSchema = z.object({ studentId: z.uuid() });
export const ChildDiarySchema = z.object({
  today: z.string(),
  /** Notes about this child only, newest first (last 7 days). */
  notes: z.array(
    z.object({
      id: z.uuid(),
      date: z.string(),
      subjectName: z.string().nullable(),
      text: z.string(),
    }),
  ),
  /** Published pages of the child's current section, newest first. */
  data: z.array(
    z.object({
      id: z.uuid(),
      date: z.string(),
      lines: z.array(
        DiaryLineSchema.pick({
          id: true,
          kind: true,
          subjectName: true,
          text: true,
          edited: true,
        }),
      ),
      homework: z.array(DiaryHomeworkSchema),
      /** The class teacher asks parents to tap Seen. */
      ackRequested: z.boolean(),
      /** This parent's Seen for this child; `current` = after the latest change. */
      seen: z.object({ at: z.string(), current: z.boolean() }).nullable(),
    }),
  ),
});
export type ChildDiary = z.infer<typeof ChildDiarySchema>;
