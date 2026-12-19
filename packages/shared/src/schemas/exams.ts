import { z } from 'zod';
import { IsoDateSchema } from './settings.js';
import { PhotoUploadSchema } from './students.js';

export const EXAMS_PERMISSIONS = {
  /** See exams and date sheets. */
  examRead: 'exams:exam:read',
  /** Add, change and remove exams and date sheets. */
  examManage: 'exams:exam:manage',
  /** Put a paper on a day the school is closed, with a reason (principal). */
  closedDayOverride: 'exams:datesheet:override',
  /** Enter marks: own-class = the subjects and sections the teacher teaches (exams.md §13). */
  marksEnter: 'exams:marks:enter',
  /** Check submitted marks: own-class = sections the user is class teacher of. */
  marksCheck: 'exams:marks:check',
  /** Lock checked marks, send them back, unlock locked ones (principal). */
  marksLock: 'exams:marks:lock',
  /** See computed results: own-class = sections the user is class teacher of. */
  resultsRead: 'exams:results:read',
  /** Publish a result for a class once its marks are locked, unpublish with a reason. */
  resultsPublish: 'exams:results:publish',
  /** Parents: their own children's published results (scope own-children). */
  childRead: 'exams:child:read',
  /** Report card PDFs of published classes: own-class = sections the user is class teacher of. */
  reportCardPrint: 'exams:reportcard:print',
  /** Print hall tickets for an exam (own-class = sections the user is class teacher of). */
  hallTicketPrint: 'exams:hallticket:print',
  /** What goes on the school's report card (attendance, remarks, rank, signature, logo). */
  reportCardManage: 'exams:reportcard:manage',
  /**
   * Class teacher remarks and co-scholastic grades for the card: own-class = sections the user
   * is class teacher of.
   */
  remarksWrite: 'exams:remarks:write',
} as const;

export const EXAMS_FLAGS = {
  /** Parents see published results in the app and are told when they come out. */
  parentResults: 'exams.parent_results',
  /** Parents download their child's hall tickets for upcoming exams. */
  parentHallTickets: 'exams.parent_hall_tickets',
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
  /** When the date sheet was published to staff and parents; null = only the office sees it. */
  publishedAt: z.string().nullable(),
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

export const PAPER_PARTS_MAX = 4;
export const PaperPartSchema = z.object({
  name: z.string().trim().min(1, 'Name the part').max(30, 'Up to 30 characters'),
  maxMarks: Marks.min(1, 'At least 1'),
});
export type PaperPart = z.infer<typeof PaperPartSchema>;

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
    /**
     * Parts (theory, practical, internal…, slice 10): none, or 2–4 whose max marks add up to the
     * paper's. Marks are entered part by part; the paper's marks are the parts added up.
     */
    parts: z
      .array(PaperPartSchema)
      .max(PAPER_PARTS_MAX, `Up to ${PAPER_PARTS_MAX} parts`)
      .default([]),
  })
  .superRefine((p, c) => {
    if (p.passMarks !== null && p.passMarks > p.maxMarks)
      c.addIssue({ code: 'custom', path: ['passMarks'], message: 'More than the max marks' });
    if (p.parts.length === 1)
      c.addIssue({ code: 'custom', path: ['parts'], message: 'At least 2 parts, or none' });
    if (p.parts.length > 1) {
      const sum = p.parts.reduce((n, x) => n + x.maxMarks, 0);
      if (sum !== p.maxMarks)
        c.addIssue({
          code: 'custom',
          path: ['parts'],
          message: `The parts add up to ${sum}, not ${p.maxMarks}`,
        });
      const seen = new Set<string>();
      p.parts.forEach((x, i) => {
        const k = x.name.toLowerCase();
        if (seen.has(k))
          c.addIssue({ code: 'custom', path: ['parts', i, 'name'], message: 'Used twice' });
        seen.add(k);
      });
    }
  });
export type ExamPaperInput = z.input<typeof ExamPaperInputSchema>;

export const ExamPapersPutSchema = z.object({
  papers: z.array(ExamPaperInputSchema).max(40),
  /** Needed when a paper is put on a closed day (principal only). */
  closedDayReason: z.string().trim().min(3, 'At least 3 characters').max(200).optional(),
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
  /** Empty = marks entered for the whole paper. */
  parts: z.array(z.object({ name: z.string(), maxMarks: z.number().int() })),
  /** Why the principal put it on a closed day. */
  closedDayReason: z.string().nullable(),
});
export type ExamPaper = z.infer<typeof ExamPaperSchema>;

