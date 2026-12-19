import type { AuditQuery } from '@usms/shared';
import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

/** Downloads that show sealed details in full, logged like a view. */
const SENSITIVE_DOWNLOADS = ['payroll.run.bank_file'];

export const auditRepo = {
  insert(tx: Tx, data: Prisma.AuditLogUncheckedCreateInput) {
    return tx.auditLog.create({ data });
  },

  /** Keyset pagination on (at desc, id desc); the cursor is the last row's id. */
  async page(db: Db, q: AuditQuery) {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.entity ? { entity: q.entity } : {}),
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.opened
        ? { OR: [{ action: { endsWith: '.view' } }, { action: { in: SENSITIVE_DOWNLOADS } }] }
        : {}),
      ...(q.from || q.to
        ? {
            at: {
              ...(q.from ? { gte: new Date(q.from) } : {}),
              ...(q.to ? { lte: new Date(q.to) } : {}),
            },
          }
        : {}),
    };
    const rows = await db.auditLog.findMany({
      where,
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > q.limit;
    const data = hasMore ? rows.slice(0, q.limit) : rows;
    // users is shared kernel (MODULES.md §5) — a read for display names is allowed.
    const actorIds = [
      ...new Set(data.map((r) => r.actorId).filter((x): x is string => Boolean(x))),
    ];
    const actors = actorIds.length
      ? await db.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true },
        })
      : [];
    return { data, hasMore, names: new Map(actors.map((a) => [a.id, a.name])) };
  },
};
