import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';
import { tenant } from '../../../platform/tenant.js';

type Q = Db | Tx;

export type HeadRow = NonNullable<Awaited<ReturnType<typeof feesRepo.findHead>>>;

/** Fee heads (`fees_heads`) and class structures (`fees_structures` + `_items`). */
export const feesRepo = {
  findHead(db: Q, id: string) {
    return db.feeHead.findUnique({ where: { id } });
  },

  /** Another head with this name, any case. */
  findHeadByName(db: Q, name: string, exceptId?: string) {
    return db.feeHead.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { NOT: { id: exceptId } } : {}),
      },
      select: { id: true },
    });
  },

  countHeads(db: Q) {
    return db.feeHead.count();
  },

  /** Every head by name, with how many class structures charge it. */
  listHeads(db: Q) {
    return db.feeHead.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { items: true } } },
    });
  },

  headsByIds(db: Q, ids: string[]) {
    return db.feeHead.findMany({ where: { id: { in: ids } } });
  },

  createHead(
    tx: Tx,
    data: {
      name: string;
      frequency: string;
      refundable: boolean;
      source: string;
      createdBy: string | null;
    },
  ) {
    return tx.feeHead.create({ data: { ...data, updatedBy: data.createdBy } });
  },

  updateHead(
    tx: Tx,
    id: string,
    data: Partial<{
      name: string;
      frequency: string;
      refundable: boolean;
      source: string;
      active: boolean;
    }> & {
      updatedBy: string | null;
    },
  ) {
    return tx.feeHead.update({ where: { id }, data });
  },

  removeHead(tx: Tx, id: string) {
    return tx.feeHead.delete({ where: { id } });
  },

  /** Structures (with items) of these classes. */
  structuresOf(db: Q, classIds: string[]) {
    return db.feeStructure.findMany({
      where: { classId: { in: classIds } },
      include: { items: { select: { headId: true, amountPaise: true } } },
    });
  },

  removeStructure(tx: Tx, id: string) {
    return tx.feeStructure.delete({ where: { id } });
  },

  /** Replaces a class's items, creating the structure on first save. */
  async putStructure(
    tx: Tx,
    classId: string,
    items: Array<{ headId: string; amountPaise: number }>,
    actorId: string | null,
  ) {
    const s = await tx.feeStructure.upsert({
      where: { schoolId_classId: { schoolId: tenant.requireSchoolId(), classId } },
      create: { classId, createdBy: actorId, updatedBy: actorId },
      update: { updatedBy: actorId, updatedAt: new Date() },
    });
    await tx.feeStructureItem.deleteMany({ where: { structureId: s.id } });
    if (items.length)
      await tx.feeStructureItem.createMany({
        data: items.map((i) => ({
          structureId: s.id,
          headId: i.headId,
          amountPaise: i.amountPaise,
        })),
      });
    return tx.feeStructure.findUniqueOrThrow({
      where: { id: s.id },
      include: { items: { select: { headId: true, amountPaise: true } } },
    });
  },
};