export const ExamClassSheetSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  /** Its sections (for hall tickets per section). */
  sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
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
  /** Days of the exam the school calendar closes, with why. */
  closedDays: z.array(z.object({ date: IsoDateSchema, why: z.string() })),
  canManage: z.boolean(),
  /** May put a paper on a closed day, with a reason. */
  canOverrideClosed: z.boolean(),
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

const MarkValue = z
  .number()
  .min(0, '0 or more')
  .max(EXAM_MAX_MARKS)
  .refine((n) => Number.isInteger(n * 2), 'Whole or half marks only')
  .nullable();
export const PartMarkSchema = z
  .object({
    part: z
      .number()
      .int()
      .min(0)
      .max(PAPER_PARTS_MAX - 1),
    marks: MarkValue,
    code: z.enum(MARK_CODES).nullable(),
  })
  .refine((m) => m.marks === null || m.code === null, {
    path: ['code'],
    message: 'Marks or a code, not both',
  });

/**
 * A paper's mark from its parts (exams.md §13 (25)–(28)): null (pending) until every part has
 * marks or a code. AB counts 0; every part AB → AB. ML / EX on every part → ML (or EX when none
 * is ML); ML / EX on some parts only → pending, so it's fixed before submitting.
 */
export function paperFromParts(cells: Array<MarkCell | null | undefined>): MarkCell | null {
  if (!cells.length || cells.some((c) => !c || (c.marks === null && c.code === null))) return null;
  const all = cells as MarkCell[];
  const leftOut = all.filter((c) => c.code === 'ML' || c.code === 'EX');
  if (leftOut.length === all.length)
    return { marks: null, code: leftOut.some((c) => c.code === 'ML') ? 'ML' : 'EX' };
  if (leftOut.length) return null;
  if (all.every((c) => c.code === 'AB')) return { marks: null, code: 'AB' };
  return { marks: all.reduce((n, c) => n + (c.marks ?? 0), 0), code: null };
}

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
    /**
     * Papers with parts (slice 10): the changed parts, by position; marks and code above stay
     * null. A part with both null is cleared.
     */
    parts: z.array(PartMarkSchema).max(PAPER_PARTS_MAX).optional(),
  })
  .refine((m) => m.marks === null || m.code === null, {
    path: ['code'],
    message: 'Marks or a code, not both',
  })
  .refine((m) => !m.parts || (m.marks === null && m.code === null), {
    path: ['parts'],
    message: 'Enter the parts, not the paper',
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
  /** The paper's parts (slice 10); empty = one mark per student. */
  parts: z.array(z.object({ name: z.string(), maxMarks: z.number().int() })),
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
      /** The paper's mark (with parts: worked out from them; null both = pending). */
      marks: z.number().nullable(),
      code: z.enum(MARK_CODES).nullable(),
      /** Papers with parts: each part's mark, by position (null both = not entered). */
      parts: z
        .array(z.object({ marks: z.number().nullable(), code: z.enum(MARK_CODES).nullable() }))
        .nullable(),
    }),
  ),
});
export type MarkSheet = z.infer<typeof MarkSheetSchema>;

// ── Grading (slice 4) ────────────────────────────────────────────────────────

/** One band: from `minPercent` % (inclusive) up to the next band → `grade`. */
export const GradeBandSchema = z.object({
  minPercent: z.number().int('Whole %').min(0, '0 or more').max(100, 'Up to 100'),
  grade: z.string().trim().min(1, 'Required').max(4, 'Up to 4 characters'),
  point: z
    .number()
    .min(0)
    .max(10, 'Up to 10')
    .refine((n) => Number.isInteger(n * 10), 'One decimal at most')
    .nullish()
    .transform((v) => v ?? null),
  remark: z
    .string()
    .trim()
    .max(30, 'Up to 30 characters')
    .nullish()
    .transform((v) => v || null),
});
export type GradeBand = z.output<typeof GradeBandSchema>;

