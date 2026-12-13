import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

export const filesRepo = {
  create(db: Db | Tx, data: Prisma.StoredFileUncheckedCreateInput) {
    return db.storedFile.create({ data });
  },
  find(db: Db | Tx, id: string) {
    return db.storedFile.findFirst({ where: { id, deletedAt: null } });
  },
  keysOf(db: Db | Tx, ids: string[]) {
    return db.storedFile.findMany({ where: { id: { in: ids } }, select: { id: true, key: true } });
  },
  /** Marks files deleted and drops their original names (personal data erased for good). */
  markErased(db: Db | Tx, ids: string[]) {
    return db.storedFile.updateMany({
      where: { id: { in: ids } },
      data: { deletedAt: new Date(), originalName: 'erased' },
    });
  },
  softDelete(db: Db | Tx, id: string) {
    return db.storedFile.update({ where: { id }, data: { deletedAt: new Date() } });
  },
};
