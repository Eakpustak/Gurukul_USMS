import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

export const EXAMS_PERMISSIONS = {
  /** See exams and date sheets. */
  examRead: 'exams:exam:read',
  /** Add, change and remove exams and date sheets. */
  examManage: 'exams:exam:manage',
} as const;

export const EXAM_KINDS = ['unit_test', 'term', 'final', 'other'] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];
export const EXAM_KIND_LABEL: Record<ExamKind, string> = {
  unit_test: 'Unit test',
  term: 'Term exam',
  final: 'Final exam',
  other: 'Other',
};

/** Longest exam, in days (inclusive). */
export const EXAM_MAX_DAYS = 62;
export const EXAM_MAX_MARKS = 1000;
export const EXAM_DURATION_MIN = 15;
export const EXAM_DURATION_MAX = 480;

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

const ExamName = z.string().trim().min(2, 'At least 2 characters').max(60, 'Up to 60 characters');

const checkDays = (e: { startsOn?: string; endsOn?: string }, c: z.RefinementCtx) => {
  if (!e.startsOn || !e.endsOn) return;
  if (e.endsOn < e.startsOn)
    c.addIssue({ code: 'custom', path: ['endsOn'], message: 'Ends before it starts' });
  else if (daysBetween(e.startsOn, e.endsOn) + 1 > EXAM_MAX_DAYS)
    c.addIssue({ code: 'custom', path: ['endsOn'], message: `Up to ${EXAM_MAX_DAYS} days` });
};

export const ExamInputSchema = z
  .object({
    yearId: z.uuid(),
    name: ExamName,
    kind: z.enum(EXAM_KINDS),
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema,
  })
  .superRefine(checkDays);
export type ExamInput = z.input<typeof ExamInputSchema>;

export const ExamPatchSchema = z
  .object({
    name: ExamName.optional(),
    kind: z.enum(EXAM_KINDS).optional(),
    startsOn: IsoDateSchema.optional(),
    endsOn: IsoDateSchema.optional(),
  })
  .superRefine(checkDays);
export type ExamPatch = z.input<typeof ExamPatchSchema>;

export const ExamIdParamsSchema = z.object({ id: z.uuid() });
export const ExamClassParamsSchema = z.object({ id: z.uuid(), classId: z.uuid() });
export const ExamListQuerySchema = z.object({ yearId: z.uuid().optional() });

export const ExamSchema = z.object({
  id: z.uuid(),
  yearId: z.uuid(),
  name: z.string(),
  kind: z.enum(EXAM_KINDS),
  startsOn: IsoDateSchema,
  endsOn: IsoDateSchema,
  /** Classes with at least one paper. */
  classes: z.number().int(),
  papers: z.number().int(),
  updatedAt: z.string(),
});
export type Exam = z.infer<typeof ExamSchema>;

const YearRef = z.object({ id: z.uuid(), label: z.string() });

export const ExamListSchema = z.object({
  /** The year shown (default: the current one); null when the school has none yet. */
  year: YearRef.nullable(),
  years: z.array(YearRef.extend({ isCurrent: z.boolean() })),
  /** By first day. */
  data: z.array(ExamSchema),
  canManage: z.boolean(),
});
export type ExamList = z.infer<typeof ExamListSchema>;

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');
const Marks = z
  .number()
  .int('Whole marks only')
  .min(0, '0 or more')
  .max(EXAM_MAX_MARKS, `Up to ${EXAM_MAX_MARKS}`);

export const ExamPaperInputSchema = z
  .object({
    subjectId: z.uuid(),
    date: IsoDateSchema,
    startTime: TimeSchema.nullish().transform((v) => v ?? null),
    durationMin: z
      .number()
      .int('Whole minutes')
      .min(EXAM_DURATION_MIN, `At least ${EXAM_DURATION_MIN} minutes`)
      .max(EXAM_DURATION_MAX, `Up to ${EXAM_DURATION_MAX} minutes`)
      .nullish()
      .transform((v) => v ?? null),
    maxMarks: Marks.min(1, 'At least 1'),
    passMarks: Marks.nullish().transform((v) => v ?? null),
  })
  .superRefine((p, c) => {
    if (p.passMarks !== null && p.passMarks > p.maxMarks)
      c.addIssue({ code: 'custom', path: ['passMarks'], message: 'More than the max marks' });
  });
export type ExamPaperInput = z.input<typeof ExamPaperInputSchema>;

export const ExamPapersPutSchema = z.object({
  papers: z.array(ExamPaperInputSchema).max(40),
});
export type ExamPapersPut = z.input<typeof ExamPapersPutSchema>;

export const ExamPaperSchema = z.object({
  id: z.uuid(),
  subjectId: z.uuid(),
  date: IsoDateSchema,
  startTime: z.string().nullable(),
  durationMin: z.number().int().nullable(),
  maxMarks: z.number().int(),
  passMarks: z.number().int().nullable(),
});
export type ExamPaper = z.infer<typeof ExamPaperSchema>;

export const ExamClassSheetSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  /** The subjects the class takes (catalog order: code). */
  subjects: z.array(
    z.object({ id: z.uuid(), code: z.string(), name: z.string(), isOptional: z.boolean() }),
  ),
  /** By date, then start time. */
  papers: z.array(ExamPaperSchema),
});
export type ExamClassSheet = z.infer<typeof ExamClassSheetSchema>;

export const ExamDetailSchema = z.object({
  exam: ExamSchema,
  year: YearRef,
  /** Every class of the exam's year in ladder order. */
  classes: z.array(ExamClassSheetSchema),
  canManage: z.boolean(),
});
export type ExamDetail = z.infer<typeof ExamDetailSchema>;

/** Minutes since midnight for "HH:MM". */
export const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * Indexes of timed papers that overlap another timed paper on the same day. A paper without a
 * duration counts as one minute long (it still can't start while another is running).
 */
export function overlappingPapers(
  papers: Array<{ date: string; startTime?: string | null; durationMin?: number | null }>,
): number[] {
  const hit = new Set<number>();
  papers.forEach((a, i) => {
    if (!a.startTime) return;
    const aStart = minutesOf(a.startTime);
    const aEnd = aStart + (a.durationMin ?? 1);
    papers.forEach((b, j) => {
      if (j <= i || !b.startTime || b.date !== a.date) return;
      const bStart = minutesOf(b.startTime);
      const bEnd = bStart + (b.durationMin ?? 1);
      if (aStart < bEnd && bStart < aEnd) hit.add(i).add(j);
    });
  });
  return [...hit].sort((x, y) => x - y);
}