export const GradeScaleInputSchema = z
  .object({
    name: z.string().trim().min(2, 'At least 2 characters').max(40, 'Up to 40 characters'),
    bands: z.array(GradeBandSchema).min(2, 'At least 2 bands').max(15, 'Up to 15 bands'),
    classNames: z.array(z.string().trim().min(1).max(30)).max(30).default([]),
    isDefault: z.boolean().default(false),
  })
  .superRefine((s, c) => {
    const mins = new Set<number>();
    const grades = new Set<string>();
    s.bands.forEach((b, i) => {
      if (mins.has(b.minPercent))
        c.addIssue({ code: 'custom', path: ['bands', i, 'minPercent'], message: 'Used twice' });
      mins.add(b.minPercent);
      const g = b.grade.toUpperCase();
      if (grades.has(g))
        c.addIssue({ code: 'custom', path: ['bands', i, 'grade'], message: 'Used twice' });
      grades.add(g);
    });
    if (!mins.has(0))
      c.addIssue({
        code: 'custom',
        path: ['bands'],
        message: 'The lowest band must start at 0 %',
      });
    if (new Set(s.classNames.map((n) => n.toLowerCase())).size !== s.classNames.length)
      c.addIssue({ code: 'custom', path: ['classNames'], message: 'A class is listed twice' });
  });
export type GradeScaleInput = z.input<typeof GradeScaleInputSchema>;

export const GradeScaleSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Highest first. */
  bands: z.array(
    z.object({
      minPercent: z.number().int(),
      grade: z.string(),
      point: z.number().nullable(),
      remark: z.string().nullable(),
    }),
  ),
  classNames: z.array(z.string()),
  isDefault: z.boolean(),
  updatedAt: z.string(),
});
export type GradeScale = z.infer<typeof GradeScaleSchema>;

export const GradingRulesSchema = z.object({
  /** Overall % needed to pass (§13 (6)). */
  overallPassPercent: z.number().int().min(0, '0 or more').max(100, 'Up to 100'),
  /** Failed papers that still count as compartment (0 = none). */
  compartmentMaxPapers: z.number().int().min(0, '0 or more').max(5, 'Up to 5'),
});
export type GradingRules = z.infer<typeof GradingRulesSchema>;

export const GradingSchema = z.object({
  scales: z.array(GradeScaleSchema),
  /** Class names of the current year in ladder order (to choose from). */
  classNames: z.array(z.string()),
  rules: GradingRulesSchema,
  canManage: z.boolean(),
});
export type Grading = z.infer<typeof GradingSchema>;

export const GradeScaleIdParamsSchema = z.object({ scaleId: z.uuid() });

/** The band a percentage falls in (bands in any order; highest `minPercent` ≤ percent wins). */
export function gradeFor<B extends { minPercent: number }>(percent: number, bands: B[]): B | null {
  let best: B | null = null;
  for (const b of bands)
    if (percent >= b.minPercent && (!best || b.minPercent > best.minPercent)) best = b;
  return best;
}

/** Ready-made scales the office can start from (§13 (5)). */
export const GRADE_PRESETS: ReadonlyArray<{ key: string; name: string; bands: GradeBand[] }> = [
  {
    key: 'eight-point',
    name: '8-point (A1–E)',
    bands: [
      { minPercent: 91, grade: 'A1', point: 10, remark: 'Outstanding' },
      { minPercent: 81, grade: 'A2', point: 9, remark: 'Excellent' },
      { minPercent: 71, grade: 'B1', point: 8, remark: 'Very good' },
      { minPercent: 61, grade: 'B2', point: 7, remark: 'Good' },
      { minPercent: 51, grade: 'C1', point: 6, remark: 'Above average' },
      { minPercent: 41, grade: 'C2', point: 5, remark: 'Average' },
      { minPercent: 33, grade: 'D', point: 4, remark: 'Pass' },
      { minPercent: 0, grade: 'E', point: null, remark: 'Needs improvement' },
    ],
  },
  {
    key: 'five-letter',
    name: 'Simple A–E',
    bands: [
      { minPercent: 80, grade: 'A', point: null, remark: 'Excellent' },
      { minPercent: 60, grade: 'B', point: null, remark: 'Very good' },
      { minPercent: 45, grade: 'C', point: null, remark: 'Good' },
      { minPercent: 33, grade: 'D', point: null, remark: 'Pass' },
      { minPercent: 0, grade: 'E', point: null, remark: 'Needs improvement' },
    ],
  },
];

// ── Results (slice 5) ────────────────────────────────────────────────────────

/** Most parts a result can have, and exams in one part (exams.md §13 (7)). */
export const RESULT_MAX_PARTS = 10;
export const RESULT_MAX_PART_EXAMS = 6;

