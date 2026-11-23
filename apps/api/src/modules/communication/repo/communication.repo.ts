import type { NoticeStatus } from '@usms/shared';
import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** `YYYY-MM-DD` ↔ the `@db.Date` value Prisma reads and writes (midnight UTC). */
export const toDbDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
export const fromDbDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Who the caller is, for matching notices. */
export interface InboxAudience {
  staff: boolean;
  roleKeys: string[];
  parent: boolean;
  sectionIds: string[];
}

export type NoticeRow = NonNullable<Awaited<ReturnType<typeof communicationRepo.find>>>;

export const communicationRepo = {
  find(db: Q, id: string) {
    return db.notice.findUnique({ where: { id } });
  },

  create(tx: Tx, data: Prisma.NoticeUncheckedCreateInput) {
    return tx.notice.create({ data });
  },

  update(tx: Tx, id: string, data: Prisma.NoticeUncheckedUpdateInput) {
    return tx.notice.update({ where: { id }, data });
  },

  remove(tx: Tx, id: string) {
    return tx.notice.delete({ where: { id } });
  },

  /**
   * Published notices shown in "For you" on `today`: not expired and addressed to the caller
   * (all staff if they're staff, their roles, all parents / their children's sections if they're
   * a parent). Pinned first, then newest. With the caller's own receipt.
   */
  inbox(db: Q, userId: string, to: InboxAudience, today: string, limit: number) {
    const addressed: Prisma.NoticeWhereInput[] = [];
    if (to.staff) addressed.push({ audience: 'all' });
    if (to.roleKeys.length)
      addressed.push({ audience: 'roles', audienceRoles: { hasSome: to.roleKeys } });
    if (to.parent) addressed.push({ audience: 'parents' });
    if (to.sectionIds.length)
      addressed.push({ audience: 'sections', audienceSections: { hasSome: to.sectionIds } });
    if (!addressed.length) return Promise.resolve([]);
    return db.notice.findMany({
      where: {
        status: 'published',
        OR: [{ expiresOn: null }, { expiresOn: { gte: toDbDate(today) } }],
        AND: [{ OR: addressed }],
      },
      orderBy: [{ pinned: 'desc' }, { publishedAt: 'desc' }, { id: 'desc' }],
      take: limit,
      include: { reads: { where: { userId }, select: { readAt: true } } },
    });
  },

  /** Every notice, newest first (UUIDv7 ids are time-ordered, so the cursor is "older than"). */
  list(db: Q, opts: { status?: NoticeStatus; cursor?: string; limit: number }) {
    return db.notice.findMany({
      where: {
        ...(opts.status ? { status: opts.status } : {}),
        ...(opts.cursor ? { id: { lt: opts.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: opts.limit + 1,
    });
  },

  /** Receipts of these notices: noticeId → (userId → readAt). */
  async reads(db: Q, noticeIds: string[]) {
    const out = new Map<string, Map<string, Date>>();
    if (!noticeIds.length) return out;
    const rows = await db.noticeRead.findMany({
      where: { noticeId: { in: noticeIds } },
      select: { noticeId: true, userId: true, readAt: true },
    });
    for (const r of rows) {
      if (!out.has(r.noticeId)) out.set(r.noticeId, new Map());
      out.get(r.noticeId)!.set(r.userId, r.readAt);
    }
    return out;
  },

  /** First open wins; repeats keep the original time. Returns the stored time. */
  async markRead(db: Q, noticeId: string, userId: string) {
    await db.noticeRead.createMany({ data: [{ noticeId, userId }], skipDuplicates: true });
    const row = await db.noticeRead.findUniqueOrThrow({
      where: { noticeId_userId: { noticeId, userId } },
      select: { readAt: true },
    });
    return row.readAt;
  },

  /** Display names for user ids (publishers). */
  async names(db: Q, userIds: string[]) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return new Map<string, string>();
    const rows = await db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  },
};
