import pg from 'pg';
import type { FastifyBaseLogger } from 'fastify';
import {
  NotificationLinkSchema,
  type NotificationList,
  type NotificationWords,
} from '@usms/shared';
import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';
import { errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { pushRepo } from '../repo/push.repo.js';
import { notificationsRepo } from '../repo/notifications.repo.js';

/** Postgres channel; NOTIFY is delivered only when the sending transaction commits. */
export const NOTIFICATIONS_CHANNEL = 'usms_notifications';
/** NOTIFY payloads must stay under 8000 bytes: ~37 bytes per user id. */
const IDS_PER_NOTIFY = 150;

export interface NotifyInput {
  /** Recipients. Duplicates are ignored; an empty list is a no-op. */
  userIds: readonly string[];
  /** Stable machine key, e.g. "students.correction.requested". */
  type: string;
  /**
   * Short line shown in the inbox (≤ 120 chars, trimmed). For parents, pass `words(…)` so the
   * app can show it in their language (docs/I18N.md); staff lines stay plain English.
   */
  title: string | NotificationWords;
  body?: string | NotificationWords | null;
  /** In-app path to open, e.g. "/students/corrections". */
  link?: string | null;
  /** Ids only — never personal values. */
  data?: Record<string, string | number | boolean | null>;
  /** Same key for the same user is stored once (retries, double clicks). */
  dedupeKey?: string;
}

/**
 * Public API: a line as an English pattern and the values for its blanks. Every pattern must be
 * in the parent app's dictionaries (`i18n.test.ts` checks). `labels`: blanks holding English
 * labels (e.g. a status) that are translated too.
 */
export const words = (
  key: string,
  vars?: Record<string, string | number>,
  labels?: readonly string[],
): NotificationWords => ({
  key,
  ...(vars ? { vars } : {}),
  ...(labels?.length ? { labels: [...labels] } : {}),
});

/** The English line: the pattern with its blanks filled. */
export const fillWords = (w: NotificationWords) =>
  w.key.replace(/\{(\w+)\}/g, (whole, k: string) =>
    w.vars && k in w.vars ? String(w.vars[k]) : whole,
  );

const plain = (t: string | NotificationWords) => (typeof t === 'string' ? t : fillWords(t));

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Public API: store notifications in the caller's transaction (pass `tx`), so they exist only
 * if the change commits. Recipients' open tabs are told after commit via Postgres NOTIFY.
 * Must run inside a school (request or `tenant.run`).
 */
export async function notify(db: Db | Tx, input: NotifyInput): Promise<number> {
  const userIds = [...new Set(input.userIds)];
  if (!userIds.length) return 0;
  const schoolId = tenant.requireSchoolId();
  const link = input.link ? NotificationLinkSchema.parse(input.link) : null;
  const title = clip(plain(input.title).trim(), 120);
  if (!title) throw new Error('notify: title is required');
  const body = input.body ? clip(plain(input.body).trim(), 500) : null;
  const patterns = {
    ...(typeof input.title === 'object' ? { title: input.title } : {}),
    ...(input.body && typeof input.body === 'object' ? { body: input.body } : {}),
  };
  const text = Object.keys(patterns).length ? patterns : undefined;
  const stored = await notificationsRepo.insertMany(
    db,
    userIds.map((userId) => ({
      userId,
      type: input.type,
      title,
      body,
      text,
      link,
      data: input.data ?? {},
      dedupeKey: input.dedupeKey ?? null,
    })),
  );
  if (stored.length) await pushRepo.queue(db, stored);
  for (let i = 0; i < userIds.length; i += IDS_PER_NOTIFY) {
    const chunk = userIds.slice(i, i + IDS_PER_NOTIFY);
    await notificationsRepo.notify(
      db,
      NOTIFICATIONS_CHANNEL,
      JSON.stringify({ schoolId, userIds: chunk }),
    );
  }
  return stored.length;
}

/**
 * Public API: marks the user's notification with this dedupe key read (e.g. they opened the
 * thing it pointed to). Returns how many changed; the bell refreshes on its next fetch.
 */
export const markReadByKey = (db: Db | Tx, userId: string, dedupeKey: string) =>
  notificationsRepo.markReadByKey(db, userId, dedupeKey);

/** Public API: who already received the notification with this dedupe key (e.g. to follow it up). */
export const recipientsOf = (db: Db | Tx, dedupeKey: string) =>
  notificationsRepo.recipientsOf(db, dedupeKey);

const view = <T extends { readAt: Date | null; createdAt: Date; text: unknown }>(n: T) => ({
  ...n,
  text: (n.text ?? null) as { title?: NotificationWords; body?: NotificationWords } | null,
  readAt: n.readAt?.toISOString() ?? null,
  createdAt: n.createdAt.toISOString(),
});

/** The signed-in user's own inbox. */
export function inbox(db: Db) {
  return {
    async list(userId: string, limit: number, cursor?: string): Promise<NotificationList> {
      const [rows, unread] = await Promise.all([
        notificationsRepo.list(db, userId, limit, cursor),
        notificationsRepo.unread(db, userId),
      ]);
      const hasMore = rows.length > limit;
      const page = rows.slice(0, limit);
      return {
        data: page.map(view),
        page: { nextCursor: hasMore ? page[page.length - 1]!.id : null, hasMore },
        unread,
      };
    },
    /** One of mine: what the app opens after a push was tapped. */
    async get(userId: string, id: string) {
      const n = await notificationsRepo.find(db, userId, id);
      if (!n) throw errors.notFound('Notification');
      return view(n);
    },
    async markRead(userId: string, id: string) {
      if (!(await notificationsRepo.exists(db, userId, id))) throw errors.notFound('Notification');
      await notificationsRepo.markRead(db, userId, [id]);
      return { ok: true as const };
    },
    async markAllRead(userId: string) {
      return { updated: await notificationsRepo.markRead(db, userId, 'all') };
    },
  };
}

/**
 * Listens for committed notifications (every instance) and hands the recipients to `onPush`,
 * which tells their SSE connections. Platform code: runs outside any school.
 */
export async function listenForNotifications(
  databaseUrl: string,
  onPush: (userIds: string[]) => void,
  log: FastifyBaseLogger,
): Promise<() => Promise<void>> {
  const url = new URL(databaseUrl);
  const schema = url.searchParams.get('schema');
  url.searchParams.delete('schema');
  if (schema) url.searchParams.set('options', `-c search_path=${schema}`);
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  await client.query(`LISTEN ${NOTIFICATIONS_CHANNEL}`);
  client.on('notification', (msg) => {
    try {
      const { userIds } = JSON.parse(msg.payload ?? '{}') as { userIds?: unknown };
      if (Array.isArray(userIds)) onPush(userIds.filter((x): x is string => typeof x === 'string'));
    } catch (err) {
      log.error({ err }, 'bad notification NOTIFY payload');
    }
  });
  client.on('error', (err) => log.error({ err }, 'notification listener error'));
  return async () => {
    await client.end().catch(() => undefined);
  };
}