/** One part of a result: one exam, or several (all averaged, or the best N per subject). */
export const ResultPartInputSchema = z
  .object({
    examIds: z
      .array(z.uuid())
      .min(1, 'Pick an exam')
      .max(RESULT_MAX_PART_EXAMS, `Up to ${RESULT_MAX_PART_EXAMS} exams`),
    weight: z.number().int('Whole %').min(1, 'At least 1 %').max(100, 'Up to 100 %'),
    /** Count only the best N exams of this part, per subject; null = every exam (averaged). */
    bestOf: z
      .number()
      .int()
      .min(1, 'At least 1')
      .nullish()
      .transform((v) => v ?? null),
  })
  .superRefine((p, c) => {
    if (p.bestOf !== null && p.bestOf >= p.examIds.length)
      c.addIssue({
        code: 'custom',
        path: ['bestOf'],
        message:
          p.examIds.length < 2 ? 'Pick two or more exams first' : `Fewer than ${p.examIds.length}`,
      });
  });
export type ResultPartInput = z.input<typeof ResultPartInputSchema>;

const ResultBody = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(60, 'Up to 60 characters'),
  parts: z
    .array(ResultPartInputSchema)
    .min(1, 'Add an exam')
    .max(RESULT_MAX_PARTS, `Up to ${RESULT_MAX_PARTS} parts`),
});
const checkParts = (
  r: { parts: Array<{ examIds: string[]; weight: number }> },
  c: z.RefinementCtx,
) => {
  const total = r.parts.reduce((n, p) => n + p.weight, 0);
  if (total !== 100)
    c.addIssue({
      code: 'custom',
      path: ['parts'],
      message: `Weights add up to ${total} %, not 100 %`,
    });
  const seen = new Set<string>();
  r.parts.forEach((p, i) =>
    p.examIds.forEach((id) => {
      if (seen.has(id))
        c.addIssue({
          code: 'custom',
          path: ['parts', i, 'examIds'],
          message: 'An exam is used twice',
        });
      seen.add(id);
    }),
  );
};

export const ResultInputSchema = ResultBody.extend({ yearId: z.uuid() }).superRefine(checkParts);
export type ResultInput = z.input<typeof ResultInputSchema>;
export const ResultPutSchema = ResultBody.superRefine(checkParts);
export type ResultPut = z.input<typeof ResultPutSchema>;

export const ResultIdParamsSchema = z.object({ resultId: z.uuid() });
export const ResultSheetQuerySchema = z.object({ sectionId: z.uuid().optional() });

export const ResultSchema = z.object({
  id: z.uuid(),
  yearId: z.uuid(),
  name: z.string(),
  /** In the order given. */
  parts: z.array(
    z.object({
      weight: z.number().int(),
      bestOf: z.number().int().nullable(),
      exams: z.array(z.object({ id: z.uuid(), name: z.string() })),
    }),
  ),
  /** Classes it is published for now (slice 6). */
  publishedClasses: z.number().int(),
  updatedAt: z.string(),
});
export type Result = z.infer<typeof ResultSchema>;

export const ResultListSchema = z.object({
  year: YearRef.nullable(),
  years: z.array(YearRef.extend({ isCurrent: z.boolean() })),
  /** By name. */
  data: z.array(ResultSchema),
  /** The year's exams, by first day (to build results from). */
  exams: z.array(z.object({ id: z.uuid(), name: z.string(), kind: z.enum(EXAM_KINDS) })),
  canManage: z.boolean(),
  /** May open result sheets (`exams:results:read`). */
  canView: z.boolean(),
});
export type ResultList = z.infer<typeof ResultListSchema>;

export const RESULT_OUTCOMES = ['pass', 'compartment', 'fail', 'pending'] as const;
export type ResultOutcome = (typeof RESULT_OUTCOMES)[number];
export const RESULT_OUTCOME_LABEL: Record<ResultOutcome, string> = {
  pass: 'Pass',
  compartment: 'Compartment',
  fail: 'Fail',
  pending: 'Marks missing',
};

const ResultCellSchema = z.object({
  subjectId: z.uuid(),
  /** Weighted %, 2 decimals; null when left out (ML / EX), not written, or marks missing. */
  percent: z.number().nullable(),
  grade: z.string().nullable(),
  /** Pass % the subject needs (weighted from its papers' pass marks); null = none set. */
  passPercent: z.number().nullable(),
  failed: z.boolean(),
  /** A mark is missing on one of its papers. */
  pending: z.boolean(),
  /** One-exam results only: the marks or code as entered. */
  marks: z.number().nullable(),
  maxMarks: z.number().nullable(),
  code: z.enum(MARK_CODES).nullable(),
});
export type ResultCell = z.infer<typeof ResultCellSchema>;

