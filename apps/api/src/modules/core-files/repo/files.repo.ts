import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

export const filesRepo = {
  create(db: Db | Tx, data: Prisma.StoredFileUncheckedCreateInput) {
    return db.storedFile.create({ data });
  },
  find(db: Db | Tx, id: string) {
    return db.storedFile.findFirst({ where: { id, deletedAt: null } });
  },
  softDelete(db: Db | Tx, id: string) {
    return db.storedFile.update({ where: { id }, data: { deletedAt: new Date() } });
  },
};
