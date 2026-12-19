import type { Prisma } from '../../../platform/db/index.js';
import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export const privacyRepo = {
  currentNotice(db: Q) {
    return db.privacyNotice.findFirst({ orderBy: { version: 'desc' } });
  },
  notices(db: Q) {
    return db.privacyNotice.findMany({ orderBy: { version: 'desc' } });
  },
  createNotice(tx: Tx, data: Prisma.PrivacyNoticeUncheckedCreateInput) {
    return tx.privacyNotice.create({ data });
  },

  /** Oldest first. */
  consents(db: Q, studentIds: string[]) {
    return db.privacyConsent.findMany({
      where: { studentId: { in: studentIds } },
      orderBy: [{ at: 'asc' }, { id: 'asc' }],
      include: { notice: { select: { version: true } } },
    });
  },
  addConsents(tx: Tx, data: Prisma.PrivacyConsentCreateManyInput[]) {
    return tx.privacyConsent.createMany({ data });
  },

  requests(db: Q) {
    return db.privacyRequest.findMany({ orderBy: { number: 'desc' }, take: 500 });
  },
  request(db: Q, id: string) {
    return db.privacyRequest.findUnique({ where: { id } });
  },
  openRequest(db: Q, studentId: string, kind: string) {
    return db.privacyRequest.findFirst({
      where: { studentId, kind, status: { in: ['pending', 'approved'] } },
    });
  },
  async nextNumber(tx: Tx) {
    const r = await tx.privacyRequest.aggregate({ _max: { number: true } });
    return (r._max.number ?? 0) + 1;
  },
  createRequest(tx: Tx, data: Prisma.PrivacyRequestUncheckedCreateInput) {
    return tx.privacyRequest.create({ data });
  },
  /** Moves it on only from `from`; false when someone already did. */
  async move(
    tx: Tx,
    id: string,
    from: string,
    data: Prisma.PrivacyRequestUncheckedUpdateManyInput,
  ) {
    const r = await tx.privacyRequest.updateMany({ where: { id, status: from }, data });
    return r.count === 1;
  },
  /** Numbers and notice versions are handed out one at a time per school. */
  lock(tx: Tx) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('privacy:' || app_school_id()::text))`;
  },

  async names(db: Q, ids: Array<string | null>) {
    const list = [...new Set(ids.filter((x): x is string => x !== null))];
    const rows = await db.user.findMany({
      where: { id: { in: list } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((u) => [u.id, u.name]));
  },
};
