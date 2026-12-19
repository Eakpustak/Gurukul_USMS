import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

export const TIMETABLE_PERMISSIONS = {
  /** See the bell schedules. */
  bellRead: 'timetable:bell:read',
  /** Add, change and remove bell schedules. */
  bellManage: 'timetable:bell:manage',
  /** See any section's weekly grid. */
  gridRead: 'timetable:grid:read',
  /** Build the weekly grid; draft, publish and remove timetable versions. */
  gridManage: 'timetable:grid:manage',
  /** Assign substitutes for an absent teacher's periods; daily list and monthly report. */
  coverManage: 'timetable:cover:manage',
} as const;

/** 1 = Monday … 7 = Sunday (ISO). */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const PERIOD_KINDS = ['period', 'break'] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];
export const MAX_DAY_PLANS = 7;
export const MAX_PERIODS = 16;

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');

/** "08:40" → 520. */
export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
};
/** 520 → "08:40". */
export const fromMinutes = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Weekdays as a short label: [1,2,3,4,5] → "Mon–Fri", [1,3,6] → "Mon, Wed, Sat". */
export function weekdaysLabel(days: readonly number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < d.length;) {
    let j = i;
    while (j + 1 < d.length && d[j + 1] === d[j]! + 1) j++;
    const a = WEEKDAY_SHORT[d[i]! - 1]!;
    const b = WEEKDAY_SHORT[d[j]! - 1]!;
    runs.push(j - i >= 2 ? `${a}–${b}` : j > i ? `${a}, ${b}` : a);
    i = j + 1;
  }
  return runs.join(', ');
}

export const BellPeriodInputSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, 'Give it a name').max(30, 'Up to 30 characters'),
  kind: z.enum(PERIOD_KINDS).default('period'),
  start: TimeSchema,
  end: TimeSchema,
});

export const DayPlanInputSchema = z.object({
  id: z.uuid().optional(),
  weekdays: z
    .array(z.number().int().min(1).max(7))
    .min(1, 'Pick at least one day')
    .max(7)
    .refine((d) => new Set(d).size === d.length, 'A day is listed twice'),
  periods: z
    .array(BellPeriodInputSchema)
    .min(1, 'Add at least one period')
    .max(MAX_PERIODS, `Up to ${MAX_PERIODS} periods and breaks`),
});

export const BellScheduleInputSchema = z
  .object({
    name: z.string().trim().min(2, 'At least 2 characters').max(40, 'Up to 40 characters'),
    classNames: z.array(z.string().trim().min(1).max(30)).max(30).default([]),
    isDefault: z.boolean().default(false),
    plans: z
      .array(DayPlanInputSchema)
      .min(1, 'Add at least one day plan')
      .max(MAX_DAY_PLANS, `Up to ${MAX_DAY_PLANS} day plans`),
  })
  .superRefine((s, c) => {
    if (new Set(s.classNames.map((n) => n.toLowerCase())).size !== s.classNames.length)
      c.addIssue({ code: 'custom', path: ['classNames'], message: 'A class is listed twice' });
    const seenDays = new Map<number, number>();
    const ids = new Set<string>();
    s.plans.forEach((p, i) => {
      if (p.id) {
        if (ids.has(p.id))
          c.addIssue({ code: 'custom', path: ['plans', i, 'id'], message: 'Listed twice' });
        ids.add(p.id);
      }
      for (const d of p.weekdays) {
        const other = seenDays.get(d);
        if (other !== undefined && other !== i) {
          c.addIssue({
            code: 'custom',
            path: ['plans', i, 'weekdays'],
            message: `${WEEKDAY_SHORT[d - 1]} is already in day plan ${other + 1}`,
          });
          break;
        }
        seenDays.set(d, i);
      }
      if (!p.periods.some((x) => x.kind === 'period'))
        c.addIssue({
          code: 'custom',
          path: ['plans', i, 'periods'],
          message: 'A day needs at least one period (not only breaks)',
        });
      const names = new Set<string>();
      let lastEnd = -1;
      p.periods.forEach((x, j) => {
        const at = ['plans', i, 'periods', j];
        if (x.id) {
          if (ids.has(x.id))
            c.addIssue({ code: 'custom', path: [...at, 'id'], message: 'Listed twice' });
          ids.add(x.id);
        }
        const n = x.name.toLowerCase();
        if (names.has(n))
          c.addIssue({ code: 'custom', path: [...at, 'name'], message: 'Used twice on this day' });
        names.add(n);
        const start = toMinutes(x.start);
        const end = toMinutes(x.end);
        if (end <= start)
          c.addIssue({ code: 'custom', path: [...at, 'end'], message: 'Must be after the start' });
        if (start < lastEnd)
          c.addIssue({
            code: 'custom',
            path: [...at, 'start'],
            message: 'Starts before the one above ends',
          });
        lastEnd = Math.max(lastEnd, end);
      });
    });
  });
