import { z } from 'zod';
import type { Board } from './settings.js';
import type { Stream } from './academics.js';

export const SUBJECT_KINDS = ['scholastic', 'co_scholastic'] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];
export const SUBJECT_KIND_LABEL: Record<SubjectKind, string> = {
  scholastic: 'Scholastic',
  co_scholastic: 'Co-scholastic',
};

/* ------------------------------------------------------------- contracts */

export const SubjectSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  kind: z.enum(SUBJECT_KINDS),
  /** How many classes (in the requested year) take it. */
  classCount: z.number().int(),
});
export type Subject = z.infer<typeof SubjectSchema>;
export const SubjectListSchema = z.object({ data: z.array(SubjectSchema) });

const code = z
  .string()
  .trim()
  .min(2, 'Use 2–12 letters or digits')
  .max(12, 'Use 2–12 letters or digits')
  .regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and dashes only')
  .transform((v) => v.toUpperCase());
const name = z.string().trim().min(2, 'Enter the subject name').max(60);

export const SubjectCreateSchema = z.object({
  code,
  name,
  kind: z.enum(SUBJECT_KINDS).default('scholastic'),
});
export type SubjectCreate = z.input<typeof SubjectCreateSchema>;
export const SubjectPatchSchema = SubjectCreateSchema.partial();
export type SubjectPatch = z.input<typeof SubjectPatchSchema>;

export const ClassSubjectSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  kind: z.enum(SUBJECT_KINDS),
  isOptional: z.boolean(),
});
export type ClassSubject = z.infer<typeof ClassSubjectSchema>;

export const ClassSubjectsPutSchema = z.object({
  subjects: z
    .array(z.object({ subjectId: z.uuid(), isOptional: z.boolean().default(false) }))
    .max(40),
});
export type ClassSubjectsPut = z.input<typeof ClassSubjectsPutSchema>;

export const StarterApplySchema = z.object({
  board: z.enum(['cbse', 'icse', 'state']),
  yearId: z.uuid().optional(),
});
export type StarterApply = z.input<typeof StarterApplySchema>;
export const StarterResultSchema = z.object({
  subjectsCreated: z.number().int(),
  subjectsReused: z.number().int(),
  links: z.number().int(),
});

/* ------------------------------------------------------- board starters */

/** Ladder stages by class sort order (Nursery 0 … Class 12 = 14). */
export type Stage = 'pre' | 'primary' | 'middle' | 'secondary' | 'senior';
export function stageOf(sortOrder: number): Stage | null {
  if (sortOrder <= 2) return 'pre';
  if (sortOrder <= 7) return 'primary';
  if (sortOrder <= 10) return 'middle';
  if (sortOrder <= 12) return 'secondary';
  if (sortOrder <= 14) return 'senior';
  return null;
}

export interface StarterSubject {
  code: string;
  name: string;
  kind: SubjectKind;
  /** Where it's taught. `streams` limits Classes 11–12; `optional` marks it elective there. */
  in: Array<{ stage: Stage; streams?: readonly Stream[]; optional?: boolean }>;
}

const ALL: readonly Stream[] = ['science', 'commerce', 'arts'];
const at = (stage: Stage, opts: { streams?: readonly Stream[]; optional?: boolean } = {}) => ({
  stage,
  ...opts,
});
const SCI = ['science'] as const;
const COM = ['commerce'] as const;
const ART = ['arts'] as const;

/** Pre-primary is play-based and board-neutral. */
const PRE: StarterSubject[] = [
  { code: 'LIT', name: 'Language & Literacy', kind: 'scholastic', in: [at('pre')] },
  { code: 'NUM', name: 'Numeracy', kind: 'scholastic', in: [at('pre')] },
  { code: 'EVA', name: 'Environmental Awareness', kind: 'scholastic', in: [at('pre')] },
  { code: 'ARTC', name: 'Art & Craft', kind: 'co_scholastic', in: [at('pre')] },
  { code: 'MUS', name: 'Music & Movement', kind: 'co_scholastic', in: [at('pre')] },
];

/** Streams in 11–12, shared shape across boards. */
const seniorStreams = (opts: { accounts: string; commerceSubject?: StarterSubject }) => [
  {
    code: 'PHY',
    name: 'Physics',
    kind: 'scholastic' as const,
    in: [at('senior', { streams: SCI })],
  },
  {
    code: 'CHEM',
    name: 'Chemistry',
    kind: 'scholastic' as const,
    in: [at('senior', { streams: SCI })],
  },
  {
    code: 'BIO',
    name: 'Biology',
    kind: 'scholastic' as const,
    in: [at('senior', { streams: SCI, optional: true })],
  },
  {
    code: 'ACC',
    name: opts.accounts,
    kind: 'scholastic' as const,
    in: [at('senior', { streams: COM })],
  },
  ...(opts.commerceSubject ? [opts.commerceSubject] : []),
  {
    code: 'ECO',
    name: 'Economics',
    kind: 'scholastic' as const,
    in: [at('senior', { streams: COM }), at('senior', { streams: ART })],
  },
  {
    code: 'HIST',
    name: 'History',
    kind: 'scholastic' as const,
    in: [at('senior', { streams: ART })],
  },
  {
    code: 'POL',
    name: 'Political Science',
    kind: 'scholastic' as const,
    in: [at('senior', { streams: ART })],
  },
  {
    code: 'PSY',
    name: 'Psychology',
    kind: 'scholastic' as const,
    in: [at('senior', { streams: ART, optional: true })],
  },
];

