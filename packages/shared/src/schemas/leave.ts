import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Staff leave (docs/modules/leave.md). */
export const STAFF_LEAVE_PERMISSIONS = {
  /** See leave requests and balances (staff: their own). */
  read: 'leave:request:read',
  /** Ask for leave (staff: for themselves; office: for anyone). */
  apply: 'leave:request:apply',
  /** Approve or decline leave, cancel approved leave (principal). */
  approve: 'leave:request:approve',
  /** Set up the school's leave types and yearly days. */
  typeManage: 'leave:type:manage',
} as const;

export const STAFF_LEAVE_STATUSES = ['pending', 'approved', 'declined', 'cancelled'] as const;
export type StaffLeaveStatus = (typeof STAFF_LEAVE_STATUSES)[number];
export const STAFF_LEAVE_STATUS_LABEL: Record<StaffLeaveStatus, string> = {
  pending: 'Waiting',
  approved: 'Approved',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

/** Starter types offered to a school with none (they change the days). */
export const STAFF_LEAVE_STARTERS = [
  { name: 'Casual leave', daysPerYear: 12 },
  { name: 'Sick leave', daysPerYear: 10 },
  { name: 'Earned leave', daysPerYear: 15 },
] as const;

const Name = z.string().trim().min(2, 'At least 2 characters').max(40, 'Up to 40 characters');
const Days = z.number().int('Whole days').min(0, 'Not below 0').max(365, 'Up to 365');

export const StaffLeaveTypeInputSchema = z.object({ name: Name, daysPerYear: Days });
export const StaffLeaveTypeUpdateSchema = z
  .object({ name: Name.optional(), daysPerYear: Days.optional(), active: z.boolean().optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');

export const StaffLeaveTypeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  daysPerYear: z.number().int(),
  /** Inactive types can't be asked for; their past leave stays. */
  active: z.boolean(),
});
export type StaffLeaveType = z.infer<typeof StaffLeaveTypeSchema>;
export const StaffLeaveTypeListSchema = z.object({ data: z.array(StaffLeaveTypeSchema) });
export const StaffLeaveIdParamsSchema = z.object({ id: z.uuid() });

export const STAFF_LEAVE_HALVES = ['first', 'second'] as const;

export const StaffLeaveRequestInputSchema = z
  .object({
    /** Someone else's leave (office); leave out for your own. */
    staffId: z.uuid().optional(),
    typeId: z.uuid(),
    fromDate: IsoDateSchema,
    toDate: IsoDateSchema,
    /** A half day: only when from = to. */
    halfDay: z.enum(STAFF_LEAVE_HALVES).nullable().optional(),
    reason: z
      .string()
      .trim()
      .max(500, 'Up to 500 characters')
      .transform((v) => v || null)
      .nullable()
      .optional(),
  })
  .refine((v) => v.toDate >= v.fromDate, {
    path: ['toDate'],
    message: 'Not before the first day',
  })
  .refine((v) => !v.halfDay || v.fromDate === v.toDate, {
    path: ['halfDay'],
    message: 'A half day is for one day only',
  });
export type StaffLeaveRequestInput = z.input<typeof StaffLeaveRequestInputSchema>;

export const StaffLeaveDecisionSchema = z.object({
  note: z
    .string()
    .trim()
    .max(300, 'Up to 300 characters')
    .transform((v) => v || null)
    .nullable()
    .optional(),
});
export const StaffLeaveDeclineSchema = z.object({
  note: z.string().trim().min(3, 'Say why, in a few words').max(300, 'Up to 300 characters'),
});

export const StaffLeaveRequestSchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  staffName: z.string(),
  designation: z.string(),
  typeId: z.uuid(),
  typeName: z.string(),
  fromDate: z.string(),
  toDate: z.string(),
  halfDay: z.enum(STAFF_LEAVE_HALVES).nullable(),
  /** School days asked for (weekly offs and holidays not counted); 0.5 steps. */
  days: z.number(),
  /** Of `days`, how many go beyond the balance (without pay); set on approval. */
  unpaidDays: z.number(),
  /** Only shown to the person, approvers and the office. */
  reason: z.string().nullable(),
  status: z.enum(STAFF_LEAVE_STATUSES),
  decisionNote: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
  /** Whether the signed-in user may approve / decline it now. */
  canDecide: z.boolean(),
  /** Whether the signed-in user may cancel it now. */
  canCancel: z.boolean(),
});
export type StaffLeaveRequest = z.infer<typeof StaffLeaveRequestSchema>;

