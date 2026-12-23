import type { Prisma } from '../../../platform/db/index.js';
import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export const notificationsRepo = {
  /** Returns the ones stored; repeats of (user, dedupe key) are skipped. */
  insertMany(db: Q, rows: Prisma.NotificationCreateManyInput[]) {
    return db.notification.createManyAndReturn({
      data: rows,
      skipDuplicates: true,
      select: { id: true, userId: true },
    });
  },

  async eraseInbox(db: Q, userId: string) {
    await db.notification.deleteMany({ where: { userId } });
  },

  find(db: Q, userId: string, id: string) {
    return db.notification.findFirst({
      where: { id, userId },
      select: {
        id: true,
        type: true,
        title: true,
        body: true,
        text: true,
        link: true,
        readAt: true,
        createdAt: true,
      },
    });
  },

  /** Newest first. Ids are UUIDv7 (time-ordered), so the cursor is simply "older than id". */
  list(db: Q, userId: string, limit: number, cursor?: string) {
    return db.notification.findMany({
      where: { userId, ...(cursor ? { id: { lt: cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: {
        id: true,
        type: true,
        title: true,
        body: true,
        text: true,
        link: true,
        readAt: true,
        createdAt: true,
      },
    });
  },

  unread(db: Q, userId: string) {
    return db.notification.count({ where: { userId, readAt: null } });
  },

  async exists(db: Q, userId: string, id: string) {
    return (await db.notification.count({ where: { id, userId } })) > 0;
  },

  async markRead(db: Q, userId: string, ids: string[] | 'all') {
    const r = await db.notification.updateMany({
      where: { userId, readAt: null, ...(ids === 'all' ? {} : { id: { in: ids } }) },
      data: { readAt: new Date() },
    });
    return r.count;
  },

  async markReadByKey(db: Q, userId: string, dedupeKey: string) {
    const r = await db.notification.updateMany({
      where: { userId, dedupeKey, readAt: null },
      data: { readAt: new Date() },
    });
    return r.count;
  },

  async recipientsOf(db: Q, dedupeKey: string) {
    const rows = await db.notification.findMany({ where: { dedupeKey }, select: { userId: true } });
    return rows.map((r) => r.userId);
  },

  notify(db: Q, channel: string, payload: string) {
    return db.$executeRaw`SELECT pg_notify(${channel}, ${payload})`;
  },
};
