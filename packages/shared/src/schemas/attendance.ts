import { z } from 'zod';
import { CORRECTION_STATUSES } from './corrections.js';
import { IsoDateSchema } from './settings.js';

export const ATTENDANCE_PERMISSIONS = {
  read: 'attendance:session:read',
  /** Take or change today's attendance. */
  mark: 'attendance:session:mark',
  /** Change a past day — reason required, audited. */
  amend: 'attendance:session:amend',
  /** A parent's view of their own children's attendance (scope own-children). */
  childRead: 'attendance:child:read',
  /** A parent asks for leave for their own child. */
  leaveRequest: 'attendance:leave:request',
  /** Approve or reject leave requests (own-class: own sections). */
  leaveReview: 'attendance:leave:review',
  /** Ask the office to change a past, already marked day (own-class: own sections). */
  correctionRequest: 'attendance:correction:request',
} as const;

export const ATTENDANCE_FLAGS = {
  /** In-app alert to a child's parents when the child is marked absent today. */
  absenceAlerts: 'attendance.absence-alerts',
} as const;

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'half_day', 'leave'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const AttendanceStatusSchema = z.enum(ATTENDANCE_STATUSES);

export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: 'Present',
  absent: 'Absent',
  late: 'Late',
  half_day: 'Half-day',
  leave: 'Leave',
};

/** One-letter codes for compact cells (registers, chips). */
export const ATTENDANCE_STATUS_SHORT: Record<AttendanceStatus, string> = {
  present: 'P',
  absent: 'A',
  late: 'L',
  half_day: 'H',
  leave: 'Lv',
};

export const AttendanceCountsSchema = z.object({
  present: z.number().int(),
  absent: z.number().int(),
  late: z.number().int(),
  half_day: z.number().int(),
  leave: z.number().int(),
});
export type AttendanceCounts = z.infer<typeof AttendanceCountsSchema>;

export const emptyCounts = (): AttendanceCounts => ({
  present: 0,
  absent: 0,
  late: 0,
  half_day: 0,
  leave: 0,
});

export const ClosedDaySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('weekly') }),
  z.object({ kind: z.literal('holiday'), title: z.string() }),
  z.object({ kind: z.literal('no-year') }),
  z.object({ kind: z.literal('future') }),
]);
export type ClosedDay = z.infer<typeof ClosedDaySchema>;

/* -------------------------------------------------------------------- day */

export const AttendanceDayQuerySchema = z.object({ date: IsoDateSchema.optional() });

export const AttendanceDaySectionSchema = z.object({
  sectionId: z.uuid(),
  classLabel: z.string(),
  sectionName: z.string(),
  sortOrder: z.number().int(),
  students: z.number().int(),
  /** Whether the caller takes this section's attendance (class teacher or office). */
  canMark: z.boolean(),
  marked: z.object({ submittedAt: z.string(), counts: AttendanceCountsSchema }).nullable(),
});
export type AttendanceDaySection = z.infer<typeof AttendanceDaySectionSchema>;

export const AttendanceDaySchema = z.object({
  date: IsoDateSchema,
  today: IsoDateSchema,
  open: z.boolean(),
  closed: ClosedDaySchema.nullable(),
  sections: z.array(AttendanceDaySectionSchema),
});
export type AttendanceDay = z.infer<typeof AttendanceDaySchema>;

/* ---------------------------------------------------------------- sheet */

export const AttendanceSheetParamsSchema = z.object({
  sectionId: z.uuid(),
  date: IsoDateSchema,
});

export const AttendanceSheetRowSchema = z.object({
  studentId: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  rollNo: z.number().int().nullable(),
  status: AttendanceStatusSchema.nullable(),
  note: z.string().nullable(),
  /** Approved leave covers this day. */
  onLeave: z.boolean(),
  /** Handed over on a gate pass that day (visitors): HH:MM and who collected them. */
  leftEarly: z.object({ at: z.string(), with: z.string() }).nullable(),
});
export type AttendanceSheetRow = z.infer<typeof AttendanceSheetRowSchema>;

export const AttendanceSheetSchema = z.object({
  sectionId: z.uuid(),
  classLabel: z.string(),
  sectionName: z.string(),
  date: IsoDateSchema,
  open: z.boolean(),
  closed: ClosedDaySchema.nullable(),
  /** The caller may save this day. */
  canEdit: z.boolean(),
  /** Saving changes a past day: a reason is required. */
  needsReason: z.boolean(),
  /** The caller can't change this past day but may ask for a correction. */
  canRequestCorrection: z.boolean(),
  /** Correction requests for this day still waiting for a decision. */
  pendingCorrections: z.number().int(),
  marked: z
    .object({ submittedAt: z.string(), updatedAt: z.string(), counts: AttendanceCountsSchema })
    .nullable(),
  rows: z.array(AttendanceSheetRowSchema),
});
export type AttendanceSheet = z.infer<typeof AttendanceSheetSchema>;