export type BellScheduleInput = z.input<typeof BellScheduleInputSchema>;

export const BellPeriodSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(PERIOD_KINDS),
  start: z.string(),
  end: z.string(),
});
export type BellPeriod = z.infer<typeof BellPeriodSchema>;

export const BellScheduleSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  classNames: z.array(z.string()),
  isDefault: z.boolean(),
  /** Working days of the schedule's classes (the plans' weekdays), sorted. */
  days: z.array(z.number().int()),
  plans: z.array(
    z.object({
      id: z.uuid(),
      weekdays: z.array(z.number().int()),
      periods: z.array(BellPeriodSchema),
    }),
  ),
  updatedAt: z.string(),
});
export type BellSchedule = z.infer<typeof BellScheduleSchema>;

// ── Versions (slice 3) ───────────────────────────────────────────────────────

export const VERSION_STATUSES = ['draft', 'published'] as const;
/** draft; published and not started (upcoming), in effect today (current) or over (past). */
export const VERSION_STATES = ['draft', 'upcoming', 'current', 'past'] as const;
export type VersionState = (typeof VERSION_STATES)[number];

const VersionName = z
  .string()
  .trim()
  .min(2, 'At least 2 characters')
  .max(40, 'Up to 40 characters');

export const TtVersionSchema = z.object({
  id: z.uuid(),
  yearId: z.uuid(),
  name: z.string(),
  status: z.enum(VERSION_STATUSES),
  state: z.enum(VERSION_STATES),
  /** Planned on a draft (or null); the first day it is in effect once published. */
  startsOn: z.string().nullable(),
  /** Last day in effect: the day before the next published version starts, else the year end. */
  endsOn: z.string().nullable(),
  publishedAt: z.string().nullable(),
  bells: z.number().int(),
  lessons: z.number().int(),
  updatedAt: z.string(),
});
export type TtVersion = z.infer<typeof TtVersionSchema>;

export const TtVersionsSchema = z.object({
  year: z
    .object({ id: z.uuid(), label: z.string(), startDate: z.string(), endDate: z.string() })
    .nullable(),
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
  /** Newest start first, drafts on top; teachers see published versions only. */
  data: z.array(TtVersionSchema),
  /** The version shown by default: in effect today, else the next to start, else a draft. */
  defaultId: z.uuid().nullable(),
  today: z.string(),
  canManage: z.boolean(),
});
export type TtVersions = z.infer<typeof TtVersionsSchema>;

export const TtVersionsQuerySchema = z.object({ yearId: z.uuid().optional() });
export const TtVersionIdParamsSchema = z.object({ id: z.uuid() });
/** Which version a bells / grid call is about; the default version when left out. */
export const VersionQuerySchema = z.object({ versionId: z.uuid().optional() });

export const TtVersionCreateSchema = z.object({
  /** Default: the current year. */
  yearId: z.uuid().optional(),
  name: VersionName,
  startsOn: IsoDateSchema.nullish().transform((v) => v ?? null),
  /**
   * Copy bells and lessons from this version (lessons only within the same year); null starts
   * empty. Default: the year's version in effect today, else its newest, else the latest
   * version of an earlier year (bells only).
   */
  copyFromId: z.uuid().nullable().optional(),
});
export type TtVersionCreate = z.input<typeof TtVersionCreateSchema>;

export const TtVersionUpdateSchema = z.object({
  name: VersionName,
  startsOn: IsoDateSchema.nullable(),
});
export type TtVersionUpdate = z.input<typeof TtVersionUpdateSchema>;

export const BellSchedulesSchema = z.object({
  /** The version shown (null: the year has none yet). */
  version: TtVersionSchema.nullable(),
  data: z.array(BellScheduleSchema),
  /** Class names of the current year in ladder order (to choose from). */
  classNames: z.array(z.string()),
  canManage: z.boolean(),
});
export type BellSchedules = z.infer<typeof BellSchedulesSchema>;

