import { z } from 'zod';

/**
 * A notification line as an English pattern with blanks, e.g. `{name} is marked absent today`,
 * so the parent app can show it in the parent's language (docs/I18N.md). `labels` names the
 * blanks whose values are English labels to translate too (a status, a mark).
 */
export const NotificationWordsSchema = z.object({
  key: z.string(),
  vars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  labels: z.array(z.string()).optional(),
});
export type NotificationWords = z.infer<typeof NotificationWordsSchema>;

export const NotificationSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  /** In-app path to open, e.g. `/students/corrections`. */
  link: z.string().nullable(),
  /** The lines as patterns, when sent that way; title / body are the same in English. */
  text: z
    .object({ title: NotificationWordsSchema.optional(), body: NotificationWordsSchema.optional() })
    .nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type Notification = z.infer<typeof NotificationSchema>;

export const NotificationListQuerySchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const NotificationListSchema = z.object({
  data: z.array(NotificationSchema),
  page: z.object({ nextCursor: z.uuid().nullable(), hasMore: z.boolean() }),
  unread: z.number().int(),
});
export type NotificationList = z.infer<typeof NotificationListSchema>;

/** Firebase's address of this phone, sent by the app after sign-in (ADR-030 (8)). */
export const PushDeviceSchema = z.object({ token: z.string().min(20).max(4096).regex(/^\S+$/) });

export const NotificationReadAllSchema = z.object({ updated: z.number().int() });

/** In-app links only: a path on this site, never an external URL. `#` names a parent-home card. */
export const NotificationLinkSchema = z
  .string()
  .max(300)
  .regex(/^\/(?!\/)[\w\-./?=&%#]*$/, 'Use an in-app path like /students/corrections');

/**
 * Where a parent's notification opens: the parent home on that child (`?child=`), scrolled to the
 * module's card (`#homework.child`). Without a child (a notice to a whole section) only the card.
 */
export const familyLink = (card?: string, studentId?: string | null) =>
  `/family${studentId ? `?child=${studentId}` : ''}${card ? `#${card}` : ''}`;