export const ResultSheetSchema = z.object({
  result: ResultSchema,
  /** Sections the caller may see, in ladder order (classes with papers in the result). */
  sections: z.array(
    z.object({ id: z.uuid(), classId: z.uuid(), classLabel: z.string(), sectionName: z.string() }),
  ),
  /** The section shown (null when the caller may see none). */
  section: z.object({ id: z.uuid(), classLabel: z.string(), sectionName: z.string() }).nullable(),
  /** Subjects with a paper in the result (by code). */
  subjects: z.array(SubjectRef),
  scale: z.object({ name: z.string() }).nullable(),
  rules: GradingRulesSchema,
  /** Mark sheets of the section in the result and how many are locked: final once all are. */
  sheets: z.object({ total: z.number().int(), locked: z.number().int() }),
  /** One exam at 100 %: cells carry marks. */
  singleExam: z.boolean(),
  /** Slice 6: is the result out for the section's class, and what the caller may do. */
  publication: z
    .object({
      status: z.enum(['draft', 'published', 'unpublished']),
      published: z.object({ by: z.string(), at: z.string() }).nullable(),
      /** Why it was last unpublished. */
      note: z.string().nullable(),
      /** Mark sheets of the whole class (sections with students) and how many are locked. */
      classSheets: z.object({ total: z.number().int(), locked: z.number().int() }),
      canPublish: z.boolean(),
      canUnpublish: z.boolean(),
    })
    .nullable(),
  /** By roll no. */
  rows: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      rollNo: z.number().int().nullable(),
      cells: z.array(ResultCellSchema),
      percent: z.number().nullable(),
      grade: z.string().nullable(),
      failedSubjects: z.number().int(),
      outcome: z.enum(RESULT_OUTCOMES).nullable(),
    }),
  ),
});
export type ResultSheet = z.infer<typeof ResultSheetSchema>;

/** Rounds a percentage to 2 decimals (what results show and compare). */
export const round2 = (n: number) => Math.round(n * 100 + Number.EPSILON * 100) / 100;

export interface ResultPartDef {
  weight: number;
  bestOf: number | null;
  examIds: string[];
}
export interface ResultPaper {
  maxMarks: number;
  passMarks: number | null;
}

/**
 * One student's result (exams.md §13 (2), (5)–(7); decided 2026-12-04 for weighted results):
 * per subject, each part takes its exams' % (AB = 0; ML / EX left out), the best N when set,
 * averaged; parts are weighted, re-spread over the parts the student wrote. The subject fails when
 * its % is below its pass % (its papers' pass marks ÷ max, weighted the same way) or when every
 * paper counted was AB. Overall % = subject % weighted by the subject's (weighted) max marks, so
 * one exam gives total ÷ total max. Pass needs no failed subject and the overall pass %; up to
 * N failed subjects with the overall % met is compartment; any missing mark is pending.
 */