/**
 * Starting points only — every school edits them. Not an official syllabus list.
 */
export const BOARD_STARTERS: Record<Exclude<Board, 'other'>, StarterSubject[]> = {
  cbse: [
    ...PRE,
    {
      code: 'ENG',
      name: 'English',
      kind: 'scholastic',
      in: [at('primary'), at('middle'), at('secondary'), at('senior', { streams: ALL })],
    },
    {
      code: 'HIN',
      name: 'Hindi',
      kind: 'scholastic',
      in: [
        at('primary'),
        at('middle'),
        at('secondary'),
        at('senior', { streams: ALL, optional: true }),
      ],
    },
    {
      code: 'MATH',
      name: 'Mathematics',
      kind: 'scholastic',
      in: [
        at('primary'),
        at('middle'),
        at('secondary'),
        at('senior', { streams: SCI }),
        at('senior', { streams: COM, optional: true }),
      ],
    },
    { code: 'EVS', name: 'Environmental Studies', kind: 'scholastic', in: [at('primary')] },
    { code: 'SCI', name: 'Science', kind: 'scholastic', in: [at('middle'), at('secondary')] },
    {
      code: 'SST',
      name: 'Social Science',
      kind: 'scholastic',
      in: [at('middle'), at('secondary')],
    },
    { code: 'SKT', name: 'Sanskrit', kind: 'scholastic', in: [at('middle', { optional: true })] },
    {
      code: 'CS',
      name: 'Computer Science',
      kind: 'scholastic',
      in: [
        at('middle', { optional: true }),
        at('secondary', { optional: true }),
        at('senior', { streams: ['science', 'commerce'], optional: true }),
      ],
    },
    ...seniorStreams({
      accounts: 'Accountancy',
      commerceSubject: {
        code: 'BST',
        name: 'Business Studies',
        kind: 'scholastic',
        in: [at('senior', { streams: COM })],
      },
    }),
    {
      code: 'GEO',
      name: 'Geography',
      kind: 'scholastic',
      in: [at('senior', { streams: ART })],
    },
    {
      code: 'PE',
      name: 'Physical Education',
      kind: 'scholastic',
      in: [at('senior', { streams: ALL, optional: true })],
    },
    {
      code: 'ARTE',
      name: 'Art Education',
      kind: 'co_scholastic',
      in: [at('primary'), at('middle'), at('secondary')],
    },
    {
      code: 'HPE',
      name: 'Health & Physical Education',
      kind: 'co_scholastic',
      in: [at('primary'), at('middle'), at('secondary')],
    },
    {
      code: 'WE',
      name: 'Work Education',
      kind: 'co_scholastic',
      in: [at('middle'), at('secondary')],
    },
  ],

  icse: [
    ...PRE,
    {
      code: 'ENG',
      name: 'English',
      kind: 'scholastic',
      in: [at('primary'), at('middle'), at('secondary'), at('senior', { streams: ALL })],
    },
    {
      code: 'HIN',
      name: 'Hindi',
      kind: 'scholastic',
      in: [
        at('primary'),
        at('middle'),
        at('secondary'),
        at('senior', { streams: ALL, optional: true }),
      ],
    },
    {
      code: 'MATH',
      name: 'Mathematics',
      kind: 'scholastic',
      in: [
        at('primary'),
        at('middle'),
        at('secondary'),
        at('senior', { streams: SCI }),
        at('senior', { streams: COM, optional: true }),
      ],
    },
    { code: 'EVS', name: 'Environmental Studies', kind: 'scholastic', in: [at('primary')] },
    {
      code: 'PHY',
      name: 'Physics',
      kind: 'scholastic',
      in: [at('middle'), at('secondary'), at('senior', { streams: SCI })],
    },
    {
      code: 'CHEM',
      name: 'Chemistry',
      kind: 'scholastic',
      in: [at('middle'), at('secondary'), at('senior', { streams: SCI })],
    },
    {
      code: 'BIO',
      name: 'Biology',
      kind: 'scholastic',
      in: [at('middle'), at('secondary'), at('senior', { streams: SCI, optional: true })],
    },
    {
      code: 'HCV',
      name: 'History & Civics',
      kind: 'scholastic',
      in: [at('middle'), at('secondary')],
    },
    {
      code: 'GEO',
      name: 'Geography',
      kind: 'scholastic',
      in: [at('middle'), at('secondary'), at('senior', { streams: ART })],
    },
    {
      code: 'COMP',
      name: 'Computer Applications',
      kind: 'scholastic',
      in: [
        at('primary'),
        at('middle'),
        at('secondary', { optional: true }),
        at('senior', { streams: ['science', 'commerce'], optional: true }),
      ],
    },
    // ISC streams (Physics/Chemistry/Biology above already cover Science).
    { code: 'ACC', name: 'Accounts', kind: 'scholastic', in: [at('senior', { streams: COM })] },
    { code: 'COMM', name: 'Commerce', kind: 'scholastic', in: [at('senior', { streams: COM })] },
    {
      code: 'ECO',
      name: 'Economics',
      kind: 'scholastic',
      in: [at('senior', { streams: COM }), at('senior', { streams: ART })],
    },
    { code: 'HIST', name: 'History', kind: 'scholastic', in: [at('senior', { streams: ART })] },
    {
      code: 'POL',
      name: 'Political Science',
      kind: 'scholastic',
      in: [at('senior', { streams: ART })],
    },
    {
      code: 'PSY',
      name: 'Psychology',
      kind: 'scholastic',
      in: [at('senior', { streams: ART, optional: true })],
    },
    {
      code: 'PE',
      name: 'Physical Education',
      kind: 'co_scholastic',
      in: [at('primary'), at('middle'), at('secondary'), at('senior', { streams: ALL })],
    },
    {
      code: 'ARTE',
      name: 'Art Education',
      kind: 'co_scholastic',
      in: [at('primary'), at('middle'), at('secondary')],
    },
    {
      code: 'SUPW',
      name: 'SUPW & Community Service',
      kind: 'co_scholastic',
      in: [at('middle'), at('secondary'), at('senior', { streams: ALL })],
    },
  ],

  // State boards differ; this is a neutral base. Rename "First language" to the state language.
  state: [
    ...PRE,
    {
      code: 'FL',
      name: 'First Language',
      kind: 'scholastic',
      in: [at('primary'), at('middle'), at('secondary'), at('senior', { streams: ALL })],
    },
    {
      code: 'ENG',
      name: 'English',
      kind: 'scholastic',
      in: [at('primary'), at('middle'), at('secondary'), at('senior', { streams: ALL })],
    },
    {
      code: 'HIN',
      name: 'Hindi',
      kind: 'scholastic',
      in: [at('middle', { optional: true }), at('secondary', { optional: true })],
    },
    {
      code: 'MATH',
      name: 'Mathematics',
      kind: 'scholastic',
      in: [
        at('primary'),
        at('middle'),
        at('secondary'),
        at('senior', { streams: SCI }),
        at('senior', { streams: COM, optional: true }),
      ],
    },
    { code: 'EVS', name: 'Environmental Studies', kind: 'scholastic', in: [at('primary')] },
    { code: 'SCI', name: 'Science', kind: 'scholastic', in: [at('middle'), at('secondary')] },
    {
      code: 'SST',
      name: 'Social Science',
      kind: 'scholastic',
      in: [at('middle'), at('secondary')],
    },
    ...seniorStreams({
      accounts: 'Accountancy',
      commerceSubject: {
        code: 'BST',
        name: 'Business Studies',
        kind: 'scholastic',
        in: [at('senior', { streams: COM })],
      },
    }),
    {
      code: 'GEO',
      name: 'Geography',
      kind: 'scholastic',
      in: [at('senior', { streams: ART })],
    },
    {
      code: 'ARTE',
      name: 'Art Education',
      kind: 'co_scholastic',
      in: [at('primary'), at('middle'), at('secondary')],
    },
    {
      code: 'HPE',
      name: 'Health & Physical Education',
      kind: 'co_scholastic',
      in: [at('primary'), at('middle'), at('secondary')],
    },
  ],
};

/**
 * Which starter subjects a class gets. 11–12 classes without a stream take only the
 * subjects every stream shares (e.g. English).
 */
export function starterFor(
  board: Exclude<Board, 'other'>,
  cls: { sortOrder: number; stream: Stream | null },
): Array<{ code: string; optional: boolean }> {
  const stage = stageOf(cls.sortOrder);
  if (!stage) return [];
  const out: Array<{ code: string; optional: boolean }> = [];
  for (const s of BOARD_STARTERS[board]) {
    const hit = s.in.find((p) => {
      if (p.stage !== stage) return false;
      if (!p.streams) return true;
      return cls.stream ? p.streams.includes(cls.stream) : p.streams.length === ALL.length;
    });
    if (hit) out.push({ code: s.code, optional: Boolean(hit.optional) });
  }
  return out;
}
