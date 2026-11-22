import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** School calendar: terms, working week and holidays per academic year (FR-P-05). */

export const HOLIDAY_TYPES = ['national', 'festival', 'vacation', 'closure', 'other'] as const;
export type HolidayType = (typeof HOLIDAY_TYPES)[number];
export const HOLIDAY_TYPE_LABEL: Record<HolidayType, string> = {
  national: 'National',
  festival: 'Festival',
  vacation: 'Vacation',
  closure: 'School closure',
  other: 'Other',
};

/** 0 = Sunday … 6 = Saturday (same as Date#getUTCDay). */
export const WEEKDAY_LABEL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/**
 * Fixed-date national holidays (Government of India gazette): the same every year, so offering
 * them is not invented data. Festivals move with the calendar and are left to the school.
 */
export const NATIONAL_HOLIDAYS = [
  { month: 1, day: 26, title: 'Republic Day' },
  { month: 8, day: 15, title: 'Independence Day' },
  { month: 10, day: 2, title: 'Gandhi Jayanti' },
] as const;

const title = z.string().trim().min(2, 'Give it a name').max(80);

export const TermSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
});
export type Term = z.infer<typeof TermSchema>;

export const HolidaySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  type: z.enum(HOLIDAY_TYPES),
  /** Days it closes the school (weekly offs inside it don't count twice). */
  schoolDaysOff: z.number().int(),
});
export type Holiday = z.infer<typeof HolidaySchema>;

export const WorkingWeekSchema = z.object({
  weeklyOff: z.array(z.number().int().min(0).max(6)),
  offSaturdays: z.array(z.number().int().min(1).max(5)),
});
export type WorkingWeek = z.infer<typeof WorkingWeekSchema>;

export const CalendarSchema = z.object({
  year: z.object({
    id: z.uuid(),
    label: z.string(),
    startDate: IsoDateSchema,
    endDate: IsoDateSchema,
  }),
  week: WorkingWeekSchema,
  terms: z.array(TermSchema),
  holidays: z.array(HolidaySchema),
  summary: z.object({
    /** Days the school is open in the year (after weekly offs and holidays). */
    schoolDays: z.number().int(),
    holidayDays: z.number().int(),
  }),
});
export type Calendar = z.infer<typeof CalendarSchema>;

export const WorkingWeekPutSchema = z
  .object({
    weeklyOff: z
      .array(z.number().int().min(0).max(6))
      .max(6, 'The school has to be open at least one day a week')
      .transform((v) => [...new Set(v)].sort()),
    offSaturdays: z.array(z.number().int().min(1).max(5)).transform((v) => [...new Set(v)].sort()),
  })
  .refine((v) => !(v.weeklyOff.includes(6) && v.offSaturdays.length), {
    message: 'Every Saturday is already off',
    path: ['offSaturdays'],
  });
export type WorkingWeekPut = z.input<typeof WorkingWeekPutSchema>;

export const TermsPutSchema = z.object({
  terms: z
    .array(
      z
        .object({ name: title, startDate: IsoDateSchema, endDate: IsoDateSchema })
        .refine((t) => t.endDate >= t.startDate, {
          message: 'Ends before it starts',
          path: ['endDate'],
        }),
    )
    .max(6, 'Up to 6 terms'),
});
export type TermsPut = z.input<typeof TermsPutSchema>;

export const HolidayCreateSchema = z
  .object({
    title,
    startDate: IsoDateSchema,
    /** Blank = a single day. */
    endDate: IsoDateSchema.optional(),
    type: z.enum(HOLIDAY_TYPES).default('festival'),
  })
  .transform((h) => ({ ...h, endDate: h.endDate ?? h.startDate }))
  .refine((h) => h.endDate >= h.startDate, { message: 'Ends before it starts', path: ['endDate'] });
export type HolidayCreate = z.input<typeof HolidayCreateSchema>;

/* ----------------------------------------------------------- day counting */

/** `YYYY-MM-DD` → UTC midnight (calendar dates have no zone). */
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Is this a weekly off under the school's week (incl. "2nd and 4th Saturday")? */
export function isWeeklyOff(date: string, week: WorkingWeek) {
  const d = day(date);
  const wd = d.getUTCDay();
  if (week.weeklyOff.includes(wd)) return true;
  return wd === 6 && week.offSaturdays.includes(Math.ceil(d.getUTCDate() / 7));
}

/** Every date from `from` to `to`, both included. */
export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = day(from); d <= day(to); d = new Date(d.getTime() + 86_400_000)) out.push(iso(d));
  return out;
}

export type ClosedReason = { kind: 'weekly' } | { kind: 'holiday'; title: string };

/** Why the school is closed on `date`, or null if it is a school day. */
export function closedReason(
  date: string,
  week: WorkingWeek,
  holidays: ReadonlyArray<{ title: string; startDate: string; endDate: string }>,
): ClosedReason | null {
  const h = holidays.find((x) => x.startDate <= date && date <= x.endDate);
  if (h) return { kind: 'holiday', title: h.title };
  return isWeeklyOff(date, week) ? { kind: 'weekly' } : null;
}
