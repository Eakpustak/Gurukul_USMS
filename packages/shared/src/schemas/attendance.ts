import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

export const ATTENDANCE_PERMISSIONS = {
  read: 'attendance:session:read',
  /** Take or change today's attendance. */
  mark: 'attendance:session:mark',
  /** Change a past day — reason required, audited. */
  amend: 'attendance:session:amend',
  /** A parent's view of their own children's attendance (scope own-children). */
  childRead: 'attendance:child:read',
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
