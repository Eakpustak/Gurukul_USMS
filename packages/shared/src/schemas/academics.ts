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

export function defaultSortOrder(name: string): number {
  const pre = (PRE_PRIMARY as readonly string[]).indexOf(name);
  if (pre >= 0) return pre;
  const n = Number(name);
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n + 2 : 100;
}

/** "Nursery", "Class 8", "Class 11 Science". */
export function classLabel(name: string, stream: string | null | undefined): string {
  const base = /^\d+$/.test(name) ? `Class ${name}` : name;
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
    .array(z.object({ name: className, stream: stream.default(null) }))
    .min(1, 'Pick at least one class')
    .max(60),
  /** Section names created in every new class, e.g. ["A", "B"]. */
  sections: z.array(sectionName).max(26).default(['A']),
});
export type QuickSetup = z.input<typeof QuickSetupSchema>;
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
