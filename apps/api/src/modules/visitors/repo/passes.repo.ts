import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for gate passes (`vis_gate_passes`). */
export const passesRepo = {
  onDay(db: Q, day: Date) {
    return db.visitorGatePass.findMany({
      where: { passDate: day },
      include: { pickupPerson: { select: { photoFileId: true } } },
      orderBy: [{ number: 'desc' }],
    });
  },
  find(db: Q, id: string) {
    return db.visitorGatePass.findUnique({
      where: { id },
      include: { pickupPerson: { select: { photoFileId: true } } },
    });
  },
  openFor(db: Q, studentId: string, day: Date) {
    return db.visitorGatePass.findFirst({
      where: { studentId, passDate: day, status: { in: ['requested', 'approved'] } },
    });
  },
  /** Next pass number for the day; call inside the transaction (locks the day's numbering). */
  async nextNumber(tx: Q, day: Date) {
    const key = day.toISOString().slice(0, 10);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('vis_pass:' || app_school_id()::text || ':' || ${key}))`;
    const top = await tx.visitorGatePass.aggregate({
      where: { passDate: day },
      _max: { number: true },
    });
    return (top._max.number ?? 0) + 1;
  },
  create(tx: Q, data: Prisma.VisitorGatePassUncheckedCreateInput) {
    return tx.visitorGatePass.create({ data });
  },
  /** Moves a pass on only from the expected status; false when someone else got there first. */
  async move(
    tx: Q,
    id: string,
    from: string[],
    data: Prisma.VisitorGatePassUncheckedUpdateManyInput,
  ) {
    const r = await tx.visitorGatePass.updateMany({ where: { id, status: { in: from } }, data });
    return r.count === 1;
  },
  /** Children who were handed over on a day: student → earliest pass that left. */
  leftOn(db: Q, studentIds: string[], day: Date) {
    return db.visitorGatePass.findMany({
      where: { studentId: { in: studentIds }, passDate: day, status: 'left' },
      orderBy: { leftAt: 'asc' },
      select: {
        studentId: true,
        leftAt: true,
        collectorName: true,
        collectorRelation: true,
      },
    });
  },
};