export const StaffLeaveListQuerySchema = z.object({
  staffId: z.uuid().optional(),
  status: z.enum(STAFF_LEAVE_STATUSES).optional(),
});
export const StaffLeaveListSchema = z.object({ data: z.array(StaffLeaveRequestSchema) });

/** A staff member's balance for each type this academic year (days, 0.5 steps). */
export const StaffLeaveBalanceSchema = z.object({
  staffId: z.uuid(),
  staffName: z.string(),
  yearLabel: z.string(),
  data: z.array(
    z.object({
      typeId: z.uuid(),
      typeName: z.string(),
      allowed: z.number(),
      /** Approved days within the allowance. */
      taken: z.number(),
      /** Approved days beyond the allowance (without pay). */
      unpaid: z.number(),
      /** Days waiting for a decision. */
      waiting: z.number(),
      /** allowed − taken (never below 0). */
      left: z.number(),
    }),
  ),
});
export type StaffLeaveBalance = z.infer<typeof StaffLeaveBalanceSchema>;
export const StaffLeaveBalanceQuerySchema = z.object({ staffId: z.uuid().optional() });

export const StaffLeaveOptionsSchema = z.object({
  today: z.string(),
  /** The signed-in user's own staff record (null = no staff record, e.g. the owner). */
  me: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  canApplyForOthers: z.boolean(),
  canApprove: z.boolean(),
  canManageTypes: z.boolean(),
  /** Staff the user may see (everyone for the office and principal, else themselves). */
  staff: z.array(z.object({ id: z.uuid(), name: z.string(), designation: z.string() })),
  types: z.array(StaffLeaveTypeSchema),
});
export type StaffLeaveOptions = z.infer<typeof StaffLeaveOptionsSchema>;

/* ---------- Slice 2: periods to cover and who's away ---------- */

/** A timetable period a teacher on leave would have taught. */
export const StaffLeavePeriodSchema = z.object({
  periodName: z.string(),
  start: z.string(),
  end: z.string(),
  subjectName: z.string(),
  group: z.string().nullable(),
  sections: z.array(z.string()),
});

/** The periods each school day of a leave leaves uncovered (from the timetable in effect). */
export const StaffLeavePeriodsSchema = z.object({
  /** false while the Timetable module is off (days listed without periods). */
  timetable: z.boolean(),
  days: z.array(
    z.object({
      date: z.string(),
      /** A half day: the teacher still takes the other half's periods. */
      halfDay: z.enum(STAFF_LEAVE_HALVES).nullable(),
      periods: z.array(StaffLeavePeriodSchema),
    }),
  ),
  total: z.number().int(),
});
export type StaffLeavePeriods = z.infer<typeof StaffLeavePeriodsSchema>;

export const StaffLeaveDayQuerySchema = z.object({ date: IsoDateSchema });
/** Who is on leave (approved or waiting) on one day, with the periods they'd have taught. */
export const StaffLeaveDaySchema = z.object({
  date: z.string(),
  /** false on weekly offs and holidays. */
  schoolDay: z.boolean(),
  timetable: z.boolean(),
  data: z.array(
    z.object({
      requestId: z.uuid(),
      staffId: z.uuid(),
      staffName: z.string(),
      typeName: z.string(),
      status: z.enum(['pending', 'approved']),
      halfDay: z.enum(STAFF_LEAVE_HALVES).nullable(),
      periods: z.array(StaffLeavePeriodSchema),
    }),
  ),
});
export type StaffLeaveDay = z.infer<typeof StaffLeaveDaySchema>;

export const StaffLeaveMonthQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month like 2026-12'),
});
/** Leave (approved or waiting) on each school day of a month. */
export const StaffLeaveMonthSchema = z.object({
  month: z.string(),
  days: z.array(
    z.object({
      date: z.string(),
      people: z.array(
        z.object({
          requestId: z.uuid(),
          staffName: z.string(),
          typeName: z.string(),
          status: z.enum(['pending', 'approved']),
          halfDay: z.enum(STAFF_LEAVE_HALVES).nullable(),
        }),
      ),
    }),
  ),
});
export type StaffLeaveMonth = z.infer<typeof StaffLeaveMonthSchema>;