export function studentResult(input: {
  parts: ResultPartDef[];
  subjectIds: string[];
  paper: (examId: string, subjectId: string) => ResultPaper | undefined;
  mark: (examId: string, subjectId: string) => MarkCell | undefined;
  bands: Array<{ minPercent: number; grade: string }>;
  rules: GradingRules;
}) {
  const { parts, rules } = input;
  const single = parts.length === 1 && parts[0]!.examIds.length === 1;
  const grade = (p: number | null) =>
    p === null || !input.bands.length ? null : (gradeFor(p, input.bands)?.grade ?? null);

  const cells: ResultCell[] = input.subjectIds.map((subjectId) => {
    let pending = false;
    let codes: MarkCode[] = [];
    let allAbsent = true;
    const counted: Array<{ w: number; pct: number; pass: number | null; max: number }> = [];
    for (const part of parts) {
      const taken: Array<{ pct: number; pass: number | null; max: number }> = [];
      for (const examId of part.examIds) {
        const paper = input.paper(examId, subjectId);
        if (!paper) continue;
        const m = input.mark(examId, subjectId);
        if (!m || (m.marks === null && m.code === null)) {
          pending = true;
          continue;
        }
        if (m.code === 'ML' || m.code === 'EX') {
          codes.push(m.code);
          continue;
        }
        const marks = m.code === 'AB' ? 0 : m.marks!;
        if (m.code !== 'AB') allAbsent = false;
        taken.push({
          pct: (marks / paper.maxMarks) * 100,
          pass: paper.passMarks === null ? null : (paper.passMarks / paper.maxMarks) * 100,
          max: paper.maxMarks,
        });
      }
      if (!taken.length) continue;
      const chosen = [...taken].sort((a, b) => b.pct - a.pct).slice(0, part.bestOf ?? taken.length);
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      const passes = chosen.map((x) => x.pass).filter((x): x is number => x !== null);
      counted.push({
        w: part.weight,
        pct: mean(chosen.map((x) => x.pct)),
        pass: passes.length ? mean(passes) : null,
        max: mean(chosen.map((x) => x.max)),
      });
    }
    const only = single ? input.mark(parts[0]!.examIds[0]!, subjectId) : undefined;
    const paper = single ? input.paper(parts[0]!.examIds[0]!, subjectId) : undefined;
    const base = {
      subjectId,
      marks: only?.marks ?? null,
      maxMarks: paper?.maxMarks ?? null,
    };
    if (pending || !counted.length) {
      codes = [...new Set(codes)];
      return {
        ...base,
        percent: null,
        grade: null,
        passPercent: null,
        failed: false,
        pending,
        code: only?.code ?? (codes.length ? (codes.includes('ML') ? 'ML' : 'EX') : null),
      };
    }
    const W = counted.reduce((n, x) => n + x.w, 0);
    const pct = round2(counted.reduce((n, x) => n + x.w * x.pct, 0) / W);
    const withPass = counted.filter((x) => x.pass !== null);
    const passW = withPass.reduce((n, x) => n + x.w, 0);
    const passPercent = withPass.length
      ? round2(withPass.reduce((n, x) => n + x.w * x.pass!, 0) / passW)
      : null;
    return {
      ...base,
      percent: pct,
      grade: grade(pct),
      passPercent,
      failed: allAbsent || (passPercent !== null && pct < passPercent),
      pending: false,
      code: only?.code ?? null,
      // Weighted max marks: how much the subject counts in the overall %.
      _max: counted.reduce((n, x) => n + x.w * x.max, 0) / W,
    } as ResultCell & { _max: number };
  });

  const failedSubjects = cells.filter((c) => c.failed).length;
  if (cells.some((c) => c.pending))
    return {
      cells: cells.map(strip),
      percent: null,
      grade: null,
      failedSubjects,
      outcome: 'pending' as const,
    };
  const scored = cells.filter((c) => c.percent !== null) as Array<ResultCell & { _max: number }>;
  if (!scored.length)
    return { cells: cells.map(strip), percent: null, grade: null, failedSubjects, outcome: null };
  const maxSum = scored.reduce((n, c) => n + c._max, 0);
  const percent = round2(scored.reduce((n, c) => n + c.percent! * c._max, 0) / maxSum);
  const outcome: ResultOutcome =
    percent < rules.overallPassPercent
      ? 'fail'
      : failedSubjects === 0
        ? 'pass'
        : failedSubjects <= rules.compartmentMaxPapers
          ? 'compartment'
          : 'fail';
  return { cells: cells.map(strip), percent, grade: grade(percent), failedSubjects, outcome };
}
const strip = (c: ResultCell & { _max?: number }): ResultCell => {
  const { _max: _m, ...rest } = c;
  return rest;
};

// ── Publishing (slice 6) ─────────────────────────────────────────────────────

export const ResultClassParamsSchema = z.object({ resultId: z.uuid(), classId: z.uuid() });
export const ResultPublishSchema = z
  .object({
    action: z.enum(['publish', 'unpublish']),
    reason: z
      .string()
      .trim()
      .max(300, 'Up to 300 characters')
      .nullish()
      .transform((v) => v || null),
  })
  .superRefine((b, c) => {
    if (b.action === 'unpublish' && (!b.reason || b.reason.length < 3))
      c.addIssue({ code: 'custom', path: ['reason'], message: 'Say why (at least 3 characters)' });
  });
export type ResultPublishInput = z.input<typeof ResultPublishSchema>;

export const ChildResultsParamsSchema = z.object({ studentId: z.uuid() });

/** A parent's view of a child's published results (flag `exams.parent_results`). */
export const ChildResultsSchema = z.object({
  student: z.object({ id: z.uuid(), firstName: z.string() }),
  year: YearRef.nullable(),
  /** Newest published first. */
  results: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      classLabel: z.string(),
      publishedAt: z.string(),
      singleExam: z.boolean(),
      scale: z.object({ name: z.string() }).nullable(),
      subjects: z.array(SubjectRef),
      cells: z.array(ResultCellSchema),
      percent: z.number().nullable(),
      grade: z.string().nullable(),
      failedSubjects: z.number().int(),
      outcome: z.enum(RESULT_OUTCOMES).nullable(),
    }),
  ),
});
export type ChildResults = z.infer<typeof ChildResultsSchema>;