export const BellScheduleIdParamsSchema = z.object({ id: z.uuid() });

/** A sample to start from: Monday–Friday 8 periods with two breaks, Saturday 5 periods. */
export const SAMPLE_BELL_SCHEDULE: z.input<typeof BellScheduleInputSchema> = {
  name: 'Regular',
  classNames: [],
  isDefault: true,
  plans: [
    {
      weekdays: [1, 2, 3, 4, 5],
      periods: [
        { name: 'Assembly', kind: 'break', start: '07:50', end: '08:05' },
        { name: 'Period 1', kind: 'period', start: '08:05', end: '08:45' },
        { name: 'Period 2', kind: 'period', start: '08:45', end: '09:25' },
        { name: 'Period 3', kind: 'period', start: '09:25', end: '10:05' },
        { name: 'Short break', kind: 'break', start: '10:05', end: '10:20' },
        { name: 'Period 4', kind: 'period', start: '10:20', end: '11:00' },
        { name: 'Period 5', kind: 'period', start: '11:00', end: '11:40' },
        { name: 'Lunch', kind: 'break', start: '11:40', end: '12:10' },
        { name: 'Period 6', kind: 'period', start: '12:10', end: '12:50' },
        { name: 'Period 7', kind: 'period', start: '12:50', end: '13:30' },
        { name: 'Period 8', kind: 'period', start: '13:30', end: '14:10' },
      ],
    },
    {
      weekdays: [6],
      periods: [
        { name: 'Assembly', kind: 'break', start: '07:50', end: '08:05' },
        { name: 'Period 1', kind: 'period', start: '08:05', end: '08:45' },
        { name: 'Period 2', kind: 'period', start: '08:45', end: '09:25' },
        { name: 'Period 3', kind: 'period', start: '09:25', end: '10:05' },
        { name: 'Short break', kind: 'break', start: '10:05', end: '10:20' },
        { name: 'Period 4', kind: 'period', start: '10:20', end: '11:00' },
        { name: 'Period 5', kind: 'period', start: '11:00', end: '11:40' },
      ],
    },
  ],
};

// ── Weekly grid (slice 2) ────────────────────────────────────────────────────

/** Most lessons in one cell (a split period). */
export const MAX_CELL_LESSONS = 6;

export const LessonInputSchema = z.object({
  id: z.uuid().optional(),
  subjectId: z.uuid({ message: 'Pick a subject' }),
  teacherId: z.uuid().nullable(),
  group: z
    .string()
    .trim()
    .max(30, 'Up to 30 characters')
    .nullish()
    .transform((v) => v || null),
  /** Every section the lesson is for, this one included; 2+ = combined. */
  sectionIds: z
    .array(z.uuid())
    .min(1)
    .max(12, 'Up to 12 sections together')
    .refine((a) => new Set(a).size === a.length, 'A section is listed twice'),
  /** Also make the teacher the section's subject teacher (only when nobody is). */
  makeSubjectTeacher: z.boolean().default(false),
});

export const CellPutSchema = z
  .object({
    /** The version to change; its default when left out. */
    versionId: z.uuid().optional(),
    weekday: z.number().int().min(1).max(7),
    periodId: z.uuid(),
    lessons: z.array(LessonInputSchema).max(MAX_CELL_LESSONS, `Up to ${MAX_CELL_LESSONS} groups`),
  })
  .superRefine((b, c) => {
    const ids = new Set<string>();
    b.lessons.forEach((l, i) => {
      if (l.id) {
        if (ids.has(l.id))
          c.addIssue({ code: 'custom', path: ['lessons', i, 'id'], message: 'Listed twice' });
        ids.add(l.id);
      }
    });
    if (b.lessons.length < 2) return;
    const groups = new Set<string>();
    b.lessons.forEach((l, i) => {
      if (!l.group)
        c.addIssue({
          code: 'custom',
          path: ['lessons', i, 'group'],
          message: 'Name the group when a period is split',
        });
      else if (groups.has(l.group.toLowerCase()))
        c.addIssue({ code: 'custom', path: ['lessons', i, 'group'], message: 'Used twice' });
      else groups.add(l.group.toLowerCase());
    });
  });
export type CellPut = z.input<typeof CellPutSchema>;

export const GridParamsSchema = z.object({ sectionId: z.uuid() });

