import { z } from 'zod';
import { ClassSubjectSchema } from './subjects.js';

export const ACADEMICS_PERMISSIONS = {
  classRead: 'academics:class:read',
  classManage: 'academics:class:manage',
} as const;

export const STREAMS = ['science', 'commerce', 'arts'] as const;
export type Stream = (typeof STREAMS)[number];
export const STREAM_LABEL: Record<Stream, string> = {
  science: 'Science',
  commerce: 'Commerce',
  arts: 'Arts',
};

/** Standard Indian ladder. Sort keys leave room: Nursery 0, LKG 1, UKG 2, Class n = n + 2. */
export const PRE_PRIMARY = ['Nursery', 'LKG', 'UKG'] as const;
export const STREAMED_GRADES = ['11', '12'] as const;

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const PRE_ALIASES: Record<string, number> = {
  'pre-nursery': 0,
  'pre nursery': 0,
  'play group': 0,
  playgroup: 0,
  nursery: 0,
  lkg: 1,
  kg: 1,
  'kg 1': 1,
  'kg i': 1,
  'jr kg': 1,
  kindergarten: 1,
  ukg: 2,
  'kg 2': 2,
  'kg ii': 2,
  'sr kg': 2,
};

/** Ladder position: pre-primary 0–2, Class n = n + 2 (also "VIII"), anything else 100. */
export function defaultSortOrder(name: string): number {
  const key = name.trim().toLowerCase().replace(/\./g, '');
  if (key in PRE_ALIASES) return PRE_ALIASES[key]!;
  const roman = ROMAN.indexOf(name.trim().toUpperCase());
  const n = roman >= 0 ? roman + 1 : Number(name);
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n + 2 : 100;
}

/** Stage → the sort order a class in that stage gets (for names the ladder doesn't know). */
export const STAGE_ORDER = {
  pre: 0,
  primary: 3,
  middle: 8,
  secondary: 11,
  senior: 13,
  other: 100,
} as const;
export const STAGE_LABEL: Record<keyof typeof STAGE_ORDER, string> = {
  pre: 'Pre-primary',
  primary: 'Primary (1–5)',
  middle: 'Middle (6–8)',
  secondary: 'Secondary (9–10)',
  senior: 'Senior secondary (11–12)',
  other: 'Other',
};

/** "Nursery", "Class 8", "Class 11 Science". */
export function classLabel(name: string, stream: string | null | undefined): string {
  const base = /^(\d+|[IVX]+)$/.test(name) ? `Class ${name}` : name;
  return stream ? `${base} ${STREAM_LABEL[stream as Stream] ?? stream}` : base;
}

/** Nursery → 12, with 11 and 12 split into the given streams. */
export function standardLadder(opts: {
  preprimary?: readonly string[];
  from?: number;
  to?: number;
  streams?: readonly Stream[];
}) {
  const { preprimary = PRE_PRIMARY, from = 1, to = 12, streams = STREAMS } = opts;
  const out: Array<{ name: string; stream: Stream | null }> = preprimary.map((name) => ({
    name,
    stream: null,
  }));
  for (let n = from; n <= to; n++) {
    const name = String(n);
    if ((STREAMED_GRADES as readonly string[]).includes(name) && streams.length) {
      for (const s of streams) out.push({ name, stream: s });
    } else out.push({ name, stream: null });
  }
  return out;
}

const className = z
  .string()
  .trim()
  .min(1, 'Enter a class name')
  .max(30)
  .regex(/^[\p{L}\p{N} .-]+$/u, 'Letters, numbers, spaces, dots and dashes only');
const sectionName = z
  .string()
  .trim()
  .min(1, 'Enter a section name')
  .max(20)
  .regex(/^[\p{L}\p{N} -]+$/u, 'Letters, numbers, spaces and dashes only');
const stream = z.enum(STREAMS).nullable();

export const SectionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  capacity: z.number().int().nullable(),
});
export type Section = z.infer<typeof SectionSchema>;

export const SchoolClassSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  stream: stream,
  label: z.string(),
  sortOrder: z.number().int(),
  sections: z.array(SectionSchema),
  subjects: z.array(ClassSubjectSchema),
});
export type SchoolClass = z.infer<typeof SchoolClassSchema>;

export const ClassListQuerySchema = z.object({ yearId: z.uuid().optional() });
export const ClassListSchema = z.object({
  /** The year these classes belong to — the current year unless `yearId` was given. */
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  data: z.array(SchoolClassSchema),
});
export type ClassList = z.infer<typeof ClassListSchema>;

export const ClassCreateSchema = z.object({
  yearId: z.uuid().optional(),
  name: className,
  stream: stream.default(null),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
export type ClassCreate = z.input<typeof ClassCreateSchema>;

export const ClassPatchSchema = z
  .object({ name: className, stream, sortOrder: z.number().int().min(0).max(1000) })
  .partial();
export type ClassPatch = z.input<typeof ClassPatchSchema>;

export const QuickSetupSchema = z.object({
  yearId: z.uuid().optional(),
  classes: z
    .array(
      z.object({
        name: className,
        stream: stream.default(null),
        /** This class's sections, e.g. ["A", "B", "C"]. Falls back to `sections`. Empty = none. */
        sections: z.array(sectionName).max(26).optional(),
      }),
    )
    .min(1, 'Pick at least one class')
    .max(60),
  /** Default sections for classes that don't list their own. */
  sections: z.array(sectionName).max(26).default(['A']),
});
export type QuickSetup = z.input<typeof QuickSetupSchema>;

/** 3 → ["A", "B", "C"]. Section letters for a count (max 26). */
export const sectionLetters = (n: number) =>
  Array.from({ length: Math.max(0, Math.min(26, Math.floor(n))) }, (_, i) =>
    String.fromCharCode(65 + i),
  );
export const QuickSetupResultSchema = z.object({
  created: z.number().int(),
  skipped: z.number().int(),
});

export const SectionCreateSchema = z.object({
  name: sectionName,
  capacity: z.number().int().min(1).max(500).nullable().default(null),
});
export type SectionCreate = z.input<typeof SectionCreateSchema>;
export const SectionPatchSchema = z
  .object({ name: sectionName, capacity: z.number().int().min(1).max(500).nullable() })
  .partial();
export type SectionPatch = z.input<typeof SectionPatchSchema>;

/* ------------------------------------------------------------- rollover */

export const RolloverSchema = z.object({
  /** Copy from this year (default: the current year)… */
  fromYearId: z.uuid().optional(),
  /** …into this (later) year. */
  toYearId: z.uuid(),
});
export type Rollover = z.input<typeof RolloverSchema>;
export const RolloverResultSchema = z.object({
  classesCreated: z.number().int(),
  classesSkipped: z.number().int(),
  sectionsCreated: z.number().int(),
  subjectLinks: z.number().int(),
});