/* ---------- Report cards (slice 7, exams.md §13 (14)–(17)) ---------- */

export const REPORT_CARD_SIGNATURES = ['lines', 'image'] as const;
export type ReportCardSignature = (typeof REPORT_CARD_SIGNATURES)[number];
/** Longest class teacher remark that fits the card. */
export const REMARK_MAX = 300;

/** What the school puts on its report card. */
export const ReportCardSettingsSchema = z.object({
  showAttendance: z.boolean(),
  showRemarks: z.boolean(),
  showRank: z.boolean(),
  /** `lines`: blank lines to sign by hand; `image`: the uploaded principal signature. */
  signature: z.enum(REPORT_CARD_SIGNATURES),
  /** Short-lived links to the uploaded images (null = none). */
  logoUrl: z.string().nullable(),
  signatureUrl: z.string().nullable(),
  canManage: z.boolean(),
});
export type ReportCardSettings = z.infer<typeof ReportCardSettingsSchema>;
export const ReportCardSettingsPutSchema = z.object({
  showAttendance: z.boolean(),
  showRemarks: z.boolean(),
  showRank: z.boolean(),
  signature: z.enum(REPORT_CARD_SIGNATURES),
});
export type ReportCardSettingsPut = z.input<typeof ReportCardSettingsPutSchema>;
/** School logo or principal signature: PNG or JPG (what PDFs can embed), ≤ 2 MB. */
export const ReportCardImageSchema = PhotoUploadSchema;
export const ReportCardImageParamsSchema = z.object({ image: z.enum(['logo', 'signature']) });

/** Class teacher remarks of a section for a result. */
export const ResultRemarksSchema = z.object({
  section: z.object({ id: z.uuid(), classLabel: z.string(), sectionName: z.string() }),
  canWrite: z.boolean(),
  /** The school prints remarks on the card. */
  shown: z.boolean(),
  rows: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      rollNo: z.number().int().nullable(),
      remark: z.string().nullable(),
    }),
  ),
});
export type ResultRemarks = z.infer<typeof ResultRemarksSchema>;
export const ResultRemarksPutSchema = z.object({
  remarks: z
    .array(
      z.object({
        studentId: z.uuid(),
        /** Blank = no remark. */
        remark: z.string().trim().max(REMARK_MAX, `Up to ${REMARK_MAX} characters`),
      }),
    )
    .max(200),
});
export type ResultRemarksPut = z.input<typeof ResultRemarksPutSchema>;
export const ResultSectionParamsSchema = z.object({ resultId: z.uuid(), sectionId: z.uuid() });
/** One student's card, or the whole section's (bulk print) when studentId is left out. */
export const ReportCardQuerySchema = z.object({ studentId: z.uuid().optional() });
export const ChildReportCardParamsSchema = z.object({ studentId: z.uuid(), resultId: z.uuid() });

/**
 * Rank in the section by overall % (ties share a rank: 1, 1, 3). Students without an overall %
 * (marks pending, everything left out) get none.
 */
export function sectionRanks(rows: Array<{ studentId: string; percent: number | null }>) {
  const ranked = rows
    .filter((r): r is { studentId: string; percent: number } => r.percent !== null)
    .sort((a, b) => b.percent - a.percent);
  const out = new Map<string, number>();
  ranked.forEach((r, i) => {
    const prev = ranked[i - 1];
    out.set(r.studentId, prev && prev.percent === r.percent ? out.get(prev.studentId)! : i + 1);
  });
  return out;
}

/* ---------- Co-scholastic areas (slice 8, exams.md §13 (18)–(20)) ---------- */

/** One grade of an area's own scale, best first (e.g. A "Outstanding"). */
export const CoschGradeSchema = z.object({
  grade: z.string().trim().min(1, 'Enter a grade').max(4, 'Up to 4 characters'),
  /** What the grade means, printed nowhere for now (shown to teachers when grading). */
  meaning: z
    .string()
    .trim()
    .max(40, 'Up to 40 characters')
    .nullish()
    .transform((v) => v || null),
});