const Ref = z.object({ id: z.uuid(), name: z.string() });

export const LessonSchema = z.object({
  id: z.uuid(),
  weekday: z.number().int(),
  periodId: z.uuid(),
  subject: z.object({ id: z.uuid(), code: z.string(), name: z.string() }),
  teacher: Ref.nullable(),
  group: z.string().nullable(),
  sections: z.array(z.object({ id: z.uuid(), label: z.string() })),
});
export type Lesson = z.infer<typeof LessonSchema>;

export const GridSchema = z.object({
  /** The version shown (null: the section's year has none yet). */
  version: TtVersionSchema.nullable(),
  section: z.object({
    id: z.uuid(),
    label: z.string(),
    classId: z.uuid(),
    className: z.string(),
    yearId: z.uuid(),
  }),
  /** The year's sections (ladder order) and the bell each is on. */
  sections: z.array(z.object({ id: z.uuid(), label: z.string(), scheduleId: z.uuid().nullable() })),
  schedule: BellScheduleSchema.nullable(),
  subjects: z.array(
    z.object({ id: z.uuid(), code: z.string(), name: z.string(), teacher: Ref.nullable() }),
  ),
  teachers: z.array(z.object({ id: z.uuid(), name: z.string(), designation: z.string() })),
  lessons: z.array(LessonSchema),
  canManage: z.boolean(),
});
export type Grid = z.infer<typeof GridSchema>;

/** The bell a class uses: the schedule naming it, else the default (null when there is none). */
export function bellFor<S extends { classNames: string[]; isDefault: boolean }>(
  schedules: S[],
  className: string,
): S | null {
  const n = className.toLowerCase();
  return (
    schedules.find((s) => s.classNames.some((x) => x.toLowerCase() === n)) ??
    schedules.find((s) => s.isDefault) ??
    null
  );
}

// ── Teacher views (slice 4) ──────────────────────────────────────────────────

/** One lesson as a teacher sees it: when, what and for whom. */
export const TeacherLessonSchema = z.object({
  id: z.uuid(),
  weekday: z.number().int(),
  periodId: z.uuid(),
  periodName: z.string(),
  start: z.string(),
  end: z.string(),
  subject: z.object({ id: z.uuid(), code: z.string(), name: z.string() }),
  group: z.string().nullable(),
  sections: z.array(z.object({ id: z.uuid(), label: z.string() })),
});
export type TeacherLesson = z.infer<typeof TeacherLessonSchema>;

/** Whose week (default: the caller's own, else the first staff member) in which version. */
export const TeacherWeekQuerySchema = z.object({
  staffId: z.uuid().optional(),
  versionId: z.uuid().optional(),
});

export const TeacherWeekSchema = z.object({
  version: TtVersionSchema.nullable(),
  /** null: the school has no staff yet. */
  teacher: z.object({ id: z.uuid(), name: z.string(), designation: z.string() }).nullable(),
  /** The caller's own staff record, if any (to offer "My timetable"). */
  meId: z.uuid().nullable(),
  /** Active staff, for the picker. */
  teachers: z.array(z.object({ id: z.uuid(), name: z.string(), designation: z.string() })),
  /** Weekdays with lessons or school days of the version's bells, sorted. */
  days: z.array(z.number().int()),
  /** In time order per weekday. */
  lessons: z.array(TeacherLessonSchema),
  /** Teaching periods in the week (a combined or split lesson counts once). */
  periodsPerWeek: z.number().int(),
});
export type TeacherWeek = z.infer<typeof TeacherWeekSchema>;

export const TodayQuerySchema = z.object({ date: IsoDateSchema.optional() });

/** A period the caller takes as a substitute (slice 5). */
export const CoveringSchema = z.object({
  id: z.uuid(),
  start: z.string(),
  end: z.string(),
  periodName: z.string(),
  subjectName: z.string(),
  group: z.string().nullable(),
  sections: z.array(z.string()),
  /** The away teacher. */
  forName: z.string(),
});

export const TodayClassesSchema = z.object({
  date: z.string(),
  /** Whether the caller has a staff record to show classes for. */
  isStaff: z.boolean(),
  /** null: a school day. */
  closed: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('weekly') }),
      z.object({ kind: z.literal('holiday'), title: z.string() }),
      z.object({ kind: z.literal('no-year') }),
      z.object({ kind: z.literal('no-timetable') }),
    ])
    .nullable(),
  version: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  lessons: z.array(TeacherLessonSchema),
  /** Slice 5: periods the caller covers that day as a substitute. */
  covering: z.array(CoveringSchema).default([]),
  /** Slice 5: the caller's own lesson ids someone else covers that day. */
  coveredLessonIds: z.array(z.uuid()).default([]),
});
export type TodayClasses = z.infer<typeof TodayClassesSchema>;