export const AttendanceSaveSchema = z.object({
  records: z
    .array(
      z.object({
        studentId: z.uuid(),
        status: AttendanceStatusSchema,
        note: z.string().trim().max(200).nullish(),
      }),
    )
    .min(1, 'Mark at least one student')
    .max(500),
  /** Required when changing a past day. */
  reason: z.string().trim().min(3, 'Say why this day is being changed').max(300).optional(),
});
export type AttendanceSave = z.input<typeof AttendanceSaveSchema>;

/* ---------------------------------------------------------- parent view */

export const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

export const ChildAttendanceParamsSchema = z.object({ studentId: z.uuid() });
export const ChildAttendanceQuerySchema = z.object({ month: MonthSchema.optional() });

export const ChildAttendanceSchema = z.object({
  studentId: z.uuid(),
  month: MonthSchema,
  /** The school's today (IST). */
  today: IsoDateSchema,
  /** Today: open or closed, and the child's mark once the class is marked. */
  todayStatus: z.object({
    open: z.boolean(),
    closed: ClosedDaySchema.nullable(),
    status: AttendanceStatusSchema.nullable(),
  }),
  /** School days of the month up to today, with the mark (null = not marked). Closed days left out. */
  days: z.array(z.object({ date: IsoDateSchema, status: AttendanceStatusSchema.nullable() })),
  /** Marks this month. */
  counts: AttendanceCountsSchema,
});
export type ChildAttendance = z.infer<typeof ChildAttendanceSchema>;

/** Payload of `attendance.marked` (outbox). */
export interface AttendanceMarkedEvent {
  sessionId: string;
  sectionId: string;
  date: string;
  absentStudentIds: string[];
  /** Students who were absent before this save and no longer are. */
  clearedStudents?: Array<{ studentId: string; status: AttendanceStatus }>;
  amended: boolean;
}

/* -------------------------------------------------------- leave requests */

export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: 'Waiting',
  approved: 'Approved',
  rejected: 'Not approved',
  withdrawn: 'Withdrawn',
};
/** Longest leave one request may cover (calendar days, inclusive). */
export const LEAVE_MAX_DAYS = 30;
/** How far back a request may start (e.g. after a sick day). */
export const LEAVE_BACKDATE_DAYS = 7;
/** How far ahead a request may end. */
export const LEAVE_AHEAD_DAYS = 90;
export const LEAVE_REASON_MAX = 500;

export const LeaveRequestCreateSchema = z
  .object({
    studentId: z.uuid(),
    fromDate: IsoDateSchema,
    toDate: IsoDateSchema,
    reason: z
      .string()
      .trim()
      .min(3, 'Say why the leave is needed')
      .max(LEAVE_REASON_MAX, `Keep it under ${LEAVE_REASON_MAX} characters`),
  })
  .refine((v) => v.toDate >= v.fromDate, {
    path: ['toDate'],
    message: 'The last day must be on or after the first day',
  });
export type LeaveRequestCreate = z.input<typeof LeaveRequestCreateSchema>;

export const LeaveDecisionSchema = z.object({
  note: z.string().trim().max(300, 'Keep the note under 300 characters').optional(),
});
export type LeaveDecision = z.input<typeof LeaveDecisionSchema>;

export const LeaveIdParamsSchema = z.object({ id: z.uuid() });
export const LeaveMineQuerySchema = z.object({ studentId: z.uuid().optional() });
export const LeaveReviewQuerySchema = z.object({
  status: z.enum(LEAVE_STATUSES).default('pending'),
});

export const LeaveRequestSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  studentName: z.string(),
  classLabel: z.string().nullable(),
  sectionName: z.string().nullable(),
  fromDate: IsoDateSchema,
  toDate: IsoDateSchema,
  /** School days the request covers (weekly offs and holidays don't count). */
  schoolDays: z.number().int(),
  reason: z.string(),
  status: z.enum(LEAVE_STATUSES),
  requestedBy: z.string().nullable(),
  requestedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  /** The caller may approve / reject it now. */
  canDecide: z.boolean(),
  /** The caller may withdraw it now. */
  canWithdraw: z.boolean(),
});
export type LeaveRequest = z.infer<typeof LeaveRequestSchema>;
export const LeaveListSchema = z.object({ data: z.array(LeaveRequestSchema) });
export type LeaveList = z.infer<typeof LeaveListSchema>;

/* ------------------------------------------------------- monthly register */

/** Below this a student is flagged as low attendance (board eligibility is usually 75 %). */
export const ATTENDANCE_LOW_PERCENT = 75;

