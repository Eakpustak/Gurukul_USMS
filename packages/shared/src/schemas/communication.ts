import { z } from 'zod';
import { IsoDateSchema } from './settings.js';
import { todayIst } from './students.js';

export const COMMUNICATION_PERMISSIONS = {
  /** See notices addressed to you. */
  noticeRead: 'communication:notice:read',
  /** Write, publish and archive notices; see read receipts. */
  noticeManage: 'communication:notice:manage',
} as const;

/** all/roles reach staff only; parents/sections reach parents with the parent app. */
export const NOTICE_AUDIENCES = ['all', 'roles', 'parents', 'sections'] as const;
export type NoticeAudience = (typeof NOTICE_AUDIENCES)[number];
export const PARENT_AUDIENCES: readonly NoticeAudience[] = ['parents', 'sections'];
export const NOTICE_AUDIENCE_LABEL: Record<NoticeAudience, string> = {
  all: 'All staff',
  roles: 'Chosen roles',
  parents: 'All parents',
  sections: 'Parents of chosen classes',
};
export const NOTICE_STATUSES = ['draft', 'published', 'archived'] as const;
export type NoticeStatus = (typeof NOTICE_STATUSES)[number];

export const NOTICE_TITLE_MAX = 150;
export const NOTICE_BODY_MAX = 5000;

/** A notice is shown in "For you" up to and including its last day (school date). */
export const noticeExpired = (expiresOn: string | null, today = todayIst()) =>
  expiresOn !== null && expiresOn < today;

/* ------------------------------------------------------------------ write */

const title = z
  .string()
  .trim()
  .min(1, 'Give the notice a title')
  .max(NOTICE_TITLE_MAX, `Keep the title under ${NOTICE_TITLE_MAX} characters`);
const body = z
  .string()
  .trim()
  .min(1, 'Write the notice')
  .max(NOTICE_BODY_MAX, `Keep it under ${NOTICE_BODY_MAX} characters`);
const roleKey = z.string().trim().min(1).max(64);

const audienceRule = (
  v: { audience?: NoticeAudience; audienceRoles?: string[]; audienceSections?: string[] },
  ctx: z.RefinementCtx,
) => {
  if (v.audience === 'roles' && !v.audienceRoles?.length) {
    ctx.addIssue({ code: 'custom', path: ['audienceRoles'], message: 'Choose at least one role' });
  }
  if (v.audience === 'sections' && !v.audienceSections?.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['audienceSections'],
      message: 'Choose at least one class or section',
    });
  }
};

export const NoticeCreateSchema = z
  .object({
    title,
    body,
    audience: z.enum(NOTICE_AUDIENCES),
    audienceRoles: z.array(roleKey).max(30).default([]),
    audienceSections: z.array(z.uuid()).max(200).default([]),
    pinned: z.boolean().default(false),
    expiresOn: IsoDateSchema.nullable().default(null),
    /** true = publish straight away; otherwise saved as a draft. */
    publish: z.boolean().default(false),
  })
  .superRefine(audienceRule);
export type NoticeCreate = z.input<typeof NoticeCreateSchema>;

/** Drafts: any field. Published: only `pinned` and `expiresOn`. */
export const NoticeUpdateSchema = z
  .object({
    title: title.optional(),
    body: body.optional(),
    audience: z.enum(NOTICE_AUDIENCES).optional(),
    audienceRoles: z.array(roleKey).max(30).optional(),
    audienceSections: z.array(z.uuid()).max(200).optional(),
    pinned: z.boolean().optional(),
    expiresOn: IsoDateSchema.nullable().optional(),
  })
  // Lists may be left out (the draft keeps its own); an explicit empty list is refused.
  .superRefine((v, ctx) => {
    if (v.audience === 'roles' && v.audienceRoles !== undefined) audienceRule(v, ctx);
    if (v.audience === 'sections' && v.audienceSections !== undefined) audienceRule(v, ctx);
  });
export type NoticeUpdate = z.input<typeof NoticeUpdateSchema>;

export const NoticeIdParamsSchema = z.object({ id: z.uuid() });

/* ------------------------------------------------------------------- read */

const person = z.object({ userId: z.uuid(), name: z.string() });

/** One line in "For you". */
export const NoticeInboxItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  /** First ~200 characters of the body. */
  excerpt: z.string(),
  pinned: z.boolean(),
  expiresOn: IsoDateSchema.nullable(),
  publishedAt: z.string(),
  publishedBy: z.string().nullable(),
  readAt: z.string().nullable(),
});
export const NoticeInboxSchema = z.object({
  data: z.array(NoticeInboxItemSchema),
  unread: z.number().int(),
});
export type NoticeInbox = z.infer<typeof NoticeInboxSchema>;

export const NoticeManageQuerySchema = z.object({
  status: z.enum(NOTICE_STATUSES).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const NoticeManageItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.enum(NOTICE_STATUSES),
  audience: z.enum(NOTICE_AUDIENCES),
  audienceRoles: z.array(z.string()),
  audienceSections: z.array(z.uuid()),
  pinned: z.boolean(),
  expiresOn: IsoDateSchema.nullable(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  /** Drafts: null. */
  reads: z.object({ read: z.number().int(), total: z.number().int() }).nullable(),
});
export const NoticeManageListSchema = z.object({
  data: z.array(NoticeManageItemSchema),
  page: z.object({ nextCursor: z.uuid().nullable(), hasMore: z.boolean() }),
});
export type NoticeManageList = z.infer<typeof NoticeManageListSchema>;

export const NoticeSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  body: z.string(),
  status: z.enum(NOTICE_STATUSES),
  audience: z.enum(NOTICE_AUDIENCES),
  audienceRoles: z.array(z.string()),
  audienceSections: z.array(z.uuid()),
  pinned: z.boolean(),
  expiresOn: IsoDateSchema.nullable(),
  expired: z.boolean(),
  publishedAt: z.string().nullable(),
  publishedBy: z.string().nullable(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** The caller's own receipt. */
  readAt: z.string().nullable(),
  canManage: z.boolean(),
  /** Managers only, once published: today's audience split by read / not read. */
  receipts: z
    .object({
      total: z.number().int(),
      read: z.number().int(),
      readers: z.array(person.extend({ readAt: z.string() })),
      unread: z.array(person),
    })
    .nullable(),
});
export type Notice = z.infer<typeof NoticeSchema>;

export const NoticeAudienceRoleSchema = z.object({ key: z.string(), name: z.string() });
/** Sections of the current year, grouped by class for the picker. */
export const NoticeAudienceClassSchema = z.object({
  classLabel: z.string(),
  sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export const NoticeAudiencesSchema = z.object({
  roles: z.array(NoticeAudienceRoleSchema),
  classes: z.array(NoticeAudienceClassSchema),
});
export type NoticeAudiences = z.infer<typeof NoticeAudiencesSchema>;
