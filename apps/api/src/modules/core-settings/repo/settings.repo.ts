import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export const settingsRepo = {
  findProfile(db: Q) {
    return db.schoolProfile.findUnique({ where: { singleton: true } });
  },
  createProfile(db: Q, name: string) {
    return db.schoolProfile.upsert({
      where: { singleton: true },
      create: { name },
      update: {},
    });
  },
  updateProfile(tx: Tx, data: Record<string, string | null>, updatedBy: string | null) {
    return tx.schoolProfile.update({ where: { singleton: true }, data: { ...data, updatedBy } });
  },

  listYears(db: Q) {
    return db.academicYear.findMany({ orderBy: { startDate: 'desc' } });
  },
  findYear(db: Q, id: string) {
    return db.academicYear.findUnique({ where: { id } });
  },
  findCurrentYear(db: Q) {
    return db.academicYear.findFirst({
      where: { isCurrent: true },
      select: { id: true, label: true },
    });
  },
  findYearByLabel(db: Q, label: string) {
    return db.academicYear.findUnique({ where: { label } });
  },
  /** Another year whose dates touch [start, end]. */
  findOverlap(db: Q, start: Date, end: Date, exceptId?: string) {
    return db.academicYear.findFirst({
      where: {
        startDate: { lte: end },
        endDate: { gte: start },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { label: true },
    });
  },
  createYear(
    tx: Tx,
    data: { label: string; startDate: Date; endDate: Date },
    actorId: string | null,
  ) {
    return tx.academicYear.create({ data: { ...data, createdBy: actorId, updatedBy: actorId } });
  },
  updateYear(
    tx: Tx,
    id: string,
    data: { label?: string; startDate?: Date; endDate?: Date },
    actorId: string | null,
  ) {
    return tx.academicYear.update({ where: { id }, data: { ...data, updatedBy: actorId } });
  },
  /** Clears the flag first so the partial unique index never sees two current years. */
  async setCurrentYear(tx: Tx, id: string, actorId: string | null) {
    await tx.academicYear.updateMany({
      where: { isCurrent: true, id: { not: id } },
      data: { isCurrent: false, updatedBy: actorId },
    });
    return tx.academicYear.update({ where: { id }, data: { isCurrent: true, updatedBy: actorId } });
  },
};