/**
 * Attendance % (docs/modules/attendance.md §13): Late counts as present, Half-day as ½, Leave
 * is excused (left out of the days that count). Unmarked days don't count. Null when nothing
 * counts yet. One decimal.
 */
export function attendancePercent(c: AttendanceCounts): number | null {
  const counted = c.present + c.absent + c.late + c.half_day;
  if (!counted) return null;
  const attended = c.present + c.late + c.half_day / 2;
  return Math.round((attended / counted) * 1000) / 10;
}

export const AttendanceRegisterParamsSchema = z.object({ sectionId: z.uuid() });
export const AttendanceRegisterQuerySchema = z.object({ month: MonthSchema.optional() });

export const AttendanceRegisterSchema = z.object({
  sectionId: z.uuid(),
  classLabel: z.string(),
  sectionName: z.string(),
  month: MonthSchema,
  today: IsoDateSchema,
  /** Months of the section's year the register can show (year start … min(year end, today)). */
  firstMonth: MonthSchema,
  lastMonth: MonthSchema,
  /** School days of the month up to today, plus any marked day. `marked`: the section was marked. */
  days: z.array(z.object({ date: IsoDateSchema, marked: z.boolean() })),
  students: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string().nullable(),
      rollNo: z.number().int().nullable(),
      /** False for a student who has marks here this month but has since left the section. */
      onRoll: z.boolean(),
      /** One entry per `days` item (null = not marked). */
      marks: z.array(AttendanceStatusSchema.nullable()),
      counts: AttendanceCountsSchema,
      percent: z.number().nullable(),
    }),
  ),
  /** Whole section for the month (same % rule). */
  totals: z.object({
    schoolDays: z.number().int(),
    markedDays: z.number().int(),
    counts: AttendanceCountsSchema,
    percent: z.number().nullable(),
  }),
  lowPercent: z.number(),
});
export type AttendanceRegister = z.infer<typeof AttendanceRegisterSchema>;

/* ---------------------------------------------------- correction requests */

// Same statuses as student correction requests.
export const AttendanceCorrectionCreateSchema = z.object({
  sectionId: z.uuid(),
  date: IsoDateSchema,
  changes: z
    .array(z.object({ studentId: z.uuid(), to: AttendanceStatusSchema }))
    .min(1, 'Change at least one mark')
    .max(500),
  reason: z
    .string()
    .trim()
    .min(3, 'Say why the marks are wrong')
    .max(300, 'Keep it under 300 characters'),
});
export type AttendanceCorrectionCreate = z.input<typeof AttendanceCorrectionCreateSchema>;

export const AttendanceCorrectionDecisionSchema = z.object({
  note: z.string().trim().max(300, 'Keep the note under 300 characters').optional(),
});
export type AttendanceCorrectionDecision = z.input<typeof AttendanceCorrectionDecisionSchema>;

export const AttendanceCorrectionIdParamsSchema = z.object({ id: z.uuid() });
export const AttendanceCorrectionListQuerySchema = z.object({
  status: z.enum(CORRECTION_STATUSES).default('pending'),
});

export const AttendanceCorrectionSchema = z.object({
  id: z.uuid(),
  sectionId: z.uuid(),
  classLabel: z.string(),
  sectionName: z.string(),
  date: IsoDateSchema,
  changes: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      rollNo: z.number().int().nullable(),
      /** The mark when the request was made. */
      from: AttendanceStatusSchema,
      to: AttendanceStatusSchema,
      /** The mark now (differs from `from` if the day was changed since). */
      now: AttendanceStatusSchema.nullable(),
    }),
  ),
  reason: z.string(),
  status: z.enum(CORRECTION_STATUSES),
  requestedBy: z.string().nullable(),
  requestedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  /** Waiting, but the day's marks changed since it was asked: approving is refused. */
  stale: z.boolean(),
  canDecide: z.boolean(),
  canWithdraw: z.boolean(),
});
export type AttendanceCorrection = z.infer<typeof AttendanceCorrectionSchema>;
export const AttendanceCorrectionListSchema = z.object({
  data: z.array(AttendanceCorrectionSchema),
  /** Waiting requests the caller may decide. */
  pendingCount: z.number().int(),
});
export type AttendanceCorrectionList = z.infer<typeof AttendanceCorrectionListSchema>;

/* ------------------------------------------------------ school summary */

export const AttendanceSummaryQuerySchema = z.object({ month: MonthSchema.optional() });