export const CoschAreaInputSchema = z
  .object({
    name: z.string().trim().min(2, 'At least 2 characters').max(60, 'Up to 60 characters'),
    grades: z.array(CoschGradeSchema).min(2, 'At least 2 grades').max(10, 'Up to 10 grades'),
    /** Classes it applies to, by class name (carries over to next year). Empty = none yet. */
    classNames: z.array(z.string().trim().min(1).max(30)).max(30).default([]),
  })
  .superRefine((a, c) => {
    const seen = new Set<string>();
    a.grades.forEach((g, i) => {
      const k = g.grade.toUpperCase();
      if (seen.has(k))
        c.addIssue({ code: 'custom', path: ['grades', i, 'grade'], message: 'Used twice' });
      seen.add(k);
    });
    if (new Set(a.classNames.map((n) => n.toLowerCase())).size !== a.classNames.length)
      c.addIssue({ code: 'custom', path: ['classNames'], message: 'A class is listed twice' });
  });
export type CoschAreaInput = z.input<typeof CoschAreaInputSchema>;

export const CoschAreaSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  grades: z.array(z.object({ grade: z.string(), meaning: z.string().nullable() })),
  classNames: z.array(z.string()),
  /** Students graded in it (any result): its grades can't drop a used one, it can't be removed. */
  graded: z.number().int(),
});
export type CoschArea = z.infer<typeof CoschAreaSchema>;
export const CoschAreaListSchema = z.object({
  data: z.array(CoschAreaSchema),
  canManage: z.boolean(),
});
export type CoschAreaList = z.infer<typeof CoschAreaListSchema>;
export const CoschAreaIdParamsSchema = z.object({ areaId: z.uuid() });

const ABC = [
  { grade: 'A', meaning: 'Outstanding' },
  { grade: 'B', meaning: 'Very good' },
  { grade: 'C', meaning: 'Fair' },
];
/** Ready-made areas a school starts from (CBSE-style), each with its own grades. */
export const COSCH_STARTERS: Array<{ name: string; grades: typeof ABC }> = [
  { name: 'Work education', grades: ABC },
  { name: 'Art education', grades: ABC },
  { name: 'Health & physical education', grades: ABC },
  { name: 'Discipline', grades: ABC },
];

/** A section's co-scholastic grades for a result: areas of the class × students. */
export const CoschSheetSchema = z.object({
  section: z.object({ id: z.uuid(), classLabel: z.string(), sectionName: z.string() }),
  canWrite: z.boolean(),
  areas: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      grades: z.array(z.object({ grade: z.string(), meaning: z.string().nullable() })),
    }),
  ),
  rows: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      rollNo: z.number().int().nullable(),
      /** areaId → grade */
      grades: z.record(z.string(), z.string()),
    }),
  ),
});
export type CoschSheet = z.infer<typeof CoschSheetSchema>;
export const CoschSheetPutSchema = z.object({
  grades: z
    .array(
      z.object({
        studentId: z.uuid(),
        areaId: z.uuid(),
        /** Null = not graded. */
        grade: z.string().trim().min(1).max(4).nullable(),
      }),
    )
    .max(2000),
});
export type CoschSheetPut = z.input<typeof CoschSheetPutSchema>;

/* ---------- Hall tickets (slice 9, exams.md §13 (21)–(24)) ---------- */

export const HALL_TICKET_INSTRUCTIONS_MAX = 1500;

/** What the school prints on every hall ticket (photo and signature come from elsewhere). */
export const HallTicketSettingsSchema = z.object({
  /** School-written exam rules printed on every ticket; null = none. */
  instructions: z.string().nullable(),
  canManage: z.boolean(),
});
export type HallTicketSettings = z.infer<typeof HallTicketSettingsSchema>;
export const HallTicketSettingsPutSchema = z.object({
  instructions: z
    .string()
    .trim()
    .max(HALL_TICKET_INSTRUCTIONS_MAX, `Up to ${HALL_TICKET_INSTRUCTIONS_MAX} characters`)
    .nullish()
    .transform((v) => v || null),
});
export type HallTicketSettingsPut = z.input<typeof HallTicketSettingsPutSchema>;

export const HallTicketParamsSchema = z.object({ id: z.uuid(), sectionId: z.uuid() });
export const HallTicketQuerySchema = z.object({ studentId: z.uuid().optional() });
export const ChildHallTicketParamsSchema = z.object({ studentId: z.uuid(), examId: z.uuid() });

/** A child's exams with a hall ticket: their class has papers, the last one is today or later. */
export const ChildHallTicketsSchema = z.object({
  data: z.array(
    z.object({
      examId: z.uuid(),
      name: z.string(),
      /** First and last paper of the child's class (YYYY-MM-DD). */
      firstPaperOn: z.string(),
      lastPaperOn: z.string(),
    }),
  ),
});
export type ChildHallTickets = z.infer<typeof ChildHallTicketsSchema>;
