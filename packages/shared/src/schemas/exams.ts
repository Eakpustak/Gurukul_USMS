import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

export const EXAMS_PERMISSIONS = {
  /** See exams and date sheets. */
  examRead: 'exams:exam:read',
  /** Add, change and remove exams and date sheets. */
  examManage: 'exams:exam:manage',
  /** Enter marks: own-class = the subjects and sections the teacher teaches (exams.md §13). */
  marksEnter: 'exams:marks:enter',
  /** Check submitted marks: own-class = sections the user is class teacher of. */
  marksCheck: 'exams:marks:check',
  /** Lock checked marks, send them back, unlock locked ones (principal). */
  marksLock: 'exams:marks:lock',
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

// ── Marks (slice 2) ──────────────────────────────────────────────────────────

/** AB absent (counts 0, fails) · ML medical (left out) · EX exempt (left out). exams.md §13. */
export const MARK_CODES = ['AB', 'ML', 'EX'] as const;
export type MarkCode = (typeof MARK_CODES)[number];
export const MARK_CODE_LABEL: Record<MarkCode, string> = {
  AB: 'Absent',
  ML: 'Medical',
  EX: 'Exempt',
};

export type MarkCell = { marks: number | null; code: MarkCode | null };

/**
 * What a typed or pasted grid cell means: empty → nothing, a code (any case) or a number
 * 0 … max, whole or (with half marks on) in steps of 0.5. A comma decimal ("32,5") is read too.
 */
export function parseMarkCell(
  text: string,
  maxMarks: number,
  halfMarks: boolean,
): { ok: true; value: MarkCell } | { ok: false; message: string } {
  const t = text.trim().toUpperCase();
  if (!t) return { ok: true, value: { marks: null, code: null } };
  if ((MARK_CODES as readonly string[]).includes(t))
    return { ok: true, value: { marks: null, code: t as MarkCode } };
  if (!/^\d+([.,]\d+)?$/.test(t)) return { ok: false, message: 'A number, or AB / ML / EX' };
  const n = Number(t.replace(',', '.'));
  if (n > maxMarks) return { ok: false, message: `More than ${maxMarks}` };
  if (!Number.isInteger(n * 2) || (!halfMarks && !Number.isInteger(n)))
    return { ok: false, message: halfMarks ? 'Whole or half marks only' : 'Whole marks only' };
  return { ok: true, value: { marks: n, code: null } };
}

/** A grid cell's text for a saved mark. */
export const markText = (m: MarkCell) => m.code ?? (m.marks === null ? '' : String(m.marks));

export const ExamSettingsSchema = z.object({
  halfMarks: z.boolean(),
  canManage: z.boolean(),
});
export type ExamSettings = z.infer<typeof ExamSettingsSchema>;
export const ExamSettingsPutSchema = z.object({ halfMarks: z.boolean() });
export type ExamSettingsPut = z.input<typeof ExamSettingsPutSchema>;

export const MarkSheetParamsSchema = z.object({ paperId: z.uuid(), sectionId: z.uuid() });

export const MarkEntrySchema = z
  .object({
    studentId: z.uuid(),
    marks: z
      .number()
      .min(0, '0 or more')
      .max(EXAM_MAX_MARKS)
      .refine((n) => Number.isInteger(n * 2), 'Whole or half marks only')
      .nullable(),
    code: z.enum(MARK_CODES).nullable(),
  })
  .refine((m) => m.marks === null || m.code === null, {
    path: ['code'],
    message: 'Marks or a code, not both',
  });
export type MarkEntry = z.input<typeof MarkEntrySchema>;

/** Changed rows only; marks and code both null clears the student's mark. */
export const MarkSheetPutSchema = z.object({
  marks: z.array(MarkEntrySchema).min(1).max(200),
});
export type MarkSheetPut = z.input<typeof MarkSheetPutSchema>;

/** draft → submitted (subject teacher) → checked (class teacher) → locked (principal). §13 (3). */
export const SHEET_STATUSES = ['draft', 'submitted', 'checked', 'locked'] as const;
export type SheetStatus = (typeof SHEET_STATUSES)[number];
export const SHEET_STATUS_LABEL: Record<SheetStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  checked: 'Checked',
  locked: 'Locked',
};
export const SHEET_ACTIONS = ['submit', 'check', 'return', 'lock', 'unlock'] as const;
export type SheetAction = (typeof SHEET_ACTIONS)[number];
/** Actions that need a reason (shown to whoever fixes the marks). */
export const SHEET_ACTIONS_WITH_REASON: readonly SheetAction[] = ['return', 'unlock'];

export const SheetActionSchema = z
  .object({
    action: z.enum(SHEET_ACTIONS),
    reason: z
      .string()
      .trim()
      .max(300, 'Up to 300 characters')
      .nullish()
      .transform((v) => v || null),
  })
  .superRefine((b, c) => {
    if (SHEET_ACTIONS_WITH_REASON.includes(b.action) && (!b.reason || b.reason.length < 3))
      c.addIssue({ code: 'custom', path: ['reason'], message: 'Say what needs fixing' });
  });
export type SheetActionInput = z.input<typeof SheetActionSchema>;

const SubjectRef = z.object({ id: z.uuid(), code: z.string(), name: z.string() });
const Stamp = z.object({ by: z.string(), at: z.string() }).nullable();

/** One mark sheet: a paper for one section of its class. */
export const MarkSheetSummarySchema = z.object({
  paperId: z.uuid(),
  subject: SubjectRef,
  classId: z.uuid(),
  classLabel: z.string(),
  sectionId: z.uuid(),
  sectionName: z.string(),
  date: IsoDateSchema,
  maxMarks: z.number().int(),
  /** Students on the sheet now. */
  students: z.number().int(),
  /** Of them, with marks or a code. */
  entered: z.number().int(),
  status: z.enum(SHEET_STATUSES),
});
export type MarkSheetSummary = z.infer<typeof MarkSheetSummarySchema>;

export const MarkSheetListSchema = z.object({
  exam: ExamSchema,
  /** Sheets the caller may enter, by class, section, then date. */
  data: z.array(MarkSheetSummarySchema),
});
export type MarkSheetList = z.infer<typeof MarkSheetListSchema>;

export const MarkSheetSchema = z.object({
  exam: ExamSchema,
  sheet: MarkSheetSummarySchema,
  passMarks: z.number().int().nullable(),
  halfMarks: z.boolean(),
  /** Marks can't be entered before the paper's day. */
  open: z.boolean(),
  /** The caller may change marks now (open, draft, and their sheet). */
  canEdit: z.boolean(),
  /** What the caller may do with the sheet now. */
  actions: z.array(z.enum(SHEET_ACTIONS)),
  submitted: Stamp,
  checked: Stamp,
  locked: Stamp,
  /** Why it was last sent back or unlocked. */
  note: z.string().nullable(),
  /** By roll no.; students marked here who have since left the section come last. */
  rows: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      rollNo: z.number().int().nullable(),
      /** False: no longer in this section (their mark is kept, read-only). */
      inSection: z.boolean(),
      marks: z.number().nullable(),
      code: z.enum(MARK_CODES).nullable(),
    }),
  ),
});
export type MarkSheet = z.infer<typeof MarkSheetSchema>;
