import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for rates and reimbursement claims (`rte_rates`, `rte_claim*`). */
export const claimsRepo = {
  rates(db: Q, yearId: string) {
    return db.rteRate.findMany({ where: { yearId } });
  },
  /** Replace a year's rates (a rate per year and class is configuration, not a record). */
  async putRates(
    tx: Q,
    yearId: string,
    rows: Array<{ classId: string | null; amountPaise: number }>,
    by: string | null,
  ) {
    await tx.rteRate.deleteMany({ where: { yearId } });
    if (rows.length)
      await tx.rteRate.createMany({ data: rows.map((r) => ({ ...r, yearId, updatedBy: by })) });
  },
  /** RTE records that overlap the year (rte.md §13 (13)). */
  onRegisterIn(db: Q, start: Date, end: Date) {
    return db.rteStudent.findMany({
      where: { allottedOn: { lte: end }, OR: [{ endedOn: null }, { endedOn: { gte: start } }] },
      select: { studentId: true },
    });
  },
  list(db: Q, yearId: string) {
    return db.rteClaim.findMany({
      where: { yearId },
      orderBy: { seq: 'desc' },
      include: { _count: { select: { lines: { where: { included: true } } } } },
    });
  },
  find(db: Q, id: string) {
    return db.rteClaim.findUnique({
      where: { id },
      include: {
        _count: { select: { lines: { where: { included: true } } } },
        lines: true,
        payments: { orderBy: { createdAt: 'asc' } },
      },
    });
  },
  /** Locks the claim row for a change of its money or status. */
  async lock(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM rte_claims WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.rteClaim.findUnique({ where: { id } });
  },
  async nextSeq(tx: Prisma.TransactionClient, yearId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rte_claims:${yearId}`}))`;
    const last = await tx.rteClaim.aggregate({ where: { yearId }, _max: { seq: true } });
    return (last._max.seq ?? 0) + 1;
  },
  /** Live claims of a year per child (not cancelled), for the double-claim hint. */
  async liveClaimsOf(db: Q, yearId: string, studentIds: string[]) {
    const rows = await db.rteClaimLine.findMany({
      where: {
        studentId: { in: studentIds },
        included: true,
        claim: { yearId, status: { not: 'cancelled' } },
      },
      select: { studentId: true, claimId: true, claim: { select: { seq: true } } },
    });
    return rows;
  },
  async total(tx: Q, claimId: string) {
    const r = await tx.rteClaimLine.aggregate({
      where: { claimId, included: true },
      _sum: { amountPaise: true },
    });
    return r._sum.amountPaise ?? 0;
  },
  createClaim(tx: Q, data: Prisma.RteClaimUncheckedCreateInput) {
    return tx.rteClaim.create({ data });
  },
  updateClaim(tx: Q, id: string, data: Prisma.RteClaimUncheckedUpdateInput) {
    return tx.rteClaim.update({ where: { id }, data });
  },
  line(tx: Q, claimId: string, id: string) {
    return tx.rteClaimLine.findFirst({ where: { id, claimId } });
  },
  updateLine(tx: Q, id: string, data: Prisma.RteClaimLineUncheckedUpdateInput) {
    return tx.rteClaimLine.update({ where: { id }, data });
  },
  addPayment(tx: Q, data: Prisma.RteClaimPaymentUncheckedCreateInput) {
    return tx.rteClaimPayment.create({ data });
  },
  payment(tx: Q, claimId: string, id: string) {
    return tx.rteClaimPayment.findFirst({ where: { id, claimId } });
  },
  voidPayment(tx: Q, id: string, by: string | null, reason: string) {
    return tx.rteClaimPayment.update({
      where: { id },
      data: { voidedAt: new Date(), voidedBy: by, voidReason: reason },
    });
  },
};
