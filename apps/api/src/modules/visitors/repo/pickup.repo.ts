import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for pickup lists (`vis_pickup_people`). */
export const pickupRepo = {
  ofStudent(db: Q, studentId: string) {
    return db.visitorPickupPerson.findMany({
      where: { studentId },
      orderBy: [{ createdAt: 'desc' }],
    });
  },
  find(db: Q, id: string) {
    return db.visitorPickupPerson.findUnique({ where: { id } });
  },
  liveWithPhone(db: Q, studentId: string, phone: string) {
    return db.visitorPickupPerson.findFirst({ where: { studentId, phone, removedAt: null } });
  },
  create(tx: Q, data: Prisma.VisitorPickupPersonUncheckedCreateInput) {
    return tx.visitorPickupPerson.create({ data });
  },
  setPhoto(tx: Q, id: string, photoFileId: string) {
    return tx.visitorPickupPerson.update({ where: { id }, data: { photoFileId } });
  },
  /** Removes only a live entry; false when someone already did. */
  async remove(tx: Q, id: string, by: string | null, reason: string) {
    const r = await tx.visitorPickupPerson.updateMany({
      where: { id, removedAt: null },
      data: { removedAt: new Date(), removedBy: by, removeReason: reason },
    });
    return r.count === 1;
  },
};
