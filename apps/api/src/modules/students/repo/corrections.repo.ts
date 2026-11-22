import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const include = {
  student: {
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      admissionNo: true,
      enrollments: {
        orderBy: { createdAt: 'desc' as const },
        take: 1,
        select: {
          section: {
            select: { name: true, schoolClass: { select: { name: true, stream: true } } },
          },
        },
      },
    },
  },
  guardian: { select: { id: true, name: true } },
  evidence: { select: { id: true, fileId: true, title: true, type: true } },
} satisfies Prisma.StudentCorrectionInclude;

export type CorrectionRow = Prisma.StudentCorrectionGetPayload<{ include: typeof include }>;

export const correctionsRepo = {
  /** The record as it is now: student fields, guardian links and documents. */
  subject(db: Q, studentId: string) {
    return db.student.findUnique({
      where: { id: studentId },
      include: {
        guardians: { include: { guardian: true } },
        documents: { select: { id: true, file: { select: { deletedAt: true } } } },
      },
    });
  },
  create(tx: Tx, data: Prisma.StudentCorrectionUncheckedCreateInput) {
    return tx.studentCorrection.create({ data, include });
  },
  find(db: Q, id: string) {
    return db.studentCorrection.findUnique({ where: { id }, include });
  },
  list(db: Q, where: Prisma.StudentCorrectionWhereInput) {
    return db.studentCorrection.findMany({
      where,
      include,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  },
  count(db: Q, where: Prisma.StudentCorrectionWhereInput) {
    return db.studentCorrection.count({ where });
  },
  /** Moves a request out of `pending`; false if someone else got there first. */
  async decide(
    db: Q,
    id: string,
    data: { status: string; decidedBy: string | null; decisionNote: string | null },
  ) {
    const r = await db.studentCorrection.updateMany({
      where: { id, status: 'pending' },
      data: { ...data, decidedAt: new Date() },
    });
    return r.count === 1;
  },
  reopen(db: Q, id: string) {
    return db.studentCorrection.update({
      where: { id },
      data: { status: 'pending', decidedBy: null, decidedAt: null, decisionNote: null },
    });
  },
  /** users is shared kernel (MODULES.md §5): a read for display names is allowed. */
  async userNames(db: Q, ids: string[]) {
    const rows = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    return new Map(rows.map((u) => [u.id, u.name]));
  },
};
