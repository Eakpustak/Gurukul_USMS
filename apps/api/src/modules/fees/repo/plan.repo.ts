import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export type InstallmentRow = NonNullable<Awaited<ReturnType<typeof planRepo.findInstallment>>>;

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Installment plans (`fees_installments` + `fees_head_installments`), per academic year. */
export const planRepo = {
  findInstallment(db: Q, id: string) {
    return db.feeInstallment.findUnique({
      where: { id },
      include: { heads: { select: { headId: true, periods: true } } },
    });
  },

  /** Another installment of the year with this name, any case. */
  findByName(db: Q, yearId: string, name: string, exceptId?: string) {
    return db.feeInstallment.findFirst({
      where: {
        academicYearId: yearId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { NOT: { id: exceptId } } : {}),
      },
      select: { id: true },
    });
  },

  countOfYear(db: Q, yearId: string) {
    return db.feeInstallment.count({ where: { academicYearId: yearId } });
  },

  /** The year's installments by due date, then name, with their head links. */
  listOfYear(db: Q, yearId: string) {
    return db.feeInstallment.findMany({
      where: { academicYearId: yearId },
      orderBy: [{ dueOn: 'asc' }, { name: 'asc' }],
      include: { heads: { select: { headId: true, periods: true } } },
    });
  },

  create(tx: Tx, data: { yearId: string; name: string; dueOn: string; createdBy: string | null }) {
    return tx.feeInstallment.create({
      data: {
        academicYearId: data.yearId,
        name: data.name,
        dueOn: asDate(data.dueOn),
        createdBy: data.createdBy,
        updatedBy: data.createdBy,
      },
      include: { heads: { select: { headId: true, periods: true } } },
    });
  },

  update(tx: Tx, id: string, data: { name?: string; dueOn?: string; updatedBy: string | null }) {
    return tx.feeInstallment.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.dueOn !== undefined ? { dueOn: asDate(data.dueOn) } : {}),
        updatedBy: data.updatedBy,
      },
      include: { heads: { select: { headId: true, periods: true } } },
    });
  },

  remove(tx: Tx, id: string) {
    return tx.feeInstallment.delete({ where: { id } });
  },

  /** Replaces one head's links among the year's installments. */
  async putHeadPlan(
    tx: Tx,
    headId: string,
    yearInstallmentIds: string[],
    links: Array<{ installmentId: string; periods: number }>,
  ) {
    await tx.feeHeadInstallment.deleteMany({
      where: { headId, installmentId: { in: yearInstallmentIds } },
    });
    if (links.length)
      await tx.feeHeadInstallment.createMany({
        data: links.map((l) => ({ headId, installmentId: l.installmentId, periods: l.periods })),
      });
  },
};
