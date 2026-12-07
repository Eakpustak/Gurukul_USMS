import { z } from 'zod';

/** Library: digital resources (docs/modules/library.md). */
export const LIBRARY_PERMISSIONS = {
  /** See published material (and drafts you may manage). */
  read: 'library:resource:read',
  /** Add, change, publish, archive (teachers: own sections and subjects). */
  manage: 'library:resource:manage',
  /** A parent's view of their child's class material. */
  childRead: 'library:child:read',
} as const;

export const LIBRARY_CATEGORIES = [
  'notes',
  'worksheet',
  'question_paper',
  'ebook',
  'video',
  'other',
] as const;
export type LibraryCategory = (typeof LIBRARY_CATEGORIES)[number];
export const LIBRARY_CATEGORY_LABEL: Record<LibraryCategory, string> = {
  notes: 'Notes',
  worksheet: 'Worksheet',
  question_paper: 'Question paper',
  ebook: 'E-book',
  video: 'Video',
  other: 'Other',
};

export const LIBRARY_STATUSES = ['draft', 'published', 'archived'] as const;
export type LibraryStatus = (typeof LIBRARY_STATUSES)[number];

/** Largest library file (rule 3). */
export const LIBRARY_MAX_BYTES = 20 * 1024 * 1024;

const Title = z.string().trim().min(3, 'At least 3 characters').max(150, 'Up to 150 characters');
const Description = z
  .string()
  .trim()
  .max(2000, 'Up to 2000 characters')
  .transform((v) => v || null)
  .nullable()
  .optional();
const Url = z
  .string()
  .trim()
  .max(500, 'Up to 500 characters')
  .url('Paste a full web address')
  .refine((v) => v.startsWith('https://'), 'Use a secure link (https://)');

export const LibraryFileUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  /** PDF / JPG / PNG as base64 (≤ 20 MB). */
  data: z.base64().max(Math.ceil((LIBRARY_MAX_BYTES * 4) / 3) + 4, 'The file is larger than 20 MB'),
});

/** Who it's for: the whole school, or whole classes and / or chosen sections. */
export const LibraryAudienceSchema = z
  .object({
    schoolWide: z.boolean(),
    classIds: z.array(z.uuid()).max(50).default([]),
    sectionIds: z.array(z.uuid()).max(100).default([]),
  })
  .refine(
    (a) => a.schoolWide !== a.classIds.length + a.sectionIds.length > 0,
    'Choose the whole school, or one or more classes or sections',
  );
export type LibraryAudience = z.input<typeof LibraryAudienceSchema>;

export const LibraryResourceCreateSchema = z
  .object({
    title: Title,
    description: Description,
    category: z.enum(LIBRARY_CATEGORIES),
    subjectId: z.uuid().nullable().optional(),
    audience: LibraryAudienceSchema,
    viewOnly: z.boolean().default(false),
    file: LibraryFileUploadSchema.optional(),
    url: Url.optional(),
  })
  .refine((v) => !!v.file !== !!v.url, {
    message: 'Add a file or a link',
    path: ['file'],
  });
export type LibraryResourceCreate = z.input<typeof LibraryResourceCreateSchema>;

export const LibraryResourceUpdateSchema = z
  .object({
    title: Title.optional(),
    description: Description,
    category: z.enum(LIBRARY_CATEGORIES).optional(),
    subjectId: z.uuid().nullable().optional(),
    audience: LibraryAudienceSchema.optional(),
    viewOnly: z.boolean().optional(),
    /** Links only. */
    url: Url.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');
export type LibraryResourceUpdate = z.input<typeof LibraryResourceUpdateSchema>;

export const LibraryResourceSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string().nullable(),
  kind: z.enum(['file', 'link']),
  category: z.enum(LIBRARY_CATEGORIES),
  subjectId: z.uuid().nullable(),
  subjectName: z.string().nullable(),
  schoolWide: z.boolean(),
  targets: z.array(
    z.object({
      classId: z.uuid(),
      sectionId: z.uuid().nullable(),
      /** "Class 8" or "Class 8-A". */
      label: z.string(),
    }),
  ),
  file: z
    .object({
      fileName: z.string(),
      mime: z.string(),
      size: z.number().int(),
      /** Opens in the browser (5-minute link). */
      viewUrl: z.string(),
      /** Null when view only (for parents). */
      downloadUrl: z.string().nullable(),
    })
    .nullable(),
  url: z.string().nullable(),
  viewOnly: z.boolean(),
  status: z.enum(LIBRARY_STATUSES),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  /** Whether the signed-in user may change it. */
  canManage: z.boolean(),
});
export type LibraryResource = z.infer<typeof LibraryResourceSchema>;

export const LibraryResourceListSchema = z.object({ data: z.array(LibraryResourceSchema) });
export const LibraryResourceListQuerySchema = z.object({
  classId: z.uuid().optional(),
  subjectId: z.uuid().optional(),
  category: z.enum(LIBRARY_CATEGORIES).optional(),
  status: z.enum(LIBRARY_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
});
export const LibraryResourceIdParamsSchema = z.object({ id: z.uuid() });

/** This year's classes for filters, and where the user may add material. */
export const LibraryOptionsSchema = z.object({
  /** Null until the school sets up an academic year for today. */
  yearId: z.uuid().nullable(),
  /** Whole classes and the whole school (office, principal). */
  canAddAnywhere: z.boolean(),
  classes: z.array(
    z.object({
      id: z.uuid(),
      label: z.string(),
      subjects: z.array(z.object({ id: z.uuid(), name: z.string() })),
      sections: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          /** Class teacher (or office): any subject. */
          anySubject: z.boolean(),
          /** Subjects the user teaches here. */
          subjectIds: z.array(z.uuid()),
        }),
      ),
    }),
  ),
});
export type LibraryOptions = z.infer<typeof LibraryOptionsSchema>;

export const ChildLibraryParamsSchema = z.object({ studentId: z.uuid() });
export const ChildLibrarySchema = z.object({ data: z.array(LibraryResourceSchema) });
export type ChildLibrary = z.infer<typeof ChildLibrarySchema>;
