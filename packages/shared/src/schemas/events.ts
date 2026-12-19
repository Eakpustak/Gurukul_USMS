import { z } from 'zod';
import { HOLIDAY_TYPES } from './calendar.js';
import { IsoDateSchema } from './settings.js';

export const EVENTS_PERMISSIONS = {
  /** See the school's events (parents: those for everyone). */
  read: 'events:event:read',
  /** Add, change and remove events. */
  manage: 'events:event:manage',
} as const;

export const EVENT_CATEGORIES = [
  'ptm',
  'exam',
  'sports',
  'cultural',
  'trip',
  'meeting',
  'celebration',
  'other',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];
export const EVENT_CATEGORY_LABEL: Record<EventCategory, string> = {
  ptm: 'Parent–teacher meeting',
  exam: 'Exam',
  sports: 'Sports',
  cultural: 'Cultural',
  trip: 'Trip',
  meeting: 'Staff meeting',
  celebration: 'Celebration',
  other: 'Other',
};

/**
 * `everyone` = staff and parents; `staff` = staff only (never shown to parent logins);
 * `sections` = staff and the parents of children in chosen sections (current year).
 */
export const EVENT_AUDIENCES = ['everyone', 'staff', 'sections'] as const;
export type EventAudience = (typeof EVENT_AUDIENCES)[number];

/** Longest event, in days (inclusive). A longer closure is a holiday, not an event. */
export const EVENT_MAX_DAYS = 31;
/** Most sections one event may be for. */
export const EVENT_MAX_SECTIONS = 100;
/** Widest range one GET may ask for, in days. */
export const EVENT_RANGE_MAX_DAYS = 93;

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullish()
    .transform((s) => s ?? null);

export const EventInputSchema = z
  .object({
    title: z.string().trim().min(3, 'At least 3 characters').max(120),
    description: optText(1000),
    location: optText(120),
    category: z.enum(EVENT_CATEGORIES).default('other'),
    audience: z.enum(EVENT_AUDIENCES).default('everyone'),
    /** For `sections` only (ignored otherwise). */
    audienceSections: z.array(z.uuid()).max(EVENT_MAX_SECTIONS).default([]),
    /** Tell the audience in the app now (bell notification). */
    notify: z.boolean().default(false),
    startDate: IsoDateSchema,
    /** Defaults to the start date (a one-day event). */
    endDate: IsoDateSchema.nullish(),
    startTime: TimeSchema.nullish(),
    endTime: TimeSchema.nullish(),
  })
  .transform((e) => ({
    ...e,
    endDate: e.endDate ?? e.startDate,
    audienceSections: e.audience === 'sections' ? [...new Set(e.audienceSections)] : [],
    startTime: e.startTime ?? null,
    endTime: e.endTime ?? null,
  }))
  .superRefine((e, c) => {
    if (e.endDate < e.startDate)
      c.addIssue({ code: 'custom', path: ['endDate'], message: 'Ends before it starts' });
    else if (daysBetween(e.startDate, e.endDate) + 1 > EVENT_MAX_DAYS)
      c.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: `Up to ${EVENT_MAX_DAYS} days; add a longer break as a holiday`,
      });
    if (e.audience === 'sections' && !e.audienceSections.length)
      c.addIssue({
        code: 'custom',
        path: ['audienceSections'],
        message: 'Choose at least one section',
      });
    if (e.endTime && !e.startTime)
      c.addIssue({ code: 'custom', path: ['startTime'], message: 'Add a start time first' });
    if (e.startTime && e.endTime && e.startDate === e.endDate && e.endTime <= e.startTime)
      c.addIssue({ code: 'custom', path: ['endTime'], message: 'Ends before it starts' });
  });
export type EventInput = z.input<typeof EventInputSchema>;

export const EventIdParamsSchema = z.object({ id: z.uuid() });

export const EventSchema = z.object({
  id: z.uuid(),
  /**
   * `exam` = a published date sheet, changed on the Exams page; `substitution` = a period the
   * signed-in teacher takes for someone away (only they see it). Both show here by themselves.
   */
  source: z.enum(['event', 'exam', 'substitution']),
  title: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  category: z.enum(EVENT_CATEGORIES),
  audience: z.enum(EVENT_AUDIENCES),
  /** For `sections`: which ones, with labels ("Class 8 · A"); empty otherwise. */
  audienceSections: z.array(z.object({ sectionId: z.uuid(), label: z.string() })),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  startTime: z.string().nullable(),
  endTime: z.string().nullable(),
  updatedAt: z.string(),
});
export type SchoolEvent = z.infer<typeof EventSchema>;

export const EventListQuerySchema = z
  .object({ from: IsoDateSchema.optional(), to: IsoDateSchema.optional() })
  .superRefine((q, c) => {
    if (q.from && q.to && q.to < q.from)
      c.addIssue({ code: 'custom', path: ['to'], message: 'Ends before it starts' });
    else if (q.from && q.to && daysBetween(q.from, q.to) + 1 > EVENT_RANGE_MAX_DAYS)
      c.addIssue({
        code: 'custom',
        path: ['to'],
        message: `Up to ${EVENT_RANGE_MAX_DAYS} days at a time`,
      });
  });

export const EventListSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  today: IsoDateSchema,
  /** Events overlapping the range, by start date then time. */
  events: z.array(EventSchema),
  /** The school calendar's holidays overlapping the range (read-only here). */
  holidays: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      startDate: IsoDateSchema,
      endDate: IsoDateSchema,
      type: z.enum(HOLIDAY_TYPES),
    }),
  ),
  canManage: z.boolean(),
});
export type EventList = z.infer<typeof EventListSchema>;

/** Sections of the current year by class, for the audience picker (managers). */
export const EventAudiencesSchema = z.object({
  yearLabel: z.string().nullable(),
  classes: z.array(
    z.object({
      classLabel: z.string(),
      sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
    }),
  ),
});
export type EventAudiences = z.infer<typeof EventAudiencesSchema>;