export const AttendanceSummarySchema = z.object({
  month: MonthSchema,
  today: IsoDateSchema,
  yearLabel: z.string(),
  /** Months of this academic year the summary can show (start … min(end, today)). */
  firstMonth: MonthSchema,
  lastMonth: MonthSchema,
  /** School days of the month up to today. */
  schoolDays: z.number().int(),
  sections: z.array(
    z.object({
      sectionId: z.uuid(),
      classLabel: z.string(),
      sectionName: z.string(),
      sortOrder: z.number().int(),
      /** On the roll now. */
      students: z.number().int(),
      markedDays: z.number().int(),
      counts: AttendanceCountsSchema,
      percent: z.number().nullable(),
      /** Students of this section (now) below the low mark this month. */
      low: z.number().int(),
    }),
  ),
  totals: z.object({
    counts: AttendanceCountsSchema,
    percent: z.number().nullable(),
    low: z.number().int(),
  }),
  /** Students below the low mark this month, lowest first (at most 100). */
  low: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      sectionId: z.uuid().nullable(),
      classLabel: z.string().nullable(),
      sectionName: z.string().nullable(),
      counts: AttendanceCountsSchema,
      percent: z.number(),
    }),
  ),
  lowPercent: z.number(),
});
export type AttendanceSummary = z.infer<typeof AttendanceSummarySchema>;

/* ------------------------------------------------------------- my class */

const MyClassStudentSchema = z.object({
  studentId: z.uuid(),
  name: z.string(),
  rollNo: z.number().int().nullable(),
});

/** One section the caller is class teacher of: today, leave, and the year so far. */
export const MyClassSectionSchema = z.object({
  sectionId: z.uuid(),
  classLabel: z.string(),
  sectionName: z.string(),
  students: z.number().int(),
  /** Today's mark, null while not taken (or on a closed day). */
  marked: z.object({ submittedAt: z.string(), counts: AttendanceCountsSchema }).nullable(),
  /** Marked today as absent, late or half-day, by roll no. */
  away: z.array(MyClassStudentSchema.extend({ status: AttendanceStatusSchema })),
  /** Approved leave covering today. */
  onLeave: z.array(MyClassStudentSchema.extend({ toDate: IsoDateSchema })),
  /** Approved leave starting in the next 7 days, soonest first. */
  upcomingLeave: z.array(
    MyClassStudentSchema.extend({ fromDate: IsoDateSchema, toDate: IsoDateSchema }),
  ),
  /** Leave requests waiting for a decision. */
  pendingLeave: z.number().int(),
  /** Academic year so far (same % rule as the register). */
  year: z.object({
    markedDays: z.number().int(),
    percent: z.number().nullable(),
    /** Students on the roll below the low mark, lowest first. */
    low: z.array(MyClassStudentSchema.extend({ percent: z.number() })),
  }),
});
export type MyClassSection = z.infer<typeof MyClassSectionSchema>;

export const MyClassSchema = z.object({
  today: IsoDateSchema,
  open: z.boolean(),
  closed: ClosedDaySchema.nullable(),
  yearLabel: z.string().nullable(),
  sections: z.array(MyClassSectionSchema),
  lowPercent: z.number(),
});
export type MyClass = z.infer<typeof MyClassSchema>;

/* ---------------------------------------------------------------- student year view */

export const AttendanceStudentParamsSchema = z.object({ studentId: z.uuid() });
export const AttendanceStudentQuerySchema = z.object({ yearId: z.uuid().optional() });

/** Statuses listed as "days away" on the year view (everything but present). */
export const ATTENDANCE_AWAY_STATUSES = ['absent', 'late', 'half_day', 'leave'] as const;

export const AttendanceStudentYearSchema = z.object({
  studentId: z.uuid(),
  name: z.string(),
  /** The year shown, and the other years the student was enrolled in (newest first). */
  year: z.object({ id: z.uuid(), label: z.string() }),
  years: z.array(z.object({ id: z.uuid(), label: z.string() })),
  /** The student's class and section in that year. */
  placement: z.object({
    sectionId: z.uuid(),
    classLabel: z.string(),
    sectionName: z.string(),
    rollNo: z.number().int().nullable(),
  }),
  today: IsoDateSchema,
  /** Each month of the year that has started, oldest first. */
  months: z.array(
    z.object({
      month: MonthSchema,
      /** School days so far (calendar), and days with a mark for this student. */
      schoolDays: z.number().int(),
      markedDays: z.number().int(),
      counts: AttendanceCountsSchema,
      percent: z.number().nullable(),
    }),
  ),
  totals: z.object({
    schoolDays: z.number().int(),
    markedDays: z.number().int(),
    counts: AttendanceCountsSchema,
    percent: z.number().nullable(),
  }),
  /** Days marked anything but present, newest first (marks from every section that year). */
  away: z.array(z.object({ date: IsoDateSchema, status: z.enum(ATTENDANCE_AWAY_STATUSES) })),
  lowPercent: z.number(),
});
export type AttendanceStudentYear = z.infer<typeof AttendanceStudentYearSchema>;
