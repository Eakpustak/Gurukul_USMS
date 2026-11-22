import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withSections = {
  sections: { orderBy: { name: 'asc' as const }, select: { id: true, name: true, capacity: true } },
};

export const academicsRepo = {
  listClasses(db: Q, academicYearId: string) {
    return db.schoolClass.findMany({
      where: { academicYearId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { stream: 'asc' }],
      include: withSections,
    });
  },
  findClass(db: Q, id: string) {
    return db.schoolClass.findUnique({ where: { id }, include: withSections });
  },
  findClassByKey(db: Q, academicYearId: string, name: string, stream: string | null) {
    return db.schoolClass.findFirst({
      where: { academicYearId, name: { equals: name, mode: 'insensitive' }, stream },
      select: { id: true },
    });
  },
  createClass(
    tx: Tx,
    data: { academicYearId: string; name: string; stream: string | null; sortOrder: number },
    actorId: string | null,
  ) {
    return tx.schoolClass.create({
      data: { ...data, createdBy: actorId, updatedBy: actorId },
      include: withSections,
    });
  },
  updateClass(
    tx: Tx,
    id: string,
    data: { name?: string; stream?: string | null; sortOrder?: number },
    actorId: string | null,
  ) {
    return tx.schoolClass.update({
      where: { id },
      data: { ...data, updatedBy: actorId },
      include: withSections,
    });
  },
  deleteClass(tx: Tx, id: string) {
    return tx.schoolClass.delete({ where: { id } });
  },

  findSection(db: Q, id: string) {
    return db.section.findUnique({ where: { id } });
  },
  findSectionByName(db: Q, classId: string, name: string) {
    return db.section.findFirst({
      where: { classId, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
  },
  createSection(
    tx: Tx,
    data: { classId: string; name: string; capacity: number | null },
    actorId: string | null,
  ) {
    return tx.section.create({ data: { ...data, createdBy: actorId, updatedBy: actorId } });
  },
  createSections(tx: Tx, classId: string, names: string[], actorId: string | null) {
    return tx.section.createMany({
      data: names.map((name) => ({ classId, name, createdBy: actorId, updatedBy: actorId })),
      skipDuplicates: true,
    });
  },
  updateSection(
    tx: Tx,
    id: string,
    data: { name?: string; capacity?: number | null },
    actorId: string | null,
  ) {
    return tx.section.update({ where: { id }, data: { ...data, updatedBy: actorId } });
  },
  deleteSection(tx: Tx, id: string) {
    return tx.section.delete({ where: { id } });
  },
};
