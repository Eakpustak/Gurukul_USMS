import { z } from 'zod';
import { MonthSchema } from './attendance.js';

/** Staff attendance (Phase 8, docs/modules/staff-attendance.md; rules decided 2026-12-18 in §13). */
export const STAFF_ATTENDANCE_PERMISSIONS = {
  read: 'staff-attendance:register:read',
  mark: 'staff-attendance:register:mark',
} as const;

export const STAFF_MARKS = ['present', 'absent', 'half_day', 'late'] as const;
export type StaffMark = (typeof STAFF_MARKS)[number];

const Date10 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const StaffRegisterQuerySchema = z.object({ date: Date10.optional() });
export const StaffRegisterSchema = z.object({
  date: z.string(),
  /** Closed: weekly off, holiday, or outside the academic year. */
  closed: z
    .object({ kind: z.enum(['weekly', 'holiday', 'no-year']), title: z.string().nullable() })
    .nullable(),
  rows: z.array(
    z.object({
      staff: z.object({
        id: z.uuid(),
        name: z.string(),
        designation: z.string(),
        employeeCode: z.string(),
      }),
      mark: z.enum(STAFF_MARKS).nullable(),
      note: z.string().nullable(),
      /** Approved leave that day (Leave module on): a full day can't be marked. */
      leave: z
        .object({ type: z.string(), halfDay: z.enum(['first', 'second']).nullable() })
        .nullable(),
    }),
  ),
  markedBy: z.string().nullable(),
  markedAt: z.string().nullable(),
  canMark: z.boolean(),
});
export type StaffRegister = z.infer<typeof StaffRegisterSchema>;

export const StaffRegisterSaveSchema = z.object({
  date: Date10,
  marks: z
    .array(
      z.object({
        staffId: z.uuid(),
        mark: z.enum(STAFF_MARKS),
        note: z.string().trim().max(120).nullable().optional(),
      }),
    )
    .min(1)
    .max(500),
});
export type StaffRegisterSave = z.input<typeof StaffRegisterSaveSchema>;

export const StaffMonthQuerySchema = z.object({ month: MonthSchema.optional() });
export const StaffMonthSchema = z.object({
  month: z.string(),
  schoolDays: z.number().int(),
  rows: z.array(
    z.object({
      staff: z.object({ id: z.uuid(), name: z.string(), designation: z.string() }),
      present: z.number().int(),
      late: z.number().int(),
      halfDay: z.number().int(),
      absent: z.number().int(),
      /** School days on approved leave (half-day leave counts ½). */
      leave: z.number(),
      notMarked: z.number().int(),
    }),
  ),
});
export type StaffMonth = z.infer<typeof StaffMonthSchema>;