/* ---------- Slice 5: substitutes (timetable.md §13 (8)–(11)) ---------- */

/** Why the teacher is away. */
export const COVER_REASONS = ['leave', 'training', 'duty', 'other'] as const;
export type CoverReason = (typeof COVER_REASONS)[number];
export const COVER_REASON_LABEL: Record<CoverReason, string> = {
  leave: 'On leave',
  training: 'Training',
  duty: 'Other duty',
  other: 'Other',
};

export const CoverDayQuerySchema = z.object({ date: IsoDateSchema });
/** A teacher marked away by hand for a day (training, duty…). */
export const CoverAwaySchema = z.object({ date: IsoDateSchema, staffId: z.uuid() });
export type CoverAway = z.infer<typeof CoverAwaySchema>;

const CoverStaffSchema = z.object({ id: z.uuid(), name: z.string() });

export const CoverSchema = z.object({
  id: z.uuid(),
  substitute: CoverStaffSchema,
  reason: z.enum(COVER_REASONS),
  note: z.string().nullable(),
});

export const CoverPeriodSchema = z.object({
  lessonId: z.uuid(),
  periodName: z.string(),
  start: z.string(),
  end: z.string(),
  subjectName: z.string(),
  group: z.string().nullable(),
  sections: z.array(z.string()),
  /** The substitute, once assigned. */
  cover: CoverSchema.nullable(),
});
export type CoverPeriod = z.infer<typeof CoverPeriodSchema>;

/** The substitution board for a day: each away teacher with their periods. */
export const CoverDaySchema = z.object({
  date: z.string(),
  /** null: a school day with a timetable. */
  closed: TodayClassesSchema.shape.closed,
  version: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  away: z.array(
    z.object({
      staff: CoverStaffSchema,
      /** From approved staff leave (when that module is on). */
      leave: z
        .object({ typeName: z.string(), halfDay: z.enum(['first', 'second']).nullable() })
        .nullable(),
      /** Marked away by hand: can be taken off the list. */
      marked: z.boolean(),
      periods: z.array(CoverPeriodSchema),
    }),
  ),
  /** Teachers to pick from for "add a teacher". */
  teachers: z.array(CoverStaffSchema),
  covered: z.number().int(),
  open: z.number().int(),
});
export type CoverDay = z.infer<typeof CoverDaySchema>;

export const CoverFreeQuerySchema = z.object({ date: IsoDateSchema, lessonId: z.uuid() });
/** Teachers free in a period: no lesson or substitution at that time and not on leave. */
export const CoverFreeSchema = z.object({
  data: z.array(
    CoverStaffSchema.extend({
      designation: z.string(),
      /** Substitutions this week (Mon–Sun), fewest first. */
      thisWeek: z.number().int(),
      /** Teaches one of the lesson's sections already. */
      knowsClass: z.boolean(),
    }),
  ),
});
export type CoverFree = z.infer<typeof CoverFreeSchema>;

export const CoverPutSchema = z.object({
  date: IsoDateSchema,
  lessonId: z.uuid(),
  substituteId: z.uuid(),
  reason: z.enum(COVER_REASONS),
  note: z.string().trim().max(200).nullish(),
});
export type CoverPut = z.infer<typeof CoverPutSchema>;
export const CoverIdParamsSchema = z.object({ id: z.uuid() });

export const CoverReportQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month like 2026-12'),
});
/** Per teacher in a month: substitutions taken and periods of theirs covered. */
export const CoverReportSchema = z.object({
  month: z.string(),
  total: z.number().int(),
  data: z.array(
    z.object({
      staff: CoverStaffSchema,
      taken: z.number().int(),
      coveredFor: z.number().int(),
    }),
  ),
});
export type CoverReport = z.infer<typeof CoverReportSchema>;

/** The caller's substitutions from today for two weeks. */
export const MyCoversSchema = z.object({
  data: z.array(CoveringSchema.extend({ date: z.string() })),
});
export type MyCovers = z.infer<typeof MyCoversSchema>;
